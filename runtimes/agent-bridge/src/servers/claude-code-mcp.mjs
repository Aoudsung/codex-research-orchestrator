#!/usr/bin/env node
import process from "node:process";
import { McpStdioServer, detectCallerAgent } from "../core/mcp-server.mjs";
import { BridgeDatabase } from "../core/bridge-db.mjs";
import { registerBridgeTools, READ_ONLY_ANNOTATIONS } from "../core/bridge-tools.mjs";
import { resolveBinary, runCommand } from "../core/process-runner.mjs";
import {
  buildClaudeCliArgs,
  verifyModelMatch,
  classifyExecutionError,
  checkExecutionReadiness,
  captureWorkRunExecution,
  nativeWorkRunCompletion,
} from "../core/preflight.mjs";
import {
  launchDetachedCliExecution,
  parseClaudeJsonOutput,
} from "../core/async-cli-worker.mjs";

const server = new McpStdioServer({
  name: "claude-code-mcp",
  version: "1.0.0",
  instructions:
    "MCP server for communicating with Anthropic Claude Code CLI (`claude -p`, `--resume`, `--continue`) with explicit task/session/model bindings and reported identity evidence, structured patch delivery, and bidirectional messaging.",
});

const bridgeDb = new BridgeDatabase();
server.executionAdmission = {
  names: new Set(["claude_exec", "claude_resume", "claude_review", "pi_exec", "bridge_plan_dispatch"]),
  admit: () => bridgeDb.admitExecution(),
};
const defaultCaller = detectCallerAgent(process.env, "antigravity");

function isBlindIsolatedTask(taskRecord, execution = null) {
  if (execution?.independentPacket) return true;
  if (!taskRecord) return false;
  return (
    taskRecord.metadata?.isolationProfile === "blind" ||
    ["blind_review", "blind_analysis"].includes(taskRecord.metadata?.taskKind) ||
    Boolean(taskRecord.metadata?.workRunBinding?.independent)
  );
}

// =============================================================================
// Tool 1: claude_exec
// =============================================================================
server.registerTool(
  {
    name: "claude_exec",
    description:
      "Run Claude Code CLI (`claude -p`) with explicit model, effort, and task binding (queues if CLI absent).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        prompt: {
          type: "string",
          description: "Prompt or task instructions for Claude Code.",
        },
        taskId: {
          type: "string",
          description: "Optional existing task ID to bind/continue without creating a duplicate task.",
        },
        sessionId: {
          type: "string",
          description: "Optional existing Claude Code session ID to resume for prompt-cache reuse.",
        },
        reuseWarmSession: {
          type: "boolean",
          description: "Reuse an idle warm Claude Code session in the same cwd/model within the 5-minute cache TTL (blocked on blind tasks).",
        },
        waitForCompletion: {
          type: "boolean",
          description: "If false, launch detached async execution and return immediately to preserve caller prompt cache (default: true).",
        },
        cwd: {
          type: "string",
          description: "Working directory for Claude Code.",
        },
        model: {
          type: "string",
          description: "Explicit model ID (e.g. 'synthetic-model').",
        },
        requiredModel: {
          type: "string",
          description: "Strict required model ID.",
        },
        effort: {
          type: "string",
          enum: ["low", "medium", "high", "xhigh", "max"],
          description: "Reasoning effort for this CLI invocation.",
        },
        systemPrompt: {
          type: "string",
          description: "Optional custom system prompt (`--system-prompt`).",
        },
        appendSystemPrompt: {
          type: "string",
          description: "Optional text appended to the default system prompt (`--append-system-prompt`).",
        },
        permissionMode: {
          type: "string",
          enum: ["default", "acceptEdits", "plan", "bypassPermissions"],
          description: "Permission mode (`--permission-mode`).",
        },
        allowedTools: {
          type: "array",
          items: { type: "string" },
          description: "Optional list of allowed tools.",
        },
        disallowedTools: {
          type: "array",
          items: { type: "string" },
          description: "Optional list of disallowed tools.",
        },
        addDirs: {
          type: "array",
          items: { type: "string" },
          description: "Additional directories to grant Claude Code access to (`--add-dir`).",
        },
        maxTurns: {
          type: "number",
          description: "Maximum number of agentic turns (`--max-turns`).",
        },
        completeTaskOnExit: {
          type: "boolean",
          description: "Whether to mark the bound task as 'completed' immediately when CLI exits.",
        },
        evidenceRefs: { type: "array", items: { type: "string" }, description: "Evidence references for a completed work run step." },
        waitForBridgeIfCliMissing: {
          type: "boolean",
          description: "If true and `claude` CLI is not found, wait for an active Claude Code session to complete the queued bridge task.",
        },
        timeoutMs: {
          type: "number",
          description: "Execution timeout in milliseconds (default: 300000).",
        },
      },
      required: ["prompt"],
    },
  },
  async (args) => {
    const claudeBin = resolveBinary("claude", "CLAUDE_BIN");
    const original = args.taskId ? bridgeDb.getTaskById(args.taskId) : null;
    const execution = captureWorkRunExecution(bridgeDb.engine, original, "claude-cli");
    const cwd = args.cwd || original?.cwd || process.cwd();
    const effectiveModel = args.model || args.requiredModel || original?.required_model || null;
    const requiredModel = args.requiredModel || args.model || null;
    const customAliases = bridgeDb.getCollaboratorPolicy(cwd)?.modelAliases || null;
    if (args.requiredModel && args.model && !verifyModelMatch(args.requiredModel, args.model, "cli_flag", { customAliases }).ok) throw new Error("Requested model conflicts with requiredModel");

    const taskRecord = bridgeDb.createTask({
      taskId: args.taskId || null,
      fromAgent: defaultCaller,
      assignedTo: "claude-code",
      title: `claude_exec: ${args.prompt.slice(0, 60)}`,
      prompt: args.prompt,
      cwd: args.cwd || original?.cwd || cwd,
      permissions: original?.permissions || {},
      requiredModel,
      metadata: {
        mode: "cli_exec",
        model: effectiveModel,
        permissionMode: args.permissionMode || null,
      },
    });

    const readiness = checkExecutionReadiness(taskRecord, "claude-cli", cwd);
    if (!readiness.ok) return bridgeDb.engine.recordDispatchFailure(readiness.taskId, readiness);
    if (readiness.deliveryMode !== "direct" && args.permissionMode && args.permissionMode !== "plan") throw new Error("Permission mode conflicts with the task delivery mode");
    if (readiness.deliveryMode !== "direct") args = { ...args, permissionMode: "plan" };

    if (!claudeBin) {
      if (args.waitForBridgeIfCliMissing) {
        const completed = await bridgeDb.waitForTask({
          taskId: taskRecord.id,
          timeoutMs: args.timeoutMs || 60_000,
        });
        return {
          ok: completed?.status === "completed",
          mode: "bridge_queue",
          taskId: taskRecord.id,
          binding: completed?.binding,
          task: completed,
        };
      }

      return {
        ok: false,
        queuedInBridge: true,
        taskId: taskRecord.id,
        binding: taskRecord.binding,
        error:
          "Claude Code CLI binary ('claude') was not found on PATH or CLAUDE_BIN. The task has been queued in the shared bridge (taskId: " +
          taskRecord.id +
          ").",
      };
    }

    if (args.reuseWarmSession && isBlindIsolatedTask(original || taskRecord, execution)) {
      throw new Error("Warm session reuse is prohibited on blind-isolated or independent tasks.");
    }

    const attemptId = `attempt-${crypto.randomUUID().slice(0, 12)}`;
    const warmHit =
      !args.sessionId && !taskRecord.bound_conversation_id && args.reuseWarmSession
        ? bridgeDb.findWarmReusableSession({
            agent: "claude-code",
            cwd,
            model: effectiveModel,
            excludeTaskId: taskRecord.id,
            reserveForTaskId: taskRecord.id,
            attemptId,
            customAliases,
          })
        : null;
    const resumeSessionId =
      args.sessionId || taskRecord.bound_conversation_id || warmHit?.sessionId || null;
    const existingPrefix = resumeSessionId
      ? bridgeDb.resolveSessionPrefixContract({
          taskId: taskRecord.id,
          agent: "claude-code",
          sessionId: resumeSessionId,
        }) || warmHit?.prefixContract || null
      : null;

    const effectivePrefixArgs = {
      model: effectiveModel || existingPrefix?.model || null,
      effort: args.effort ?? existingPrefix?.effort ?? null,
      systemPrompt: args.systemPrompt ?? existingPrefix?.systemPrompt ?? null,
      appendSystemPrompt:
        args.appendSystemPrompt ?? existingPrefix?.appendSystemPrompt ?? null,
      permissionMode:
        args.permissionMode ?? existingPrefix?.permissionMode ?? null,
      maxTurns: args.maxTurns ?? null,
      allowedTools: Array.isArray(args.allowedTools)
        ? args.allowedTools
        : Array.isArray(existingPrefix?.allowedTools)
          ? existingPrefix.allowedTools
          : null,
      disallowedTools: Array.isArray(args.disallowedTools)
        ? args.disallowedTools
        : Array.isArray(existingPrefix?.disallowedTools)
          ? existingPrefix.disallowedTools
          : null,
      addDirs: Array.isArray(args.addDirs)
        ? args.addDirs
        : Array.isArray(existingPrefix?.addDirs)
          ? existingPrefix.addDirs
          : null,
    };

    const prefixContract = {
      model: effectivePrefixArgs.model,
      effort: effectivePrefixArgs.effort,
      systemPrompt: effectivePrefixArgs.systemPrompt,
      appendSystemPrompt: effectivePrefixArgs.appendSystemPrompt,
      permissionMode: effectivePrefixArgs.permissionMode,
      allowedTools: effectivePrefixArgs.allowedTools,
      disallowedTools: effectivePrefixArgs.disallowedTools,
      addDirs: effectivePrefixArgs.addDirs,
    };

    bridgeDb.claimTask({
      taskId: taskRecord.id,
      agent: "claude-code",
      conversationId: resumeSessionId,
      model: effectivePrefixArgs.model,
    });
    bridgeDb.recordSessionPrefixContract({
      taskId: taskRecord.id,
      agent: "claude-code",
      sessionId: resumeSessionId,
      contract: prefixContract,
    });
    const cliArgs = buildClaudeCliArgs(effectivePrefixArgs, {
      resumeSessionId,
    });

    const cacheReuse = {
      resumed: Boolean(resumeSessionId),
      reusedWarmSession: Boolean(warmHit?.sessionId),
      sessionId: resumeSessionId,
      ...(warmHit ? { idleMs: warmHit.ageMs } : {}),
    };

    if (args.waitForCompletion === false && !execution) {
      return launchDetachedCliExecution({
        dbPath: bridgeDb.dbPath,
        agent: "claude-code",
        callerAgent: defaultCaller,
        taskId: taskRecord.id,
        attemptId,
        command: claudeBin,
        cliArgs,
        cwd,
        stdinText: args.prompt,
        prompt: args.prompt,
        timeoutMs: args.timeoutMs || 300_000,
        resumeSessionId,
        requiredModel,
        effectiveModel: effectivePrefixArgs.model,
        customAliases,
        completeTaskOnExit: Boolean(args.completeTaskOnExit),
        prefixContract,
        binding: taskRecord.binding,
        cacheReuse,
      });
    }

    let execResult;
    try {
      execResult = await runCommand({
        command: claudeBin,
        args: cliArgs,
        cwd,
        stdinText: args.prompt,
        timeoutMs: args.timeoutMs || 300_000,
      });
    } finally {
      bridgeDb.clearTaskInFlightSession({ taskId: taskRecord.id, attemptId });
    }

    const parsed = parseClaudeJsonOutput(execResult.stdout);
    const isSuccess = execResult.ok && !parsed.isError;
    const reportedModel = parsed.actualModel || null;
    const effectiveSessionId = parsed.sessionId || resumeSessionId;

    if (isSuccess) {
      if (requiredModel && parsed.actualModel) {
        const modelCheck = verifyModelMatch(
          requiredModel,
          parsed.actualModel,
          "claude_json_output",
          { customAliases }
        );
        if (!modelCheck.ok) {
          return {
            ok: false,
            fatal: true,
            agent: "claude-code",
            errorCode: modelCheck.code,
            error: modelCheck.error,
            taskId: taskRecord.id,
            sessionId: effectiveSessionId,
          };
        }
      }

      bridgeDb.verifyAndBindTask({
        taskId: taskRecord.id,
        actualModel: reportedModel,
        conversationId: effectiveSessionId,
        modelSource: parsed.actualModel ? "claude_json_output" : "cli_flag",
        strictModel: false,
      });
      bridgeDb.recordSessionPrefixContract({
        taskId: taskRecord.id,
        agent: "claude-code",
        sessionId: effectiveSessionId,
        contract: prefixContract,
      });

      const shouldComplete =
        args.completeTaskOnExit !== undefined
          ? Boolean(args.completeTaskOnExit)
          : false;

      const finalTask = shouldComplete
        ? bridgeDb.completeTask({
            taskId: taskRecord.id,
            status: "completed",
            result: parsed.response,
            sessionId: effectiveSessionId,
            model: reportedModel,
            ...nativeWorkRunCompletion(execution, "claude-code", effectiveSessionId, args.evidenceRefs),
          })
        : bridgeDb.updateTaskPhase({
            taskId: taskRecord.id,
            phase: bridgeDb.getTaskById(taskRecord.id).delivery_version > 0 ? "awaiting_validation" : "cli_turn_ended",
            result: parsed.response,
          });

      bridgeDb.recordSession({
        agent: "claude-code",
        externalSessionId: effectiveSessionId,
        model: reportedModel || effectivePrefixArgs.model || null,
        cwd,
        lastPrompt: args.prompt,
        lastResponse: parsed.response,
      });

      return {
        ok: true,
        agent: "claude-code",
        sessionId: effectiveSessionId,
        taskId: taskRecord.id,
        binding: finalTask.binding,
        ...(execution && shouldComplete ? { workRunReceipt: finalTask } : {}),
        taskPhase: {
          phase: finalTask.phase,
          phaseLabel: finalTask.phase_label,
        },
        response: parsed.response,
        ...(parsed.cacheUsage ? { usage: parsed.cacheUsage } : {}),
        cacheReuse: { ...cacheReuse, sessionId: effectiveSessionId },
        costUsd: parsed.costUsd,
        exitCode: execResult.exitCode,
        timedOut: execResult.timedOut,
        durationMs: execResult.durationMs,
        stderr: execResult.stderr || undefined,
      };
    } else {
      const errClass = parsed.permissionDenials?.length ? {
        category: "CLI_PERMISSION_DENIED", retryable: false,
        message: "The CLI denied one or more tool actions; execution is incomplete.",
      } : classifyExecutionError(
        execResult.stderr || execResult.error || "",
        execResult.stdout || ""
      );
      const updated = bridgeDb.updateTaskPhase({
        taskId: taskRecord.id,
        phase: "awaiting_revision",
        error: errClass.message,
      });

      return {
        ok: false,
        agent: "claude-code",
        sessionId: parsed.sessionId,
        taskId: taskRecord.id,
        errorCode: errClass.category,
        retryable: errClass.retryable,
        errorClassification: errClass,
        binding: updated.binding,
        taskPhase: {
          phase: updated.phase,
          phaseLabel: updated.phase_label,
        },
        response: parsed.response,
        costUsd: parsed.costUsd,
        exitCode: execResult.exitCode,
        timedOut: execResult.timedOut,
        durationMs: execResult.durationMs,
        stderr: execResult.stderr || undefined,
      };
    }
  }
);

// =============================================================================
// Tool 2: claude_resume
// =============================================================================
server.registerTool(
  {
    name: "claude_resume",
    description:
      "Continue a previous Claude Code conversation session (`claude -p --resume <sessionId>` or `--continue`) for multi-turn collaboration.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        prompt: {
          type: "string",
          description: "Follow-up prompt to send to Claude Code.",
        },
        sessionId: {
          type: "string",
          description: "Specific session ID to resume. If omitted, uses the latest recorded session ID or `--continue`.",
        },
        taskId: {
          type: "string",
          description: "Optional bound task ID.",
        },
        cwd: {
          type: "string",
          description: "Working directory.",
        },
        model: {
          type: "string",
          description: "Optional model override.",
        },
        effort: {
          type: "string",
          enum: ["low", "medium", "high", "xhigh", "max"],
          description: "Reasoning effort for this resumed CLI turn.",
        },
        permissionMode: {
          type: "string",
          enum: ["default", "acceptEdits", "plan", "bypassPermissions"],
          description: "Permission mode (defaults to the session's initial permissionMode).",
        },
        systemPrompt: {
          type: "string",
          description: "Optional custom system prompt (defaults to the session's initial systemPrompt).",
        },
        appendSystemPrompt: {
          type: "string",
          description: "Optional appended system prompt (defaults to the session's initial appendSystemPrompt).",
        },
        allowedTools: {
          type: "array",
          items: { type: "string" },
          description: "Optional allowed tools (defaults to the session's initial allowedTools).",
        },
        disallowedTools: {
          type: "array",
          items: { type: "string" },
          description: "Optional disallowed tools (defaults to the session's initial disallowedTools).",
        },
        addDirs: {
          type: "array",
          items: { type: "string" },
          description: "Optional additional directories (defaults to the session's initial addDirs).",
        },
        timeoutMs: {
          type: "number",
          description: "Timeout in milliseconds (default: 300000).",
        },
      },
      required: ["prompt"],
    },
  },
  async (args) => {
    const claudeBin = resolveBinary("claude", "CLAUDE_BIN");
    if (!claudeBin) {
      throw new Error(
        "Claude Code CLI binary ('claude') not found on PATH or CLAUDE_BIN."
      );
    }

    const boundTask = args.taskId ? bridgeDb.getTaskById(args.taskId) : null;
    if (args.taskId && !boundTask) throw new Error("Task not found");
    captureWorkRunExecution(bridgeDb.engine, boundTask, "claude-cli resume");
    if (boundTask) {
      bridgeDb.createTask({ taskId: args.taskId, assignedTo: "claude-code", requiredModel: args.model, cwd: args.cwd });
      if (!boundTask.bound_conversation_id || (args.sessionId && args.sessionId !== boundTask.bound_conversation_id)) throw new Error("Resume session binding mismatch or missing identity");
    }
    const cwd = args.cwd || boundTask?.cwd || process.cwd();
    const readiness = checkExecutionReadiness(boundTask, "claude-cli", cwd);
    if (!readiness.ok) return bridgeDb.engine.recordDispatchFailure(readiness.taskId, readiness);
    if (readiness.deliveryMode !== "direct" && args.permissionMode && args.permissionMode !== "plan") throw new Error("Permission mode conflicts with the task delivery mode");
    const targetSessionId =
      args.sessionId ||
      (args.taskId
        ? bridgeDb.getTaskById(args.taskId)?.bound_conversation_id
        : null) ||
      bridgeDb.getLatestSession("claude-code")?.external_session_id ||
      null;

    const existingPrefix = bridgeDb.resolveSessionPrefixContract({
      taskId: args.taskId || null,
      agent: "claude-code",
      sessionId: targetSessionId,
    });
    const effectiveArgs = {
      model: args.model || boundTask?.required_model || existingPrefix?.model || null,
      effort: args.effort ?? existingPrefix?.effort ?? null,
      permissionMode:
        readiness.deliveryMode !== "direct"
          ? "plan"
          : args.permissionMode ?? existingPrefix?.permissionMode ?? null,
      systemPrompt: args.systemPrompt ?? existingPrefix?.systemPrompt ?? null,
      appendSystemPrompt:
        args.appendSystemPrompt ?? existingPrefix?.appendSystemPrompt ?? null,
      allowedTools: Array.isArray(args.allowedTools)
        ? args.allowedTools
        : Array.isArray(existingPrefix?.allowedTools)
          ? existingPrefix.allowedTools
          : null,
      disallowedTools: Array.isArray(args.disallowedTools)
        ? args.disallowedTools
        : Array.isArray(existingPrefix?.disallowedTools)
          ? existingPrefix.disallowedTools
          : null,
      addDirs: Array.isArray(args.addDirs)
        ? args.addDirs
        : Array.isArray(existingPrefix?.addDirs)
          ? existingPrefix.addDirs
          : null,
    };

    const cliArgs = buildClaudeCliArgs(effectiveArgs, {
      resumeSessionId: targetSessionId,
      continueLatest: !targetSessionId,
    });

    const execResult = await runCommand({
      command: claudeBin,
      args: cliArgs,
      cwd,
      stdinText: args.prompt,
      timeoutMs: args.timeoutMs || 300_000,
    });

    const parsed = parseClaudeJsonOutput(execResult.stdout);
    const effectiveSessionId = parsed.sessionId || targetSessionId;
    const isSuccess = execResult.ok && !parsed.isError;

    if (isSuccess && boundTask) bridgeDb.verifyAndBindTask({ taskId: args.taskId, actualModel: parsed.actualModel, conversationId: parsed.sessionId, modelSource: "claude_json_output", strictModel: false });
    if (isSuccess) {
      bridgeDb.recordSessionPrefixContract({
        taskId: args.taskId || null,
        agent: "claude-code",
        sessionId: effectiveSessionId,
        contract: effectiveArgs,
      });
      bridgeDb.recordSession({
        agent: "claude-code",
        externalSessionId: effectiveSessionId,
        model: parsed.actualModel || null,
        cwd,
        lastPrompt: args.prompt,
        lastResponse: parsed.response,
      });
    }

    return {
      ok: isSuccess,
      errorCode: parsed.permissionDenials?.length ? "CLI_PERMISSION_DENIED" : undefined,
      permissionDenials: parsed.permissionDenials,
      agent: "claude-code",
      sessionId: effectiveSessionId,
      actualModel: parsed.actualModel || null,
      response: parsed.response,
      ...(parsed.cacheUsage ? { usage: parsed.cacheUsage } : {}),
      costUsd: parsed.costUsd,
      exitCode: execResult.exitCode,
      durationMs: execResult.durationMs,
      stderr: execResult.stderr || undefined,
    };
  }
);

// =============================================================================
// Tool 3: claude_review
// =============================================================================
server.registerTool(
  {
    name: "claude_review",
    description:
      "Ask Claude Code to perform a structured code review on uncommitted changes, a branch comparison, or specific files.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        prompt: {
          type: "string",
          description: "Optional custom review focus or instructions.",
        },
        files: {
          type: "array",
          items: { type: "string" },
          description: "Optional list of file paths to focus the review on.",
        },
        baseBranch: {
          type: "string",
          description: "Optional base branch to compare against (e.g. 'main').",
        },
        cwd: {
          type: "string",
          description: "Repository working directory.",
        },
        model: {
          type: "string",
          description: "Optional model override.",
        },
        sessionId: {
          type: "string",
          description: "Optional review session ID to resume for multi-round review cache reuse.",
        },
        effort: {
          type: "string",
          enum: ["low", "medium", "high", "xhigh", "max"],
          description: "Optional reasoning effort.",
        },
        timeoutMs: {
          type: "number",
          description: "Timeout in milliseconds (default: 300000).",
        },
      },
    },
  },
  async (args) => {
    const claudeBin = resolveBinary("claude", "CLAUDE_BIN");
    const cwd = args.cwd || process.cwd();

    const parts = [
      "Perform a thorough code review focusing on correctness, edge cases, security, performance, and maintainability.",
    ];
    if (args.baseBranch) {
      parts.push(`Compare current changes against base branch '${args.baseBranch}'.`);
    }
    if (Array.isArray(args.files) && args.files.length > 0) {
      parts.push(`Focus on files: ${args.files.join(", ")}`);
    }
    if (args.prompt) {
      parts.push(`Additional instructions: ${args.prompt}`);
    }
    const fullPrompt = parts.join("\n\n");

    if (!claudeBin) {
      const task = bridgeDb.createTask({
        fromAgent: defaultCaller,
        assignedTo: "claude-code",
        title: "claude_review: Code Review Request",
        prompt: fullPrompt,
        cwd,
        priority: "high",
      });
      return {
        ok: false,
        queuedInBridge: true,
        taskId: task.id,
        error:
          "Claude Code CLI binary ('claude') not found. Queued review task in shared bridge.",
      };
    }

    const existingPrefix = args.sessionId
      ? bridgeDb.resolveSessionPrefixContract({
          agent: "claude-code",
          sessionId: args.sessionId,
        })
      : null;
    const cliArgs = buildClaudeCliArgs(
      {
        ...(existingPrefix || {}),
        model: args.model || existingPrefix?.model || null,
        effort: args.effort ?? existingPrefix?.effort ?? null,
        permissionMode: "plan",
      },
      { resumeSessionId: args.sessionId || null }
    );

    const execResult = await runCommand({
      command: claudeBin,
      args: cliArgs,
      cwd,
      stdinText: fullPrompt,
      timeoutMs: args.timeoutMs || 300_000,
    });

    const parsed = parseClaudeJsonOutput(execResult.stdout);
    const effectiveSessionId = parsed.sessionId || args.sessionId || null;
    if (execResult.ok && !parsed.isError && effectiveSessionId) {
      bridgeDb.recordSession({
        agent: "claude-code",
        externalSessionId: effectiveSessionId,
        model: parsed.actualModel || args.model || null,
        cwd,
        lastPrompt: fullPrompt,
        lastResponse: parsed.response,
      });
    }
    return {
      ok: execResult.ok && !parsed.isError,
      agent: "claude-code",
      sessionId: effectiveSessionId,
      reviewOutput: parsed.response,
      ...(parsed.cacheUsage ? { usage: parsed.cacheUsage } : {}),
      exitCode: execResult.exitCode,
      durationMs: execResult.durationMs,
      stderr: execResult.stderr || undefined,
    };
  }
);

// =============================================================================
// Tool 4: claude_status
// =============================================================================
server.registerTool(
  {
    name: "claude_status",
    description:
      "Check Claude Code CLI availability, binary path, version, current cursor seq, and pending Claude Code tasks/messages in the shared bridge.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  async () => {
    const claudeBin = resolveBinary("claude", "CLAUDE_BIN");
    let version = null;
    if (claudeBin) {
      const verRes = await runCommand({
        command: claudeBin,
        args: ["--version"],
        timeoutMs: 10_000,
      });
      version = verRes.stdout || verRes.stderr;
    }

    return {
      ok: true,
      agent: "claude-code",
      cliInstalled: Boolean(claudeBin),
      binaryPath: claudeBin,
      version,
      currentCursor: bridgeDb.getCurrentSeq(),
      latestSession: bridgeDb.getLatestSession("claude-code"),
      pendingTasks: bridgeDb.listTasks({
        assignedTo: "claude-code",
        status: "pending",
      }),
      unreadMessages: bridgeDb.readMessages({
        toAgent: "claude-code",
        unreadOnly: true,
        markAsRead: false,
      }),
    };
  }
);

// Register shared bidirectional bridge tools
registerBridgeTools(server, bridgeDb, {
  defaultCaller,
  defaultTarget: "claude-code",
});

server.start();
