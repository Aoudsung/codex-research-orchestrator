import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { McpStdioServer } from "../src/core/mcp-server.mjs";
import { BridgeDatabase } from "../src/core/bridge-db.mjs";
import { registerBridgeTools } from "../src/core/bridge-tools.mjs";
import {
  buildWorkerMcpIsolation,
  resolveWorkerIsolationMode,
  stripBridgeMcpCodexOverrides,
} from "../src/core/mcp-isolation.mjs";
import { classifyExecutionError } from "../src/core/preflight.mjs";
import { BridgeDaemonServer } from "../src/runtime/bridge-daemon.mjs";
import { DaemonRpcClient } from "../src/core/daemon-client.mjs";
import { WarmSessionPool } from "../src/runtime/warm-session-pool.mjs";

function writeMockBin(dir, name, jsBody) {
  const mjsPath = path.join(dir, `${name}.mjs`);
  const shPath = path.join(dir, name);
  fs.writeFileSync(mjsPath, jsBody, "utf8");
  fs.writeFileSync(
    shPath,
    `#!/bin/sh\nexec '${process.execPath}' '${mjsPath}' "$@"\n`,
    { mode: 0o755 }
  );
  return shPath;
}

test("V2 compact profile stays <=8500 bytes, sets MCP annotations, and patch_worker exposes 2 tools", (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-v2-schema-"));
  const dbPath = path.join(tmpDir, "bridge.sqlite");
  const bridgeDb = new BridgeDatabase(dbPath);
  const prevMem = process.env.RESEARCH_MEMORY_PROJECT;
  t.after(() => {
    if (prevMem === undefined) delete process.env.RESEARCH_MEMORY_PROJECT;
    else process.env.RESEARCH_MEMORY_PROJECT = prevMem;
    bridgeDb.stopCrossProcessWatcher?.();
    bridgeDb.db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. compact without research_memory -> 5 tools <= 8500 bytes
  delete process.env.RESEARCH_MEMORY_PROJECT;
  const sCompact = new McpStdioServer({ name: "agent_bridge", version: "2.0.0" });
  registerBridgeTools(sCompact, bridgeDb, {
    defaultCaller: "antigravity",
    toolProfile: "compact",
  });
  const compactDefs = [...sCompact.tools.values()].map((x) => x.definition);
  const compactBytes = Buffer.byteLength(JSON.stringify({ tools: compactDefs }), "utf8");
  assert.equal(compactDefs.length, 5);
  assert.deepEqual(
    compactDefs.map((d) => d.name).sort(),
    ["bridge_collaborate", "bridge_deliver", "bridge_dispatch", "bridge_inbox", "bridge_status"]
  );
  assert.ok(compactBytes <= 8500, `compact schema too large: ${compactBytes} bytes`);
  const statusDef = compactDefs.find((d) => d.name === "bridge_status");
  assert.equal(statusDef?.annotations?.readOnlyHint, true);
  assert.equal(statusDef?.annotations?.idempotentHint, true);

  // 2. compact with RESEARCH_MEMORY_PROJECT -> 6 tools <= 8500 bytes
  process.env.RESEARCH_MEMORY_PROJECT = tmpDir;
  const sMem = new McpStdioServer({ name: "agent_bridge", version: "2.0.0" });
  registerBridgeTools(sMem, bridgeDb, {
    defaultCaller: "codex",
    toolProfile: "compact",
  });
  const memDefs = [...sMem.tools.values()].map((x) => x.definition);
  const memBytes = Buffer.byteLength(JSON.stringify({ tools: memDefs }), "utf8");
  assert.equal(memDefs.length, 6);
  assert.ok(memDefs.some((d) => d.name === "research_memory"));
  assert.ok(memBytes <= 8500, `compact+memory schema too large: ${memBytes} bytes`);

  // 3. patch_worker -> exactly 2 tools: bridge_inbox + bridge_deliver
  delete process.env.RESEARCH_MEMORY_PROJECT;
  const sPatch = new McpStdioServer({ name: "agent_bridge", version: "2.0.0" });
  registerBridgeTools(sPatch, bridgeDb, {
    defaultCaller: "codex",
    toolProfile: "patch_worker",
  });
  const patchDefs = [...sPatch.tools.values()].map((x) => x.definition);
  assert.deepEqual(
    patchDefs.map((d) => d.name).sort(),
    ["bridge_deliver", "bridge_inbox"]
  );
});

test("V2 worker MCP isolation tiers enforce blind, standard_worker, and patch_worker across all 3 providers", (t) => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-v2-iso-"));
  const runtimeRoot = fileURLToPath(new URL("..", import.meta.url));
  const dbPath = path.join(fakeHome, "bridge.sqlite");
  t.after(() => fs.rmSync(fakeHome, { recursive: true, force: true }));

  fs.mkdirSync(path.join(fakeHome, ".codex"), { recursive: true });
  fs.writeFileSync(
    path.join(fakeHome, ".codex", "config.toml"),
    [
      "# [mcp_servers.fake_commented]",
      'notes = """',
      "[mcp_servers.fake_multiline]",
      'command = "nope"',
      '"""',
      'mcp_servers.dotted_srv.command = "node"',
      "[mcp_servers.agent_bridge]",
      'command = "node"',
      "[mcp_servers.codex_bridge]",
      'command = "node"',
      "[mcp_servers.agy_fast]",
      'command = "node"',
      "",
    ].join("\n"),
    "utf8"
  );
  fs.writeFileSync(
    path.join(fakeHome, ".claude.json"),
    JSON.stringify({
      mcpServers: {
        agent_bridge: { command: "node", args: ["agent-bridge-mcp.mjs"] },
        claude_code_bridge: { command: "node", args: ["claude-code-mcp.mjs"] },
        agy_fast: { command: "node", args: ["fast.mjs"] },
      },
    }),
    "utf8"
  );

  // Mode resolution
  assert.equal(resolveWorkerIsolationMode({ blind: true }), "blind");
  assert.equal(resolveWorkerIsolationMode({ deliveryMode: "mcp_structured_patch" }), "patch_worker");
  assert.equal(resolveWorkerIsolationMode({ deliveryMode: "direct" }), "standard_worker");

  // Codex: blind strips all including agy_fast; standard_worker strips only bridge MCPs; patch_worker injects patch_worker profile
  const codexBlind = buildWorkerMcpIsolation({ agent: "codex", isolationMode: "blind", homeDir: fakeHome, cwd: fakeHome });
  assert.ok(codexBlind.codexConfigOverrides.includes("mcp_servers.agy_fast.enabled=false"));
  assert.ok(codexBlind.codexConfigOverrides.includes("mcp_servers.dotted_srv.enabled=false"));
  assert.ok(codexBlind.codexConfigOverrides.includes("mcp_servers.agent_bridge.enabled=false"));
  assert.ok(!codexBlind.codexConfigOverrides.some((x) => x.includes("antigravity_bridge")), "R1: never inject overrides for unconfigured legacy bridge keys");
  assert.ok(!codexBlind.codexConfigOverrides.some((x) => x.includes("fake_commented") || x.includes("fake_multiline")));

  const codexStd = buildWorkerMcpIsolation({ agent: "codex", isolationMode: "standard_worker", homeDir: fakeHome, cwd: fakeHome });
  assert.ok(!codexStd.codexConfigOverrides.includes("mcp_servers.agy_fast.enabled=false"));
  assert.ok(codexStd.codexConfigOverrides.includes("mcp_servers.agent_bridge.enabled=false"));
  assert.ok(codexStd.codexConfigOverrides.includes("mcp_servers.codex_bridge.enabled=false"));
  assert.ok(!codexStd.codexConfigOverrides.some((x) => x.includes("antigravity_bridge")));
  assert.deepEqual(
    stripBridgeMcpCodexOverrides([
      'mcp_servers.antigravity_bridge.enabled=false',
      'mcp_servers.removed_docs.enabled=false',
      'foo="bar"',
    ]),
    ['foo="bar"']
  );

  const codexPatch = buildWorkerMcpIsolation({
    agent: "codex",
    isolationMode: "patch_worker",
    homeDir: fakeHome,
    cwd: fakeHome,
    dbPath,
    runtimeRoot,
  });
  assert.equal(codexPatch.codexAppServerConfig["mcp_servers.agent_bridge"]?.env?.BRIDGE_TOOL_PROFILE, "patch_worker");
  assert.equal(codexPatch.codexAppServerConfig["mcp_servers.codex_bridge.enabled"], false);
  assert.equal(codexPatch.codexAppServerConfig["mcp_servers.antigravity_bridge.enabled"], undefined);
  assert.ok(codexPatch.codexConfigOverrides.some((x) => x.startsWith("mcp_servers.agent_bridge={")));

  // Claude Code: blind uses --strict-mcp-config only; standard_worker keeps agy_fast only; patch_worker keeps agy_fast + patch_worker agent_bridge
  const claudeBlind = buildWorkerMcpIsolation({ agent: "claude-code", isolationMode: "blind", homeDir: fakeHome, cwd: fakeHome });
  assert.deepEqual(claudeBlind.claudeExtraFlags, ["--strict-mcp-config"]);

  const claudeStd = buildWorkerMcpIsolation({ agent: "claude-code", isolationMode: "standard_worker", homeDir: fakeHome, cwd: fakeHome });
  assert.equal(claudeStd.claudeExtraFlags[0], "--strict-mcp-config");
  assert.equal(claudeStd.claudeExtraFlags[1], "--mcp-config");
  const stdJson = JSON.parse(fs.readFileSync(claudeStd.claudeExtraFlags[2], "utf8"));
  assert.deepEqual(Object.keys(stdJson.mcpServers), ["agy_fast"]);

  const claudePatch = buildWorkerMcpIsolation({
    agent: "claude-code",
    isolationMode: "patch_worker",
    homeDir: fakeHome,
    cwd: fakeHome,
    dbPath,
    runtimeRoot,
  });
  const patchJson = JSON.parse(fs.readFileSync(claudePatch.claudeExtraFlags[2], "utf8"));
  assert.equal(patchJson.mcpServers.agent_bridge.env.BRIDGE_TOOL_PROFILE, "patch_worker");
  assert.equal(patchJson.mcpServers.claude_code_bridge, undefined);

  // Antigravity mcpPolicy
  const agyBlind = buildWorkerMcpIsolation({ agent: "antigravity", isolationMode: "blind" });
  assert.equal(agyBlind.agyMcpPolicy.stripAllMcp, true);
  const agyStd = buildWorkerMcpIsolation({ agent: "antigravity", isolationMode: "standard_worker" });
  assert.equal(agyStd.agyMcpPolicy.stripBridgeMcp, true);
  assert.equal(agyStd.agyMcpPolicy.stripAllMcp, false);
});

test("V2 BridgeDaemonServer + WarmSessionPool reuses warm worker PID across turns, reaps idle slots, and falls back on crash", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-v2-daemon-"));
  const dbPath = path.join(tmpDir, "bridge.sqlite");
  const binDir = path.join(tmpDir, "bin");
  fs.mkdirSync(binDir, { recursive: true });

  // Mock Codex CLI supporting both `app-server --listen stdio://` and one-shot `exec` fallback
  const mockCodex = writeMockBin(
    binDir,
    "codex",
    `
import readline from "node:readline";
import process from "node:process";

const args = process.argv.slice(2);
if (args[0] === "app-server") {
  const rl = readline.createInterface({ input: process.stdin });
  let turnSeq = 0;
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try { msg = JSON.parse(trimmed); } catch { return; }
    if (msg.method === "initialize") {
      process.stdout.write(JSON.stringify({ id: msg.id, result: { serverInfo: { name: "mock-codex" } } }) + "\\n");
    } else if (msg.method === "thread/start") {
      if (msg.params?.model === "gpt-6.2-crash-init") {
        process.exit(41);
      }
      process.stdout.write(JSON.stringify({ id: msg.id, result: { thread: { id: "thr-warm-" + (++turnSeq), model: msg.params?.model || "gpt-6.2-sol" } } }) + "\\n");
    } else if (msg.method === "thread/resume") {
      process.stdout.write(JSON.stringify({ id: msg.id, result: { thread: { id: msg.params.threadId, model: msg.params?.model || "gpt-6.2-sol" } } }) + "\\n");
    } else if (msg.method === "turn/start") {
      const text = msg.params?.input?.[0]?.text || "";
      if (text.includes("CRASH_AFTER_TURN")) {
        process.exit(42);
      }
      if (text.includes("SLOW_TIMEOUT_WITH_APPROVAL")) {
        process.stdout.write(JSON.stringify({ id: msg.id, result: { turn: { id: "turn-slow" } } }) + "\\n");
        return;
      }
      const turnId = "turn-" + (++turnSeq);
      process.stdout.write(JSON.stringify({ id: msg.id, result: { turn: { id: turnId } } }) + "\\n");
      process.stdout.write(JSON.stringify({ method: "thread/tokenUsage/updated", params: { threadId: msg.params.threadId, turnId, tokenUsage: { last: { input_tokens: 1000, cached_input_tokens: 850, output_tokens: 40 } } } }) + "\\n");
      process.stdout.write(JSON.stringify({ method: "item/completed", params: { turnId, item: { type: "agentMessage", text: "warm-reply:" + text } } }) + "\\n");
      process.stdout.write(JSON.stringify({ method: "turn/completed", params: { turn: { id: turnId, status: "completed" } } }) + "\\n");
    }
  });
} else {
  let stdin = "";
  process.stdin.on("data", (c) => { stdin += c.toString("utf8"); });
  process.stdin.on("end", () => {
    process.stdout.write(JSON.stringify({ type: "thread.started", thread_id: "thr-fallback-1" }) + "\\n");
    process.stdout.write(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "fallback-reply:" + stdin.trim() } }) + "\\n");
    process.stdout.write(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 500, cached_input_tokens: 100, output_tokens: 20 } }) + "\\n");
  });
}
`
  );

  // Mock Claude CLI supporting `--input-format stream-json --output-format stream-json`
  const mockClaude = writeMockBin(
    binDir,
    "claude",
    `
import readline from "node:readline";
import process from "node:process";

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  const ev = JSON.parse(trimmed);
  const text = ev?.message?.content || "";
  process.stdout.write(JSON.stringify({
    type: "result",
    session_id: "claude-warm-1",
    model: "claude-opus-4-6",
    result: "claude-warm:" + text,
    usage: { input_tokens: 200, cache_read_input_tokens: 1800, cache_creation_input_tokens: 0, output_tokens: 30 }
  }) + "\\n");
});
`
  );

  const prevCodexBin = process.env.CODEX_BIN;
  const prevClaudeBin = process.env.CLAUDE_BIN;
  process.env.CODEX_BIN = mockCodex;
  process.env.CLAUDE_BIN = mockClaude;

  const daemon = new BridgeDaemonServer(dbPath, {
    maxWarmWorkers: 4,
    idleTtlMs: 360_000,
    sweepIntervalMs: 60_000,
    daemonIdleExitMs: 0,
  });
  await daemon.start();
  const client = new DaemonRpcClient(dbPath);

  t.after(async () => {
    if (prevCodexBin === undefined) delete process.env.CODEX_BIN;
    else process.env.CODEX_BIN = prevCodexBin;
    if (prevClaudeBin === undefined) delete process.env.CLAUDE_BIN;
    else process.env.CLAUDE_BIN = prevClaudeBin;
    await daemon.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. Daemon ping + tools/list via Unix socket
  const ping = await client.request("ping");
  assert.equal(ping.ok, true);
  const listed = await client.request("tools/list", {
    callerAgent: "antigravity",
    toolProfile: "compact",
  });
  assert.equal(listed.tools.length, 5);

  // 2. Two consecutive codex dispatches reuse the exact same warm worker PID
  const r1 = await client.request("tools/call", {
    callerAgent: "antigravity",
    toolProfile: "compact",
    name: "bridge_dispatch",
    arguments: {
      target: "codex",
      model: "gpt-6.2-sol",
      prompt: "turn-one",
      cwd: tmpDir,
    },
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.transport, "warm_pool");
  assert.equal(r1.sessionId, "thr-warm-1");
  assert.equal(r1.response, "warm-reply:turn-one");
  assert.equal(r1.usage.cacheHitRate, 0.85);
  assert.ok(r1.warmWorkerPid > 0);

  const r2 = await client.request("tools/call", {
    callerAgent: "antigravity",
    toolProfile: "compact",
    name: "bridge_dispatch",
    arguments: {
      target: "codex",
      model: "gpt-6.2-sol",
      taskId: r1.taskId,
      prompt: "turn-two",
      cwd: tmpDir,
    },
  });
  assert.equal(r2.ok, true);
  assert.equal(r2.transport, "warm_pool");
  assert.equal(r2.warmWorkerPid, r1.warmWorkerPid, "Second turn must reuse the same warm Codex PID");
  assert.equal(r2.response, "warm-reply:turn-two");

  // 3. Claude stream-json warm worker reuses the same PID across 2 turns
  const c1 = await client.request("tools/call", {
    callerAgent: "antigravity",
    toolProfile: "compact",
    name: "bridge_dispatch",
    arguments: {
      target: "claude-code",
      model: "claude-opus-4-6",
      prompt: "claude-turn-1",
      cwd: tmpDir,
    },
  });
  assert.equal(c1.ok, true);
  assert.equal(c1.transport, "warm_pool");
  assert.equal(c1.sessionId, "claude-warm-1");
  assert.equal(c1.usage.cacheHitRate, 0.9);

  const c2 = await client.request("tools/call", {
    callerAgent: "antigravity",
    toolProfile: "compact",
    name: "bridge_dispatch",
    arguments: {
      target: "claude-code",
      model: "claude-opus-4-6",
      sessionId: c1.sessionId,
      prompt: "claude-turn-2",
      cwd: tmpDir,
    },
  });
  assert.equal(c2.ok, true);
  assert.equal(c2.transport, "warm_pool");
  assert.equal(c2.warmWorkerPid, c1.warmWorkerPid, "Second Claude turn must reuse warm PID");

  // 4. Pre-submission crash triggers CLI fallback; post-submission crash does NOT double-execute
  const rFallback = await client.request("tools/call", {
    callerAgent: "antigravity",
    toolProfile: "compact",
    name: "bridge_dispatch",
    arguments: {
      target: "codex",
      model: "gpt-6.2-crash-init",
      prompt: "recover pre-submission crash",
      cwd: tmpDir,
    },
  });
  assert.equal(rFallback.ok, true);
  assert.equal(rFallback.transport, "cli_fallback");
  assert.ok(rFallback.response.includes("fallback-reply:recover pre-submission crash"));

  const rPostCrash = await client.request("tools/call", {
    callerAgent: "antigravity",
    toolProfile: "compact",
    name: "bridge_dispatch",
    arguments: {
      target: "codex",
      model: "gpt-6.2-sol",
      prompt: "CRASH_AFTER_TURN never replay",
      cwd: tmpDir,
    },
  });
  assert.equal(rPostCrash.ok, false, "Post-turn-submission crash must fail cleanly rather than replaying side effects");
  assert.equal(rPostCrash.transport, "warm_pool");

  // 5. bridge_inbox + bridge_deliver + bridge_status end-to-end
  const sent = await client.request("tools/call", {
    callerAgent: "antigravity",
    toolProfile: "compact",
    name: "bridge_inbox",
    arguments: {
      action: "send",
      toAgent: "codex",
      taskId: r1.taskId,
      content: "ping from compact",
    },
  });
  assert.equal(sent.ok, true);
  const readBack = await client.request("tools/call", {
    callerAgent: "codex",
    toolProfile: "compact",
    name: "bridge_inbox",
    arguments: { action: "read", unreadOnly: true },
  });
  assert.ok(readBack.messages.some((m) => m.content === "ping from compact"));

  const status = await client.request("tools/call", {
    callerAgent: "antigravity",
    toolProfile: "compact",
    name: "bridge_status",
    arguments: { action: "summary" },
  });
  assert.equal(status.ok, true);
  assert.ok(status.pool);

  // 6. Idle sweep reaps expired slots without synthetic pings
  const shortPool = new WarmSessionPool({
    maxWarmWorkers: 2,
    idleTtlMs: 80,
    sweepIntervalMs: 30,
  });
  t.after(() => shortPool.closeAll());
  const shortTurn = await shortPool.executeTurn({
    agent: "codex",
    binary: mockCodex,
    prompt: "short-lived",
    cwd: tmpDir,
    model: "gpt-6.2-sol",
  });
  assert.equal(shortTurn.sessionId, "thr-warm-1");
  assert.equal(shortPool.getStats().activeSlots, 1);
  await new Promise((r) => setTimeout(r, 160));
  assert.equal(shortPool.getStats().activeSlots, 0, "Idle warm worker must be reaped after idleTtlMs");
});

test("R2/R3/R4 regressions: daemon waitForCompletion=false uses WarmSessionPool, guards :latest cross-model & concurrent reservations, and normalizes plan_only aliases", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-v2-r234-"));
  const dbPath = path.join(tmpDir, "bridge.sqlite");
  const binDir = path.join(tmpDir, "bin");
  fs.mkdirSync(binDir, { recursive: true });

  const mockCodex = writeMockBin(
    binDir,
    "codex",
    `
import readline from "node:readline";
import process from "node:process";
const args = process.argv.slice(2);
if (args[0] === "app-server") {
  const rl = readline.createInterface({ input: process.stdin });
  let seq = 0;
  rl.on("line", (line) => {
    if (!line.trim()) return;
    const msg = JSON.parse(line);
    if (msg.method === "initialize") {
      process.stdout.write(JSON.stringify({ id: msg.id, result: { serverInfo: { name: "mock" } } }) + "\\n");
    } else if (msg.method === "thread/start") {
      process.stdout.write(JSON.stringify({ id: msg.id, result: { thread: { id: "async-thr-" + (++seq), model: msg.params?.model || "gpt-6.2-sol" } } }) + "\\n");
    } else if (msg.method === "thread/resume") {
      process.stdout.write(JSON.stringify({ id: msg.id, result: { thread: { id: msg.params.threadId, model: msg.params?.model || "gpt-6.2-sol" } } }) + "\\n");
    } else if (msg.method === "turn/start") {
      const turnId = "t-" + (++seq);
      const text = msg.params?.input?.[0]?.text || "";
      process.stdout.write(JSON.stringify({ id: msg.id, result: { turn: { id: turnId } } }) + "\\n");
      setTimeout(() => {
        process.stdout.write(JSON.stringify({ method: "item/completed", params: { turnId, item: { type: "agentMessage", text: "async-ok:" + text } } }) + "\\n");
        process.stdout.write(JSON.stringify({ method: "turn/completed", params: { turn: { id: turnId, status: "completed" } } }) + "\\n");
      }, 25);
    }
  });
}
`
  );

  const prevCodex = process.env.CODEX_BIN;
  const prevCaller = process.env.MCP_CALLER_AGENT;
  process.env.CODEX_BIN = mockCodex;
  // Simulate daemon started by a Codex process while serving Antigravity & Codex callers
  process.env.MCP_CALLER_AGENT = "codex";

  const daemon = new BridgeDaemonServer(dbPath, {
    maxWarmWorkers: 4,
    idleTtlMs: 360_000,
    sweepIntervalMs: 60_000,
    daemonIdleExitMs: 0,
  });
  await daemon.start();
  const client = new DaemonRpcClient(dbPath);

  t.after(async () => {
    if (prevCodex === undefined) delete process.env.CODEX_BIN;
    else process.env.CODEX_BIN = prevCodex;
    if (prevCaller === undefined) delete process.env.MCP_CALLER_AGENT;
    else process.env.MCP_CALLER_AGENT = prevCaller;
    await daemon.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // R2.1: Antigravity caller with waitForCompletion=false executes on WarmSessionPool and receives inbox notice
  const a1 = await client.request("tools/call", {
    callerAgent: "antigravity",
    toolProfile: "compact",
    name: "bridge_dispatch",
    arguments: {
      target: "codex",
      model: "gpt-6.2-sol",
      prompt: "bg-one",
      cwd: tmpDir,
      waitForCompletion: false,
    },
  });
  assert.equal(a1.ok, true);
  assert.equal(a1.transport, "daemon_warm_pool");

  const w1 = await client.request("tools/call", {
    callerAgent: "antigravity",
    toolProfile: "compact",
    name: "bridge_inbox",
    arguments: { action: "wait", taskId: a1.taskId, timeoutMs: 5000, settleMs: 20 },
  });
  assert.equal(w1.updatesReceived, true, "Antigravity caller must receive completion notice even when daemon env MCP_CALLER_AGENT=codex");
  const poolAfter1 = await client.request("tools/call", {
    callerAgent: "antigravity",
    toolProfile: "compact",
    name: "bridge_status",
    arguments: { action: "pool" },
  });
  assert.equal(poolAfter1.pool.activeSlots, 1, "waitForCompletion=false must populate WarmSessionPool");
  const pid1 = poolAfter1.pool.slots[0].pid;

  // R2.2: Same-caller (codex -> codex) waitForCompletion=false also wakes bridge_inbox(wait) and reuses warm worker PID
  const a2 = await client.request("tools/call", {
    callerAgent: "codex",
    toolProfile: "compact",
    name: "bridge_dispatch",
    arguments: {
      target: "codex",
      model: "gpt-6.2-sol",
      prompt: "bg-two",
      cwd: tmpDir,
      waitForCompletion: false,
    },
  });
  assert.equal(a2.transport, "daemon_warm_pool");
  const w2 = await client.request("tools/call", {
    callerAgent: "codex",
    toolProfile: "compact",
    name: "bridge_inbox",
    arguments: { action: "wait", taskId: a2.taskId, timeoutMs: 5000, settleMs: 20 },
  });
  assert.equal(w2.updatesReceived, true, "Codex Lead same-caller waitForCompletion=false must wake bridge_inbox(wait)");
  const poolAfter2 = await client.request("tools/call", {
    callerAgent: "codex",
    toolProfile: "compact",
    name: "bridge_status",
    arguments: { action: "pool" },
  });
  assert.equal(poolAfter2.pool.slots[0].pid, pid1);

  // R3: :latest pointer row & model=null cross-model guard + atomic concurrent reservation
  const db = daemon.bridgeDb;
  const tAstra = db.createTask({
    taskId: "r3-astra",
    fromAgent: "codex",
    assignedTo: "codex",
    prompt: "audit",
    cwd: tmpDir,
    requiredModel: "gpt-6.2-astra",
  });
  db.recordSession({
    agent: "codex",
    externalSessionId: "sess-astra-1",
    model: "gpt-6.2-astra",
    cwd: tmpDir,
  });
  db.recordSessionPrefixContract({
    taskId: tAstra.id,
    agent: "codex",
    sessionId: "sess-astra-1",
    contract: { model: "gpt-6.2-astra", sandbox: "workspace-write", deliveryMode: "direct", isolationMode: "standard_worker", cwd: tmpDir },
  });
  // Next session has model=null; must NOT inherit gpt-6.2-astra on codex:latest or hijack Astra lookup
  db.recordSession({
    agent: "codex",
    externalSessionId: "sess-unknown-2",
    model: null,
    cwd: tmpDir,
  });
  assert.equal(db.getLatestSession("codex")?.model, null, ":latest pointer must reset model when external_session_id changes");

  const reqA = db.createTask({ taskId: "r3-req-a", fromAgent: "codex", assignedTo: "codex", prompt: "a", cwd: tmpDir });
  const reqB = db.createTask({ taskId: "r3-req-b", fromAgent: "codex", assignedTo: "codex", prompt: "b", cwd: tmpDir });
  const hitA = db.findWarmReusableSession({
    agent: "codex",
    cwd: tmpDir,
    model: "gpt-6.2-astra",
    excludeTaskId: reqA.id,
    reserveForTaskId: reqA.id,
    attemptId: "att-a",
  });
  assert.equal(hitA?.sessionId, "sess-astra-1");
  const hitB = db.findWarmReusableSession({
    agent: "codex",
    cwd: tmpDir,
    model: "gpt-6.2-astra",
    excludeTaskId: reqB.id,
    reserveForTaskId: reqB.id,
    attemptId: "att-b",
  });
  assert.equal(hitB, null, "Atomically reserved warm session must not be handed to a concurrent task");
  db.clearTaskInFlightSession({ taskId: reqA.id, attemptId: "att-a" });
  const hitBAfter = db.findWarmReusableSession({
    agent: "codex",
    cwd: tmpDir,
    model: "gpt-6.2-astra",
    excludeTaskId: reqB.id,
    reserveForTaskId: reqB.id,
    attemptId: "att-b2",
  });
  assert.equal(hitBAfter?.sessionId, "sess-astra-1");
  db.clearTaskInFlightSession({ taskId: reqB.id, attemptId: "att-b2" });

  // R4.1 & R4.2: plan_only normalizes workload="math_audit" and honors requiredModel="gpt-6.2-astra" + effort="xhigh"
  const planRes = await client.request("tools/call", {
    callerAgent: "antigravity",
    toolProfile: "compact",
    name: "bridge_dispatch",
    arguments: {
      action: "plan_only",
      target: "codex",
      requiredModel: "gpt-6.2-astra",
      effort: "xhigh",
      workload: "math_audit",
      prompt: "Audit convergence bounds",
      cwd: tmpDir,
    },
  });
  assert.equal(planRes.ok, true);
  assert.equal(planRes.plan.workload, "math_or_efficiency_audit");
  assert.equal(planRes.plan.selectedModel, "gpt-6.2-astra");
  assert.equal(planRes.plan.selectedEffort, "xhigh");
  assert.equal(planRes.plan.selectedChannel, "codex");

  // R4.3: stdout containing "approval required" must NOT misclassify a timeout as MCP_OR_FS_PERMISSION_DENIED
  const classified = classifyExecutionError("", 'Quoted from rules.md: "approval required before deploy"');
  assert.notEqual(classified.category, "MCP_OR_FS_PERMISSION_DENIED");

  // PI Gemini hard-block on V2 bridge_dispatch (both exec and plan_only)
  for (const badArgs of [
    { target: "pi", model: "gemini-4-carbon", prompt: "blocked" },
    { target: "pi", model: "gemini-4-neon", provider: "google-vertex", prompt: "blocked" },
    { action: "plan_only", target: "pi", model: "gemini-4-argon", prompt: "blocked" },
    { target: "pi", sessionMode: "pinned", model: "auto/kimi-k3.1-pro", prompt: "blocked" },
  ]) {
    await assert.rejects(
      client.request("tools/call", {
        callerAgent: "codex",
        toolProfile: "compact",
        name: "bridge_dispatch",
        arguments: { ...badArgs, cwd: tmpDir },
      }),
      /PI Gemini channel.*disabled/i
    );
  }

  // Boost fixes: 60k multibyte UTF-8 roundtrip, blind workload aliases, claim error reservation rollback, and agy -p prompt
  const bigPrompt = "审".repeat(60_000);
  const utf8Res = await client.request("tools/call", {
    callerAgent: "antigravity",
    toolProfile: "compact",
    name: "bridge_dispatch",
    arguments: {
      target: "codex",
      model: "gpt-6.2-sol",
      prompt: bigPrompt,
      cwd: tmpDir,
    },
  });
  assert.equal(utf8Res.ok, true);
  assert.equal(utf8Res.response.includes("\uFFFD"), false, "60k multibyte UTF-8 must not contain U+FFFD");
  assert.equal(utf8Res.response.length, "async-ok:".length + 60_000);

  // Blind alias workload="review" must reject reuseWarmSession:true
  await assert.rejects(
    client.request("tools/call", {
      callerAgent: "antigravity",
      toolProfile: "compact",
      name: "bridge_dispatch",
      arguments: {
        target: "codex",
        model: "gpt-6.2-astra",
        workload: "review",
        reuseWarmSession: true,
        prompt: "blind alias check",
        cwd: tmpDir,
      },
    }),
    /prohibited on blind-isolated/i
  );

  // Wrong sessionId claim failure must roll back inFlightSessionId so retry succeeds
  await assert.rejects(
    client.request("tools/call", {
      callerAgent: "antigravity",
      toolProfile: "compact",
      name: "bridge_dispatch",
      arguments: {
        target: "codex",
        taskId: utf8Res.taskId,
        sessionId: "wrong-session-id",
        prompt: "should fail claim",
        cwd: tmpDir,
      },
    })
  );
  const retryRightSession = await client.request("tools/call", {
    callerAgent: "antigravity",
    toolProfile: "compact",
    name: "bridge_dispatch",
    arguments: {
      target: "codex",
      taskId: utf8Res.taskId,
      sessionId: utf8Res.sessionId,
      prompt: "retry-ok",
      cwd: tmpDir,
    },
  });
  assert.equal(retryRightSession.ok, true);

  // Antigravity background dispatch passes `-p <prompt>` cleanly
  const mockAgy = writeMockBin(
    binDir,
    "agy",
    `
import process from "node:process";
const args = process.argv.slice(2);
const pIdx = args.indexOf("-p");
if (pIdx < 0 || pIdx + 1 >= args.length || args[pIdx + 1].startsWith("-")) {
  process.stderr.write("flag needs an argument: -p\\n");
  process.exit(2);
}
process.stdout.write(JSON.stringify({ event: "init", conversation_id: "agy-bg-1", init: { model: "gemini-4-carbon" } }) + "\\n");
process.stdout.write(JSON.stringify({ event: "result", result: { conversation_id: "agy-bg-1", status: "SUCCESS", response: "agy-ok:" + args[pIdx + 1] } }) + "\\n");
`
  );
  const prevAgy = process.env.AGY_BIN;
  process.env.AGY_BIN = mockAgy;
  try {
    const agyBg = await client.request("tools/call", {
      callerAgent: "codex",
      toolProfile: "compact",
      name: "bridge_dispatch",
      arguments: {
        target: "antigravity",
        model: "gemini-4-carbon",
        prompt: "hello-agy",
        cwd: tmpDir,
        waitForCompletion: false,
      },
    });
    assert.equal(agyBg.ok, true);
    const agyWait = await client.request("tools/call", {
      callerAgent: "codex",
      toolProfile: "compact",
      name: "bridge_inbox",
      arguments: { action: "wait", taskId: agyBg.taskId, timeoutMs: 5000, settleMs: 20 },
    });
    assert.equal(agyWait.updatesReceived, true);
    assert.match(agyWait.messages[0].contentPreview, /agy-ok:hello-agy/);
  } finally {
    if (prevAgy === undefined) delete process.env.AGY_BIN;
    else process.env.AGY_BIN = prevAgy;
  }

  // Real superagent-daemon.mjs boots cleanly and self-terminates when its temp DB directory is deleted
  const { spawn } = await import("node:child_process");
  const daemonDir = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-superagent-boot-"));
  const daemonDbPath = path.join(daemonDir, "bridge.sqlite");
  const tempDb = new BridgeDatabase(daemonDbPath);
  tempDb.stopCrossProcessWatcher?.();
  tempDb.db.close();
  const superDaemon = spawn(
    process.execPath,
    [fileURLToPath(new URL("../src/runtime/superagent-daemon.mjs", import.meta.url)), daemonDbPath],
    { stdio: ["ignore", "pipe", "pipe"] }
  );
  t.after(() => {
    try { superDaemon.kill("SIGKILL"); } catch {}
    fs.rmSync(daemonDir, { recursive: true, force: true });
  });
  let daemonStderr = "";
  superDaemon.stderr.on("data", (c) => { daemonStderr += c.toString("utf8"); });
  const stateFile = path.join(daemonDir, "wakeup-daemon.json");
  for (let i = 0; i < 40 && !fs.existsSync(stateFile); i += 1) {
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(fs.existsSync(stateFile), true, "superagent-daemon must boot and write wakeup-daemon.json (" + daemonStderr + ")");
  fs.rmSync(daemonDir, { recursive: true, force: true });
  const exitCode = await new Promise((resolve, reject) => {
    const tmr = setTimeout(() => {
      superDaemon.kill("SIGKILL");
      reject(new Error("superagent-daemon failed to self-exit after temp DB deletion"));
    }, 5000);
    superDaemon.once("exit", (code) => {
      clearTimeout(tmr);
      resolve(code);
    });
  });
  assert.equal(exitCode, 0, "superagent-daemon must exit 0 once temp DB is deleted");
});
