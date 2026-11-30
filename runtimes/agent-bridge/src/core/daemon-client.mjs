import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import process from "node:process";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(__dirname, "..");
const DAEMON_SCRIPT = path.join(SRC_ROOT, "runtime", "bridge-daemon.mjs");

export function getBridgeSourceMtimeMs() {
  let maxMtime = 0;
  for (const sub of ["core", "servers", "domain", "runtime"]) {
    const dir = path.join(SRC_ROOT, sub);
    try {
      for (const entry of fs.readdirSync(dir)) {
        if (!entry.endsWith(".mjs")) continue;
        const st = fs.statSync(path.join(dir, entry));
        if (st.mtimeMs > maxMtime) maxMtime = st.mtimeMs;
      }
    } catch {
      // ignore
    }
  }
  return maxMtime;
}

/**
 * Resolve a private macOS-safe (<104 byte) Unix socket path for `dbPath`.
 */
export function resolveDaemonSocketPath(dbPath) {
  const uid = typeof process.getuid === "function" ? process.getuid() : 0;
  const dir = path.join("/tmp", `agy-b-${uid}`);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const st = fs.lstatSync(dir);
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error(`Unsafe bridge daemon directory: ${dir}`);
  }
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
    throw new Error(`Bridge daemon directory '${dir}' not owned by current user.`);
  }
  const key = crypto
    .createHash("sha256")
    .update(path.resolve(dbPath))
    .digest("hex")
    .slice(0, 16);
  return {
    dir,
    socketPath: path.join(dir, `${key}.sock`),
    metaPath: path.join(dir, `${key}.meta.json`),
  };
}

export class DaemonRpcClient {
  constructor(dbPath, { timeoutMs = 600_000 } = {}) {
    this.dbPath = path.resolve(dbPath);
    this.timeoutMs = timeoutMs;
    const paths = resolveDaemonSocketPath(this.dbPath);
    this.socketPath = paths.socketPath;
    this.metaPath = paths.metaPath;
  }

  request(method, params = {}, timeoutMs = this.timeoutMs) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (err, val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          sock.destroy();
        } catch {
          // ignore
        }
        if (err) reject(err);
        else resolve(val);
      };

      const sock = net.createConnection(this.socketPath);
      const timer = setTimeout(
        () => finish(new Error(`Bridge daemon RPC '${method}' timed out`)),
        timeoutMs
      );
      let buf = "";
      const id = crypto.randomUUID();

      let wroteRequest = false;
      sock.setEncoding("utf8");
      sock.on("error", (err) => {
        if (!wroteRequest && err && typeof err === "object") {
          err.beforeRpcWrite = true;
        }
        finish(err);
      });
      sock.on("connect", () => {
        wroteRequest = true;
        sock.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      });
      sock.on("data", (chunk) => {
        buf += chunk;
        let nl;
        while ((nl = buf.indexOf("\n")) !== -1) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          try {
            const msg = JSON.parse(line);
            if (msg.id === id) {
              if (msg.error) {
                const err = new Error(msg.error.message || "Daemon RPC error");
                err.code = msg.error.code;
                finish(err);
              } else {
                finish(null, msg.result);
              }
              return;
            }
          } catch {
            // ignore partial
          }
        }
      });
      sock.on("close", () => {
        const err = new Error("Bridge daemon closed connection before reply");
        if (!wroteRequest) err.beforeRpcWrite = true;
        finish(err);
      });
    });
  }

  async ensureRunning({ maxWaitMs = 5_000 } = {}) {
    const localMtime = getBridgeSourceMtimeMs();
    try {
      const status = await this.request("ping", {}, 1500);
      if (status?.bootMtimeMs >= localMtime - 1 && !status?.draining) {
        return status;
      }
      if (Number(status?.inFlightTurns || 0) === 0) {
        const oldPid = Number(status?.pid || 0);
        await this.request("shutdown", {}, 1500).catch(() => {});
        const waitEnd = Date.now() + 1500;
        while (oldPid > 0 && Date.now() < waitEnd) {
          try {
            process.kill(oldPid, 0);
            await new Promise((r) => setTimeout(r, 30));
          } catch {
            break;
          }
        }
      } else if (!status?.draining) {
        return status;
      }
    } catch {
      // not running yet
    }

    const child = spawn(process.execPath, [DAEMON_SCRIPT, this.dbPath], {
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        AGENT_BRIDGE_DB: this.dbPath,
        BRIDGE_DAEMON_PROCESS: "1",
      },
    });
    child.unref();

    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      try {
        return await this.request("ping", {}, 800);
      } catch {
        await new Promise((r) => setTimeout(r, 60));
      }
    }
    throw new Error("Timed out waiting for resident bridge-daemon to start");
  }
}
