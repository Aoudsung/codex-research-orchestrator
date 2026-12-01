import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { BridgeDatabase, resolveBridgeDbPath } from "../core/bridge-db.mjs";
import { registerBridgeTools } from "../core/bridge-tools.mjs";
import {
  getBridgeSourceMtimeMs,
  resolveDaemonSocketPath,
} from "../core/daemon-client.mjs";
import { WarmSessionPool } from "./warm-session-pool.mjs";

const THIS_FILE = fileURLToPath(import.meta.url);

class RegistryHost {
  constructor(bridgeDb) {
    this.tools = new Map();
    this.resources = new Map();
    this.executionAdmission = {
      names: new Set([
        "bridge_dispatch",
        "bridge_plan_dispatch",
        "pi_exec",
        "codex_exec",
        "claude_exec",
        "antigravity_exec",
      ]),
      admit: () => bridgeDb.admitExecution(),
    };
  }

  registerTool({ name, description, inputSchema, annotations }, handler) {
    const normalizedSchema = {
      type: "object",
      properties: {},
      additionalProperties: false,
      ...(inputSchema || {}),
    };
    this.tools.set(name, {
      definition: {
        name,
        description,
        inputSchema: normalizedSchema,
        ...(annotations && typeof annotations === "object" ? { annotations } : {}),
      },
      handler: (args) => {
        if (this.executionAdmission.names.has(name)) this.executionAdmission.admit();
        return handler(args);
      },
    });
  }

  registerResource(def, handler) {
    this.resources.set(def.uri, { definition: def, handler });
  }

  sendNotification() {
    // Daemon responses are RPC replies; notifications are handled per-connection if needed.
  }
}

export class BridgeDaemonServer {
  constructor(
    dbPath = resolveBridgeDbPath(),
    {
      maxWarmWorkers = 4,
      idleTtlMs = 360_000,
      sweepIntervalMs = 30_000,
      daemonIdleExitMs = 1_800_000,
    } = {}
  ) {
    this.dbPath = path.resolve(dbPath);
    const paths = resolveDaemonSocketPath(this.dbPath);
    this.socketPath = paths.socketPath;
    this.metaPath = paths.metaPath;
    this.bootMtimeMs = getBridgeSourceMtimeMs();
    this.startedAt = new Date().toISOString();
    this.lastActivityAt = Date.now();
    this.inFlightTurns = 0;
    this.backgroundTurns = new Set();
    this.draining = false;
    this.daemonIdleExitMs = daemonIdleExitMs;
    this.bridgeDb = new BridgeDatabase(this.dbPath);
    this.warmPool = new WarmSessionPool({
      maxWarmWorkers,
      idleTtlMs,
      sweepIntervalMs,
    });
    this.registries = new Map();
    this.server = null;
    this._idleTimer = null;
  }

  _totalActiveTurns() {
    return this.inFlightTurns + this.backgroundTurns.size;
  }

  _submitBackgroundTurn(asyncFn) {
    if (this.draining) {
      throw new Error("Bridge daemon is draining and cannot accept new background dispatches.");
    }
    const p = Promise.resolve()
      .then(() => asyncFn())
      .catch(() => {})
      .finally(() => {
        this.backgroundTurns.delete(p);
        this.lastActivityAt = Date.now();
        if (this.draining && this._totalActiveTurns() === 0) {
          setImmediate(() => this.close());
        }
      });
    this.backgroundTurns.add(p);
    return p;
  }

  _getRegistry({
    callerAgent = "antigravity",
    callerSessionId = null,
    toolProfile = "compact",
    researchMemoryProject = null,
    clientWorkspace = this.bridgeDb.getClientWorkspace(),
  } = {}) {
    const key = JSON.stringify([
      callerAgent,
      callerSessionId || "",
      toolProfile,
      researchMemoryProject || "",
      clientWorkspace,
    ]);
    if (this.registries.has(key)) return this.registries.get(key);
    const prevProj = process.env.RESEARCH_MEMORY_PROJECT;
    if (researchMemoryProject) process.env.RESEARCH_MEMORY_PROJECT = researchMemoryProject;
    else delete process.env.RESEARCH_MEMORY_PROJECT;
    const host = new RegistryHost(this.bridgeDb);
    try {
      registerBridgeTools(host, this.bridgeDb, {
        defaultCaller: callerAgent,
        explicitCaller: callerAgent,
        callerSessionId,
        clientWorkspace,
        toolProfile,
        warmPool: this.warmPool,
        submitBackgroundTurn: (fn) => this._submitBackgroundTurn(fn),
      });
    } finally {
      if (prevProj === undefined) delete process.env.RESEARCH_MEMORY_PROJECT;
      else process.env.RESEARCH_MEMORY_PROJECT = prevProj;
    }
    this.registries.set(key, host);
    return host;
  }

  async _handleRpc(msg) {
    this.lastActivityAt = Date.now();
    const { method, params = {} } = msg;
    if (method === "ping") {
      return {
        ok: true,
        pid: process.pid,
        dbPath: this.dbPath,
        socketPath: this.socketPath,
        bootMtimeMs: this.bootMtimeMs,
        startedAt: this.startedAt,
        inFlightTurns: this._totalActiveTurns(),
        rpcInFlightTurns: this.inFlightTurns,
        backgroundTurns: this.backgroundTurns.size,
        draining: this.draining,
        pool: this.warmPool.getStats(),
      };
    }
    if (method === "pool/stats") {
      return this.warmPool.getStats();
    }
    if (method === "tools/list") {
      const host = this._getRegistry(params);
      return {
        tools: Array.from(host.tools.values()).map((t) => t.definition),
      };
    }
    if (method === "tools/call") {
      if (this.draining && params.name === "bridge_dispatch") {
        const err = new Error("Bridge daemon is draining; retry dispatch on fresh daemon.");
        err.code = -32001;
        throw err;
      }
      const host = this._getRegistry(params);
      const entry = host.tools.get(params.name);
      if (!entry) {
        const err = new Error(`Unknown tool: ${params.name}`);
        err.code = -32602;
        throw err;
      }
      this.inFlightTurns += 1;
      try {
        return await entry.handler(params.arguments || {});
      } finally {
        this.inFlightTurns = Math.max(0, this.inFlightTurns - 1);
        this.lastActivityAt = Date.now();
        if (this.draining && this._totalActiveTurns() === 0) {
          setImmediate(() => this.close());
        }
      }
    }
    if (method === "shutdown") {
      this.draining = true;
      const remaining = this._totalActiveTurns();
      if (remaining === 0) {
        setImmediate(() => this.close());
      }
      return { ok: true, draining: true, inFlightTurns: remaining };
    }
    const err = new Error(`Method not found: ${method}`);
    err.code = -32601;
    throw err;
  }

  async start() {
    try {
      if (fs.existsSync(this.socketPath)) fs.unlinkSync(this.socketPath);
    } catch {
      // ignore
    }

    this.server = net.createServer((socket) => {
      socket.setEncoding("utf8");
      let buf = "";
      socket.on("data", (chunk) => {
        buf += chunk;
        let nl;
        while ((nl = buf.indexOf("\n")) !== -1) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          let msg;
          try {
            msg = JSON.parse(line);
          } catch {
            continue;
          }
          Promise.resolve(this._handleRpc(msg))
            .then((result) => {
              if (!socket.destroyed) {
                socket.write(`${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result })}\n`);
              }
            })
            .catch((err) => {
              if (!socket.destroyed) {
                socket.write(
                  `${JSON.stringify({
                    jsonrpc: "2.0",
                    id: msg.id,
                    error: {
                      code: typeof err?.code === "number" ? err.code : -32603,
                      message: err instanceof Error ? err.message : String(err),
                    },
                  })}\n`
                );
              }
            });
        }
      });
    });

    await new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(this.socketPath, () => {
        try {
          fs.chmodSync(this.socketPath, 0o600);
          fs.writeFileSync(
            this.metaPath,
            JSON.stringify(
              {
                pid: process.pid,
                dbPath: this.dbPath,
                socketPath: this.socketPath,
                bootMtimeMs: this.bootMtimeMs,
                startedAt: this.startedAt,
              },
              null,
              2
            ),
            { encoding: "utf8", mode: 0o600 }
          );
        } catch {
          // ignore
        }
        resolve();
      });
    });

    if (this.daemonIdleExitMs > 0) {
      this._idleTimer = setInterval(() => {
        if (
          this._totalActiveTurns() === 0 &&
          this.warmPool.getStats().activeSlots === 0 &&
          Date.now() - this.lastActivityAt > this.daemonIdleExitMs
        ) {
          void this.close();
        }
      }, 60_000);
      if (typeof this._idleTimer.unref === "function") this._idleTimer.unref();
    }

    return { socketPath: this.socketPath, pid: process.pid };
  }

  async close() {
    if (this._idleTimer) {
      clearInterval(this._idleTimer);
      this._idleTimer = null;
    }
    if (this.backgroundTurns.size > 0) {
      await Promise.allSettled([...this.backgroundTurns]);
    }
    this.warmPool.closeAll();
    if (this.server) {
      await new Promise((resolve) => this.server.close(() => resolve()));
      this.server = null;
    }
    try {
      this.bridgeDb.stopCrossProcessWatcher?.();
      this.bridgeDb.db.close();
    } catch {
      // ignore
    }
    try {
      let ownsMeta = true;
      if (fs.existsSync(this.metaPath)) {
        try {
          const cur = JSON.parse(fs.readFileSync(this.metaPath, "utf8"));
          if (cur?.pid && cur.pid !== process.pid) ownsMeta = false;
        } catch {}
      }
      if (ownsMeta) {
        if (fs.existsSync(this.socketPath)) fs.unlinkSync(this.socketPath);
        if (fs.existsSync(this.metaPath)) fs.unlinkSync(this.metaPath);
      }
    } catch {
      // ignore
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === THIS_FILE) {
  const dbPath = process.argv[2] || resolveBridgeDbPath();
  const daemon = new BridgeDaemonServer(dbPath);
  const shutdown = () => {
    daemon.draining = true;
    if (daemon._totalActiveTurns() === 0) {
      void daemon.close().finally(() => process.exit(0));
    }
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  await daemon.start();
}
