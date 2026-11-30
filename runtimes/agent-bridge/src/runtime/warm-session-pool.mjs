import crypto from "node:crypto";
import process from "node:process";
import { spawn } from "node:child_process";
import {
  buildAgyCliArgs,
  buildClaudeCliArgs,
  computeCacheUsage,
} from "../core/preflight.mjs";

function hashPrefix(obj) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(obj || {}))
    .digest("hex")
    .slice(0, 16);
}

/**
 * Shared multi-thread Codex `app-server --listen stdio://` JSON-RPC connection.
 */
class CodexAppServerSlot {
  constructor({ binary, cwd }) {
    this.kind = "codex";
    this.binary = binary;
    this.cwd = cwd;
    this.child = null;
    this.pid = null;
    this.readyPromise = null;
    this.closed = false;
    this.seq = 0;
    this.pending = new Map();
    this.activeTurns = new Map();
    this.earlyTurnEvents = new Map();
    this.turnUsageByTurnId = new Map();
    this.loadedThreads = new Set();
    this.threadSignatures = new Map();
    this.threadModels = new Map();
    this.busyThreads = new Set();
    this.inFlight = 0;
    this.lastUsedAt = Date.now();
    this.stdoutBuf = "";
  }

  _processTurnNotification(method, params) {
    if (method === "thread/tokenUsage/updated") {
      const tu =
        params.tokenUsage?.last ||
        params.tokenUsage?.total ||
        params.usage ||
        null;
      const tid = params.turnId || params.turn_id || null;
      if (tu && tid) {
        const turn = this.activeTurns.get(tid);
        if (turn) turn.lastTokenUsage = tu;
        else this.turnUsageByTurnId.set(tid, tu);
      } else if (tu && params.threadId) {
        for (const t of this.activeTurns.values()) {
          if (t.threadId === params.threadId) t.lastTokenUsage = tu;
        }
      }
      return;
    }
    if (method === "item/completed" && params.turnId) {
      const turn = this.activeTurns.get(params.turnId);
      if (!turn) {
        const list = this.earlyTurnEvents.get(params.turnId) || [];
        list.push({ method, params });
        this.earlyTurnEvents.set(params.turnId, list);
        return;
      }
      if (params.item?.type === "agentMessage" || params.item?.type === "agent_message") {
        turn.messages.push(params.item.text || "");
      }
      if (params.item?.model && !turn.actualModel) {
        turn.actualModel = params.item.model;
      }
    } else if (method === "turn/completed" && params.turn?.id) {
      const turn = this.activeTurns.get(params.turn.id);
      if (!turn) {
        const list = this.earlyTurnEvents.get(params.turn.id) || [];
        list.push({ method, params });
        this.earlyTurnEvents.set(params.turn.id, list);
        return;
      }
      this.activeTurns.delete(params.turn.id);
      for (const item of params.turn.items || []) {
        if (item.type === "agentMessage" || item.type === "agent_message") {
          if (typeof item.text === "string" && item.text) turn.messages.push(item.text);
        }
      }
      const bufferedUsage = this.turnUsageByTurnId.get(params.turn.id) || null;
      this.turnUsageByTurnId.delete(params.turn.id);
      const rawUsage =
        params.turn.usage || params.usage || turn.lastTokenUsage || bufferedUsage || null;
      const cacheUsage = rawUsage
        ? computeCacheUsage({
            inputTokens: rawUsage.input_tokens ?? rawUsage.inputTokens ?? null,
            cachedInputTokens:
              rawUsage.cached_input_tokens ?? rawUsage.cachedInputTokens ?? null,
            outputTokens: rawUsage.output_tokens ?? rawUsage.outputTokens ?? null,
            inputIncludesCached: true,
          })
        : null;
      if (params.turn.status && params.turn.status !== "completed") {
        turn.reject(new Error(`Codex app-server turn ended with status '${params.turn.status}'`));
      } else {
        const verifiedModel = params.turn.model || turn.actualModel || null;
        turn.resolve({
          sessionId: turn.threadId,
          actualModel: verifiedModel,
          modelVerifiedBy: verifiedModel ? "runtime_init_metadata" : "cli_flag",
          response: turn.messages.at(-1) || "",
          cacheUsage,
          warmWorkerPid: this.pid,
        });
      }
    }
  }

  _send(obj) {
    if (this.closed || !this.child?.stdin?.writable) {
      throw new Error("Codex app-server stdin is closed");
    }
    this.child.stdin.write(`${JSON.stringify(obj)}\n`);
  }

  _rpc(method, params, timeoutMs = 30_000) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Codex app-server RPC '${method}' timed out`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      try {
        this._send({ id, method, params });
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  async ensureStarted() {
    if (this.closed) throw new Error("Codex app-server slot is closed");
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = (async () => {
      this.child = spawn(this.binary, ["app-server", "--listen", "stdio://"], {
        cwd: this.cwd || process.cwd(),
        stdio: ["pipe", "pipe", "pipe"],
      });
      this.pid = this.child.pid || null;

      const failAll = (reason) => {
        this.closed = true;
        for (const h of this.pending.values()) h.reject(new Error(reason));
        this.pending.clear();
        for (const t of this.activeTurns.values()) t.reject(new Error(reason));
        this.activeTurns.clear();
      };

      this.child.on("error", (err) => failAll(`Codex app-server error: ${err.message}`));
      this.child.on("exit", (code, sig) =>
        failAll(`Codex app-server exited (code=${code}, sig=${sig})`)
      );

      this.child.stdout.setEncoding("utf8");
      this.child.stdout.on("data", (chunk) => {
        this.stdoutBuf += chunk;
        let nl;
        while ((nl = this.stdoutBuf.indexOf("\n")) !== -1) {
          const line = this.stdoutBuf.slice(0, nl).trim();
          this.stdoutBuf = this.stdoutBuf.slice(nl + 1);
          if (!line) continue;
          let msg;
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          if (msg.id !== undefined && msg.method !== undefined) {
            try {
              this._send({
                id: msg.id,
                error: {
                  code: -32000,
                  message: "Non-interactive warm pool denies interactive host prompts.",
                },
              });
            } catch {
              // ignore
            }
            continue;
          }
          if (msg.id !== undefined && this.pending.has(msg.id)) {
            const h = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            if (msg.error) {
              h.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
            } else {
              h.resolve(msg.result);
            }
            continue;
          }
          const method = msg.method || "";
          const params = msg.params || {};
          this._processTurnNotification(method, params);
        }
      });

      await this._rpc("initialize", {
        clientInfo: { name: "agent-bridge-warm-pool", version: "2.0.0" },
        capabilities: { experimentalApi: true },
      });
      this._send({ method: "initialized", params: {} });
    })();
    return this.readyPromise;
  }

  async executeTurn({
    sessionId = null,
    sessionIsOpportunistic = false,
    prompt,
    cwd,
    model = null,
    sandbox = "workspace-write",
    effort = null,
    appServerConfig = {},
    timeoutMs = 300_000,
  }) {
    let targetSessionId = sessionId || null;
    const desiredSig = hashPrefix({ cwd, model, sandbox, appServerConfig });
    if (targetSessionId && this.busyThreads.has(targetSessionId)) {
      if (sessionIsOpportunistic) {
        targetSessionId = null;
      } else {
        throw new Error(
          `Codex warm thread '${targetSessionId}' already has an active turn in flight.`
        );
      }
    }
    if (
      targetSessionId &&
      sessionIsOpportunistic &&
      this.threadSignatures.has(targetSessionId) &&
      this.threadSignatures.get(targetSessionId) !== desiredSig
    ) {
      targetSessionId = null;
    }

    let lockedThreadId = targetSessionId;
    if (lockedThreadId) {
      this.busyThreads.add(lockedThreadId);
    }

    this.inFlight += 1;
    this.lastUsedAt = Date.now();
    try {
      try {
        await this.ensureStarted();
      } catch (startErr) {
        if (startErr && typeof startErr === "object") {
          startErr.beforeTurnSubmission = true;
        }
        throw startErr;
      }

      let threadId = targetSessionId;
      let reportedModel = null;
      try {
        if (!threadId) {
          const started = await this._rpc("thread/start", {
            ...(model ? { model } : {}),
            cwd: cwd || this.cwd || process.cwd(),
            config: appServerConfig || {},
            sandbox: sandbox || "workspace-write",
            approvalPolicy: "never",
            allowProviderModelFallback: false,
          });
          threadId = started?.thread?.id || started?.threadId;
          reportedModel = started?.model || started?.thread?.model || null;
          if (!threadId) throw new Error("Codex app-server thread/start omitted thread.id");
          this.loadedThreads.add(threadId);
          this.threadSignatures.set(threadId, desiredSig);
          if (reportedModel) this.threadModels.set(threadId, reportedModel);
          this.busyThreads.add(threadId);
          lockedThreadId = threadId;
        } else if (
          !this.loadedThreads.has(threadId) ||
          this.threadSignatures.get(threadId) !== desiredSig
        ) {
          const resumed = await this._rpc("thread/resume", {
            threadId,
            ...(model ? { model } : {}),
            cwd: cwd || this.cwd || process.cwd(),
            config: appServerConfig || {},
            sandbox: sandbox || "workspace-write",
            approvalPolicy: "never",
          });
          reportedModel = resumed?.model || resumed?.thread?.model || null;
          this.loadedThreads.add(threadId);
          this.threadSignatures.set(threadId, desiredSig);
          if (reportedModel) this.threadModels.set(threadId, reportedModel);
          else if (model) this.threadModels.set(threadId, model);
        } else {
          const cachedModel = this.threadModels.get(threadId) || null;
          reportedModel = model && cachedModel && model !== cachedModel ? null : cachedModel;
        }
      } catch (preTurnErr) {
        if (preTurnErr && typeof preTurnErr === "object") {
          preTurnErr.beforeTurnSubmission = true;
        }
        throw preTurnErr;
      }

      let resolveTurn;
      let rejectTurn;
      const turnPromise = new Promise((res, rej) => {
        resolveTurn = res;
        rejectTurn = rej;
      });

      const turnStartResp = await this._rpc("turn/start", {
        threadId,
        ...(model ? { model } : {}),
        ...(effort ? { effort } : {}),
        cwd: cwd || this.cwd || process.cwd(),
        input: [{ type: "text", text: prompt }],
      });
      const turnId = turnStartResp?.turn?.id || turnStartResp?.turnId;
      if (!turnId) throw new Error("Codex app-server turn/start omitted turn.id");

      const timer = setTimeout(() => {
        this.activeTurns.delete(turnId);
        this.close();
        rejectTurn(new Error(`Codex warm turn timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.activeTurns.set(turnId, {
        threadId,
        requestedModel: model,
        actualModel: reportedModel,
        lastTokenUsage: null,
        messages: [],
        resolve: (v) => {
          clearTimeout(timer);
          resolveTurn(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          rejectTurn(e);
        },
      });
      const buffered = this.earlyTurnEvents.get(turnId);
      if (buffered) {
        this.earlyTurnEvents.delete(turnId);
        for (const ev of buffered) this._processTurnNotification(ev.method, ev.params);
      }

      return await turnPromise;
    } finally {
      if (lockedThreadId) {
        this.busyThreads.delete(lockedThreadId);
      }
      this.inFlight = Math.max(0, this.inFlight - 1);
      this.lastUsedAt = Date.now();
    }
  }

  close() {
    this.closed = true;
    try {
      this.child?.stdin?.end();
      this.child?.kill("SIGTERM");
    } catch {
      // ignore
    }
  }
}

/**
 * Persistent NDJSON stream-json worker slot for Claude Code or Antigravity CLI.
 */
class StreamJsonWorkerSlot {
  constructor({ agent, binary, args, cwd, prefixHash }) {
    this.kind = agent;
    this.agent = agent;
    this.binary = binary;
    this.args = args;
    this.cwd = cwd;
    this.prefixHash = prefixHash;
    this.sessionId = null;
    this.child = null;
    this.pid = null;
    this.closed = false;
    this.inFlight = 0;
    this.lastUsedAt = Date.now();
    this.stdoutBuf = "";
    this.currentTurn = null;
  }

  _ensureProcess() {
    if (this.closed) throw new Error(`${this.agent} warm slot is closed`);
    if (this.child) return;
    this.child = spawn(this.binary, this.args, {
      cwd: this.cwd || process.cwd(),
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.pid = this.child.pid || null;

    const failTurn = (reason) => {
      this.closed = true;
      if (this.currentTurn) {
        const t = this.currentTurn;
        this.currentTurn = null;
        t.reject(new Error(reason));
      }
    };

    this.child.on("error", (err) => failTurn(`${this.agent} warm worker error: ${err.message}`));
    this.child.on("exit", (code, sig) =>
      failTurn(`${this.agent} warm worker exited (code=${code}, sig=${sig})`)
    );

    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk) => {
      this.stdoutBuf += chunk;
      let nl;
      while ((nl = this.stdoutBuf.indexOf("\n")) !== -1) {
        const line = this.stdoutBuf.slice(0, nl).trim();
        this.stdoutBuf = this.stdoutBuf.slice(nl + 1);
        if (!line || !this.currentTurn) continue;
        let ev;
        try {
          ev = JSON.parse(line);
        } catch {
          continue;
        }
        this._handleEvent(ev);
      }
    });
  }

  _handleEvent(ev) {
    const turn = this.currentTurn;
    if (!turn) return;
    if (this.agent === "claude-code") {
      if (ev.session_id || ev.sessionId) {
        turn.sessionId = ev.session_id || ev.sessionId;
      }
      if (!turn.actualModel && (ev.model || ev.model_id)) {
        turn.actualModel = ev.model || ev.model_id;
      }
      if (ev.type === "result") {
        this.currentTurn = null;
        if (ev.is_error || ev.permission_denials?.length) {
          turn.reject(new Error(ev.result || "Claude warm turn reported error or permission denial"));
          return;
        }
        const rawUsage = ev.usage || null;
        const cacheUsage = rawUsage
          ? computeCacheUsage({
              inputTokens: rawUsage.input_tokens ?? null,
              cachedInputTokens: rawUsage.cache_read_input_tokens ?? null,
              cacheWriteTokens: rawUsage.cache_creation_input_tokens ?? null,
              outputTokens: rawUsage.output_tokens ?? null,
              inputIncludesCached: false,
            })
          : null;
        const sid = ev.session_id || ev.sessionId || turn.sessionId || this.sessionId;
        this.sessionId = sid;
        turn.resolve({
          sessionId: sid,
          actualModel: ev.model || turn.actualModel || null,
          modelVerifiedBy: ev.model || turn.actualModel ? "claude_json_output" : "cli_flag",
          response: typeof ev.result === "string" ? ev.result : "",
          cacheUsage,
          warmWorkerPid: this.pid,
        });
      }
    } else if (this.agent === "antigravity") {
      if (ev.conversation_id || ev.init?.conversation_id) {
        turn.sessionId = ev.conversation_id || ev.init?.conversation_id;
      }
      if (!turn.actualModel && (ev.init?.model || ev.model)) {
        turn.actualModel = ev.init?.model || ev.model;
      }
      if (ev.event === "result" && ev.result) {
        this.currentTurn = null;
        if (ev.result.status && ev.result.status !== "SUCCESS") {
          turn.reject(new Error(`Antigravity warm turn status=${ev.result.status}`));
          return;
        }
        if (Array.isArray(ev.result.denied_actions) && ev.result.denied_actions.length > 0) {
          turn.reject(new Error("Antigravity warm turn reported denied_actions"));
          return;
        }
        const rawUsage = ev.result.usage || null;
        const cacheUsage = rawUsage
          ? computeCacheUsage({
              inputTokens: rawUsage.input_tokens ?? null,
              cachedInputTokens: rawUsage.cache_read_tokens ?? null,
              outputTokens: rawUsage.output_tokens ?? null,
              inputIncludesCached: false,
            })
          : null;
        const sid = ev.result.conversation_id || turn.sessionId || this.sessionId;
        this.sessionId = sid;
        turn.resolve({
          sessionId: sid,
          actualModel: turn.actualModel || null,
          modelVerifiedBy: turn.actualModel ? "runtime_init_metadata" : "cli_flag",
          response: typeof ev.result.response === "string" ? ev.result.response : "",
          cacheUsage,
          warmWorkerPid: this.pid,
        });
      }
    }
  }

  async executeTurn({ prompt, timeoutMs = 300_000 }) {
    try {
      this._ensureProcess();
    } catch (spawnErr) {
      if (spawnErr && typeof spawnErr === "object") {
        spawnErr.beforeTurnSubmission = true;
      }
      throw spawnErr;
    }
    if (this.currentTurn) {
      throw new Error(`${this.agent} warm worker slot is already busy`);
    }
    this.inFlight = 1;
    this.lastUsedAt = Date.now();
    try {
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.currentTurn = null;
          this.close();
          reject(new Error(`${this.agent} warm turn timed out after ${timeoutMs}ms`));
        }, timeoutMs);
        this.currentTurn = {
          sessionId: this.sessionId,
          actualModel: null,
          resolve: (v) => {
            clearTimeout(timer);
            resolve(v);
          },
          reject: (e) => {
            clearTimeout(timer);
            reject(e);
          },
        };
        const envelope =
          this.agent === "claude-code"
            ? { type: "user", message: { role: "user", content: prompt } }
            : { type: "user", content: prompt, prompt };
        try {
          this.child.stdin.write(`${JSON.stringify(envelope)}\n`);
        } catch (writeErr) {
          clearTimeout(timer);
          this.currentTurn = null;
          if (writeErr && typeof writeErr === "object") {
            writeErr.beforeTurnSubmission = true;
          }
          reject(writeErr);
        }
      });
    } finally {
      this.inFlight = 0;
      this.lastUsedAt = Date.now();
    }
  }

  close() {
    this.closed = true;
    try {
      this.child?.stdin?.end();
      this.child?.kill("SIGTERM");
    } catch {
      // ignore
    }
  }
}

/**
 * Bounded 3-provider warm session pool (6-minute idle reaping, zero synthetic pings,
 * automatic fallback to one-shot CLI resume on error/eviction).
 */
export class WarmSessionPool {
  constructor({
    maxWarmWorkers = 4,
    idleTtlMs = 360_000,
    sweepIntervalMs = 30_000,
  } = {}) {
    this.maxWarmWorkers = Math.max(1, Number(maxWarmWorkers) || 4);
    this.idleTtlMs = Math.max(50, Number(idleTtlMs) || 360_000);
    this.sweepIntervalMs = Math.max(25, Number(sweepIntervalMs) || 30_000);
    this.codexSlots = new Map(); // binary -> CodexAppServerSlot
    this.streamSlots = new Map(); // `${agent}:${sessionId}` -> StreamJsonWorkerSlot
    this._sweepTimer = setInterval(() => this.sweepIdle(), this.sweepIntervalMs);
    if (typeof this._sweepTimer.unref === "function") this._sweepTimer.unref();
  }

  _allSlots() {
    return [...this.codexSlots.values(), ...this.streamSlots.values()];
  }

  _evictLruIfNeeded() {
    while (this._allSlots().length >= this.maxWarmWorkers) {
      const idleCandidates = [];
      for (const [k, s] of this.streamSlots.entries()) {
        if (s.inFlight === 0) idleCandidates.push({ map: this.streamSlots, key: k, slot: s });
      }
      for (const [k, s] of this.codexSlots.entries()) {
        if (s.inFlight === 0) idleCandidates.push({ map: this.codexSlots, key: k, slot: s });
      }
      if (idleCandidates.length === 0) break;
      idleCandidates.sort((a, b) => a.slot.lastUsedAt - b.slot.lastUsedAt);
      const victim = idleCandidates[0];
      victim.slot.close();
      victim.map.delete(victim.key);
    }
  }

  sweepIdle(nowMs = Date.now()) {
    let reaped = 0;
    for (const [k, s] of this.codexSlots.entries()) {
      if (s.closed || (s.inFlight === 0 && nowMs - s.lastUsedAt > this.idleTtlMs)) {
        s.close();
        this.codexSlots.delete(k);
        reaped += 1;
      }
    }
    for (const [k, s] of this.streamSlots.entries()) {
      if (s.closed || (s.inFlight === 0 && nowMs - s.lastUsedAt > this.idleTtlMs)) {
        s.close();
        this.streamSlots.delete(k);
        reaped += 1;
      }
    }
    return reaped;
  }

  getStats() {
    this.sweepIdle();
    const slots = [];
    for (const [k, s] of this.codexSlots.entries()) {
      slots.push({
        key: `codex:${k}`,
        agent: "codex",
        pid: s.pid,
        inFlight: s.inFlight,
        loadedThreads: s.loadedThreads.size,
        idleMs: Date.now() - s.lastUsedAt,
      });
    }
    for (const [k, s] of this.streamSlots.entries()) {
      slots.push({
        key: k,
        agent: s.agent,
        pid: s.pid,
        sessionId: s.sessionId,
        inFlight: s.inFlight,
        idleMs: Date.now() - s.lastUsedAt,
      });
    }
    return {
      activeSlots: slots.length,
      maxWarmWorkers: this.maxWarmWorkers,
      idleTtlMs: this.idleTtlMs,
      slots,
    };
  }

  async executeTurn(spec) {
    const {
      agent,
      binary,
      sessionId = null,
      sessionIsOpportunistic = false,
      prompt,
      cwd = process.cwd(),
      model = null,
      sandbox = "workspace-write",
      effort = null,
      prefixContract = {},
      appServerConfig = {},
      timeoutMs = 300_000,
    } = spec;

    if (agent === "codex") {
      let slot = this.codexSlots.get(binary);
      if (slot?.closed) {
        this.codexSlots.delete(binary);
        slot = null;
      }
      if (!slot) {
        this._evictLruIfNeeded();
        slot = new CodexAppServerSlot({ binary, cwd });
        this.codexSlots.set(binary, slot);
      }
      try {
        return await slot.executeTurn({
          sessionId,
          sessionIsOpportunistic,
          prompt,
          cwd,
          model,
          sandbox,
          effort,
          appServerConfig,
          timeoutMs,
        });
      } catch (err) {
        if (slot.closed) this.codexSlots.delete(binary);
        throw err;
      }
    }

    if (agent === "claude-code" || agent === "antigravity") {
      const pHash = hashPrefix({ agent, cwd, model, effort, prefixContract });
      let targetSessionId = sessionId || null;
      const existingKey = targetSessionId ? `${agent}:${targetSessionId}` : null;
      let slot = existingKey ? this.streamSlots.get(existingKey) : null;
      if (slot && slot.inFlight > 0) {
        if (sessionIsOpportunistic) {
          targetSessionId = null;
          slot = null;
        } else {
          throw new Error(
            `${agent} warm session '${targetSessionId}' already has an active turn in flight.`
          );
        }
      } else if (slot && (slot.closed || slot.prefixHash !== pHash)) {
        slot.close();
        this.streamSlots.delete(existingKey);
        slot = null;
      }
      let slotKey = existingKey;
      if (!slot) {
        this._evictLruIfNeeded();
        const args = [
          "-p",
          "--input-format",
          "stream-json",
          "--output-format",
          "stream-json",
          "--verbose",
          ...buildClaudeCliArgs(prefixContract, { resumeSessionId: targetSessionId }).slice(3),
        ];
        slot = new StreamJsonWorkerSlot({
          agent,
          binary,
          args,
          cwd,
          prefixHash: pHash,
        });
        slotKey = targetSessionId
          ? `${agent}:${targetSessionId}`
          : `${agent}:pending:${crypto.randomUUID()}`;
        this.streamSlots.set(slotKey, slot);
      }

      try {
        const res = await slot.executeTurn({ prompt, timeoutMs });
        if (res.sessionId) {
          const finalKey = `${agent}:${res.sessionId}`;
          if (slotKey && slotKey !== finalKey && this.streamSlots.get(slotKey) === slot) {
            this.streamSlots.delete(slotKey);
          }
          if (!this.streamSlots.has(finalKey)) {
            this.streamSlots.set(finalKey, slot);
          }
        }
        return res;
      } catch (err) {
        slot.close();
        if (slotKey && this.streamSlots.get(slotKey) === slot) {
          this.streamSlots.delete(slotKey);
        }
        throw err;
      }
    }

    throw new Error(`WarmSessionPool does not support agent '${agent}'`);
  }

  async executeWithFallback(spec, oneShotFallbackFn) {
    if (
      process.env.BRIDGE_DISABLE_WARM_POOL === "1" ||
      spec.preferOneShot === true ||
      spec.agent === "antigravity" ||
      !spec.binary
    ) {
      const out = await oneShotFallbackFn({ isFallback: false });
      return { ...out, transport: "cli_oneshot" };
    }
    try {
      const warm = await this.executeTurn(spec);
      return { ...warm, ok: true, transport: "warm_pool" };
    } catch (warmErr) {
      if (!warmErr?.beforeTurnSubmission) {
        return {
          ok: false,
          transport: "warm_pool",
          sessionId: spec.sessionId || null,
          error: warmErr?.message || String(warmErr),
        };
      }
      const out = await oneShotFallbackFn({ isFallback: true, warmError: warmErr });
      return {
        ...out,
        transport: "cli_fallback",
        warmFallbackReason: warmErr?.message || String(warmErr),
      };
    }
  }

  closeAll() {
    clearInterval(this._sweepTimer);
    for (const s of this.codexSlots.values()) s.close();
    this.codexSlots.clear();
    for (const s of this.streamSlots.values()) s.close();
    this.streamSlots.clear();
  }
}
