import fs from "node:fs";
import path from "node:path";
import {
  BridgeUserError,
  REASONS,
  deriveRootRecommendedCommands,
  normalizeModelId,
  sha256Hex,
  verifyModelMatch,
} from "../domain/model.mjs";
import { assertWorkRunTaskReady } from "../domain/work-run.mjs";
import { normalizeReviewPacket } from "./review-packet.mjs";

export { normalizeModelId, verifyModelMatch };

export function captureWorkRunExecution(engine, task, runtime, stepId) {
  if (task?.metadata?.writeExecution && !["codex-dispatch", "claude-code-dispatch", "antigravity-dispatch"].includes(runtime)) {
    throw new Error("A supervised writer must execute through bridge_dispatch");
  }
  if (!task?.metadata?.workRunBinding && !task?.metadata?.workRun) return null;
  const { run, step, member } = assertWorkRunTaskReady(engine, task, { stepId: stepId ?? undefined });
  const independent = step.kind === "independent";
  if (independent && runtime !== "pi-task-explicit") {
    throw new BridgeUserError(
      REASONS.BLIND_ISOLATION_VIOLATION,
      `${runtime} cannot enforce independent input isolation. Use a fresh packet-only PI execution for an authorized PI model, or explicitly plan a public review.`
    );
  }
  if (independent && !member.conversationId) {
    throw new BridgeUserError(REASONS.CONVERSATION_MISMATCH, "Independent execution requires a recorded member identity.");
  }
  return {
    workRun: { runId: run.runId, stepId: step.stepId, stepVersion: step.version },
    rootTaskId: run.taskId,
    independentPacket: independent ? normalizeReviewPacket(step.inputPacket) : null,
    memberSessionId: member.conversationId,
  };
}

export function nativeWorkRunCompletion(execution, actorAgent, sessionId, evidenceRefs = []) {
  if (!execution) return {};
  if (!sessionId || (execution.memberSessionId && execution.memberSessionId !== sessionId)) {
    throw new BridgeUserError(REASONS.CONVERSATION_MISMATCH, "Native completion requires the recorded member session in runtime output.");
  }
  return {
    actorAgent,
    actorSessionId: sessionId,
    workRun: { ...execution.workRun, evidenceRefs },
  };
}

/**
 * Parse NDJSON / JSONL output from CLI runs (`agy`, `codex`, `claude`) to extract:
 * - Runtime `init` metadata (`actualModel`, `conversationId` / `sessionId`)
 * - Tool call attempts and deterministic tool errors (e.g., `unsupported_tool: write_file`)
 * - Assistant response text
 *
 * @param {string} stdout
 * @param {string} [stderr]
 */
export function computeCacheUsage({
  inputTokens = null,
  cachedInputTokens = null,
  cacheWriteTokens = null,
  outputTokens = null,
  inputIncludesCached = false,
} = {}) {
  if (
    inputTokens == null &&
    cachedInputTokens == null &&
    cacheWriteTokens == null &&
    outputTokens == null
  ) {
    return null;
  }
  const num = (v) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0;
  const rawIn = num(inputTokens);
  const cached = num(cachedInputTokens);
  const write = num(cacheWriteTokens);
  const out = num(outputTokens);
  const uncachedInputTokens = inputIncludesCached
    ? Math.max(0, rawIn - cached)
    : rawIn + write;
  const totalPromptTokens = uncachedInputTokens + cached;
  const cacheHitRate =
    totalPromptTokens > 0
      ? Number((cached / totalPromptTokens).toFixed(4))
      : null;
  return {
    inputTokens: rawIn,
    uncachedInputTokens,
    cachedInputTokens: cached,
    cacheWriteTokens: write,
    outputTokens: out,
    totalPromptTokens,
    cacheHitRate,
  };
}

export function parseCliRuntimeMetadata(stdout = "", stderr = "", { captureCommandEvidence = false } = {}) {
  let actualModel = null;
  let modelVerifiedBy = null;
  let conversationId = null;
  let initEvent = null;
  let terminalStatus = null;
  let cacheUsage = null;
  const deniedActions = [];
  const toolErrors = [];
  const assistantChunks = [];
  const events = [];

  for (const rawLine of (stdout || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("{") && line.endsWith("}")) {
      try {
        const ev = JSON.parse(line);
        events.push(ev);

        // Extract init / metadata event
        if (
          ev.type === "init" ||
          ev.event === "init" ||
          ev.type === "session.init" ||
          ev.type === "thread.started" ||
          ev.subtype === "init"
        ) {
          initEvent = ev;
          if (ev.model || ev.model_id || ev.modelId || ev.init?.model) {
            actualModel = ev.model || ev.model_id || ev.modelId || ev.init.model;
            modelVerifiedBy = "runtime_init_metadata";
          }
          if (ev.conversation_id || ev.conversationId || ev.session_id || ev.thread_id) {
            conversationId =
              ev.conversation_id ||
              ev.conversationId ||
              ev.session_id ||
              ev.thread_id;
          }
        }

        // Current Antigravity CLI wraps terminal status and response in result.
        if (ev.event === "result" && ev.result && typeof ev.result === "object") {
          terminalStatus = ev.result.status || null;
          if (Array.isArray(ev.result.denied_actions)) deniedActions.push(...ev.result.denied_actions);
          if (typeof ev.result.response === "string") assistantChunks.push(ev.result.response);
          if (ev.result.usage && typeof ev.result.usage === "object") {
            const u = ev.result.usage;
            cacheUsage = computeCacheUsage({
              inputTokens: u.input_tokens ?? u.prompt_tokens ?? null,
              cachedInputTokens:
                u.cache_read_tokens ??
                u.cache_read_input_tokens ??
                u.cached_input_tokens ??
                null,
              cacheWriteTokens:
                u.cache_creation_input_tokens ?? u.cache_write_tokens ?? null,
              outputTokens: u.output_tokens ?? u.completion_tokens ?? null,
              inputIncludesCached:
                Object.hasOwn(u, "cached_input_tokens") &&
                !Object.hasOwn(u, "cache_read_tokens"),
            });
          }
        } else if (ev.usage && typeof ev.usage === "object") {
          const u = ev.usage;
          const parsedUsage = computeCacheUsage({
            inputTokens: u.input_tokens ?? u.prompt_tokens ?? null,
            cachedInputTokens:
              u.cache_read_tokens ??
              u.cache_read_input_tokens ??
              u.cached_input_tokens ??
              null,
            cacheWriteTokens:
              u.cache_creation_input_tokens ?? u.cache_write_tokens ?? null,
            outputTokens: u.output_tokens ?? u.completion_tokens ?? null,
            inputIncludesCached:
              Object.hasOwn(u, "cached_input_tokens") &&
              !Object.hasOwn(u, "cache_read_tokens"),
          });
          if (parsedUsage) cacheUsage = parsedUsage;
        }

        // Also check top-level metadata fields on other structured events
        if (!actualModel && (ev.model || ev.model_id || ev.modelId)) {
          actualModel = ev.model || ev.model_id || ev.modelId;
          modelVerifiedBy = "runtime_event_metadata";
        }
        if (
          !conversationId &&
          (ev.conversation_id || ev.conversationId || ev.session_id || ev.thread_id)
        ) {
          conversationId =
            ev.conversation_id ||
            ev.conversationId ||
            ev.session_id ||
            ev.thread_id;
        }

        // Check for tool errors inside structured events
        const serializedEv = JSON.stringify(ev);
        const unsupportedMatch = serializedEv.match(
          /unsupported_tool[:\s"']+([a-zA-Z0-9_-]+)/i
        );
        if (unsupportedMatch) {
          toolErrors.push({
            code: "UNSUPPORTED_TOOL_DETERMINISTIC",
            tool: unsupportedMatch[1],
            raw: ev,
          });
        }

        // Collect assistant text
        if (typeof ev.result === "string") {
          assistantChunks.push(ev.result);
        } else if (typeof ev.response === "string") {
          assistantChunks.push(ev.response);
        } else if (
          (ev.type === "message" || ev.type === "agent_message" || ev.role === "assistant") &&
          typeof ev.content === "string"
        ) {
          assistantChunks.push(ev.content);
        } else if (
          ev.type === "item.completed" &&
          ev.item &&
          typeof ev.item.text === "string"
        ) {
          assistantChunks.push(ev.item.text);
        }
        continue;
      } catch {
        // Not valid JSON
      }
    }
  }

  // Also scan raw stdout + stderr for unsupported_tool
  const combined = `${stdout}\n${stderr}`;
  const rawUnsupported = [
    ...combined.matchAll(/unsupported_tool[:\s"']+([a-zA-Z0-9_-]+)/gi),
  ];
  for (const m of rawUnsupported) {
    toolErrors.push({
      code: "UNSUPPORTED_TOOL_DETERMINISTIC",
      tool: m[1],
    });
  }

  const responseText =
    assistantChunks.length > 0
      ? assistantChunks.join("\n")
      : events.length === 0
        ? stdout.trim()
        : "";

  const result = {
    actualModel,
    modelVerifiedBy,
    conversationId,
    initEvent,
    terminalStatus,
    deniedActions,
    toolErrorCount: toolErrors.length,
    toolErrors,
    eventCount: events.length,
    responseText,
    cacheUsage,
  };
  if (captureCommandEvidence) {
    result.commandEvidence = [];
    for (const ev of events) {
      const step = ev.step_update;
      if (ev.event !== "step_update" || !conversationId || step?.conversation_id !== conversationId ||
          step.state !== "DONE" || step.tool_name !== "run_command") continue;
      const info = step.tool_info;
      const command = info?.parameters?.CommandLine;
      const output = info?.output;
      if (typeof command !== "string" || typeof output !== "string" ||
          !Number.isInteger(step.step_index)) continue;
      // Only the CLI's tool header carries the exit status. Output may itself mention other commands.
      const header = /^(?:Created At: [^\r\n]+\r?\n)?(?:Completed At: [^\r\n]+\r?\n)?Command exited with code (-?\d+)\.(?:\r?\n|$)/.exec(output);
      result.commandEvidence.push({
        conversationId,
        stepIndex: step.step_index,
        commandSha256: sha256Hex(command),
        outputSha256: sha256Hex(output),
        exitCode: header ? Number(header[1]) : null,
      });
    }
  }
  return result;
}

/**
 * Known tool compatibility rules across agent runtimes.
 * Prevents the agent from discovering `unsupported_tool: write_file` mid-run and repeating 16 times.
 */
export const RUNTIME_TOOL_CAPABILITIES = {
  "agy-cli": {
    supportedTools: [
      "read_file",
      "run_command",
      "bridge_send_message",
      "bridge_read_messages",
      "bridge_reply_message",
      "bridge_claim_task",
      "bridge_complete_task",
      "bridge_submit_patch",
      "bridge_list_patches",
      "bridge_get_patch",
      "bridge_record_validation",
      "bridge_update_task_phase",
      "bridge_get_task_overview",
      "bridge_poll_updates",
      "bridge_preflight_task",
      "bridge_set_context",
      "bridge_get_context",
      "bridge_status",
      "bridge_subscribe_thread",
      "bridge_handback",
      "bridge_read_card",
      "bridge_watchdog_status",
    ],
    unsupportedTools: {
      write_file: {
        reason:
          "agy CLI safety/compatibility checker rejects native `write_file` with `unsupported_tool: write_file` (and interrupted calls can create 0-byte files).",
        retryable: false,
        fallbackTool: "bridge_submit_patch",
        fallbackInstruction:
          "STOP: Do NOT call or retry native `write_file`. Author your changes as a unified diff (`artifactKind: 'unified_diff'`) or baseline copy manifest (`artifactKind: 'baseline_copy'`) and submit via `bridge_submit_patch`.",
      },
      edit_file: {
        reason:
          "agy CLI checker rejects native `edit_file` in headless/restricted sessions.",
        retryable: false,
        fallbackTool: "bridge_submit_patch",
        fallbackInstruction:
          "STOP: Do NOT call or retry native `edit_file`. Deliver unified diffs via `bridge_submit_patch`.",
      },
    },
  },
  "antigravity-ide": {
    supportedTools: ["*"],
    unsupportedTools: {},
  },
  "codex-cli": {
    supportedTools: ["*"],
    unsupportedTools: {},
  },
  "claude-cli": {
    supportedTools: ["*"],
    unsupportedTools: {},
  },
};

/**
 * Perform a single upfront preflight check covering:
 * 1. Required tools vs runtime tool compatibility (catching unsupported_tool upfront)
 * 2. Read roots and write roots existence & access permissions
 * 3. Permission delta against already-granted permissions so the user/coordinator can authorize once upfront
 *
 * @param {object} options
 * @param {string} [options.runtime] - 'agy-cli' | 'antigravity-ide' | 'codex-cli' | 'claude-cli'
 * @param {string} [options.cwd]
 * @param {object} [options.permissions]
 */
export function checkExecutionReadiness(task, runtime, cwd) {
  const deliveryMode = task?.metadata?.deliveryMode || "direct";
  const preflight = runTaskPreflight({ runtime, cwd, deliveryMode, permissions: task?.permissions || {} });
  return { ok: preflight.ok, taskId: task?.id || null, deliveryMode, preflight,
    ...(preflight.ok ? {} : { errorCode: "PREFLIGHT_FAILED", error: "Execution readiness checks failed" }) };
}

export function runTaskPreflight({
  runtime = "agy-cli",
  cwd = process.cwd(),
  permissions = {},
  deliveryMode = "direct",
} = {}) {
  const cap =
    RUNTIME_TOOL_CAPABILITIES[runtime] || RUNTIME_TOOL_CAPABILITIES["agy-cli"];

  const readRoots = Array.isArray(permissions.readRoots)
    ? permissions.readRoots
    : [];
  const writeRoots = Array.isArray(permissions.writeRoots)
    ? permissions.writeRoots
    : [];
  const requestedTools = Array.isArray(permissions.requestedTools)
    ? permissions.requestedTools
    : Array.isArray(permissions.allowedTools)
      ? permissions.allowedTools
      : [];
  const alreadyGrantedTools = new Set(
    Array.isArray(permissions.alreadyGrantedTools)
      ? permissions.alreadyGrantedTools
      : []
  );
  const alreadyGrantedCommands = new Set(
    Array.isArray(permissions.alreadyGrantedCommands)
      ? permissions.alreadyGrantedCommands
      : []
  );

  // Concrete shell commands derived from readRoots and writeRoots
  const recommendedCommands = deriveRootRecommendedCommands(readRoots, writeRoots);
  const explicitCommands = Array.isArray(permissions.allowedCommands)
    ? permissions.allowedCommands
    : [];
  const allRequiredCommands = [
    ...new Set([...explicitCommands, ...recommendedCommands]),
  ];

  const forbiddenOperations = Array.isArray(permissions.forbiddenOperations)
    ? permissions.forbiddenOperations
    : [];
  const forbiddenSet = new Set(forbiddenOperations.map((op) => String(op).toLowerCase()));

  const incompatibleCommands = [];
  for (const cmd of explicitCommands) {
    const rawCmd = String(cmd ?? "").trim();
    if (!rawCmd) continue;
    if (forbiddenSet.has("ssh") && /\b(?:ssh|scp|sftp)\b/i.test(rawCmd)) {
      incompatibleCommands.push({
        command: rawCmd,
        reason: "Command blocked by forbiddenOperations ('ssh').",
      });
    }
    if (
      forbiddenSet.has("local_tests") &&
      /\b(?:pytest|npm\s+test|unittest|node\s+--test)\b/i.test(rawCmd)
    ) {
      incompatibleCommands.push({
        command: rawCmd,
        reason: "Local test execution blocked by forbiddenOperations ('local_tests').",
      });
    }
    if (
      (forbiddenSet.has("git_push") || forbiddenSet.has("git_commit")) &&
      /\bgit\s+(?:push|commit)\b/i.test(rawCmd)
    ) {
      incompatibleCommands.push({
        command: rawCmd,
        reason: "Git commit/push commands are reserved for explicit user authorization.",
      });
    }
  }

  // Mandatory MCP lifecycle tools that must be pre-authorized as a bundle
  const requiredMcpTools = [
    "bridge_claim_task",
    "bridge_read_messages",
    "bridge_reply_message",
    "bridge_send_message",
    "bridge_submit_patch",
    "bridge_list_patches",
    "bridge_get_patch",
    "bridge_update_task_phase",
    "bridge_complete_task",
    "bridge_get_task_overview",
    "bridge_poll_updates",
  ];

  const incompatibleTools = [];
  const effectiveAllowedTools = new Set([...requiredMcpTools]);

  for (const tool of requestedTools) {
    if (cap.unsupportedTools && cap.unsupportedTools[tool]) {
      incompatibleTools.push({
        tool,
        ...cap.unsupportedTools[tool],
      });
    } else if (!cap.supportedTools.includes("*") && !cap.supportedTools.includes(tool)) {
      incompatibleTools.push({ tool, reason: "Tool is not supported by the selected runtime", retryable: false });
    } else {
      effectiveAllowedTools.add(tool);
    }
  }

  // Direct write mode requires compatible file tools.
  if (deliveryMode === "direct" && runtime === "agy-cli" && writeRoots.length > 0) {
    for (const blockedName of ["write_file", "edit_file"]) {
      if (!incompatibleTools.some((t) => t.tool === blockedName)) {
        incompatibleTools.push({
          tool: blockedName,
          ...cap.unsupportedTools[blockedName],
        });
      }
    }
  }

  // Compute permission delta (what is needed vs what was already granted)
  const effectiveToolList = Array.from(effectiveAllowedTools);
  const missingToolGrants = effectiveToolList.filter(
    (t) => !alreadyGrantedTools.has(t) && !alreadyGrantedTools.has("*")
  );
  const missingCommandGrants = allRequiredCommands.filter(
    (c) => !alreadyGrantedCommands.has(c) && !alreadyGrantedCommands.has("*")
  );

  // Check readRoots and writeRoots on disk
  const directoryChecks = [];
  const missingReadRoots = [];
  for (const r of readRoots) {
    const abs = path.resolve(cwd, r);
    const exists = fs.existsSync(abs);
    let readable = false;
    if (exists) {
      try {
        fs.accessSync(abs, fs.constants.R_OK);
        readable = true;
      } catch {
        readable = false;
      }
    }
    directoryChecks.push({
      root: r,
      absPath: abs,
      mode: "read",
      exists,
      readable,
    });
    if (!exists || !readable) {
      missingReadRoots.push(r);
    }
  }

  for (const w of writeRoots) {
    const abs = path.resolve(cwd, w);
    const exists = fs.existsSync(abs);
    const parentAbs = path.dirname(abs);
    const parentExists = fs.existsSync(parentAbs);
    let writable = false;
    try {
      fs.accessSync(exists ? abs : parentAbs, fs.constants.W_OK);
      writable = true;
    } catch {
      writable = false;
    }
    const zeroByteFiles = exists ? findZeroByteFiles(abs) : [];
    directoryChecks.push({
      root: w,
      absPath: abs,
      mode: "write",
      exists,
      parentExists,
      writable,
      zeroByteFiles,
    });
  }

  const recommendedDeliveryMode =
    incompatibleTools.length > 0 ? "mcp_structured_patch" : "direct_or_patch";

  return {
    ok: Boolean(RUNTIME_TOOL_CAPABILITIES[runtime]) &&
      ["direct", "read_only", "mcp_structured_patch"].includes(deliveryMode) &&
      missingReadRoots.length === 0 &&
      incompatibleTools.length === 0 &&
      incompatibleCommands.length === 0 &&
      (deliveryMode !== "direct" || directoryChecks.every((c) => c.mode !== "write" || c.writable)) &&
      (deliveryMode !== "read_only" || writeRoots.length === 0) &&
      (deliveryMode !== "mcp_structured_patch" || writeRoots.length > 0) &&
      (!requestedTools.some((t) => ["write_file", "edit_file", "bridge_submit_patch"].includes(t)) || writeRoots.length > 0),
    deliveryMode,
    authorityGranted: false,
    permissionNote: "Preflight reports readiness and requested scope only; it does not authorize execution or change host permissions.",
    runtime,
    cwd,
    recommendedDeliveryMode,
    doNotRetryTools: incompatibleTools.map((t) => t.tool),
    incompatibleTools,
    incompatibleCommands,
    consolidatedPermissionChecklist: {
      mcpTools: effectiveToolList,
      requestedTools,
      readRoots,
      writeRoots,
      allowedCommands: allRequiredCommands,
      forbiddenOperations,
    },
    permissionDelta: {
      missingToolGrants,
      missingCommandGrants,
      readRootsToAuthorize: readRoots,
      writeRootsToAuthorize: writeRoots,
      autoRevokeOnTaskEnd: true,
    },
    directoryChecks,
    missingReadRoots,
    deliveryGuidance:
      incompatibleTools.length > 0
        ? "Native file write tools (`write_file`, `edit_file`) are incompatible with this CLI runtime (`unsupported_tool`). Do NOT call or retry them. Submit all changes via `bridge_submit_patch` (`artifactKind: 'unified_diff'` or `'baseline_copy'`)."
        : "Inspect ok and directoryChecks for readiness; preflight does not grant human authority.",
  };
}

/**
 * Find 0-byte files inside a directory tree (e.g. from interrupted `write_file` attempts).
 */
export function findZeroByteFiles(rootDir, maxDepth = 5) {
  const results = [];
  function walk(current, depth) {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (
        entry.name === ".git" ||
        entry.name === "__pycache__" ||
        entry.name === "node_modules"
      ) {
        continue;
      }
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        try {
          const st = fs.statSync(fullPath);
          if (st.size === 0) {
            results.push(fullPath);
          }
        } catch {
          // ignore
        }
      }
    }
  }
  walk(rootDir, 0);
  return results;
}

/**
 * Build ephemeral session settings for non-interactive `agy -p` execution.
 * Avoids interactive `request-review` confirmation hangs/soft-denials while honoring
 * task read/write boundaries and forbidden operations.
 */
export function buildAgySessionSettings({
  cwd = process.cwd(),
  deliveryMode = "direct",
  readRoots = [],
  writeRoots = [],
  forbiddenOperations = [],
  mcpPolicy = null,
} = {}) {
  const absCwd = path.resolve(cwd);
  const allow = [`read_file(${absCwd})`];
  for (const root of [...(readRoots || []), ...(writeRoots || [])]) {
    if (typeof root === "string" && root.trim()) {
      allow.push(`read_file(${path.resolve(absCwd, root)})`);
    }
  }

  const forbiddenSet = new Set(
    (Array.isArray(forbiddenOperations) ? forbiddenOperations : []).map((op) =>
      String(op).toLowerCase()
    )
  );

  const deny = [];
  if (mcpPolicy?.stripAllMcp) {
    deny.push("mcp(*)");
  } else if (mcpPolicy?.stripBridgeMcp) {
    deny.push(
      "mcp(agent_bridge/*)",
      "mcp(codex_bridge/*)",
      "mcp(claude_code_bridge/*)",
      "mcp(antigravity_bridge/*)",
      "mcp(cro_agent_bridge/*)",
      "mcp(cro_codex/*)",
      "mcp(cro_claude_code/*)",
      "mcp(cro_antigravity/*)"
    );
  } else if (mcpPolicy?.allowBridgeOnly) {
    allow.push("mcp(agent_bridge/*)", "mcp(cro_agent_bridge/*)");
  } else {
    allow.push(
      "mcp(agent_bridge/*)",
      "mcp(cro_agent_bridge/*)",
      "mcp(cro_codex/*)",
      "mcp(cro_antigravity/*)",
      "mcp(codex_bridge/*)",
      "mcp(antigravity_bridge/*)",
      "mcp(research_memory/*)"
    );
    if (!forbiddenSet.has("claude-code")) {
      allow.push("mcp(cro_claude_code/*)", "mcp(claude_code_bridge/*)");
    }
  }

  if (deliveryMode !== "direct") {
    deny.push("write_file(*)", "edit_file(*)");
  }
  if (forbiddenSet.has("ssh")) {
    deny.push("command(ssh)", "command(scp)", "command(sftp)");
  }
  if (forbiddenSet.has("local_tests")) {
    deny.push("command(pytest)", "command(unittest)");
  }
  if (forbiddenSet.has("git_push") || forbiddenSet.has("git_commit")) {
    deny.push("command(git commit)", "command(git push)");
  }

  const permissions = {
    allow: [...new Set(allow)].sort(),
  };
  if (deny.length > 0) {
    permissions.deny = [...new Set(deny)].sort();
  }

  return {
    toolPermission: "proceed-in-sandbox",
    permissions,
  };
}

/**
 * Evaluate GPU schedulability by free VRAM (not host 100%-idle exclusivity),
 * excluding faulty GPUs and requiring `freeVramMb >= requiredVramMb + safetyMarginMb`.
 *
 * @param {object} options
 * @param {Array<{ index: number, freeMb: number, faulty?: boolean }>} [options.gpus]
 * @param {number} [options.requiredVramMb]
 * @param {number} [options.safetyMarginMb]
 * @param {number[]} [options.excludedIndices]
 */
export function evaluateGpuPlacement({
  gpus = [],
  requiredVramMb = 0,
  safetyMarginMb = 2048,
  excludedIndices = [],
} = {}) {
  const excluded = new Set(excludedIndices || []);
  const needed = Math.max(0, Number(requiredVramMb) || 0) + Math.max(0, Number(safetyMarginMb) || 0);
  const eligible = [];
  const rejected = [];

  for (const gpu of gpus || []) {
    const idx = gpu?.index;
    const freeMb = Number(gpu?.freeMb ?? 0);
    if (gpu?.faulty || excluded.has(idx)) {
      rejected.push({ index: idx, reason: "faulty_or_excluded" });
      continue;
    }
    if (freeMb < needed) {
      rejected.push({ index: idx, reason: "insufficient_free_vram", freeMb, needed });
      continue;
    }
    eligible.push({ index: idx, freeMb });
  }
  eligible.sort((a, b) => b.freeMb - a.freeMb);
  return {
    schedulable: eligible.length > 0,
    selectedGpu: eligible[0] ?? null,
    eligible,
    rejected,
    neededVramMb: needed,
  };
}

/**
 * Build `agy` CLI argument array for headless `--output-format stream-json` execution.
 */
export function buildAgyCliArgs({
  prompt = null,
  model = null,
  conversationId = null,
  effort = null,
  sandbox = true,
  cwd = process.cwd(),
  deliveryMode = "direct",
  readRoots = [],
  writeRoots = [],
  forbiddenOperations = [],
  mcpPolicy = null,
  streamInput = false,
} = {}) {
  const absCwd = path.resolve(cwd);
  const cliArgs = ["--output-format", "stream-json"];
  if (streamInput) {
    cliArgs.push("--input-format", "stream-json");
  }
  if (sandbox !== false) {
    cliArgs.push("--sandbox");
  }

  const extraDirs = new Set();
  const dirCandidates = [
    ...(Array.isArray(readRoots) ? readRoots : []),
    ...(deliveryMode === "direct" && Array.isArray(writeRoots) ? writeRoots : []),
  ];
  for (const root of dirCandidates) {
    if (typeof root !== "string" || !root.trim()) continue;
    const absRoot = path.resolve(absCwd, root);
    if (absRoot === absCwd || extraDirs.has(absRoot)) continue;
    try {
      if (fs.existsSync(absRoot) && fs.statSync(absRoot).isDirectory()) {
        extraDirs.add(absRoot);
      }
    } catch {
      // ignore unreachable candidate dir; preflight checks readRoots separately
    }
  }
  for (const absRoot of [...extraDirs].sort()) {
    cliArgs.push("--add-dir", absRoot);
  }

  const settings = buildAgySessionSettings({
    cwd: absCwd,
    deliveryMode,
    readRoots,
    writeRoots,
    forbiddenOperations,
    mcpPolicy,
  });
  cliArgs.push("--settings", JSON.stringify(settings));

  if (model) {
    cliArgs.push("--model", model);
  }
  if (conversationId) {
    cliArgs.push("--conversation", conversationId);
  }
  if (effort) {
    cliArgs.push("--effort", effort);
  }
  if (prompt !== null && prompt !== undefined) {
    cliArgs.push("-p", prompt);
  }
  return cliArgs;
}

/**
 * Canonical Codex CLI argument builder shared across `codex_exec`, `codex_resume`,
 * and `cli_resume` wakeup so resumed turns replay sandbox, effort, and config overrides
 * without invalid `-s`/`-C`/`--approve-for-me` flags on `exec resume`.
 */
export function buildCodexExecCliArgs({
  isResume = false,
  sessionId = null,
  useLast = false,
  tmpLastMsgFile = null,
  cwd = null,
  model = null,
  sandbox = null,
  approveForMe = false,
  ephemeral = false,
  skipGitRepoCheck = true,
  images = [],
  effort = null,
  configOverrides = [],
  remoteUrl = null,
} = {}) {
  const cliArgs = isResume ? ["exec", "resume", "--json"] : ["exec", "--json"];
  if (tmpLastMsgFile) {
    cliArgs.push("-o", tmpLastMsgFile);
  }
  if (!isResume && cwd) {
    cliArgs.push("-C", cwd);
  }
  if (model) {
    cliArgs.push("-m", model);
  }
  if (sandbox) {
    if (isResume) {
      cliArgs.push("-c", `sandbox_mode=${JSON.stringify(sandbox)}`);
    } else {
      cliArgs.push("-s", sandbox);
    }
  }
  if (!isResume && approveForMe) {
    cliArgs.push("--approve-for-me");
  }
  if (ephemeral) {
    cliArgs.push("--ephemeral");
  }
  if (skipGitRepoCheck !== false) {
    cliArgs.push("--skip-git-repo-check");
  }
  if (remoteUrl) {
    cliArgs.push("--remote", remoteUrl);
  }
  if (Array.isArray(images)) {
    for (const img of images) {
      cliArgs.push("-i", img);
    }
  }
  if (effort) {
    cliArgs.push("-c", `model_reasoning_effort=${JSON.stringify(effort)}`);
  }
  if (Array.isArray(configOverrides)) {
    for (const cfg of configOverrides) {
      if (isResume && sandbox && /^\s*sandbox_mode\s*=/.test(cfg)) continue;
      if (effort && /^\s*model_reasoning_effort\s*=/.test(cfg)) continue;
      cliArgs.push("-c", cfg);
    }
  }
  if (isResume) {
    if (sessionId) {
      cliArgs.push(sessionId);
    } else if (useLast) {
      cliArgs.push("--last");
    }
  }
  cliArgs.push("-");
  return cliArgs;
}

/**
 * Canonical Claude Code CLI argument builder shared across `claude_exec`, `claude_resume`,
 * `claude_review`, and `claude_cli` wakeup to preserve exact prefix flags.
 */
export function buildClaudeCliArgs(
  args = {},
  { resumeSessionId = null, continueLatest = false } = {}
) {
  const cliArgs = ["-p", "--output-format", "json"];

  if (resumeSessionId) {
    cliArgs.push("--resume", resumeSessionId);
  } else if (continueLatest) {
    cliArgs.push("--continue");
  }

  if (args.model) {
    cliArgs.push("--model", args.model);
  }
  if (args.effort) {
    cliArgs.push("--effort", args.effort);
  }
  if (args.systemPrompt) {
    cliArgs.push("--system-prompt", args.systemPrompt);
  }
  if (args.appendSystemPrompt) {
    cliArgs.push("--append-system-prompt", args.appendSystemPrompt);
  }
  if (args.permissionMode) {
    cliArgs.push("--permission-mode", args.permissionMode);
  }
  if (args.maxTurns) {
    cliArgs.push("--max-turns", String(args.maxTurns));
  }
  if (Array.isArray(args.allowedTools) && args.allowedTools.length > 0) {
    cliArgs.push("--allowedTools", ...args.allowedTools);
  }
  if (Array.isArray(args.disallowedTools) && args.disallowedTools.length > 0) {
    cliArgs.push("--disallowedTools", ...args.disallowedTools);
  }
  if (Array.isArray(args.addDirs)) {
    for (const dir of args.addDirs) {
      cliArgs.push("--add-dir", dir);
    }
  }
  if (Array.isArray(args.extraFlags) && args.extraFlags.length > 0) {
    cliArgs.push(...args.extraFlags);
  }

  return cliArgs;
}

/**
 * Classify runtime/CLI errors into distinct, non-overlapping categories [P0 & P2]:
 * - UNSUPPORTED_TOOL_DETERMINISTIC (e.g. `unsupported_tool: write_file`)
 * - LOCAL_SANDBOX_BIND_RESTRICTED (e.g. local callback port bind/listen EPERM/EACCES in sandbox)
 * - REMOTE_OR_SSH_ERROR (e.g. SSH / remote host connection or auth failure)
 * - MCP_OR_FS_PERMISSION_DENIED (e.g. unapproved command, path, or MCP tool)
 * - CLI_ARGUMENT_OR_MODEL_ERROR (e.g. invalid model flag or CLI option)
 */
export function classifyExecutionError(stderrOrError = "", stdout = "") {
  const combined = `${stderrOrError}\n${stdout}`;

  const unsupportedMatch = combined.match(
    /unsupported_tool[:\s"']+([a-zA-Z0-9_-]+)/i
  );
  if (unsupportedMatch) {
    const toolName = unsupportedMatch[1];
    return {
      category: "UNSUPPORTED_TOOL_DETERMINISTIC",
      deterministic: true,
      retryable: false,
      failedTool: toolName,
      fallbackTool: "bridge_submit_patch",
      message: `Tool '${toolName}' is rejected by the CLI safety/compatibility checker ('unsupported_tool'). Do NOT retry '${toolName}'; deliver changes via 'bridge_submit_patch'.`,
    };
  }

  if (
    /(?:bind|listen|loopback|127\.0\.0\.1|localhost|callback server).*(?:operation not permitted|EPERM|EACCES|permission denied|address already in use)/is.test(
      combined
    ) ||
    /(?:EPERM|EACCES).*(?:bind|listen|127\.0\.0\.1)/is.test(combined)
  ) {
    return {
      category: "LOCAL_SANDBOX_BIND_RESTRICTED",
      deterministic: true,
      retryable: false,
      fallbackAction: "run_outside_sandbox_or_reuse_authorized_channel",
      message:
        "CLI failed to bind a local loopback callback port due to local sandbox restrictions (not an authentication or model failure). Run the CLI invocation outside the local port-restricted sandbox or dispatch via the shared MCP bridge.",
    };
  }

  if (/(?:ssh|scp|sftp):|Permission denied \(publickey|Connection refused.*port 22/i.test(combined)) {
    return {
      category: "REMOTE_OR_SSH_ERROR",
      deterministic: false,
      retryable: false,
      message: `Remote SSH/network execution error (distinct from local CLI/MCP permissions): ${stderrOrError.slice(0, 240)}`,
    };
  }

  if (/permission check failed|permission denied|not authorized|approval required/i.test(stderrOrError)) {
    return {
      category: "MCP_OR_FS_PERMISSION_DENIED",
      deterministic: true,
      retryable: false,
      fallbackTool: "bridge_status",
      message: `Tool or filesystem permission denied. Inspect task scope via 'bridge_status(action="task")' (or pass authorized readRoots/writeRoots in 'bridge_dispatch'): ${stderrOrError.slice(0, 240)}`,
    };
  }

  if (
    /unknown option|unknown flag|flags provided but not defined|flag needs an argument|unrecognized arguments|invalid model|model not found/i.test(
      combined
    )
  ) {
    return {
      category: "CLI_ARGUMENT_OR_MODEL_ERROR",
      deterministic: true,
      retryable: false,
      message: `CLI rejected arguments or model ID: ${stderrOrError.slice(0, 240)}`,
    };
  }

  return {
    category: "EXECUTION_ERROR",
    deterministic: false,
    retryable: true,
    message: stderrOrError || "Command execution failed",
  };
}

/**
 * Extract explicit permission fields from a tool call reusing an existing task,
 * preserving creation-time workflow default forbiddenOperations when present.
 * @param {Record<string, any>} [args]
 * @param {object | null | undefined} [existingTask]
 */
export function buildTaskReusePermissions(args = {}, existingTask = null) {
  const workflowDefaults = Array.isArray(
    existingTask?.metadata?.workflowDefaultForbiddenOperations
  )
    ? existingTask.metadata.workflowDefaultForbiddenOperations
    : [];
  const entries = [];
  for (const key of [
    "readRoots",
    "writeRoots",
    "requestedTools",
    "allowedCommands",
    "forbiddenOperations",
  ]) {
    if (!Object.hasOwn(args, key)) continue;
    if (key === "forbiddenOperations" && Array.isArray(args[key])) {
      entries.push([key, [...new Set([...workflowDefaults, ...args[key]])]]);
    } else {
      entries.push([key, args[key]]);
    }
  }
  return Object.fromEntries(entries);
}
