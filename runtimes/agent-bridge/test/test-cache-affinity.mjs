import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { BridgeDatabase } from "../src/core/bridge-db.mjs";
import { McpStdioServer } from "../src/core/mcp-server.mjs";
import { registerBridgeTools } from "../src/core/bridge-tools.mjs";
import { executeTaskWakeupDriver } from "../src/runtime/drivers.mjs";
import {
  buildPiSystemPrompt,
  deduplicatePiContextBlocks,
} from "../src/runtime/pi-worker.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.env.BRIDGE_DISABLE_WAKEUP_DAEMON = "1";

function writeExecFixture(targetPath, jsBody) {
  const scriptPath = `${targetPath}.mjs`;
  fs.writeFileSync(scriptPath, jsBody, "utf8");
  const shQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
  fs.writeFileSync(
    targetPath,
    `#!/bin/sh\nexec ${shQuote(process.execPath)} ${shQuote(scriptPath)} "$@"\n`,
    "utf8"
  );
  fs.chmodSync(targetPath, 0o755);
  return targetPath;
}

class McpTestClient {
  constructor(serverName, env, cwd) {
    this.nextId = 0;
    this.pending = new Map();
    this.notifications = [];
    this.buffer = "";
    this.stderr = "";
    this.proc = spawn(
      process.execPath,
      [path.join(ROOT, "src/servers", `${serverName}-mcp.mjs`)],
      {
        cwd,
        env: {
          ...process.env,
          HOME: cwd,
          BRIDGE_DISABLE_CLI_WAKEUP: "1",
          BRIDGE_DISABLE_WAKEUP_DAEMON: "1",
          ...env,
        },
        stdio: ["pipe", "pipe", "pipe"],
      }
    );
    this.proc.stderr.on("data", (d) => {
      this.stderr += d.toString("utf8");
    });
    this.proc.stdout.on("data", (d) => {
      this.buffer += d.toString("utf8");
      let nl;
      while ((nl = this.buffer.indexOf("\n")) >= 0) {
        const line = this.buffer.slice(0, nl).trim();
        this.buffer = this.buffer.slice(nl + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        if (msg.id === undefined) {
          this.notifications.push(msg);
          continue;
        }
        const entry = this.pending.get(msg.id);
        if (!entry) continue;
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) entry.reject(new Error(msg.error.message));
        else entry.resolve(msg.result);
      }
    });
  }

  request(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP timeout: ${method} (${this.stderr})`));
      }, 15_000);
      this.pending.set(id, { resolve, reject, timer });
      this.proc.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`
      );
    });
  }

  async call(name, args = {}, allowError = false) {
    const res = await this.request("tools/call", { name, arguments: args });
    const parsed = JSON.parse(res.content[0].text);
    if (!allowError) {
      assert.ok(!res.isError && parsed.ok !== false, `${name}: ${JSON.stringify(parsed)}`);
    }
    return parsed;
  }

  async close() {
    if (this.proc.exitCode !== null || this.proc.signalCode !== null) return;
    const exited = new Promise((r) => this.proc.once("exit", r));
    this.proc.kill();
    await exited;
  }
}

test("codex_exec -> taskId resume -> codex_resume -> cli_resume replays prefix flags without invalid -s/-C on resume and parses cacheUsage", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cache-codex-"));
  const dbPath = path.join(tmp, "bridge.sqlite");
  const argsLog = path.join(tmp, "codex-args.jsonl");
  const mockCodex = writeExecFixture(
    path.join(tmp, "mock-codex"),
    `import fs from "node:fs";
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(argsLog)}, JSON.stringify(args) + "\\n");
if (args[0] === "exec" && args[1] === "resume" && (args.includes("-s") || args.includes("-C") || args.includes("--approve-for-me"))) {
  process.stderr.write("unexpected argument on codex exec resume: " + JSON.stringify(args));
  process.exit(2);
}
const mIdx = args.indexOf("-m");
const model = mIdx >= 0 ? args[mIdx + 1] : "gpt-6.2-sol";
console.log(JSON.stringify({ type: "thread.started", thread_id: "codex-thread-1", model }));
console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "ok:" + JSON.stringify(args) } }));
console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 10000, cached_input_tokens: 8500, output_tokens: 400 } }));
`
  );
  const client = new McpTestClient(
    "codex",
    { AGENT_BRIDGE_DB: dbPath, MCP_CALLER_AGENT: "antigravity", CODEX_BIN: mockCodex },
    tmp
  );
  const savedCodex = process.env.CODEX_BIN;
  process.env.CODEX_BIN = mockCodex;
  t.after(async () => {
    await client.close();
    if (savedCodex === undefined) delete process.env.CODEX_BIN;
    else process.env.CODEX_BIN = savedCodex;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const turn1 = await client.call("codex_exec", {
    prompt: "Turn 1",
    cwd: tmp,
    model: "gpt-6.2-sol",
    sandbox: "workspace-write",
    effort: "high",
    configOverrides: ['foo="bar"'],
  });
  assert.equal(turn1.sessionId, "codex-thread-1");
  assert.equal(turn1.usage.cacheHitRate, 0.85);
  assert.equal(turn1.usage.uncachedInputTokens, 1500);

  // Turn 2: continuing same taskId via codex_exec must use `exec resume` with `-c sandbox_mode=...`, NOT `-s` or `-C`
  const turn2 = await client.call("codex_exec", {
    taskId: turn1.taskId,
    prompt: "Turn 2",
    cwd: tmp,
  });
  assert.equal(turn2.ok, true);
  assert.equal(turn2.cacheReuse.resumed, true);

  // Turn 3: codex_resume with only sessionId (no taskId, no sandbox/effort/configOverrides) must replay them
  const turn3 = await client.call("codex_resume", {
    sessionId: "codex-thread-1",
    prompt: "Turn 3",
    cwd: tmp,
  });
  assert.equal(turn3.ok, true);
  assert.equal(turn3.usage.cacheHitRate, 0.85);

  // Turn 4: cli_resume wakeup driver must also replay sandbox_mode, effort, and configOverrides
  const db = new BridgeDatabase(dbPath);
  t.after(() => db.db.close());
  db.configureWakeupRoute({
    taskId: turn1.taskId,
    toAgent: "codex",
    targetSessionId: "codex-thread-1",
    driver: "cli_resume",
    cwd: tmp,
    enabled: true,
  });
  db.sendMessage({
    taskId: turn1.taskId,
    fromAgent: "antigravity",
    toAgent: "codex",
    content: "Wakeup turn",
  });
  const wake = await executeTaskWakeupDriver(db.engine, turn1.taskId, {
    toAgent: "codex",
    driverOverride: "cli_resume",
  });
  assert.equal(wake.delivered, true);

  const recorded = fs
    .readFileSync(argsLog, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(recorded.length, 4);
  for (const resumedArgs of recorded.slice(1)) {
    assert.equal(resumedArgs[0], "exec");
    assert.equal(resumedArgs[1], "resume");
    assert.equal(resumedArgs.includes("-s"), false);
    assert.equal(resumedArgs.includes("-C"), false);
    assert.ok(resumedArgs.includes('sandbox_mode="workspace-write"'), JSON.stringify(resumedArgs));
    assert.ok(resumedArgs.includes('model_reasoning_effort="high"'), JSON.stringify(resumedArgs));
    assert.ok(resumedArgs.includes('foo="bar"'), JSON.stringify(resumedArgs));
  }
});

test("claude_exec -> claude_resume -> claude_cli wakeup preserves systemPrompt, permissionMode, allowedTools, addDirs and parses cacheUsage", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cache-claude-"));
  const dbPath = path.join(tmp, "bridge.sqlite");
  const argsLog = path.join(tmp, "claude-args.jsonl");
  const extraDir = path.join(tmp, "extra");
  fs.mkdirSync(extraDir);
  const mockClaude = writeExecFixture(
    path.join(tmp, "mock-claude"),
    `import fs from "node:fs";
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(argsLog)}, JSON.stringify(args) + "\\n");
const mIdx = args.indexOf("--model");
const model = mIdx >= 0 ? args[mIdx + 1] : "claude-sonnet";
console.log(JSON.stringify({
  session_id: "claude-sess-1",
  model,
  is_error: false,
  result: "ok",
  usage: { input_tokens: 1000, cache_read_input_tokens: 9000, cache_creation_input_tokens: 0, output_tokens: 200 }
}));
`
  );
  const client = new McpTestClient(
    "claude-code",
    { AGENT_BRIDGE_DB: dbPath, MCP_CALLER_AGENT: "antigravity", CLAUDE_BIN: mockClaude },
    tmp
  );
  const savedClaude = process.env.CLAUDE_BIN;
  process.env.CLAUDE_BIN = mockClaude;
  t.after(async () => {
    await client.close();
    if (savedClaude === undefined) delete process.env.CLAUDE_BIN;
    else process.env.CLAUDE_BIN = savedClaude;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const turn1 = await client.call("claude_exec", {
    prompt: "Initial turn",
    cwd: tmp,
    model: "claude-sonnet",
    effort: "high",
    permissionMode: "acceptEdits",
    systemPrompt: "Strict system contract",
    appendSystemPrompt: "Extra rule",
    allowedTools: ["Read", "Edit"],
    disallowedTools: ["WebFetch"],
    addDirs: [extraDir],
  });
  assert.equal(turn1.sessionId, "claude-sess-1");
  assert.equal(turn1.usage.cacheHitRate, 0.9);

  // Resume with ONLY sessionId + prompt (no flags repeated by caller)
  const turn2 = await client.call("claude_resume", {
    sessionId: "claude-sess-1",
    prompt: "Follow-up turn",
    cwd: tmp,
  });
  assert.equal(turn2.ok, true);
  assert.equal(turn2.usage.cacheHitRate, 0.9);

  // Wakeup via claude_cli driver
  const db = new BridgeDatabase(dbPath);
  t.after(() => db.db.close());
  db.configureWakeupRoute({
    taskId: turn1.taskId,
    toAgent: "claude-code",
    targetSessionId: "claude-sess-1",
    driver: "claude_cli",
    cwd: tmp,
    enabled: true,
  });
  db.sendMessage({
    taskId: turn1.taskId,
    fromAgent: "antigravity",
    toAgent: "claude-code",
    content: "Wakeup claude",
  });
  const wake = await executeTaskWakeupDriver(db.engine, turn1.taskId, {
    toAgent: "claude-code",
    driverOverride: "claude_cli",
  });
  assert.equal(wake.delivered, true);

  const recorded = fs
    .readFileSync(argsLog, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(recorded.length, 3);
  for (const resumedArgs of recorded.slice(1)) {
    assert.ok(resumedArgs.includes("--resume") && resumedArgs.includes("claude-sess-1"));
    assert.ok(resumedArgs.includes("--permission-mode") && resumedArgs.includes("acceptEdits"));
    assert.ok(resumedArgs.includes("--system-prompt") && resumedArgs.includes("Strict system contract"));
    assert.ok(resumedArgs.includes("--append-system-prompt") && resumedArgs.includes("Extra rule"));
    assert.ok(resumedArgs.includes("--allowedTools") && resumedArgs.includes("Read") && resumedArgs.includes("Edit"));
    assert.ok(resumedArgs.includes("--disallowedTools") && resumedArgs.includes("WebFetch"));
    assert.ok(resumedArgs.includes("--add-dir") && resumedArgs.includes(extraDir));
    assert.ok(resumedArgs.includes("--effort") && resumedArgs.includes("high"));
  }
});

test("antigravity_exec(direct) -> agy_cli wakeup replays exact deliveryMode, sorted --add-dir, and byte-identical --settings JSON", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cache-agy-"));
  const dbPath = path.join(tmp, "bridge.sqlite");
  const argsLog = path.join(tmp, "agy-args.jsonl");
  const dirB = path.join(tmp, "dir-b");
  const dirA = path.join(tmp, "dir-a");
  fs.mkdirSync(dirB);
  fs.mkdirSync(dirA);
  const mockAgy = writeExecFixture(
    path.join(tmp, "mock-agy"),
    `import fs from "node:fs";
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(argsLog)}, JSON.stringify(args) + "\\n");
const mIdx = args.indexOf("--model");
const model = mIdx >= 0 ? args[mIdx + 1] : "gemini-4-argon-medium";
console.log(JSON.stringify({ event: "init", conversation_id: "agy-conv-1", init: { model } }));
console.log(JSON.stringify({ event: "result", result: { conversation_id: "agy-conv-1", status: "SUCCESS", response: "ok", usage: { input_tokens: 2000, cache_read_tokens: 18000, output_tokens: 500 } } }));
`
  );
  const client = new McpTestClient(
    "antigravity",
    { AGENT_BRIDGE_DB: dbPath, MCP_CALLER_AGENT: "codex", AGY_BIN: mockAgy },
    tmp
  );
  const savedAgy = process.env.AGY_BIN;
  process.env.AGY_BIN = mockAgy;
  t.after(async () => {
    await client.close();
    if (savedAgy === undefined) delete process.env.AGY_BIN;
    else process.env.AGY_BIN = savedAgy;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const turn1 = await client.call("antigravity_exec", {
    prompt: "Direct mode turn 1",
    cwd: tmp,
    model: "gemini-4-argon-medium",
    effort: "medium",
    deliveryMode: "direct",
    readRoots: [dirB, dirA],
    forbiddenOperations: ["ssh"],
    autoWakeup: true,
  });
  assert.equal(turn1.ok, true);
  assert.equal(turn1.usage.cacheHitRate, 0.9);
  assert.equal(turn1.wakeupRoute.effort, "medium");

  const db = new BridgeDatabase(dbPath);
  t.after(() => db.db.close());
  db.sendMessage({
    taskId: turn1.taskId,
    fromAgent: "codex",
    toAgent: "antigravity",
    content: "Follow up on direct session",
  });
  const wake = await executeTaskWakeupDriver(db.engine, turn1.taskId, {
    toAgent: "antigravity",
    driverOverride: "agy_cli",
  });
  assert.equal(wake.delivered, true);

  const [args1, args2] = fs
    .readFileSync(argsLog, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

  const settings1 = args1[args1.indexOf("--settings") + 1];
  const settings2 = args2[args2.indexOf("--settings") + 1];
  assert.equal(settings2, settings1, "agy_cli wakeup must produce byte-identical --settings JSON");
  const parsedSettings = JSON.parse(settings2);
  assert.equal(
    parsedSettings.permissions.deny?.includes("write_file(*)"),
    false,
    "direct mode wakeup must NOT inject write_file(*) deny"
  );

  // Check sorted --add-dir order
  const addDirs = (arr) =>
    arr.flatMap((v, idx) => (v === "--add-dir" ? [arr[idx + 1]] : []));
  assert.deepEqual(addDirs(args1), [path.resolve(dirA), path.resolve(dirB)]);
  assert.deepEqual(addDirs(args2), addDirs(args1));
});

test("reuseWarmSession reuses warm idle session, rejects blind tasks, and waitForCompletion=false completes asynchronously", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cache-warm-async-"));
  const dbPath = path.join(tmp, "bridge.sqlite");
  const mockCodex = writeExecFixture(
    path.join(tmp, "mock-codex"),
    `const args = process.argv.slice(2);
const mIdx = args.indexOf("-m");
const model = mIdx >= 0 ? args[mIdx + 1] : "gpt-6.2-sol";
const isResume = args[0] === "exec" && args[1] === "resume";
const sid = isResume ? args[args.length - 2] : "warm-thread-42";
console.log(JSON.stringify({ type: "thread.started", thread_id: sid, model }));
console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "done:" + sid } }));
console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 4000, cached_input_tokens: 3600, output_tokens: 100 } }));
`
  );
  const client = new McpTestClient(
    "codex",
    { AGENT_BRIDGE_DB: dbPath, MCP_CALLER_AGENT: "antigravity", CODEX_BIN: mockCodex },
    tmp
  );
  t.after(async () => {
    await client.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const first = await client.call("codex_exec", {
    prompt: "Warm up session",
    cwd: tmp,
    model: "gpt-6.2-sol",
    effort: "medium",
  });
  assert.equal(first.sessionId, "warm-thread-42");

  // New task with reuseWarmSession=true must reuse warm-thread-42
  const second = await client.call("codex_exec", {
    prompt: "Reuse warm session",
    cwd: tmp,
    model: "gpt-6.2-sol",
    reuseWarmSession: true,
  });
  assert.equal(second.sessionId, "warm-thread-42");
  assert.equal(second.cacheReuse.reusedWarmSession, true);

  // Blind task must refuse reuseWarmSession
  const db = new BridgeDatabase(dbPath);
  t.after(() => db.db.close());
  db.createTask({
    taskId: "blind-task-1",
    fromAgent: "antigravity",
    assignedTo: "codex",
    prompt: "Independent audit",
    cwd: tmp,
    requiredModel: "gpt-6.2-sol",
    metadata: { isolationProfile: "blind", taskKind: "blind_review" },
  });
  const blindRejected = await client.call(
    "codex_exec",
    {
      taskId: "blind-task-1",
      prompt: "Independent audit",
      cwd: tmp,
      model: "gpt-6.2-sol",
      reuseWarmSession: true,
    },
    true
  );
  assert.equal(blindRejected.ok, false);
  assert.match(blindRejected.error, /prohibited on blind-isolated/i);

  // Detached async execution (waitForCompletion=false)
  const asyncRes = await client.call("codex_exec", {
    prompt: "Run detached",
    cwd: tmp,
    model: "gpt-6.2-sol",
    reuseWarmSession: true,
    waitForCompletion: false,
  });
  assert.equal(asyncRes.ok, true);
  assert.equal(asyncRes.asyncDispatched, true);
  assert.ok(asyncRes.workerPid > 0);

  // Wait up to 5s for detached worker to complete and post inbox message
  let finished = null;
  for (let i = 0; i < 100; i++) {
    const task = db.getTaskById(asyncRes.taskId);
    if (task?.phase === "cli_turn_ended") {
      finished = task;
      break;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.ok(finished, "detached async CLI worker must update task to cli_turn_ended");
  assert.equal(finished.bound_conversation_id, "warm-thread-42");
  const inbox = db.readMessages({
    taskId: asyncRes.taskId,
    toAgent: "antigravity",
    markAsRead: false,
  });
  assert.ok(inbox.some((m) => m.metadata?.asyncCliWorker === true));
});

test("McpStdioServer suppresses spurious hot-reload list_changed when schema is unchanged and bridge_wait_for_delivery caps wait at 240s", async (t) => {
  // 1. Canonical signature stability + watcher gating
  const srv = new McpStdioServer({ name: "sig-test" });
  const sig1 = srv._computeToolsSignature([
    { name: "t1", description: "d1", inputSchema: { type: "object", properties: { b: { type: "string" }, a: { type: "number" } } } },
  ]);
  const sig2 = srv._computeToolsSignature([
    { name: "t1", description: "d1", inputSchema: { properties: { a: { type: "number" }, b: { type: "string" } }, type: "object" } },
  ]);
  assert.equal(sig1, sig2, "canonical signature must ignore key insertion order");

  const sig3 = srv._computeToolsSignature([
    { name: "t1", description: "d1-changed", inputSchema: { type: "object", properties: { b: { type: "string" }, a: { type: "number" } } } },
  ]);
  assert.notEqual(sig1, sig3, "description changes must change signature");

  // 2. bridge_wait_for_delivery clamps timeoutMs > 240000
  const db = new BridgeDatabase(":memory:");
  t.after(() => db.db.close());
  let observedTimeout = null;
  db.waitForDelivery = async ({ timeoutMs }) => {
    observedTimeout = timeoutMs;
    return { hasUpdates: false, updatesReceived: 0, nextCursor: 0 };
  };
  const tools = new Map();
  registerBridgeTools(
    {
      registerTool: (def, handler) => tools.set(def.name, handler),
      registerResource() {},
      sendNotification() {},
    },
    db,
    { toolProfile: "lead" }
  );
  const capped = await tools.get("bridge_wait_for_delivery")({ timeoutMs: 600_000 });
  assert.equal(observedTimeout, 240_000);
  assert.equal(capped.cacheTtlCapped, true);
  assert.match(capped.idleGuidance, /240s/);
});

test("pi-worker keeps system prompt caller-invariant, omits cacheWarming:off in task_explicit, and deduplicates unchanged contextFiles", () => {
  const p1 = buildPiSystemPrompt({ actorAgent: "codex", projectRoot: "/repo" }, false);
  const p2 = buildPiSystemPrompt({ actorAgent: "antigravity", projectRoot: "/repo" }, false);
  assert.equal(p1, p2, "PI system prompt must not vary by actorAgent");

  const priorMessages = [
    {
      role: "user",
      content: [
        { type: "text", text: "Source: src/a.py\nprint('v1')\n\nTask delta:\nInspect a.py" },
      ],
    },
  ];
  const deduped = deduplicatePiContextBlocks(priorMessages, [
    { rel: "src/a.py", content: "print('v1')" },
    { rel: "src/b.py", content: "print('new')" },
  ]);
  assert.equal(deduped[0], "Source: src/a.py (unchanged since earlier turn in this session)");
  assert.equal(deduped[1], "Source: src/b.py\nprint('new')");

  // If file changed on disk, it must be re-injected in full
  const modified = deduplicatePiContextBlocks(priorMessages, [
    { rel: "src/a.py", content: "print('v2')" },
  ]);
  assert.equal(modified[0], "Source: src/a.py\nprint('v2')");

  // Verify source does not hardcode cacheWarming: "off" in task_explicit branch
  const piWorkerSrc = fs.readFileSync(
    path.join(ROOT, "src/runtime/pi-worker.mjs"),
    "utf8"
  );
  const taskExplicitBlock = piWorkerSrc.slice(
    piWorkerSrc.indexOf('spec.sessionMode === "task_explicit"'),
    piWorkerSrc.indexOf("settingsManager.applyOverrides(appliedOverrides)")
  );
  assert.equal(taskExplicitBlock.includes("cacheWarming"), false);
});
