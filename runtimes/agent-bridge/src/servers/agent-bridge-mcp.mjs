#!/usr/bin/env node
import process from "node:process";
import { McpStdioServer, detectCallerAgent } from "../core/mcp-server.mjs";
import { BridgeDatabase, resolveBridgeDbPath } from "../core/bridge-db.mjs";
import { registerBridgeTools } from "../core/bridge-tools.mjs";
import { DaemonRpcClient } from "../core/daemon-client.mjs";
import { WarmSessionPool } from "../runtime/warm-session-pool.mjs";

export { detectCallerAgent };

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

const options = { defaultCaller: callerAgent, toolProfile, callerSessionId, warmPool: localWarmPool };
registerBridgeTools(server, localDb, options);
const daemonClient = useDaemon ? new DaemonRpcClient(dbPath) : null;
let lastBoundRegistry = null;
function localHandler(name, sessionId, fallbackHandler) {
  if (sessionId === callerSessionId) return fallbackHandler;
  if (lastBoundRegistry?.sessionId !== sessionId) {
    const registry = new McpStdioServer({ name: "agent-bridge" });
    registry.executionAdmission = server.executionAdmission;
    registerBridgeTools(registry, localDb, { ...options, callerSessionId: sessionId });
    lastBoundRegistry = { sessionId, tools: registry.tools };
  }
  return lastBoundRegistry.tools.get(name).handler;
}

for (const [name, entry] of server.tools) {
  const fallbackHandler = entry.handler;
  entry.handler = async (args, hostThread) => {
    const sessionId = callerSessionId || (callerAgent === "codex" ? hostThread : null);
    const local = () => localHandler(name, sessionId, fallbackHandler)(args);
    if (!daemonClient) return local();
    try {
      await daemonClient.ensureRunning();
    } catch {
      return local();
    }
    try {
      return await daemonClient.request("tools/call", {
        callerAgent, callerSessionId: sessionId, clientWorkspace: localDb.getClientWorkspace(), toolProfile,
        researchMemoryProject: process.env.RESEARCH_MEMORY_PROJECT || null, name, arguments: args,
      });
    } catch (err) {
      if (err?.beforeRpcWrite || err?.code === -32001) return local();
      throw err;
    }
  };
}

process.on("exit", () => {
  localWarmPool.closeAll();
});

server.start();
