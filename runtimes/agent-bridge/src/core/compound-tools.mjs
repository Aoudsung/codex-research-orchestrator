import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  BridgeUserError,
  REASONS,
  areModelsEquivalent,
  isGeminiModelOrProvider,
  WAKEUP_DRIVERS,
} from "../domain/model.mjs";
import {
  buildDispatchPlan,
  getExplicitPiRoute,
  normalizeWorkloadAlias,
  selectDispatchCandidate,
} from "../domain/dispatch-planner.mjs";
import {
  buildCollaborationRecoveryDigest,
  loadCollaboratorPolicy,
  saveCollaboratorPolicy,
} from "./collaborator-registry.mjs";
import { judgeTaskEffort } from "./effort-judge.mjs";
import { launchDetachedPiWorker } from "./pi-executor.mjs";
import {
  buildAgyCliArgs,
  buildClaudeCliArgs,
  buildCodexExecCliArgs,
  captureWorkRunExecution,
  checkExecutionReadiness,
  classifyExecutionError,
  nativeWorkRunCompletion,
  parseCliRuntimeMetadata,
  runTaskPreflight,
  verifyModelMatch,
} from "./preflight.mjs";
import {
  buildWorkerMcpIsolation,
  resolveWorkerIsolationMode,
  stripBridgeMcpCodexOverrides,
} from "./mcp-isolation.mjs";
import {
  launchDetachedCliExecution,
  parseClaudeJsonOutput,
  parseCodexOutput,
} from "./async-cli-worker.mjs";
import { resolveBinary, runTaskCommand } from "./process-runner.mjs";
import {
  claimCollaborationSession,
  acceptDelivery,
  taskProgress,
  registerCollaborationTools,
} from "./collaboration-tools.mjs";
import {
  postWorkBoard,
  readWorkBoard,
  waitForWorkBoard,
  workBoardStatus,
} from "../domain/work-board.mjs";
import { submitWorkRunReceipt } from "../domain/work-run.mjs";
import { WarmSessionPool } from "../runtime/warm-session-pool.mjs";

const RUNTIME_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const READ_ONLY_ANNOTATIONS = Object.freeze({
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
});

const MUTATING_ANNOTATIONS = Object.freeze({
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
});

const MAX_CACHE_SAFE_WAIT_MS = 240_000;

function isBlindTask(taskRecord, execution = null, args = {}) {
  if (execution?.independentPacket) return true;
  if (
    args?.blind === true ||
    normalizeWorkloadAlias(args?.workload, "") === "blind_review"
  ) {
    return true;
  }
  if (!taskRecord) return false;
  return (
    taskRecord.metadata?.isolationProfile === "blind" ||
    ["blind_review", "blind_analysis"].includes(taskRecord.metadata?.taskKind) ||
    Boolean(taskRecord.metadata?.workRunBinding?.independent)
  );
}

function invokeResearchMemory(python, helper, project, operation, payload) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [helper, "--project", project, "api", operation], {
      cwd: project,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let bytes = 0;
    let failure;
    const timer = setTimeout(() => {
      failure = new Error("Research memory operation timed out after 60s");
      child.kill();
    }, 60_000);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > 16 * 1024 * 1024) {
        failure = new Error("Research memory response exceeded 16 MiB");
        child.kill();
      } else stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-8000);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`Cannot launch research memory Python: ${err.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (failure) return reject(failure);
      if (code !== 0) {
        return reject(new Error(`Research memory ${operation} failed (exit ${code}): ${stderr.trim() || stdout.trim()}`));
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error(`Research memory returned invalid JSON: ${stdout.slice(0, 200)}`));
      }
    });
    child.stdin.on("error", (err) => {
      failure = new Error(`Cannot send research memory input: ${err.message}`);
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

function resolveResearchMemoryHelper(projectRoot) {
  if (!projectRoot) return null;
  try {
    const project = fs.realpathSync(projectRoot);
    if (!fs.statSync(project).isDirectory()) return null;
    const installed = path.join(project, ".agents/skills/codex-research-orchestrator/scripts/research_memory.py");
    const bundled = fileURLToPath(new URL("../../../../skills/codex-research-orchestrator/scripts/research_memory.py", import.meta.url));
    const helper = [installed, bundled].find((p) => fs.existsSync(p));
    return helper ? { project, helper } : null;
  } catch {
    return null;
  }
}

/**
 * Register the V2 compact (5+1) or patch_worker (2) compound MCP tools.
 */
export function registerCompoundBridgeTools(
  server,
  bridgeDb,
  {
    callerAgent = "antigravity",
    actorSessionId = null,
    toolProfile = "compact",
    createBridgeTask,
    clientWorkspace,
    warmPool = null,
    submitBackgroundTurn = null,
  } = {}
) {
  const actor = { actorAgent: callerAgent, actorSessionId };
  const pool = warmPool || new WarmSessionPool();
  const registeredBridgeTools = [];
  const addTool = (def, handler) => {
    registeredBridgeTools.push(def.name);
    server.registerTool(def, handler);
  };

  // =========================================================================
  // 1. bridge_inbox (shared by compact & patch_worker)
  // =========================================================================
  addTool(
    {
      name: "bridge_inbox",
      description: "Read/send/reply messages, wait (<=240s cache-safe), read spill cards, or use work board.",
      annotations: MUTATING_ANNOTATIONS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["action"],
        properties: {
          action: {
            type: "string",
            enum: ["read", "send", "reply", "wait", "board_status", "board_read", "board_post", "read_card"],
          },
          taskId: { type: "string" },
          runId: { type: "string" },
          toAgent: { type: "string", enum: ["antigravity", "codex", "claude-code", "all"] },
          fromAgent: { type: "string", enum: ["antigravity", "codex", "claude-code"] },
          subject: { type: "string" },
          content: { type: "string" },
          replyTo: { type: "string" },
          eventId: { type: "string" },
          toMemberId: { type: "string" },
          unreadOnly: { type: "boolean" },
          markAsRead: { type: "boolean" },
          afterSeq: { type: "number" },
          timeoutMs: { type: "number" },
          settleMs: { type: "number" },
          channel: { type: "string" },
          since: { type: "integer", minimum: 0 },
          toMemberIds: { type: "array", items: { type: "string" } },
          uri: { type: "string" },
          offset: { type: "integer", minimum: 0 },
          limit: { type: "integer", minimum: 1, maximum: 200 },
          metadata: { type: "object", additionalProperties: true },
        },
      },
    },
    async (args) => {
      switch (args.action) {
        case "read": {
          const msgs = bridgeDb.readMessages({
            toAgent: args.toAgent || callerAgent,
            taskId: args.taskId || null,
            runId: args.runId || null,
            unreadOnly: args.unreadOnly !== false,
            markAsRead: args.markAsRead !== false,
            afterSeq: args.afterSeq ?? null,
            limit: args.limit || 50,
            actorAgent: callerAgent,
            actorSessionId,
          });
          return { ok: true, count: msgs.length, messages: msgs };
        }
        case "send":
        case "reply": {
          if (args.action === "reply" && !args.replyTo) throw new Error("reply requires replyTo");
          if (!args.content?.trim()) throw new Error("Message content is required");
          const msg = bridgeDb.sendMessage({
            ...actor,
            runId: args.runId,
            toMemberId: args.toMemberId,
            eventId: args.eventId,
            fromAgent: args.fromAgent || callerAgent,
            toAgent: args.toAgent || null,
            taskId: args.taskId || null,
            subject: args.subject || "",
            content: args.content || "",
            replyTo: args.replyTo || null,
            metadata: args.metadata || {},
          });
          return { ok: true, message: msg };
        }
        case "wait": {
          const rawTimeoutMs = args.timeoutMs ?? 30_000;
          const effectiveTimeoutMs = Math.min(Math.max(0, Number(rawTimeoutMs) || 0), MAX_CACHE_SAFE_WAIT_MS);
          const cacheTtlCapped = Number(rawTimeoutMs) > MAX_CACHE_SAFE_WAIT_MS;
          const res = await bridgeDb.waitForDelivery({
            taskId: args.taskId || null,
            toAgent: args.toAgent || callerAgent,
            afterSeq: args.afterSeq ?? null,
            settleMs: args.settleMs ?? 2500,
            timeoutMs: effectiveTimeoutMs,
            markMessagesRead: Boolean(args.markAsRead),
          });
          return { ok: true, ...res, ...(cacheTtlCapped ? { cacheTtlCapped: true } : {}) };
        }
        case "board_status":
          return { ok: true, ...workBoardStatus(bridgeDb.engine, { ...args, ...actor }) };
        case "board_read":
          return { ok: true, ...readWorkBoard(bridgeDb.engine, { ...args, ...actor }) };
        case "board_post":
          return { ok: true, ...postWorkBoard(bridgeDb.engine, { ...args, text: args.content || args.text, ...actor }) };
        case "read_card":
          return {
            ok: true,
            ...bridgeDb.readCard({
              uri: args.uri || null,
              offset: args.offset ?? 0,
              limit: args.limit ?? 4000,
              actorAgent: callerAgent,
              actorSessionId,
            }),
          };
        default:
          throw new Error(`Unsupported bridge_inbox action '${args.action}'`);
      }
    }
  );

  // =========================================================================
  // 2. bridge_deliver (shared by compact & patch_worker)
  // =========================================================================
  addTool(
    {
      name: "bridge_deliver",
      description: "Claim tasks, submit/inspect/validate patches, submit receipts, accept, complete, or handback.",
      annotations: MUTATING_ANNOTATIONS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["action"],
        properties: {
          action: {
            type: "string",
            enum: [
              "claim",
              "submit_patch",
              "get_patch",
              "list_patches",
              "validate",
              "receipt",
              "accept",
              "complete",
              "answer_decision",
              "handback",
            ],
          },
          taskId: { type: "string" },
          collaborationTaskId: { type: "string" },
          runId: { type: "string" },
          stepId: { type: "string" },
          stepVersion: { type: "integer", minimum: 1 },
          patchId: { type: "string" },
          patchIds: { type: "array", items: { type: "string" } },
          applied: { type: "boolean" },
          runVersion: { type: "integer", minimum: 1 },
          requirementEvidence: { type: "array", items: { type: "object" } },
          disposition: { type: "string", enum: ["complete", "partial"] },
          openQuestions: { type: "array", items: { type: "string" } },
          comparisonEvidence: { type: "object" },
          counterexample: { type: "object" },
          sourceRefs: { type: "array", items: { type: "string" } },
          artifactKind: { type: "string", enum: ["unified_diff", "baseline_copy"] },
          content: { type: "string" },
          summary: { type: "string" },
          result: { type: "string" },
          status: { type: "string" },
          outcome: { type: "string" },
          receiptId: { type: "string" },
          eventId: { type: "string" },
          attemptId: { type: "string" },
          contractVersion: { type: "integer", minimum: 1 },
          ownerEpoch: { type: "integer", minimum: 1 },
          deliveryReceiptId: { type: "string" },
          decisionId: { type: "string" },
          answer: { type: "string" },
          reasonCode: { type: "string" },
          model: { type: "string" },
          sessionId: { type: "string" },
          toAgent: { type: "string" },
          evidence: { type: "array", items: { type: "string" } },
          commands: { type: "array", items: { type: "string" } },
          passed: { type: "boolean" },
        },
      },
    },
    async (args) => {
      switch (args.action) {
        case "claim": {
          if (args.collaborationTaskId) {
            return claimCollaborationSession(bridgeDb.engine, args, actor);
          }
          const task = bridgeDb.claimTask({
            taskId: args.taskId,
            agent: callerAgent,
            conversationId: args.sessionId || actorSessionId || null,
            model: args.model || null,
          });
          return { ok: true, claimed: true, task };
        }
        case "submit_patch": {
          const patch = bridgeDb.submitPatch({
            taskId: args.taskId,
            patchId: args.patchId || undefined,
            fromAgent: callerAgent,
            toAgent: args.toAgent || null,
            model: args.model || null,
            conversationId: args.sessionId || actorSessionId || null,
            artifactKind: args.artifactKind || "unified_diff",
            rawContent: args.content || "",
            summary: args.summary || "",
          });
          return { ok: true, patch };
        }
        case "get_patch":
          return { ok: true, patch: bridgeDb.getPatch(args.patchId) };
        case "list_patches":
          return { ok: true, ...bridgeDb.listPatches({ taskId: args.taskId }) };
        case "validate": {
          const patchIds = [...new Set([...(args.patchIds || []), ...(args.patchId ? [args.patchId] : [])])];
          if (!patchIds.length) throw new Error("Patch validation requires patchId or patchIds.");
          const val = bridgeDb.recordValidation({
            taskId: args.taskId,
            patchIds,
            applied: args.applied ?? null,
            validatorAgent: callerAgent,
            passed: args.passed ?? null,
            summary: args.summary || "",
            details: { commands: args.commands || [] },
          });
          return { ok: true, validation: val, patchIds, passed: args.passed ?? null, applied: args.applied ?? null };
        }
        case "receipt": {
          if (args.runId && args.stepId) {
            return {
              ok: true,
              result: submitWorkRunReceipt(bridgeDb.engine, {
                ...args,
                ...actor,
                evidenceRefs: args.evidence || [],
              }),
            };
          }
          return {
            ok: true,
            result: bridgeDb.submitTaskReceipt({
              taskId: args.taskId,
              actorAgent: callerAgent,
              receiptId: args.receiptId || crypto.randomUUID(),
              attemptId: args.attemptId || "execution",
              contractVersion: args.contractVersion || 1,
              ownerEpoch: args.ownerEpoch || 1,
              outcome: args.outcome || "delivered",
              summary: args.summary || args.result || "",
              artifacts: args.evidence || [],
            }),
          };
        }
        case "accept": {
          const { action, ...payload } = args;
          if (payload.runId && !payload.eventId) throw new Error("Run acceptance requires a stable eventId");
          if (!payload.eventId) payload.eventId = crypto.randomUUID();
          if (!payload.runId) {
            payload.contractVersion ??= 1;
            payload.ownerEpoch ??= 1;
            payload.evidence ??= [];
            payload.summary ??= "";
          }
          return acceptDelivery(bridgeDb, actor, payload);
        }
        case "complete": {
          const updated = bridgeDb.completeTask({
            taskId: args.taskId,
            actorAgent: callerAgent,
            status: args.status || "completed",
            result: args.result || args.summary || null,
            sessionId: args.sessionId || actorSessionId || null,
            model: args.model || null,
          });
          return { ok: true, task: bridgeDb.getTaskById(args.taskId), revokedLease: updated?.revokedLease };
        }
        case "answer_decision":
          return {
            ok: true,
            result: bridgeDb.answerTaskDecision({
              taskId: args.taskId,
              actorAgent: callerAgent,
              decisionId: args.decisionId,
              eventId: args.eventId || crypto.randomUUID(),
              answer: args.answer,
            }),
          };
        case "handback":
          return {
            ok: true,
            result: bridgeDb.handbackTask({
              taskId: args.taskId,
              fromAgent: callerAgent,
              toAgent: args.toAgent || "codex",
              reasonCode: args.reasonCode || "needs_lead_decision",
              summary: args.summary || "",
            }),
          };
        default:
          throw new Error(`Unsupported bridge_deliver action '${args.action}'`);
      }
    }
  );

  if (toolProfile === "patch_worker") {
    return {
      toolProfile,
      registeredBridgeTools,
      researchMemoryMode: "none",
    };
  }

  // =========================================================================
  // 3. bridge_dispatch (atomic plan + preflight + task + isolation + warm pool)
  // =========================================================================
  addTool(
    {
      name: "bridge_dispatch",
      description: "Atomic dispatch/resume/review/plan across codex, claude-code, antigravity, or pi (open-weight Kimi/DeepSeek only; PI Gemini disabled—use antigravity for Gemini) with worker MCP isolation and warm pool reuse.",
      annotations: MUTATING_ANNOTATIONS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          action: { type: "string", enum: ["exec", "resume", "review", "fork", "plan_only", "create_task"] },
          target: { type: "string", enum: ["auto", "codex", "claude-code", "antigravity", "pi"] },
          prompt: { type: "string" },
          workload: { type: "string" },
          taskId: { type: "string" },
          planId: { type: "string" },
          stepId: { type: "string" },
          sessionId: { type: "string" },
          sessionMode: { type: "string", enum: ["pinned", "task_explicit"] },
          provider: { type: "string" },
          model: { type: "string" },
          requiredModel: { type: "string" },
          effort: { type: "string", enum: ["low", "medium", "high", "xhigh", "max"] },
          cwd: { type: "string" },
          deliveryMode: { type: "string", enum: ["direct", "read_only", "mcp_structured_patch"] },
          sandbox: { type: "string", enum: ["read-only", "workspace-write", "danger-full-access"] },
          permissionMode: { type: "string", enum: ["default", "acceptEdits", "plan", "bypassPermissions"] },
          readRoots: { type: "array", items: { type: "string" } },
          writeRoots: { type: "array", items: { type: "string" } },
          forbiddenOperations: { type: "array", items: { type: "string" } },
          contextFiles: { type: "array", items: { type: "string" } },
          configOverrides: { type: "array", items: { type: "string" } },
          supervisedWrites: { type: "boolean" },
          blind: { type: "boolean" },
          reuseWarmSession: { type: "boolean" },
          waitForCompletion: { type: "boolean" },
          completeTaskOnExit: { type: "boolean" },
          autoWakeup: { type: "boolean" },
          wakeupDriver: { type: "string", enum: WAKEUP_DRIVERS },
          timeoutMs: { type: "number" },
        },
      },
    },
    async (args) => {
      const action = args.action || "exec";
      if (action === "create_task") {
        if (args.target === "pi") throw new Error("Use exec with target=pi for a PI executor task");
        if (!args.prompt?.trim()) throw new Error("create_task requires a prompt");
        return createBridgeTask({ ...args, requiredModel: args.requiredModel || args.model,
          assignedTo: args.target === "auto" ? undefined : args.target,
          autoWakeup: args.autoWakeup ?? false });
      }
      const original = args.taskId ? bridgeDb.getTaskById(args.taskId) : null;
      if (args.supervisedWrites !== undefined) throw new Error("Select supervisedWrites when creating the member task");
      if (original?.metadata?.deliveryMode === "read_only" && args.deliveryMode && args.deliveryMode !== "read_only") {
        throw new Error("Dispatch cannot widen the task's read-only delivery mode");
      }
      if (original && args.target && args.target !== "auto" && action !== "plan_only" &&
          args.target !== (original.metadata?.executor || original.assigned_to)) {
        throw new Error("Dispatch target differs from the existing task owner");
      }
      const cwd = args.cwd || original?.cwd || clientWorkspace;
      const policy = loadCollaboratorPolicy(cwd);
      const customAliases = policy?.modelAliases || null;

      // Step A: Plan / Select when plan_only or target=auto
      let selectedTarget = args.target && args.target !== "auto" ? args.target :
        (original && action !== "plan_only" ? (original.metadata?.executor || original.assigned_to) : null);
      let selectedModel = args.model || args.requiredModel || original?.required_model || null;
      let selectedEffort = args.effort || original?.metadata?.effort || null;
      let dispatchPlan = null;

      if (action === "plan_only" || !selectedTarget) {
        if (selectedTarget === "claude-code") {
          throw new Error(
            "claude-code is disabled for automatic research planning unless invoked directly with action='exec'."
          );
        }
        if (
          selectedTarget === "pi" &&
          (args.sessionMode === "pinned" ||
            isGeminiModelOrProvider(selectedModel, args.provider, customAliases))
        ) {
          throw new BridgeUserError(
            REASONS.MODEL_CHANNEL_MISMATCH,
            "PI Gemini channel (target='pi' / pi_pinned / google-vertex) is disabled on this machine; dispatch Gemini models via target='antigravity'."
          );
        }
        const workload = args.workload || (args.blind ? "blind_review" : "coupled_core_impl");
        const explicitChannel =
          selectedTarget === "codex" || selectedTarget === "antigravity"
            ? selectedTarget
            : selectedTarget === "pi"
              ? "pi_task_explicit"
              : null;
        const planReq = {
          objective: args.prompt || "",
          workload,
          explicitModel: selectedModel,
          explicitChannel,
          isolationProfile: args.blind ? "blind_review" : null,
          readRoots: args.readRoots || ["."],
          writeRoots: args.writeRoots || [],
          cwd,
        };
        const planCtx = { policy, activeTasks: bridgeDb.listTasks({ limit: 200 }) };
        const preSelection = selectDispatchCandidate(planReq, planCtx);

        let judged = null;
        if (selectedEffort) {
          judged = { effort: selectedEffort, source: "explicit_user", reason: "Explicit caller effort." };
        } else if (!preSelection.fixedEffort && action === "plan_only") {
          judged = await judgeTaskEffort({
            bridgeDb,
            objective: args.prompt || workload,
            targetModel: preSelection.selectedModel,
            selectedChannel: preSelection.selectedChannel,
            provider: args.provider || preSelection.provider || null,
            policy,
            cwd,
          });
        }
        dispatchPlan = buildDispatchPlan(planReq, planCtx, judged);
        const planId = `plan-${crypto.randomUUID().slice(0, 12)}`;
        bridgeDb.setContext({
          key: `dispatch_plans:${planId}`,
          value: JSON.stringify({ ...dispatchPlan, planId }),
          updatedBy: callerAgent,
        });
        if (action === "plan_only") {
          return { ok: true, action: "plan_only", planId, plan: dispatchPlan };
        }
        selectedTarget =
          dispatchPlan.executor === "pi"
            ? "pi"
            : dispatchPlan.selectedAgent || "codex";
        selectedModel = selectedModel || dispatchPlan.selectedModel || null;
        selectedEffort = selectedEffort || dispatchPlan.selectedEffort || null;
      }

      if (!args.prompt && !original?.prompt) {
        throw new Error("bridge_dispatch requires prompt (or an existing taskId with prompt).");
      }
      const prompt = args.prompt || original?.prompt || "";
      const isBlindWorkload =
        args.blind === true || normalizeWorkloadAlias(args.workload, "") === "blind_review";
      const deliveryMode =
        args.deliveryMode ||
        original?.metadata?.deliveryMode ||
        (action === "review" || isBlindWorkload ? "read_only" : "direct");

      // Route PI directly to detached PI worker (open-weight magpie models only; Gemini on PI is disabled)
      if (selectedTarget === "pi") {
        const reqModel = selectedModel || dispatchPlan?.selectedModel;
        const rawPiProvider = args.provider || original?.metadata?.provider || null;
        if (
          args.sessionMode === "pinned" ||
          isGeminiModelOrProvider(reqModel, rawPiProvider, customAliases)
        ) {
          throw new BridgeUserError(
            REASONS.MODEL_CHANNEL_MISMATCH,
            `PI Gemini channel (target="pi") is disabled on this machine: '${reqModel || rawPiProvider || "pinned"}' cannot run via PI. Dispatch Gemini models through target="antigravity" instead.`
          );
        }
        const explicitPiRoute = reqModel ? getExplicitPiRoute(policy, reqModel) : null;
        const reqMode = args.sessionMode || original?.metadata?.sessionMode || "task_explicit";
        const task =
          original ||
          bridgeDb.createTask({
            taskId: args.taskId || null,
            planId: args.planId || null,
            fromAgent: callerAgent,
            assignedTo: "antigravity",
            title: `bridge_dispatch(pi): ${prompt.slice(0, 50)}`,
            prompt,
            cwd,
            requiredModel: reqModel || null,
            permissions: {
              readRoots: args.readRoots || ["."],
              writeRoots: args.writeRoots || [],
            },
            metadata: {
              executor: "pi",
              runner: "pi",
              sessionMode: reqMode,
              provider: args.provider || explicitPiRoute?.provider || "magpie",
              ...(selectedEffort ? { effort: selectedEffort } : {}),
              ...(args.blind ? { isolationProfile: "blind", taskKind: "blind_review" } : {}),
            },
          });
        const testRunnerModule =
          process.env.AGENT_BRIDGE_ALLOW_TEST_RUNNER === "1"
            ? process.env.BRIDGE_TEST_PI_RUNNER_MODULE || null
            : null;
        return await launchDetachedPiWorker({
          bridgeDb,
          projectRoot: cwd,
          task,
          stepId: args.stepId || null,
          prompt,
          sessionMode: reqMode,
          sessionId: args.sessionId || null,
          provider: args.provider || task.metadata?.provider || null,
          model: reqModel,
          effort: selectedEffort,
          contextFiles: args.contextFiles || [],
          timeoutMs: args.timeoutMs || 600_000,
          waitForCompletion: args.waitForCompletion !== false,
          callerAgent,
          testRunnerModule,
        });
      }

      // CLI/Warm-Pool targets: codex | claude-code | antigravity
      const binSpec = {
        codex: ["codex", "CODEX_BIN"],
        "claude-code": ["claude", "CLAUDE_BIN"],
        antigravity: ["agy", "AGY_BIN"],
      }[selectedTarget];
      if (!binSpec) throw new Error(`Unsupported dispatch target '${selectedTarget}'`);
      const binary = resolveBinary(binSpec[0], binSpec[1]);
      const execution = captureWorkRunExecution(bridgeDb.engine, original, `${selectedTarget}-dispatch`, args.stepId);
      const supervised = Boolean(original?.metadata?.writeExecution);
      if (supervised && (!execution || !["exec","resume"].includes(action) || process.platform === "win32")) {
        throw new Error("Supervised writes require a bound work-run step and a local POSIX process group");
      }
      if (supervised && (args.completeTaskOnExit || deliveryMode !== "direct" || (args.cwd && path.resolve(args.cwd) !== path.resolve(original.cwd)) ||
          (args.sessionId && args.sessionId !== execution.memberSessionId) || args.sandbox === "danger-full-access" ||
          args.readRoots || args.writeRoots || args.configOverrides || args.permissionMode === "bypassPermissions")) {
        throw new Error("Use the bound session, workspace and task permissions. Supervised steps require a separate evidence receipt.");
      }
      const blind = isBlindTask(original, execution, args);
      if (args.reuseWarmSession === true && blind) {
        throw new Error("Warm session reuse is prohibited on blind-isolated or independent tasks.");
      }

      const taskRecord =
        original ||
        bridgeDb.createTask({
          taskId: args.taskId || null,
          planId: args.planId || null,
          fromAgent: callerAgent,
          assignedTo: selectedTarget,
          title: `bridge_dispatch(${selectedTarget}): ${prompt.slice(0, 50)}`,
          prompt,
          cwd,
          requiredModel: args.requiredModel || selectedModel || null,
          requiredConversationId: args.sessionId || null,
          boundConversationId: args.sessionId || null,
          permissions: {
            readRoots: args.readRoots || [],
            writeRoots: args.writeRoots || [],
            forbiddenOperations: args.forbiddenOperations || [],
          },
          metadata: {
            deliveryMode,
            ...(selectedEffort ? { effort: selectedEffort } : {}),
            ...(blind ? { isolationProfile: "blind", taskKind: "blind_review" } : {}),
          },
        });

      if (!binary) {
        return bridgeDb.engine.recordDispatchFailure(taskRecord.id, {
          ok: false, errorCode: "CLI_UNAVAILABLE", target: selectedTarget,
          error: `CLI binary '${binSpec[0]}' not found on PATH or ${binSpec[1]}.`,
        });
      }
      const runtimeName =
        selectedTarget === "antigravity"
          ? "agy-cli"
          : selectedTarget === "claude-code"
            ? "claude-cli"
            : "codex-cli";
      const readiness = checkExecutionReadiness(taskRecord, runtimeName, cwd);
      if (!readiness.ok) return bridgeDb.engine.recordDispatchFailure(taskRecord.id, readiness);

      const isolationMode = resolveWorkerIsolationMode({
        task: taskRecord,
        deliveryMode,
        blind,
        hasWorkRun: Boolean(execution),
      });
      const isolation = buildWorkerMcpIsolation({
        agent: selectedTarget,
        isolationMode,
        cwd,
        dbPath: bridgeDb.dbPath,
        runtimeRoot: RUNTIME_ROOT,
      });

      const attemptId = `attempt-${crypto.randomUUID().slice(0, 12)}`;
      const explicitSessionId =
        action === "fork"
          ? null
          : args.sessionId || taskRecord.bound_conversation_id || (supervised ? execution.memberSessionId : null);
      const allowWarmLookup =
        !supervised && !blind &&
        action !== "fork" &&
        args.reuseWarmSession === true &&
        !explicitSessionId;
      const requestedSandboxForWarm =
        selectedTarget === "antigravity"
          ? true
          : deliveryMode !== "direct"
            ? "read-only"
            : args.sandbox || "workspace-write";
      const warmHit = allowWarmLookup
        ? bridgeDb.findWarmReusableSession({
            agent: selectedTarget,
            cwd,
            model: selectedModel,
            sandbox: requestedSandboxForWarm,
            deliveryMode,
            isolationMode,
            excludeTaskId: taskRecord.id,
            reserveForTaskId: taskRecord.id,
            attemptId,
            customAliases,
          })
        : null;
      const resumeSessionId = explicitSessionId || warmHit?.sessionId || null;
      if (!warmHit?.sessionId) {
        bridgeDb.setTaskInFlightSession({
          taskId: taskRecord.id,
          sessionId: explicitSessionId || `__starting__:${taskRecord.id}`,
          attemptId,
        });
      }

      let effectiveSandbox;
      let effectivePermissionMode;
      let effectiveEffort;
      let prefixContract;
      try {
        const existingPrefix = resumeSessionId
          ? bridgeDb.resolveSessionPrefixContract({
              taskId: taskRecord.id,
              agent: selectedTarget,
              sessionId: resumeSessionId,
            }) || warmHit?.prefixContract || null
          : null;

        effectiveSandbox =
          deliveryMode !== "direct"
            ? "read-only"
            : args.sandbox || existingPrefix?.sandbox || "workspace-write";
        effectivePermissionMode =
          deliveryMode !== "direct"
            ? "plan"
            : args.permissionMode || existingPrefix?.permissionMode || null;
        effectiveEffort = selectedEffort ?? existingPrefix?.effort ?? null;
        const baseCodexOverrides = Array.isArray(args.configOverrides)
          ? args.configOverrides
          : stripBridgeMcpCodexOverrides(existingPrefix?.configOverrides || []);
        const mergedCodexOverrides = [
          ...baseCodexOverrides,
          ...isolation.codexConfigOverrides,
        ];

        prefixContract = {
          model: selectedModel,
          effort: effectiveEffort,
          sandbox: selectedTarget === "antigravity" ? true : effectiveSandbox,
          permissionMode: effectivePermissionMode,
          deliveryMode,
          cwd,
          readRoots: args.readRoots || taskRecord.permissions?.readRoots || existingPrefix?.readRoots || [],
          writeRoots: args.writeRoots || taskRecord.permissions?.writeRoots || existingPrefix?.writeRoots || [],
          forbiddenOperations:
            args.forbiddenOperations ||
            taskRecord.permissions?.forbiddenOperations ||
            existingPrefix?.forbiddenOperations ||
            [],
          configOverrides: [...new Set(mergedCodexOverrides)],
          extraFlags: existingPrefix?.extraFlags || isolation.claudeExtraFlags,
          mcpPolicy: existingPrefix?.mcpPolicy || isolation.agyMcpPolicy,
          isolationMode,
        };

        bridgeDb.engine.repos.atomic(() => {
          if (supervised) bridgeDb.engine.beginWriterAttempt({taskId: taskRecord.id, attemptId, ...execution.workRun});
          bridgeDb.claimTask({
            taskId: taskRecord.id,
            attemptId,
            agent: selectedTarget,
            conversationId: explicitSessionId,
            model: selectedModel,
          });
          bridgeDb.recordSessionPrefixContract({
            taskId: taskRecord.id,
            agent: selectedTarget,
            sessionId: resumeSessionId,
            contract: prefixContract,
          });

          if (args.autoWakeup && actorSessionId) {
            bridgeDb.configureWakeupRoute({
              taskId: taskRecord.id,
              toAgent: callerAgent,
              targetSessionId: actorSessionId,
              driver: args.wakeupDriver || "manual",
              cwd,
              enabled: true,
            });
          }
        });
      } catch (setupErr) {
        bridgeDb.clearTaskInFlightSession({ taskId: taskRecord.id, attemptId });
        throw setupErr;
      }

      const timeoutMs = args.timeoutMs || 300_000;
      const cacheReuse = {
        resumed: Boolean(resumeSessionId),
        reusedWarmSession: Boolean(warmHit?.sessionId),
        sessionId: resumeSessionId,
        isolationMode,
      };

      const tmpLastMsgFile =
        selectedTarget === "codex"
          ? path.join(os.tmpdir(), `codex-v2-${crypto.randomUUID()}.txt`)
          : null;

      const buildOneShotArgs = (oneShotSessionId = resumeSessionId) => {
        if (selectedTarget === "codex") {
          return buildCodexExecCliArgs({
            isResume: Boolean(oneShotSessionId),
            sessionId: oneShotSessionId,
            tmpLastMsgFile,
            cwd,
            model: selectedModel,
            sandbox: effectiveSandbox,
            effort: effectiveEffort,
            configOverrides: prefixContract.configOverrides,
          });
        }
        if (selectedTarget === "claude-code") {
          return buildClaudeCliArgs(
            {
              model: selectedModel,
              effort: effectiveEffort,
              permissionMode: effectivePermissionMode,
              extraFlags: prefixContract.extraFlags,
            },
            { resumeSessionId: oneShotSessionId }
          );
        }
        return buildAgyCliArgs({
          prompt,
          model: selectedModel,
          conversationId: oneShotSessionId,
          effort: effectiveEffort,
          sandbox: true,
          cwd,
          deliveryMode,
          readRoots: prefixContract.readRoots,
          writeRoots: prefixContract.writeRoots,
          forbiddenOperations: prefixContract.forbiddenOperations,
          mcpPolicy: prefixContract.mcpPolicy,
        });
      };

      const formatOneShotError = (execRes) =>
        execRes.timedOut
          ? `Execution timed out after ${execRes.durationMs}ms (limit: ${timeoutMs}ms).`
          : classifyExecutionError(execRes.stderr || execRes.error || "", execRes.stdout || "").message;

      const runOneShot = async ({ isFallback = false } = {}) => {
        const effectiveOneShotSessionId = isFallback ? explicitSessionId : resumeSessionId;
        const cliArgs = buildOneShotArgs(effectiveOneShotSessionId);
        try {
          const execRes = await runTaskCommand(bridgeDb, taskRecord.id, supervised ? attemptId : null, {
            command: binary,
            args: cliArgs,
            cwd,
            stdinText: selectedTarget === "antigravity" ? undefined : prompt,
            timeoutMs,
          });
          if (selectedTarget === "codex") {
            const parsed = parseCodexOutput(execRes.stdout, tmpLastMsgFile);
            return {
              ok: execRes.ok,
              sessionId: parsed.sessionId || effectiveOneShotSessionId,
              actualModel: parsed.actualModel,
              modelVerifiedBy: parsed.modelVerifiedBy || "cli_flag",
              response: parsed.response,
              cacheUsage: parsed.cacheUsage,
              stderr: execRes.stderr,
              error: execRes.ok ? null : formatOneShotError(execRes),
            };
          }
          if (selectedTarget === "claude-code") {
            const parsed = parseClaudeJsonOutput(execRes.stdout);
            const ok = execRes.ok && !parsed.isError;
            return {
              ok,
              sessionId: parsed.sessionId || effectiveOneShotSessionId,
              actualModel: parsed.actualModel,
              modelVerifiedBy: parsed.actualModel ? "claude_json_output" : "cli_flag",
              response: parsed.response,
              cacheUsage: parsed.cacheUsage,
              stderr: execRes.stderr,
              error: ok
                ? null
                : parsed.permissionDenials?.length
                  ? "The CLI denied one or more tool actions; execution is incomplete."
                  : formatOneShotError(execRes),
            };
          }
          const meta = parseCliRuntimeMetadata(execRes.stdout, execRes.stderr);
          const ok =
            execRes.ok &&
            meta.deniedActions.length === 0 &&
            meta.toolErrorCount === 0 &&
            (!meta.terminalStatus || meta.terminalStatus === "SUCCESS");
          return {
            ok,
            sessionId: meta.conversationId || effectiveOneShotSessionId,
            actualModel: meta.actualModel,
            modelVerifiedBy: meta.modelVerifiedBy || "cli_flag",
            response: meta.responseText || execRes.stdout,
            cacheUsage: meta.cacheUsage,
            stderr: execRes.stderr,
            error: ok
              ? null
              : meta.deniedActions.length > 0
                ? "The CLI denied one or more tool actions."
                : formatOneShotError(execRes),
          };
        } finally {
          try {
            if (tmpLastMsgFile && fs.existsSync(tmpLastMsgFile)) fs.unlinkSync(tmpLastMsgFile);
          } catch {
            // ignore
          }
        }
      };

      const executeTurnAndFinalize = async () => {
        try {
          const outcome = await pool.executeWithFallback(
            {
              agent: selectedTarget,
              binary,
              sessionId: resumeSessionId,
              sessionIsOpportunistic: Boolean(warmHit?.sessionId && !explicitSessionId),
              prompt,
              cwd,
              model: selectedModel,
              sandbox: effectiveSandbox,
              effort: effectiveEffort,
              prefixContract,
              appServerConfig: isolation.codexAppServerConfig,
              timeoutMs,
              preferOneShot: supervised || action === "review",
            },
            runOneShot
          );

          if (!outcome.ok) {
            bridgeDb.updateTaskPhase({
              taskId: taskRecord.id,
              phase: "awaiting_revision",
              error: outcome.error || "Dispatch execution failed",
            });
            return {
              ok: false,
              action,
              target: selectedTarget,
              transport: outcome.transport,
              taskId: taskRecord.id,
              sessionId: outcome.sessionId || resumeSessionId,
              error: outcome.error || "Dispatch execution failed",
              stderr: outcome.stderr || undefined,
            };
          }

          const requiredModel = args.requiredModel || selectedModel || null;
          if (requiredModel && outcome.actualModel) {
            const check = verifyModelMatch(requiredModel, outcome.actualModel, outcome.modelVerifiedBy, { customAliases });
            if (!check.ok) {
              bridgeDb.updateTaskPhase({
                taskId: taskRecord.id,
                phase: "awaiting_revision",
                error: check.error,
              });
              return {
                ok: false,
                fatal: true,
                errorCode: check.code,
                error: check.error,
                taskId: taskRecord.id,
                sessionId: outcome.sessionId,
              };
            }
          }

          const finalSessionId = outcome.sessionId || resumeSessionId;
          const persistedModel = outcome.actualModel || selectedModel || null;
          bridgeDb.verifyAndBindTask({
            taskId: taskRecord.id,
            actualModel: outcome.actualModel || null,
            conversationId: finalSessionId,
            modelSource: outcome.modelVerifiedBy || "cli_flag",
            strictModel: false,
          });
          bridgeDb.recordSessionPrefixContract({
            taskId: taskRecord.id,
            agent: selectedTarget,
            sessionId: finalSessionId,
            contract: prefixContract,
          });
          bridgeDb.recordSession({
            agent: selectedTarget,
            externalSessionId: finalSessionId,
            model: persistedModel,
            cwd,
            lastPrompt: prompt,
            lastResponse: outcome.response || "",
          });

          const finalTask = supervised ? bridgeDb.getTaskById(taskRecord.id) : args.completeTaskOnExit
            ? bridgeDb.completeTask({
                taskId: taskRecord.id,
                status: "completed",
                result: outcome.response || "",
                sessionId: finalSessionId,
                model: persistedModel,
                ...nativeWorkRunCompletion(execution, selectedTarget, finalSessionId, []),
              })
            : bridgeDb.updateTaskPhase({
                taskId: taskRecord.id,
                phase:
                  bridgeDb.getTaskById(taskRecord.id).delivery_version > 0
                    ? "awaiting_validation"
                    : "cli_turn_ended",
                result: outcome.response || "",
              });

          return {
            ok: true,
            action,
            target: selectedTarget,
            transport: outcome.transport,
            ...(outcome.warmWorkerPid ? { warmWorkerPid: outcome.warmWorkerPid } : {}),
            taskId: taskRecord.id,
            sessionId: finalSessionId,
            actualModel: outcome.actualModel || null,
            effort: effectiveEffort,
            binding: finalTask.binding,
            ...(outcome.cacheUsage ? { usage: outcome.cacheUsage } : {}),
            cacheReuse: { ...cacheReuse, sessionId: finalSessionId },
            response: outcome.response || "",
          };
        } finally {
          bridgeDb.clearTaskInFlightSession({
            taskId: taskRecord.id,
            attemptId,
          });
        }
      };

      if (args.waitForCompletion === false) {
        if (typeof submitBackgroundTurn === "function") {
          submitBackgroundTurn(async () => {
            let turnResult;
            try {
              turnResult = await executeTurnAndFinalize();
            } catch (bgErr) {
              const msg = bgErr?.message || String(bgErr);
              try {
                bridgeDb.updateTaskPhase({
                  taskId: taskRecord.id,
                  phase: "awaiting_revision",
                  error: msg,
                });
              } catch {}
              turnResult = { ok: false, error: msg, sessionId: resumeSessionId };
            }
            if (callerAgent) {
              const selfNotify = callerAgent === selectedTarget;
              const preview = String(
                turnResult.ok
                  ? turnResult.response || `Async ${selectedTarget} execution finished.`
                  : `Async ${selectedTarget} execution failed: ${turnResult.error || "unknown error"}`
              ).slice(0, 4000);
              try {
                bridgeDb.sendMessage({
                  fromAgent: selectedTarget,
                  toAgent: callerAgent,
                  allowSelfSend: selfNotify,
                  taskId: taskRecord.id,
                  subject: `Async ${selectedTarget} turn ${turnResult.ok ? "completed" : "failed"}`,
                  content: preview,
                  metadata: {
                    outcome: turnResult.ok ? "delivered" : "retryable_failure",
                    asyncCliWorker: true,
                    ...(selfNotify ? { suppressWakeup: true } : {}),
                    transport: turnResult.transport || "daemon_warm_pool",
                    ok: Boolean(turnResult.ok),
                    sessionId: turnResult.sessionId || null,
                    actualModel: turnResult.actualModel || null,
                    ...(turnResult.warmWorkerPid ? { warmWorkerPid: turnResult.warmWorkerPid } : {}),
                    ...(turnResult.usage ? { cacheUsage: turnResult.usage } : {}),
                  },
                });
              } catch {
                // ignore notification errors
              }
            }
          });
          return {
            ok: true,
            asyncDispatched: true,
            action,
            target: selectedTarget,
            transport: "daemon_warm_pool",
            workerPid: process.pid,
            taskId: taskRecord.id,
            sessionId: resumeSessionId,
            binding: taskRecord.binding,
            cacheReuse,
            cacheGuidance:
              "Daemon warm-pool async turn started. Use bridge_inbox(action=\"wait\") within the 240s cache-safe window; completion updates the task and posts a reactive inbox notice.",
          };
        }
        return launchDetachedCliExecution({
          dbPath: bridgeDb.dbPath,
          supervisedWrites: supervised,
          agent: selectedTarget,
          callerAgent,
          taskId: taskRecord.id,
          attemptId,
          command: binary,
          cliArgs: buildOneShotArgs(),
          cwd,
          stdinText: selectedTarget === "antigravity" ? undefined : prompt,
          prompt,
          timeoutMs,
          tmpLastMsgFile,
          resumeSessionId,
          requiredModel: args.requiredModel || selectedModel || null,
          effectiveModel: selectedModel,
          customAliases,
          completeTaskOnExit: Boolean(args.completeTaskOnExit),
          prefixContract,
          binding: taskRecord.binding,
          cacheReuse,
        });
      }

      return await executeTurnAndFinalize();
    }
  );

  // =========================================================================
  // 4. bridge_collaborate (Boost / Swarm / Teamwork workflow state machine)
  // =========================================================================
  registerCollaborationTools((definition, handler) => {
    addTool({ ...definition, annotations: MUTATING_ANNOTATIONS }, handler);
  }, bridgeDb, actor, { open: createBridgeTask });

  // =========================================================================
  // 5. bridge_status (read-only overview, sessions, warm pool, watchdog, policy)
  // =========================================================================
  addTool(
    {
      name: "bridge_status",
      description: "Inspect bridge summary, task overview, task/session lists, warm pool stats, watchdog, or collaborator policy.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          action: {
            type: "string",
            enum: ["summary", "task", "list_tasks", "sessions", "pool", "watchdog", "policy_get", "policy_sync"],
          },
          taskId: { type: "string" },
          agent: { type: "string", enum: ["antigravity", "codex", "claude-code"] },
          status: { type: "string" },
          cwd: { type: "string" },
          detail: { type: "boolean" },
          allProjects: { type: "boolean" },
          policy: { type: "object", additionalProperties: true },
          limit: { type: "integer", minimum: 1, maximum: 200 },
        },
      },
    },
    async (args) => {
      const action = args.action || "summary";
      const root = args.cwd || clientWorkspace;
      switch (action) {
        case "summary":
          return {
            ok: true,
            callerAgent,
            sessionBound: Boolean(actorSessionId),
            workspace: clientWorkspace,
            toolProfile,
            ...bridgeDb.getSummaryStats(),
            pool: pool.getStats(),
          };
        case "task": {
          const task = bridgeDb.getTaskById(args.taskId);
          if (!task) throw new Error(`Task not found: ${args.taskId}`);
          const overview = bridgeDb.getTaskOverview(args.taskId, actor, { detail: Boolean(args.detail) });
          const progress = taskProgress(bridgeDb.engine, task, overview.workRun);
          if (task.metadata?.writeExecution?.state === "idle" &&
              overview.workRun?.steps.some(step => step.taskId === task.id && step.status === "ready")) {
            try {
              bridgeDb.engine.assertWriterAvailable(task);
            } catch (error) {
              if (error.code !== REASONS.WRITE_ROOT_CONFLICT) throw error;
              progress.blockedBy = { errorCode: error.code, ...error.values };
              progress.nextAction = { action: "wait_for_writer", taskId: error.values.conflictingTaskId };
            }
          }
          return { ok: true, ...(args.detail && overview), taskId: task.id, title: task.title,
            attentionStage: overview.attentionStage, ...progress,
            ...(task.metadata?.writeExecution && { writeExecution: task.metadata.writeExecution }),
            ...(task.result && { resultPreview: String(task.result).slice(0, 240) }),
            latestValidation: overview.latestValidation,
            patchSummary: args.detail ? overview.patchSummary : { totalCount: overview.patchSummary.totalCount,
              patches: overview.patchSummary.patches.slice(-1) } };
        }
        case "list_tasks":
          return {
            ok: true,
            tasks: bridgeDb.listTasks({
              cwd: args.allProjects && !args.cwd ? null : root,
              assignedTo: args.agent || null,
              status: args.status || null,
              limit: args.limit || 50,
            }),
          };
        case "sessions":
          return {
            ok: true,
            sessions: bridgeDb.listSessions(args.agent || null, args.limit || 20),
          };
        case "pool":
          return { ok: true, pool: pool.getStats() };
        case "watchdog":
          return { ok: true, ...bridgeDb.runWatchdogSweep({ dryRun: true }) };
        case "policy_get": {
          const policy = loadCollaboratorPolicy(root);
          return {
            ok: true,
            projectRoot: root,
            policy,
            recovery: buildCollaborationRecoveryDigest({
              projectRoot: root,
              dbPath: bridgeDb.dbPath,
              engine: bridgeDb.engine,
              policy,
            }),
          };
        }
        case "policy_sync": {
          const saved = saveCollaboratorPolicy(root, args.policy || {});
          return { ok: true, projectRoot: root, policy: saved };
        }
        default:
          throw new Error(`Unsupported bridge_status action '${action}'`);
      }
    }
  );

  // =========================================================================
  // 6. research_memory (conditional single compound tool when project DB exists)
  // =========================================================================
  let researchMemoryMode = "none";
  const memResolved = resolveResearchMemoryHelper(process.env.RESEARCH_MEMORY_PROJECT);
  if (memResolved) {
    researchMemoryMode = "compact";
    const python = process.env.RESEARCH_MEMORY_PYTHON || "python3";
    addTool(
      {
        name: "research_memory",
        description: "Query, assemble context, record, or export project SQLite research memory.",
        annotations: MUTATING_ANNOTATIONS,
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["action"],
          properties: {
            action: { type: "string", enum: ["search", "read", "context", "record", "export"] },
            query: { type: "string" },
            id: { type: "integer", minimum: 1 },
            kind: { type: "string" },
            title: { type: "string" },
            summary: { type: "string" },
            scope: { type: "string" },
            body: { type: "string" },
            profile: { type: "string", enum: ["resume", "analysis", "review"] },
            recipient_profile: { type: "string", enum: ["default", "pro_macro", "focused_curated", "gemini_panoramic"] },
            role: { type: "string" },
            stance: { type: "string" },
            output: { type: "string" },
            format: { type: "string", enum: ["jsonl", "markdown"] },
            offset: { type: "integer", minimum: 0 },
            limit: { type: "integer", minimum: 1, maximum: 20000 },
            max_chars: { type: "integer", minimum: 1, maximum: 400000 },
            supersedes: { type: "integer", minimum: 1 },
            reason: { type: "string" },
          },
        },
      },
      async (args) => {
        const { action, ...rest } = args;
        if (action === "record" && !rest.author) rest.author = callerAgent;
        return invokeResearchMemory(python, memResolved.helper, memResolved.project, action, rest);
      }
    );
  }

  return {
    toolProfile,
    registeredBridgeTools,
    researchMemoryMode,
  };
}
