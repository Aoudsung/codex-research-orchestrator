#!/usr/bin/env node
import process from "node:process";
import { McpStdioServer } from "../core/mcp-server.mjs";
import { BridgeDatabase, resolveBridgeDbPath } from "../core/bridge-db.mjs";
import { registerBridgeTools } from "../core/bridge-tools.mjs";
import { DaemonRpcClient } from "../core/daemon-client.mjs";
import { WarmSessionPool } from "../runtime/warm-session-pool.mjs";

export function detectCallerAgent(env = process.env) {
  if (env.MCP_CALLER_AGENT && env.MCP_CALLER_AGENT.trim()) {
    return env.MCP_CALLER_AGENT.trim();
  }
  if (env.CODEX_THREAD_ID) return "codex";
  if (env.CLAUDECODE || env.CLAUDE_CODE_ENTRYPOINT) return "claude-code";
  if (env.ANTIGRAVITY_LS_ADDRESS || env.ANTIGRAVITY_AGENTAPI_EXE) return "antigravity";
  return "antigravity";
}

const callerAgent = detectCallerAgent(process.env);
const toolProfile = process.env.BRIDGE_TOOL_PROFILE || "compact";
const callerSessionId =
  process.env.BRIDGE_CALLER_SESSION_ID ||
  (callerAgent === "codex" ? process.env.CODEX_THREAD_ID : null) ||
  null;
const dbPath = resolveBridgeDbPath();
const useDaemon =
  process.env.BRIDGE_DISABLE_DAEMON !== "1" &&
  process.env.MCP_ONE_SHOT_WORKER !== "1";

const server = new McpStdioServer({
  name: "agent-bridge",
  version: "2.0.0",
  instructions:
    "Unified multi-agent bridge (V2): use bridge_dispatch for 1-call plan/isolation/warm-pool execution across codex, claude-code, antigravity, and pi (target='pi' is restricted to open-weight Kimi/DeepSeek via magpie; PI Gemini is disabled—route all Gemini models to target='antigravity'); bridge_collaborate for Boost/Swarm/Teamwork; bridge_inbox and bridge_deliver for messaging/patches/receipts; bridge_status for read-only inspection.",
});

const localDb = new BridgeDatabase(dbPath);
const localWarmPool = new WarmSessionPool();
server.executionAdmission = {
  names: new Set(["bridge_dispatch", "bridge_plan_dispatch", "pi_exec"]),
  admit: () => localDb.admitExecution(),
};

registerBridgeTools(server, localDb, {
  defaultCaller: callerAgent,
  toolProfile,
  callerSessionId,
  warmPool: localWarmPool,
});

if (useDaemon) {
  const daemonClient = new DaemonRpcClient(dbPath);
  for (const [toolName, entry] of server.tools.entries()) {
    const fallbackHandler = entry.handler;
    entry.handler = async (args) => {
      try {
        await daemonClient.ensureRunning();
      } catch {
        return fallbackHandler(args);
      }
      try {
        return await daemonClient.request("tools/call", {
          callerAgent,
          callerSessionId,
          toolProfile,
          researchMemoryProject: process.env.RESEARCH_MEMORY_PROJECT || null,
          name: toolName,
          arguments: args,
        });
      } catch (err) {
        if (err?.beforeRpcWrite || err?.code === -32001) {
          return fallbackHandler(args);
        }
        throw err;
      }
    };
  }
}

process.on("exit", () => {
  localWarmPool.closeAll();
});

server.start();
