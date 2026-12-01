#!/usr/bin/env node
import fs from "node:fs";
import process from "node:process";
import { McpStdioServer, detectCallerAgent } from "../core/mcp-server.mjs";
import { BridgeDatabase } from "../core/bridge-db.mjs";
import { registerBridgeTools, READ_ONLY_ANNOTATIONS } from "../core/bridge-tools.mjs";
import { resolveBinary, runCommand } from "../core/process-runner.mjs";
import {
  verifyModelMatch,
  parseCliRuntimeMetadata,
  runTaskPreflight,
  classifyExecutionError,
  buildAgyCliArgs,
  buildTaskReusePermissions,
  captureWorkRunExecution,
  nativeWorkRunCompletion,
} from "../core/preflight.mjs";
import { launchDetachedCliExecution } from "../core/async-cli-worker.mjs";

const server = new McpStdioServer({
  name: "antigravity-mcp",
  version: "1.0.0",
  instructions:
    "MCP server allowing OpenAI Codex and Anthropic Claude Code to communicate with Google Antigravity with explicit task/session/model bindings and reported identity evidence, upfront permission preflight, structured patch delivery, and cursor-based lifecycle tracking.",
});

const bridgeDb = new BridgeDatabase();
server.executionAdmission = {
  names: new Set(["antigravity_exec", "pi_exec", "bridge_plan_dispatch"]),
  admit: () => bridgeDb.admitExecution(),
};
const defaultCaller = detectCallerAgent(process.env, "codex");

function isBlindIsolatedTask(taskRecord, execution = null) {
  if (execution?.independentPacket) return true;
  if (!taskRecord) return false;
  return (
    taskRecord.metadata?.isolationProfile === "blind" ||
    ["blind_review", "blind_analysis"].includes(taskRecord.metadata?.taskKind) ||
    Boolean(taskRecord.metadata?.workRunBinding?.independent)
  );
}

/**
 * Check if `google-antigravity` Python SDK is available.
 */
async function checkPythonSdk(pythonBin = "python3") {
  const res = await runCommand({
    command: pythonBin,
    args: ["-c", "import google.antigravity; print('OK')"],
    timeoutMs: 8_000,
  });
  return res.ok && res.stdout.includes("OK");
}

/**
 * Run a prompt through the `google-antigravity` Python SDK with explicit model configuration.
 */
async function runViaPythonSdk({
  prompt,
  model = null,
  conversationId = null,
  systemInstructions = "",
  enableWriteCapabilities = false,
  cwd = process.cwd(),
  timeoutMs = 300_000,
}) {
  const pyScript = `
import asyncio
import inspect
import json
import sys
from google.antigravity import Agent, LocalAgentConfig, CapabilitiesConfig

async def main():
    payload = json.loads(sys.stdin.read())
    prompt = payload["prompt"]
    requested_model = payload.get("model")
    sys_inst = payload.get("systemInstructions") or "You are Google Antigravity collaborating via MCP."
    enable_write = bool(payload.get("enableWriteCapabilities", False))
    kwargs = {"system_instructions": sys_inst}
    if enable_write:
        kwargs["capabilities"] = CapabilitiesConfig()

    sig = inspect.signature(LocalAgentConfig.__init__)
    if requested_model:
        if "model" in sig.parameters:
            kwargs["model"] = requested_model
        elif "model_name" in sig.parameters:
            kwargs["model_name"] = requested_model
        else:
            print(json.dumps({
                "ok": False,
                "errorCode": "MODEL_PARAMETER_UNSUPPORTED_BY_SDK",
                "error": f"LocalAgentConfig does not accept explicit model parameter for '{requested_model}'."
            }))
            return

    if payload.get("conversationId"):
        print(json.dumps({"ok": False, "errorCode": "SDK_RESUME_UNSUPPORTED", "error": "This SDK adapter cannot guarantee resume of a required conversation."}))
        return
    config = LocalAgentConfig(**kwargs)
    chunks = []
    async with Agent(config) as agent:
        actual_model = None  # Configuration attributes are not runtime identity evidence.
        conv_id = getattr(agent, "conversation_id", None)
        response = await agent.chat(prompt)
        async for token in response:
            chunks.append(str(token))
    print(json.dumps({
        "ok": True,
        "actualModel": actual_model,
        "conversationId": conv_id,
        "response": "".join(chunks)
    }))

if __name__ == "__main__":
    asyncio.run(main())
`;

  const res = await runCommand({
    command: resolveBinary("python3") || "python3",
    args: ["-c", pyScript],
    cwd,
    stdinText: JSON.stringify({
      prompt,
      model,
      conversationId,
      systemInstructions,
      enableWriteCapabilities,
    }),
    timeoutMs,
  });

  if (res.ok) {
    try {
      const parsed = JSON.parse(res.stdout);
      return {
        ok: Boolean(parsed.ok),
        backend: "sdk",
        actualModel: parsed.actualModel || null,
        conversationId: parsed.conversationId || conversationId || null,
        response: parsed.response || "",
        errorCode: parsed.errorCode || null,
        error: parsed.error || null,
        durationMs: res.durationMs,
      };
    } catch {
      return {
        ok: true,
        backend: "sdk",
        actualModel: null,
        conversationId,
        response: res.stdout,
        durationMs: res.durationMs,
      };
    }
  }

  return {
    ok: false,
    backend: "sdk",
    error: res.stderr || res.error || "Python SDK execution failed",
    durationMs: res.durationMs,
  };
}

// =============================================================================
// Tool 1: antigravity_exec [P0, P1, P2]
// =============================================================================
server.registerTool(
  {
    name: "antigravity_exec",
    description:
      "Execute or continue a task on Antigravity with explicit model/session/task bindings, preflight checks, and strict model verification.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        captureCommandEvidence: {
          type: "boolean",
          description: "Include hashes and observed exit codes for completed commands in this bound CLI invocation.",
        },
        prompt: {
          type: "string",
          description: "Task instructions or prompt for Antigravity.",
        },
        model: {
          type: "string",
          description:
            "Exact model ID to use (e.g. 'synthetic-model-high'). Passed to CLI/SDK and verified against runtime metadata.",
        },
        requiredModel: {
          type: "string",
          description:
            "Strict model ID required for this task (defaults to 'model' when 'model' is specified). Execution fails if actual model differs.",
        },
        strictModel: {
          type: "boolean",
          description:
            "If true (default: true), fail immediately if actual runtime model does not match requiredModel; never silently fall back.",
        },
        effort: {
          type: "string",
          enum: ["low", "medium", "high", "xhigh", "max"],
          description: "CLI reasoning effort for this invocation; requires a supported model variant.",
        },
        conversationId: {
          type: "string",
          description:
            "Conversation/session ID to bind or resume (e.g. '00000000-0000-4000-8000-000000000002').",
        },
        taskId: {
          type: "string",
          description:
            "Existing task ID to continue along the same task record without creating a duplicate task.",
        },
        title: {
          type: "string",
          description: "Optional task title when creating a new task.",
        },
        backend: {
          type: "string",
          enum: ["auto", "cli", "sdk", "bridge"],
          description:
            "Execution backend: 'auto' (alias for CLI; no fallback), 'cli' (`agy`), 'sdk' (`google-antigravity`), or 'bridge' (active IDE/App session queue).",
        },
        cwd: {
          type: "string",
          description: "Working directory.",
        },
        readRoots: {
          type: "array",
          items: { type: "string" },
          description: "Authorized read-only directory roots for upfront preflight check.",
        },
        writeRoots: {
          type: "array",
          items: { type: "string" },
          description: "Authorized write directory roots for upfront preflight check.",
        },
        deliveryMode: { type: "string", enum: ["direct", "read_only", "mcp_structured_patch"] },
        requestedTools: {
          type: "array",
          items: { type: "string" },
          description: "Tools requested for this task (checked upfront against CLI tool compatibility).",
        },
        allowedCommands: {
          type: "array",
          items: { type: "string" },
          description: "Shell commands authorized for this task.",
        },
        forbiddenOperations: {
          type: "array",
          items: { type: "string" },
          description: "Explicitly forbidden operations (e.g. ['local_tests', 'ssh', 'other_models']).",
        },
        systemInstructions: {
          type: "string",
          description: "Optional system instructions.",
        },
        enableWriteCapabilities: {
          type: "boolean",
          description: "Enable write tools when using Python SDK (default: false).",
        },
        sandbox: {
          type: "boolean",
          description:
            "Run agy CLI inside terminal sandbox (default: true). Cannot be false when deliveryMode is 'read_only' or 'mcp_structured_patch'.",
        },
        fromAgent: {
          type: "string",
          enum: ["codex", "claude-code", "antigravity"],
          description: `Caller agent name (defaults to '${defaultCaller}').`,
        },
        completeTaskOnExit: {
          type: "boolean",
          description:
            "If true (default: false), mark the MCP task as 'completed' as soon as the CLI turn exits with RC0. Default false keeps the task in 'cli_turn_ended' or 'awaiting_validation' until patches are verified and reviewed.",
        },
        evidenceRefs: { type: "array", items: { type: "string" }, description: "Evidence references for a completed work run step." },
        autoWakeup: {
          type: "boolean",
          description:
            "When true and completeTaskOnExit is false, bind the reported conversationId to an enabled agy_cli wakeup route for reactive follow-ups.",
        },
        reuseWarmSession: {
          type: "boolean",
          description:
            "Reuse an idle warm Antigravity conversation in the same cwd/model within the 5-minute cache TTL (blocked on blind tasks).",
        },
        waitForCompletion: {
          type: "boolean",
          description:
            "When routed via 'bridge', wait for the active Antigravity session to complete (default: false). When routed via 'cli', explicitly setting false launches detached async execution to preserve caller prompt cache (default: true).",
        },
        timeoutMs: {
          type: "number",
          description: "Execution or wait timeout in milliseconds (default: 120000).",
        },
      },
      required: ["prompt"],
    },
  },
  async (args) => {
    const caller = args.fromAgent || defaultCaller;
    const backend = args.backend === "auto" || !args.backend ? "cli" : args.backend;
    if (args.captureCommandEvidence && backend !== "cli") {
      throw new Error("Command observation requires the CLI backend.");
    }
    const cwd = args.cwd || (args.taskId ? bridgeDb.getTaskById(args.taskId)?.cwd : null) || process.cwd();
    const timeoutMs = args.timeoutMs || 120_000;
    const strictModel = args.strictModel !== false;
    const requestedModel = args.model || args.requiredModel || null;
    const requiredModel = args.requiredModel || args.model || null;
    const customAliases = bridgeDb.getCollaboratorPolicy(cwd)?.modelAliases || null;
    if (args.requiredModel && args.model && !verifyModelMatch(args.requiredModel, args.model, "cli_flag", { customAliases }).ok) throw new Error("Requested model conflicts with requiredModel");

    // 1. Resolve or create the bound task record (never duplicate when taskId is provided)
    let taskRecord = args.taskId ? bridgeDb.getTaskById(args.taskId) : null;
    const execution = captureWorkRunExecution(bridgeDb.engine, taskRecord, `antigravity ${backend}`);
    const effectiveReadRoots =
      args.readRoots || taskRecord?.permissions?.readRoots || [];
    const effectiveWriteRoots =
      args.writeRoots || taskRecord?.permissions?.writeRoots || [];

    // 2. Run upfront permission & tool compatibility preflight [P0]
    const preflight = runTaskPreflight({
      deliveryMode: args.deliveryMode || taskRecord?.metadata?.deliveryMode || "direct",
      runtime: backend === "bridge" ? "antigravity-ide" : "agy-cli",
      cwd,
      permissions: {
        readRoots: effectiveReadRoots,
        writeRoots: effectiveWriteRoots,
        requestedTools: args.requestedTools || taskRecord?.permissions?.requestedTools || [],
        allowedCommands: args.allowedCommands || taskRecord?.permissions?.allowedCommands || [],
        forbiddenOperations: args.forbiddenOperations || taskRecord?.permissions?.forbiddenOperations || [],
      },
    });

    // If caller explicitly requested an incompatible tool (like write_file on agy-cli), fail fast before running!
    if (
      Array.isArray(args.requestedTools) &&
      args.requestedTools.length > 0 &&
      preflight.incompatibleTools.some((t) =>
        args.requestedTools.includes(t.tool)
      )
    ) {
      return {
        ok: false,
        fatal: true,
        errorCode: "UNSUPPORTED_TOOL_PREFLIGHT",
        retryable: false,
        incompatibleTools: preflight.incompatibleTools,
        doNotRetryTools: preflight.doNotRetryTools,
        fallbackDeliveryRoute: {
          tool: "bridge_submit_patch",
          artifactKinds: ["unified_diff", "baseline_copy"],
          guidance: preflight.deliveryGuidance,
        },
        preflight,
      };
    }

    if (!preflight.ok) return bridgeDb.engine.recordDispatchFailure(taskRecord?.id, { ok: false, errorCode: "PREFLIGHT_FAILED", error: "Execution readiness checks failed", preflight });
    if (preflight.deliveryMode !== "direct" && args.sandbox === false) {
      return {
        ok: false,
        fatal: true,
        errorCode: "SANDBOX_MODE_CONFLICT",
        error: `Sandbox cannot be disabled when deliveryMode is '${preflight.deliveryMode}'.`,
        retryable: false,
      };
    }
    if (taskRecord) {
      bridgeDb.createTask({
        taskId: taskRecord.id,
        fromAgent: caller,
        assignedTo: "antigravity",
        cwd: args.cwd,
        requiredModel,
        requiredConversationId: args.conversationId,
        metadata: { deliveryMode: preflight.deliveryMode },
        permissions: buildTaskReusePermissions(args, taskRecord),
      });
    }

    if (!taskRecord) {
      taskRecord = bridgeDb.createTask({
        taskId: args.taskId || null,
        fromAgent: caller,
        assignedTo: "antigravity",
        title: args.title || `antigravity_exec: ${args.prompt.slice(0, 60)}`,
        prompt: args.prompt,
        cwd,
        priority: "high",
        requiredModel,
        requiredConversationId: args.conversationId || null,
        boundConversationId: args.conversationId || null,
        permissions: preflight.consolidatedPermissionChecklist,
        metadata: {
          requestedBackend: backend,
          deliveryMode: preflight.deliveryMode,
          requiredModel,
          requiredConversationId: args.conversationId || null,
          writeRoots: effectiveWriteRoots,
          readRoots: effectiveReadRoots,
        },
      });
    } else {
      // Verify that requested model/conversation matches the existing bound task
      bridgeDb.verifyAndBindTask({
        taskId: taskRecord.id,
        actualModel: requestedModel || taskRecord.actual_model,
        conversationId: args.conversationId || taskRecord.bound_conversation_id,
        modelSource: "antigravity_exec_request",
        strictModel: Boolean(requiredModel && requestedModel),
      });
      taskRecord = bridgeDb.getTaskById(taskRecord.id);
    }

    const lease = bridgeDb.grantTaskLease({
      taskId: taskRecord.id,
      agent: "antigravity",
      permissions: preflight.consolidatedPermissionChecklist,
      preflight,
    });

    const effectiveReqModel =
      requiredModel || taskRecord.required_model || null;
    if (args.reuseWarmSession && isBlindIsolatedTask(taskRecord, execution)) {
      throw new Error("Warm session reuse is prohibited on blind-isolated or independent tasks.");
    }
    const explicitConvId =
      args.conversationId ||
      taskRecord.bound_conversation_id ||
      taskRecord.required_conversation_id ||
      null;
    const attemptId = `attempt-${crypto.randomUUID().slice(0, 12)}`;
    const warmHit =
      !explicitConvId && args.reuseWarmSession
        ? bridgeDb.findWarmReusableSession({
            agent: "antigravity",
            cwd,
            model: effectiveReqModel,
            excludeTaskId: taskRecord.id,
            reserveForTaskId: taskRecord.id,
            attemptId,
            customAliases,
          })
        : null;
    const effectiveConvId = explicitConvId || warmHit?.sessionId || null;

    // 3. Try CLI (`agy`) if requested or auto
    if (backend === "cli" || backend === "auto") {
      const agyBin = resolveBinary("agy", "AGY_BIN");
      if (agyBin) {
        const existingPrefix = effectiveConvId
          ? bridgeDb.resolveSessionPrefixContract({
              taskId: taskRecord.id,
              agent: "antigravity",
              sessionId: effectiveConvId,
            }) || warmHit?.prefixContract || null
          : null;
        const effectiveDeliveryMode =
          args.deliveryMode ||
          taskRecord?.metadata?.deliveryMode ||
          existingPrefix?.deliveryMode ||
          preflight.deliveryMode;
        const effectiveSandbox =
          args.sandbox !== undefined
            ? args.sandbox !== false
            : existingPrefix?.sandbox !== false;
        const effectiveEffort = args.effort ?? existingPrefix?.effort ?? null;
        const finalReadRoots =
          args.readRoots ||
          (effectiveReadRoots.length > 0 ? effectiveReadRoots : existingPrefix?.readRoots || []);
        const finalWriteRoots =
          args.writeRoots ||
          (effectiveWriteRoots.length > 0 ? effectiveWriteRoots : existingPrefix?.writeRoots || []);
        const finalForbidden =
          args.forbiddenOperations ||
          (preflight.consolidatedPermissionChecklist.forbiddenOperations?.length > 0
            ? preflight.consolidatedPermissionChecklist.forbiddenOperations
            : existingPrefix?.forbiddenOperations || []);

        const prefixContract = {
          model: effectiveReqModel,
          effort: effectiveEffort,
          sandbox: effectiveSandbox,
          cwd,
          deliveryMode: effectiveDeliveryMode,
          readRoots: finalReadRoots,
          writeRoots: finalWriteRoots,
          forbiddenOperations: finalForbidden,
        };

        bridgeDb.claimTask({
          taskId: taskRecord.id,
          agent: "antigravity",
          conversationId: effectiveConvId,
        });
        bridgeDb.recordSessionPrefixContract({
          taskId: taskRecord.id,
          agent: "antigravity",
          sessionId: effectiveConvId,
          contract: prefixContract,
        });

        const cliArgs = buildAgyCliArgs({
          prompt: args.prompt,
          model: effectiveReqModel,
          conversationId: effectiveConvId,
          effort: effectiveEffort,
          sandbox: effectiveSandbox,
          cwd,
          deliveryMode: effectiveDeliveryMode,
          readRoots: finalReadRoots,
          writeRoots: finalWriteRoots,
          forbiddenOperations: finalForbidden,
        });

        const cacheReuse = {
          resumed: Boolean(effectiveConvId),
          reusedWarmSession: Boolean(warmHit?.sessionId),
          sessionId: effectiveConvId,
          ...(warmHit ? { idleMs: warmHit.ageMs } : {}),
        };

        if (args.waitForCompletion === false && !execution) {
          return launchDetachedCliExecution({
            dbPath: bridgeDb.dbPath,
            agent: "antigravity",
            callerAgent: caller,
            taskId: taskRecord.id,
            attemptId,
            command: agyBin,
            cliArgs,
            cwd,
            prompt: args.prompt,
            timeoutMs,
            resumeSessionId: effectiveConvId,
            requiredModel: effectiveReqModel,
            effectiveModel: effectiveReqModel,
            strictModel,
            customAliases,
            captureCommandEvidence: args.captureCommandEvidence === true,
            completeTaskOnExit: Boolean(args.completeTaskOnExit),
            autoWakeup: args.autoWakeup === true,
            prefixContract,
            binding: taskRecord.binding,
            cacheReuse,
          });
        }

        let cliRes;
        try {
          cliRes = await runCommand({
            command: agyBin,
            args: cliArgs,
            cwd,
            timeoutMs,
          });
        } finally {
          bridgeDb.clearTaskInFlightSession({ taskId: taskRecord.id, attemptId });
        }

        const runtimeMeta = parseCliRuntimeMetadata(cliRes.stdout, cliRes.stderr, {
          captureCommandEvidence: args.captureCommandEvidence === true,
        });
        const actualModel = runtimeMeta.actualModel || null;
        const actualConvId = runtimeMeta.conversationId || effectiveConvId || null;

        if (runtimeMeta.deniedActions.length || (runtimeMeta.terminalStatus && runtimeMeta.terminalStatus !== "SUCCESS")) {
          const errorCode = runtimeMeta.deniedActions.length ? "CLI_PERMISSION_DENIED" : "CLI_TURN_FAILED";
          const error = runtimeMeta.deniedActions.length
            ? "The CLI denied one or more tool actions; a zero exit code does not establish execution."
            : `The CLI reported terminal status ${runtimeMeta.terminalStatus}.`;
          bridgeDb.updateTaskPhase({ taskId: taskRecord.id, phase: "awaiting_revision", error });
          return { ok: false, agent: "antigravity", backend: "cli", taskId: taskRecord.id,
            errorCode, error, retryable: false, deniedActions: runtimeMeta.deniedActions,
            actualModel, conversationId: actualConvId, durationMs: cliRes.durationMs };
        }

        // Check for deterministic tool compatibility errors (e.g. `unsupported_tool: write_file`)
        if (runtimeMeta.toolErrorCount > 0) {
          const firstToolErr = runtimeMeta.toolErrors[0];
          const updated = bridgeDb.updateTaskPhase({
            taskId: taskRecord.id,
            phase: "awaiting_revision",
            error: `Unsupported tool '${firstToolErr.tool}' called during CLI execution. Use bridge_submit_patch instead.`,
          });
          return {
            ok: false,
            fatal: true,
            agent: "antigravity",
            backend: "cli",
            errorCode: "UNSUPPORTED_TOOL_DETERMINISTIC",
            retryable: false,
            failedTool: firstToolErr.tool,
            fallbackDeliveryRoute: {
              tool: "bridge_submit_patch",
              artifactKinds: ["unified_diff", "baseline_copy"],
              guidance: preflight.deliveryGuidance,
            },
            binding: updated.binding,
            taskPhase: {
              phase: updated.phase,
              phaseLabel: updated.phase_label,
            },
            durationMs: cliRes.durationMs,
          };
        }

        if (cliRes.ok) {
          // Strictly verify runtime model metadata if requiredModel is set
          if (effectiveReqModel && strictModel) {
            const modelCheck = verifyModelMatch(
              effectiveReqModel,
              actualModel,
              runtimeMeta.modelVerifiedBy || "cli_output_missing_init_metadata",
              { customAliases }
            );
            if (!modelCheck.ok) {
              const updated = bridgeDb.updateTaskPhase({
                taskId: taskRecord.id,
                phase: "awaiting_revision",
                error: modelCheck.error,
              });
              return {
                ok: false,
                fatal: true,
                agent: "antigravity",
                backend: "cli",
                errorCode: modelCheck.code,
                error: modelCheck.error,
                retryable: false,
                binding: {
                  ...updated.binding,
                  actualModel,
                  modelMatched: false,
                  modelVerifiedBy: runtimeMeta.modelVerifiedBy,
                },
                taskPhase: {
                  phase: updated.phase,
                  phaseLabel: updated.phase_label,
                },
                durationMs: cliRes.durationMs,
              };
            }
          }

          bridgeDb.verifyAndBindTask({
            taskId: taskRecord.id,
            actualModel: actualModel || null,
            conversationId: actualConvId,
            modelSource: runtimeMeta.modelVerifiedBy || "cli_flag",
            strictModel: false,
          });
          bridgeDb.recordSessionPrefixContract({
            taskId: taskRecord.id,
            agent: "antigravity",
            sessionId: actualConvId,
            contract: prefixContract,
          });

          bridgeDb.recordSession({
            agent: "antigravity",
            externalSessionId: actualConvId,
            model: actualModel || effectiveReqModel || null,
            cwd,
            lastPrompt: args.prompt,
            lastResponse: runtimeMeta.responseText || cliRes.stdout,
          });

          const wakeupRoute =
            args.autoWakeup === true && !args.completeTaskOnExit && actualConvId
              ? bridgeDb.configureWakeupRoute({
                  taskId: taskRecord.id,
                  toAgent: "antigravity",
                  targetSessionId: actualConvId,
                  driver: "agy_cli",
                  model: actualModel || null,
                  effort: effectiveEffort || null,
                  cwd,
                  enabled: true,
                })
              : null;

          // Crucial [P1]: CLI RC0 does NOT mean overall task is completed unless completeTaskOnExit is true!
          let finalTask;
          if (args.completeTaskOnExit) {
            finalTask = bridgeDb.completeTask({
              taskId: taskRecord.id,
              status: "completed",
              result: runtimeMeta.responseText || cliRes.stdout,
              sessionId: actualConvId,
              model: actualModel || null,
              ...nativeWorkRunCompletion(execution, "antigravity", actualConvId, args.evidenceRefs),
            });
          } else {
            const currentTask = bridgeDb.getTaskById(taskRecord.id);
            const hasDeliveredPatches = currentTask.delivery_version > 0;
            const nextPhase = hasDeliveredPatches
              ? "awaiting_validation"
              : "cli_turn_ended";
            finalTask = bridgeDb.updateTaskPhase({
              taskId: taskRecord.id,
              phase: nextPhase,
              result: runtimeMeta.responseText || cliRes.stdout,
            });
          }

          return {
            ok: true,
            agent: "antigravity",
            backend: "cli",
            taskId: taskRecord.id,
            cliTurnCompleted: true,
            ...(args.captureCommandEvidence ? { commandEvidence: runtimeMeta.commandEvidence } : {}),
            taskCompleted: finalTask.status === "completed",
            ...(execution && args.completeTaskOnExit ? { workRunReceipt: finalTask } : {}),
            taskPhase: {
              phase: finalTask.phase,
              phaseLabel: finalTask.phase_label,
            },
            binding: {
              ...finalTask.binding,
              modelVerifiedBy:
                runtimeMeta.modelVerifiedBy || "unverified",
            },
            lease: bridgeDb.getTaskLease(taskRecord.id),
            ...(wakeupRoute ? { wakeupRoute } : {}),
            ...(runtimeMeta.cacheUsage ? { usage: runtimeMeta.cacheUsage } : {}),
            cacheReuse: { ...cacheReuse, sessionId: actualConvId },
            response: runtimeMeta.responseText || cliRes.stdout,
            durationMs: cliRes.durationMs,
          };
        } else {
          // Classify CLI failure into distinct categories (sandbox bind vs permission vs tool vs ssh) [P2]
          const errClass = classifyExecutionError(
            cliRes.stderr || cliRes.error || "",
            cliRes.stdout || ""
          );

          if (
            backend === "cli" ||
            errClass.category === "UNSUPPORTED_TOOL_DETERMINISTIC" ||
            errClass.category === "CLI_ARGUMENT_OR_MODEL_ERROR"
          ) {
            const updated = bridgeDb.updateTaskPhase({
              taskId: taskRecord.id,
              phase: "awaiting_revision",
              error: errClass.message,
            });
            return {
              ok: false,
              fatal: errClass.deterministic,
              agent: "antigravity",
              backend: "cli",
              taskId: taskRecord.id,
              errorCode: errClass.category,
              retryable: errClass.retryable,
              errorClassification: errClass,
              binding: updated.binding,
              taskPhase: {
                phase: updated.phase,
                phaseLabel: updated.phase_label,
              },
              stderr: cliRes.stderr || undefined,
              durationMs: cliRes.durationMs,
            };
          }
        }
      } else if (backend === "cli") {
        const error = "Antigravity CLI ('agy') not found on PATH or AGY_BIN.";
        bridgeDb.updateTaskPhase({ taskId: taskRecord.id, phase: "awaiting_revision", error });
        return { ok: false, backend: "cli", taskId: taskRecord.id,
          errorCode: "CLI_UNAVAILABLE", error, retryable: false };
      }
    }

    // 4. Try Python SDK if requested or auto
    if (backend === "sdk" || backend === "auto") {
      const hasSdk = await checkPythonSdk();
      if (hasSdk) {
        bridgeDb.claimTask({
          taskId: taskRecord.id,
          agent: "antigravity",
          conversationId: effectiveConvId,
        });
        const sdkRes = await runViaPythonSdk({
          prompt: args.prompt,
          model: effectiveReqModel,
          conversationId: effectiveConvId,
          systemInstructions: args.systemInstructions,
          enableWriteCapabilities: args.enableWriteCapabilities,
          cwd,
          timeoutMs,
        });

        if (sdkRes.ok) {
          if (effectiveReqModel && strictModel) {
            const modelCheck = verifyModelMatch(
              effectiveReqModel,
              sdkRes.actualModel,
              "python_sdk_runtime",
              { customAliases }
            );
            if (!modelCheck.ok) {
              const updated = bridgeDb.updateTaskPhase({
                taskId: taskRecord.id,
                phase: "awaiting_revision",
                error: modelCheck.error,
              });
              return {
                ok: false,
                fatal: true,
                agent: "antigravity",
                backend: "sdk",
                errorCode: modelCheck.code,
                error: modelCheck.error,
                retryable: false,
                binding: updated.binding,
              };
            }
          }

          bridgeDb.verifyAndBindTask({
            taskId: taskRecord.id,
            actualModel: sdkRes.actualModel || null,
            conversationId: sdkRes.conversationId || null,
            modelSource: "python_sdk_runtime",
            strictModel: false,
          });

          const finalTask = args.completeTaskOnExit
            ? bridgeDb.completeTask({
                taskId: taskRecord.id,
                status: "completed",
                result: sdkRes.response,
                sessionId: sdkRes.conversationId || null,
                model: sdkRes.actualModel || null,
                ...nativeWorkRunCompletion(execution, "antigravity", sdkRes.conversationId, args.evidenceRefs),
              })
            : bridgeDb.updateTaskPhase({
                taskId: taskRecord.id,
                phase: "cli_turn_ended",
                result: sdkRes.response,
              });

          return {
            ok: true,
            agent: "antigravity",
            backend: "sdk",
            taskId: taskRecord.id,
            cliTurnCompleted: true,
            taskCompleted: finalTask.status === "completed",
            ...(execution && args.completeTaskOnExit ? { workRunReceipt: finalTask } : {}),
            taskPhase: {
              phase: finalTask.phase,
              phaseLabel: finalTask.phase_label,
            },
            binding: finalTask.binding,
            response: sdkRes.response,
            durationMs: sdkRes.durationMs,
          };
        } else if (backend === "sdk") {
          return sdkRes;
        }
      } else if (backend === "sdk") {
        throw new Error(
          "Python package 'google-antigravity' is not installed in python3."
        );
      }
    }

    if (backend !== "bridge") return { ok: false, taskId: taskRecord.id, error: "Selected backend unavailable; no provider or backend fallback was performed" };

    // 5. Route through the active Antigravity session bridge (Task + Inbox notification)
    const msg = bridgeDb.sendMessage({
      fromAgent: caller,
      toAgent: "antigravity",
      taskId: taskRecord.id,
      threadId: `example-${taskRecord.id}`,
      subject: `Task Dispatch [${taskRecord.id.slice(0, 8)}]${effectiveReqModel ? ` (requiredModel: ${effectiveReqModel})` : ""}`,
      content: args.prompt,
      metadata: {
        taskId: taskRecord.id,
        requiredModel: effectiveReqModel,
        requiredConversationId: effectiveConvId,
        cwd,
        type: "task_request",
        doNotRetryTools: preflight.doNotRetryTools,
        recommendedDeliveryMode: preflight.recommendedDeliveryMode,
      },
    });

    if (args.waitForCompletion) {
      const completedTask = await bridgeDb.waitForTask({
        taskId: taskRecord.id,
        timeoutMs,
      });
      return {
        ok: completedTask?.status === "completed",
        agent: "antigravity",
        backend: "bridge",
        taskId: taskRecord.id,
        binding: completedTask?.binding,
        taskPhase: {
          phase: completedTask?.phase,
          phaseLabel: completedTask?.phase_label,
        },
        receipt: {
          messageId: msg.id,
          seq: msg.seq,
          actualFromAgent: msg.from_agent,
          actualToAgent: msg.to_agent,
        },
        task: completedTask,
        response: completedTask?.result || null,
      };
    }

    const refreshedTask = bridgeDb.getTaskById(taskRecord.id);
    return {
      ok: true,
      agent: "antigravity",
      backend: "bridge",
      queuedInBridge: true,
      taskId: taskRecord.id,
      binding: refreshedTask.binding,
      taskPhase: {
        phase: refreshedTask.phase,
        phaseLabel: refreshedTask.phase_label,
      },
      preflight,
      lease,
      receipt: {
        messageId: msg.id,
        seq: msg.seq,
        actualFromAgent: msg.from_agent,
        actualToAgent: msg.to_agent,
        threadId: msg.thread_id,
      },
      note:
        "Task, model/conversation binding, and upfront permission lease registered in the shared bridge. Active Antigravity session can claim via `bridge_claim_task` and deliver structured diffs via `bridge_submit_patch`.",
    };
  }
);

// =============================================================================
// Tool 2: antigravity_ask
// =============================================================================
server.registerTool(
  {
    name: "antigravity_ask",
    description: "Send a question/message to the active Antigravity session with delivery receipt.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        question: {
          type: "string",
          description: "Question or message content for Antigravity.",
        },
        taskId: {
          type: "string",
          description: "Optional bound task ID.",
        },
        subject: {
          type: "string",
          description: "Optional short subject.",
        },
        fromAgent: {
          type: "string",
          enum: ["codex", "claude-code"],
          description: `Sender agent (defaults to '${defaultCaller}').`,
        },
        contextKey: {
          type: "string",
          description: "Optional shared context key to reference.",
        },
        waitForReply: {
          type: "boolean",
          description: "Wait for Antigravity to reply to this message (default: false).",
        },
        timeoutMs: {
          type: "number",
          description: "Timeout in milliseconds when waitForReply is true (default: 60000).",
        },
      },
      required: ["question"],
    },
  },
  async (args) => {
    const task = args.taskId ? bridgeDb.getTaskById(args.taskId) : null;
    if (task?.metadata?.workRun || task?.metadata?.workRunBinding) {
      throw new Error("Work run questions require the run's authenticated member messaging tool.");
    }
    const sent = bridgeDb.sendMessage({
      fromAgent: args.fromAgent || defaultCaller,
      toAgent: "antigravity",
      taskId: args.taskId || null,
      subject: args.subject || "Question from peer agent",
      content: args.question,
      metadata: {
        contextKey: args.contextKey || null,
        taskId: args.taskId || null,
      },
    });

    const receipt = {
      messageId: sent.id,
      seq: sent.seq,
      actualFromAgent: sent.from_agent,
      actualToAgent: sent.to_agent,
      threadId: sent.thread_id,
      taskId: sent.task_id,
      deliveredAt: sent.created_at,
    };

    if (args.waitForReply) {
      const reply = await bridgeDb.waitForReply({
        messageId: sent.id,
        timeoutMs: args.timeoutMs || 60_000,
      });
      return {
        ok: Boolean(reply),
        receipt,
        sentMessage: sent,
        replyReceived: Boolean(reply),
        reply,
      };
    }

    return {
      ok: true,
      receipt,
      sentMessage: sent,
    };
  }
);

// =============================================================================
// Tool 3: antigravity_report_result
// =============================================================================
server.registerTool(
  {
    name: "antigravity_report_result",
    description: "Report findings/handoff back to a peer and update unified task phase.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        summary: {
          type: "string",
          description: "Summary of work completed or validation handoff notes.",
        },
        taskId: {
          type: "string",
          description: "Optional task ID from the shared bridge.",
        },
        phase: {
          type: "string",
          enum: [
            "patch_delivered",
            "awaiting_validation",
            "awaiting_review",
            "awaiting_revision",
            "completed",
            "failed",
          ],
          description:
            "Target lifecycle phase (default: 'awaiting_validation' if completeTask is false, 'completed' if completeTask is true).",
        },
        completeTask: {
          type: "boolean",
          description:
            "If true, mark the overall task as completed and revoke its temporary permission lease (default: false).",
        },
        toAgent: {
          type: "string",
          enum: ["antigravity", "codex", "claude-code"],
          description: "Explicit recipient agent (defaults to task creator or 'antigravity').",
        },
        fromAgent: {
          type: "string",
          enum: ["antigravity", "codex", "claude-code"],
          description: `Reporting agent (defaults to '${defaultCaller}').`,
        },
        model: {
          type: "string",
          description: "Optional model ID verification.",
        },
        conversationId: {
          type: "string",
          description: "Optional conversation ID verification.",
        },
        contextKey: {
          type: "string",
          description: "Optional shared context key under which to save detailed artifact.",
        },
        artifactContent: {
          type: "string",
          description: "Optional detailed artifact content to store under `contextKey`.",
        },
      },
      required: ["summary"],
    },
  },
  async (args) => {
    const reporter = args.fromAgent || defaultCaller;
    let updatedTask = null;
    let targetRecipient = args.toAgent || null;

    if (args.taskId) {
      const existing = bridgeDb.getTaskById(args.taskId);
      if (existing?.metadata?.workRun || existing?.metadata?.workRunBinding) {
        throw new Error("Work run deliveries require an authenticated work run receipt.");
      }
      if (existing && !targetRecipient) {
        targetRecipient =
          reporter === existing.assigned_to
            ? existing.from_agent
            : existing.assigned_to;
      }

      if (args.model || args.conversationId) {
        bridgeDb.verifyAndBindTask({
          taskId: args.taskId,
          actualModel: args.model || null,
          conversationId: args.conversationId || null,
          modelSource: "report_result",
        });
      }

      if (args.completeTask || args.phase === "completed" || args.phase === "failed") {
        updatedTask = bridgeDb.completeTask({
          taskId: args.taskId,
          status: args.phase === "failed" ? "failed" : "completed",
          phase: args.phase || "completed",
          result: args.summary,
          sessionId: args.conversationId || null,
          model: args.model || null,
        });
      } else {
        updatedTask = bridgeDb.updateTaskPhase({
          taskId: args.taskId,
          phase: args.phase || "awaiting_validation",
          result: args.summary,
        });
      }
    }

    if (!targetRecipient || targetRecipient === reporter) {
      targetRecipient = reporter === "antigravity" ? "codex" : "antigravity";
    }

    let savedContext = null;
    if (args.contextKey && args.artifactContent) {
      savedContext = bridgeDb.setContext({
        key: args.contextKey,
        value: args.artifactContent,
        updatedBy: reporter,
        contentType: "text/markdown",
        description: `Artifact reported by ${reporter}`,
      });
    }

    const message = bridgeDb.sendMessage({
      fromAgent: reporter,
      toAgent: targetRecipient,
      taskId: args.taskId || null,
      subject: `Result Report from ${reporter}${args.taskId ? ` [Task ${args.taskId.slice(0, 8)}]` : ""}`,
      content: args.summary,
      metadata: {
        taskId: args.taskId || null,
        contextKey: args.contextKey || null,
        phase: updatedTask?.phase || args.phase || "awaiting_validation",
        phaseLabel: updatedTask?.phase_label || null,
      },
    });

    return {
      ok: true,
      reportedBy: reporter,
      receipt: {
        messageId: message.id,
        seq: message.seq,
        actualFromAgent: message.from_agent,
        actualToAgent: message.to_agent,
        threadId: message.thread_id,
        taskId: message.task_id,
      },
      taskPhase: updatedTask
        ? { phase: updatedTask.phase, phaseLabel: updatedTask.phase_label }
        : null,
      binding: updatedTask?.binding || null,
      updatedTask,
      savedContext: savedContext
        ? { key: savedContext.key, updated_at: savedContext.updated_at }
        : null,
    };
  }
);

// =============================================================================
// Tool 4: antigravity_status
// =============================================================================
server.registerTool(
  {
    name: "antigravity_status",
    description: "Check Antigravity CLI/SDK/app availability, cursor, and active tasks/inbox.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  async () => {
    const agyBin = resolveBinary("agy", "AGY_BIN");
    const hasSdk = await checkPythonSdk();
    const macAppInstalled = fs.existsSync("/Applications/Antigravity.app");

    return {
      ok: true,
      agent: "antigravity",
      cliInstalled: Boolean(agyBin),
      cliPath: agyBin,
      pythonSdkInstalled: hasSdk,
      macAppInstalled,
      bridgeDbPath: bridgeDb.dbPath,
      currentCursor: bridgeDb.getCurrentSeq(),
      latestSession: bridgeDb.getLatestSession("antigravity"),
      activeTasksForAntigravity: bridgeDb.listTasks({
        assignedTo: "antigravity",
      }),
      unreadMessagesForAntigravity: bridgeDb.readMessages({
        toAgent: "antigravity",
        unreadOnly: true,
        markAsRead: false,
      }),
    };
  }
);

// Register shared bidirectional bridge tools
registerBridgeTools(server, bridgeDb, {
  defaultCaller,
  defaultTarget: "antigravity",
});

server.start();
