import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { BridgeDatabase } from "./bridge-db.mjs";
import { parseJsonLines, runTaskCommand } from "./process-runner.mjs";
import {
  classifyExecutionError,
  computeCacheUsage,
  parseCliRuntimeMetadata,
  verifyModelMatch,
} from "./preflight.mjs";

const THIS_FILE = fileURLToPath(import.meta.url);

/**
 * Extract session/thread ID, actual model, cache usage, and final assistant text from `codex exec --json`.
 */
export function parseCodexOutput(stdout, lastMessageFile = null) {
  let lastMessage = "";
  if (lastMessageFile && fs.existsSync(lastMessageFile)) {
    try {
      lastMessage = fs.readFileSync(lastMessageFile, "utf8").trim();
    } catch {
      // ignore
    }
  }

  const { events, rawLines } = parseJsonLines(stdout);
  let sessionId = null;
  let actualModel = null;
  let modelVerifiedBy = null;
  let cacheUsage = null;
  const agentMessages = [];

  for (const ev of events) {
    if (ev.thread_id && !sessionId) {
      sessionId = ev.thread_id;
    }
    if (ev.session_id && !sessionId) {
      sessionId = ev.session_id;
    }
    if (ev.type === "thread.started" && ev.thread_id) {
      sessionId = ev.thread_id;
    }
    if (!actualModel && (ev.model || ev.model_id || ev.modelId)) {
      actualModel = ev.model || ev.model_id || ev.modelId;
      modelVerifiedBy = "runtime_init_metadata";
    }
    if (ev.usage && typeof ev.usage === "object") {
      const u = ev.usage;
      const parsed = computeCacheUsage({
        inputTokens: u.input_tokens ?? u.prompt_tokens ?? null,
        cachedInputTokens:
          u.cached_input_tokens ?? u.cache_read_input_tokens ?? u.cache_read_tokens ?? null,
        cacheWriteTokens: u.cache_creation_input_tokens ?? null,
        outputTokens: u.output_tokens ?? u.completion_tokens ?? null,
        inputIncludesCached:
          Object.hasOwn(u, "cached_input_tokens") || !Object.hasOwn(u, "cache_read_tokens"),
      });
      if (parsed) cacheUsage = parsed;
    }
    if (
      ev.type === "item.completed" &&
      ev.item &&
      (ev.item.type === "agent_message" || ev.item.type === "message")
    ) {
      if (typeof ev.item.text === "string") {
        agentMessages.push(ev.item.text);
      } else if (Array.isArray(ev.item.content)) {
        for (const c of ev.item.content) {
          if (c.text) agentMessages.push(c.text);
        }
      }
    }
    if (ev.type === "message" && typeof ev.content === "string") {
      agentMessages.push(ev.content);
    }
  }

  if (!lastMessage) {
    if (agentMessages.length > 0) {
      lastMessage = agentMessages[agentMessages.length - 1];
    } else if (rawLines.length > 0) {
      lastMessage = rawLines.join("\n");
    } else {
      lastMessage = stdout;
    }
  }

  return {
    sessionId,
    actualModel,
    modelVerifiedBy,
    response: lastMessage,
    eventCount: events.length,
    cacheUsage,
  };
}

/**
 * Parse output from `claude -p --output-format json`.
 */
export function parseClaudeJsonOutput(stdout) {
  const trimmed = (stdout || "").trim();
  if (!trimmed) {
    return {
      sessionId: null,
      actualModel: null,
      response: "",
      cacheUsage: null,
      raw: null,
    };
  }

  const extractFromObj = (obj) => {
    const usageEntries = Object.entries(obj.modelUsage || {});
    const usageModel =
      usageEntries.length === 1
        ? usageEntries[0][1].canonicalModel || usageEntries[0][0]
        : null;
    const rawUsage =
      (obj.usage && typeof obj.usage === "object" ? obj.usage : null) ||
      (usageEntries.length === 1 && typeof usageEntries[0][1] === "object"
        ? usageEntries[0][1]
        : null);
    const cacheUsage = rawUsage
      ? computeCacheUsage({
          inputTokens: rawUsage.input_tokens ?? rawUsage.inputTokens ?? null,
          cachedInputTokens:
            rawUsage.cache_read_input_tokens ?? rawUsage.cacheReadInputTokens ?? null,
          cacheWriteTokens:
            rawUsage.cache_creation_input_tokens ?? rawUsage.cacheCreationInputTokens ?? null,
          outputTokens: rawUsage.output_tokens ?? rawUsage.outputTokens ?? null,
          inputIncludesCached: false,
        })
      : null;
    return {
      sessionId: obj.session_id || obj.sessionId || null,
      actualModel: obj.model || obj.model_id || obj.modelId || usageModel,
      response:
        typeof obj.result === "string"
          ? obj.result
          : typeof obj.content === "string"
            ? obj.content
            : JSON.stringify(obj),
      costUsd: obj.total_cost_usd ?? obj.cost_usd ?? null,
      isError: Boolean(obj.is_error || obj.permission_denials?.length),
      permissionDenials: obj.permission_denials || [],
      cacheUsage,
      raw: obj,
    };
  };

  try {
    const obj = JSON.parse(trimmed);
    return extractFromObj(obj);
  } catch {
    const lines = trimmed.split(/\r?\n/).reverse();
    for (const line of lines) {
      const l = line.trim();
      if (l.startsWith("{") && l.endsWith("}")) {
        try {
          const obj = JSON.parse(l);
          return extractFromObj(obj);
        } catch {
          // continue
        }
      }
    }
  }

  return {
    sessionId: null,
    actualModel: null,
    response: trimmed,
    cacheUsage: null,
    raw: null,
  };
}

/**
 * Launch a detached Node worker that executes a CLI turn asynchronously,
 * updates SQLite bindings/prefix contracts, and posts a reactive inbox notice.
 */
export function launchDetachedCliExecution(spec) {
  const dir = path.join(os.tmpdir(), "agent-bridge-async-cli");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const safeId = String(spec.taskId || "task").replace(/[^a-zA-Z0-9._-]/g, "_");
  const specPath = path.join(dir, `${safeId}-${crypto.randomUUID()}.json`);
  fs.writeFileSync(specPath, `${JSON.stringify({ schemaVersion: 1, ...spec }, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });

  const child = spawn(process.execPath, [THIS_FILE, specPath], {
    cwd: spec.cwd || process.cwd(),
    env: process.env,
    detached: true,
    stdio: "ignore",
  });
  child.unref();

  return {
    ok: true,
    asyncDispatched: true,
    agent: spec.agent,
    taskId: spec.taskId,
    workerPid: child.pid || null,
    binding: spec.binding || null,
    cacheReuse: spec.cacheReuse || null,
    cacheGuidance:
      "Detached CLI execution started. End your turn or perform parallel work within the 300s prompt-cache TTL window; completion will update the task and emit a reactive inbox notification.",
  };
}

async function runDetachedSpec(specPath) {
  let spec = null;
  let bridgeDb = null;
  try {
    spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
    bridgeDb = new BridgeDatabase(spec.dbPath);

    const execResult = await runTaskCommand(bridgeDb, spec.taskId, spec.supervisedWrites ? spec.attemptId : null, {
      command: spec.command,
      args: spec.cliArgs,
      cwd: spec.cwd,
      stdinText: spec.stdinText ?? undefined,
      timeoutMs: spec.timeoutMs || 300_000,
    });

    let ok = false;
    let sessionId = spec.resumeSessionId || null;
    let actualModel = null;
    let modelSource = "cli_flag";
    let responseText = "";
    let cacheUsage = null;
    let errorMessage = null;

    if (spec.agent === "codex") {
      const parsed = parseCodexOutput(execResult.stdout, spec.tmpLastMsgFile);
      sessionId = parsed.sessionId || sessionId;
      actualModel = parsed.actualModel || null;
      modelSource = parsed.modelVerifiedBy || "cli_flag";
      responseText = parsed.response || "";
      cacheUsage = parsed.cacheUsage || null;
      ok = execResult.ok;
      if (!ok) {
        errorMessage = execResult.timedOut
          ? `Execution timed out after ${spec.timeoutMs || 300_000}ms.`
          : classifyExecutionError(
              execResult.stderr || execResult.error || "",
              execResult.stdout || ""
            ).message;
      } else if (spec.requiredModel && actualModel) {
        const check = verifyModelMatch(spec.requiredModel, actualModel, modelSource, {
          customAliases: spec.customAliases || null,
        });
        if (!check.ok) {
          ok = false;
          errorMessage = check.error;
        }
      }
    } else if (spec.agent === "claude-code") {
      const parsed = parseClaudeJsonOutput(execResult.stdout);
      sessionId = parsed.sessionId || sessionId;
      actualModel = parsed.actualModel || null;
      modelSource = actualModel ? "claude_json_output" : "cli_flag";
      responseText = parsed.response || "";
      cacheUsage = parsed.cacheUsage || null;
      ok = execResult.ok && !parsed.isError;
      if (!ok) {
        errorMessage = execResult.timedOut
          ? `Execution timed out after ${spec.timeoutMs || 300_000}ms.`
          : parsed.permissionDenials?.length
            ? "The CLI denied one or more tool actions; execution is incomplete."
            : classifyExecutionError(
                execResult.stderr || execResult.error || "",
                execResult.stdout || ""
              ).message;
      } else if (spec.requiredModel && actualModel) {
        const check = verifyModelMatch(spec.requiredModel, actualModel, "claude_json_output", {
          customAliases: spec.customAliases || null,
        });
        if (!check.ok) {
          ok = false;
          errorMessage = check.error;
        }
      }
    } else {
      const meta = parseCliRuntimeMetadata(execResult.stdout, execResult.stderr, {
        captureCommandEvidence: Boolean(spec.captureCommandEvidence),
      });
      sessionId = meta.conversationId || sessionId;
      actualModel = meta.actualModel || null;
      modelSource = meta.modelVerifiedBy || "cli_flag";
      responseText = meta.responseText || execResult.stdout || "";
      cacheUsage = meta.cacheUsage || null;
      const failedMeta =
        meta.deniedActions.length > 0 ||
        (meta.terminalStatus && meta.terminalStatus !== "SUCCESS") ||
        meta.toolErrorCount > 0;
      ok = execResult.ok && !failedMeta;
      if (!ok) {
        errorMessage = execResult.timedOut
          ? `Execution timed out after ${spec.timeoutMs || 300_000}ms.`
          : meta.deniedActions.length
            ? "The CLI denied one or more tool actions."
            : meta.toolErrorCount > 0
              ? `Unsupported tool '${meta.toolErrors[0].tool}' called during CLI execution.`
              : meta.terminalStatus && meta.terminalStatus !== "SUCCESS"
                ? `The CLI reported terminal status ${meta.terminalStatus}.`
                : classifyExecutionError(
                    execResult.stderr || execResult.error || "",
                    execResult.stdout || ""
                  ).message;
      } else if (spec.requiredModel && spec.strictModel !== false) {
        const check = verifyModelMatch(
          spec.requiredModel,
          actualModel,
          meta.modelVerifiedBy || "cli_output_missing_init_metadata",
          { customAliases: spec.customAliases || null }
        );
        if (!check.ok) {
          ok = false;
          errorMessage = check.error;
        }
      }
    }

    if (ok) {
      bridgeDb.verifyAndBindTask({
        taskId: spec.taskId,
        actualModel,
        conversationId: sessionId,
        modelSource,
        strictModel: false,
      });
      if (spec.prefixContract) {
        bridgeDb.recordSessionPrefixContract({
          taskId: spec.taskId,
          agent: spec.agent,
          sessionId,
          contract: spec.prefixContract,
        });
      }
      bridgeDb.recordSession({
        agent: spec.agent,
        externalSessionId: sessionId,
        model: actualModel || spec.effectiveModel || spec.requiredModel || null,
        cwd: spec.cwd || "",
        lastPrompt: spec.prompt || "",
        lastResponse: responseText,
      });
      if (
        spec.agent === "antigravity" &&
        spec.autoWakeup === true &&
        !spec.completeTaskOnExit &&
        sessionId
      ) {
        bridgeDb.configureWakeupRoute({
          taskId: spec.taskId,
          toAgent: "antigravity",
          targetSessionId: sessionId,
          driver: "agy_cli",
          model: actualModel || null,
          effort: spec.prefixContract?.effort || null,
          cwd: spec.cwd || "",
          enabled: true,
        });
      }
      if (spec.completeTaskOnExit && !spec.supervisedWrites) {
        bridgeDb.completeTask({
          taskId: spec.taskId,
          status: "completed",
          result: responseText,
          sessionId,
          model: actualModel,
        });
      } else if (!spec.supervisedWrites) {
        const current = bridgeDb.getTaskById(spec.taskId);
        bridgeDb.updateTaskPhase({
          taskId: spec.taskId,
          phase:
            current && current.delivery_version > 0
              ? "awaiting_validation"
              : "cli_turn_ended",
          result: responseText,
        });
      }
    } else {
      bridgeDb.updateTaskPhase({
        taskId: spec.taskId,
        phase: "awaiting_revision",
        error: errorMessage || "Async CLI execution failed.",
      });
    }

    if (spec.callerAgent) {
      const selfNotify = spec.callerAgent === spec.agent;
      try {
        bridgeDb.sendMessage({
          fromAgent: spec.agent,
          toAgent: spec.callerAgent,
          allowSelfSend: selfNotify,
          taskId: spec.taskId,
          subject: `Async ${spec.agent} turn ${ok ? "completed" : "failed"}`,
          content: ok
            ? responseText.slice(0, 4000) || `Async ${spec.agent} execution finished.`
            : `Async ${spec.agent} execution failed: ${errorMessage || "unknown error"}`,
          metadata: {
            outcome: ok ? "delivered" : "retryable_failure",
            asyncCliWorker: true,
            ...(selfNotify ? { suppressWakeup: true } : {}),
            sessionId,
            actualModel,
            ...(cacheUsage ? { cacheUsage } : {}),
          },
        });
      } catch {
        // ignore messaging/self-routing restrictions
      }
    }
  } finally {
    try {
      if (spec?.taskId) {
        bridgeDb?.clearTaskInFlightSession?.({
          taskId: spec.taskId,
          attemptId: spec.attemptId || null,
        });
      }
      bridgeDb?.stopCrossProcessWatcher?.();
      bridgeDb?.db?.close?.();
    } catch {
      // ignore
    }
    try {
      if (spec?.tmpLastMsgFile && fs.existsSync(spec.tmpLastMsgFile)) {
        fs.unlinkSync(spec.tmpLastMsgFile);
      }
    } catch {
      // ignore
    }
    try {
      if (specPath && fs.existsSync(specPath)) {
        fs.unlinkSync(specPath);
      }
    } catch {
      // ignore
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === THIS_FILE && process.argv[2]) {
  await runDetachedSpec(process.argv[2]);
}
