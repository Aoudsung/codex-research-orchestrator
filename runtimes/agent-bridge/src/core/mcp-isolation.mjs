import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";

export const BRIDGE_SERVER_NAME_RE =
  /^(?:agent[-_]?bridge|codex[-_]?bridge|claude[-_]?code[-_]?bridge|antigravity[-_]?bridge|cro_(?:agent_bridge|codex|claude_code|antigravity)|research[-_]?memory)$/i;

function ensurePrivateTmpDir() {
  const uid = typeof process.getuid === "function" ? process.getuid() : 0;
  const dir = path.join("/tmp", `agy-b-${uid}`);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const st = fs.lstatSync(dir);
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error(`Unsafe bridge runtime temp dir: ${dir}`);
  }
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
    throw new Error(`Bridge runtime temp dir '${dir}' is not owned by current user.`);
  }
  return dir;
}

function writeStableJsonConfig(prefix, obj) {
  const dir = ensurePrivateTmpDir();
  const payload = `${JSON.stringify(obj, null, 2)}\n`;
  const digest = crypto.createHash("sha256").update(payload).digest("hex").slice(0, 16);
  const filePath = path.join(dir, `${prefix}-${digest}.json`);
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, payload, { encoding: "utf8", mode: 0o600 });
  }
  return filePath;
}

/**
 * Strip TOML multiline strings and `#` line comments while preserving single-line quoted keys,
 * so commented-out `[mcp_servers.old]` or multiline prompt literals never invent phantom server names.
 */
function sanitizeTomlForTableScan(raw) {
  let out = "";
  let i = 0;
  const n = raw.length;
  let state = "normal"; // normal | dq | sq | ml_dq | ml_sq
  while (i < n) {
    const ch = raw[i];
    if (state === "normal") {
      if (raw.startsWith('"""', i)) {
        state = "ml_dq";
        out += '""';
        i += 3;
        continue;
      }
      if (raw.startsWith("'''", i)) {
        state = "ml_sq";
        out += "''";
        i += 3;
        continue;
      }
      if (ch === '"') {
        state = "dq";
        out += ch;
        i += 1;
        continue;
      }
      if (ch === "'") {
        state = "sq";
        out += ch;
        i += 1;
        continue;
      }
      if (ch === "#") {
        while (i < n && raw[i] !== "\n") i += 1;
        continue;
      }
      out += ch;
      i += 1;
    } else if (state === "dq") {
      out += ch;
      if (ch === "\\" && i + 1 < n) {
        out += raw[i + 1];
        i += 2;
        continue;
      }
      if (ch === '"' || ch === "\n") state = "normal";
      i += 1;
    } else if (state === "sq") {
      out += ch;
      if (ch === "'" || ch === "\n") state = "normal";
      i += 1;
    } else if (state === "ml_dq") {
      if (ch === "\\" && i + 1 < n) {
        i += 2;
        continue;
      }
      if (raw.startsWith('"""', i)) {
        state = "normal";
        i += 3;
        continue;
      }
      if (ch === "\n") out += "\n";
      i += 1;
    } else if (state === "ml_sq") {
      if (raw.startsWith("'''", i)) {
        state = "normal";
        i += 3;
        continue;
      }
      if (ch === "\n") out += "\n";
      i += 1;
    }
  }
  return out;
}

function parseInlineMcpServerKeys(braceBody) {
  const names = [];
  let depth = 0;
  let inDq = false;
  let inSq = false;
  let tokenStart = 0;
  const body = String(braceBody || "");
  for (let i = 0; i <= body.length; i += 1) {
    const ch = i < body.length ? body[i] : ",";
    if (inDq) {
      if (ch === "\\" && i + 1 < body.length) i += 1;
      else if (ch === '"') inDq = false;
      continue;
    }
    if (inSq) {
      if (ch === "'") inSq = false;
      continue;
    }
    if (ch === '"') {
      inDq = true;
      continue;
    }
    if (ch === "'") {
      inSq = true;
      continue;
    }
    if (ch === "{" || ch === "[") {
      depth += 1;
      continue;
    }
    if (ch === "}" || ch === "]") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (ch === "," && depth === 0) {
      const seg = body.slice(tokenStart, i).trim();
      tokenStart = i + 1;
      if (!seg) continue;
      const m = seg.match(/^(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))(?:\s*\.\s*[^=]+)?\s*=/);
      if (m) {
        const key = m[1] || m[2] || m[3];
        if (key) names.push(key);
      }
    }
  }
  return names;
}

export function discoverCodexMcpServers({
  homeDir = os.homedir(),
  cwd = process.cwd(),
  codexHome = process.env.CODEX_HOME || null,
} = {}) {
  const names = new Set();
  const globalConfigDir = codexHome ? path.resolve(codexHome) : path.join(homeDir, ".codex");
  const files = [
    path.join(globalConfigDir, "config.toml"),
    path.join(cwd, ".codex", "config.toml"),
  ];
  for (const file of files) {
    try {
      if (!fs.existsSync(file) || fs.lstatSync(file).isSymbolicLink()) continue;
      const cleaned = sanitizeTomlForTableScan(fs.readFileSync(file, "utf8"));
      let currentSection = "";
      const lines = cleaned.split(/\r?\n/);
      for (let idx = 0; idx < lines.length; idx += 1) {
        const line = lines[idx].trim();
        if (!line) continue;
        const headerMatch = line.match(/^\[([^\]]+)\]$/);
        if (headerMatch) {
          currentSection = headerMatch[1].trim();
          const m = currentSection.match(
            /^mcp_servers\s*\.\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))(?:\s*\..+)?$/
          );
          if (m) {
            const name = m[1] || m[2] || m[3];
            if (name) names.add(name);
          }
          continue;
        }
        if (currentSection === "") {
          const dotted = line.match(
            /^mcp_servers\s*\.\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))\s*(?:\.[^=]+)?=/
          );
          if (dotted) {
            const name = dotted[1] || dotted[2] || dotted[3];
            if (name) names.add(name);
            continue;
          }
          const inlineStart = line.match(/^mcp_servers\s*=\s*\{(.*)$/);
          if (inlineStart) {
            let acc = inlineStart[1];
            let braceBalance = 1;
            for (const c of inlineStart[1]) {
              if (c === "{") braceBalance += 1;
              else if (c === "}") braceBalance -= 1;
            }
            while (braceBalance > 0 && idx + 1 < lines.length) {
              idx += 1;
              const nextLine = lines[idx];
              acc += `\n${nextLine}`;
              for (const c of nextLine) {
                if (c === "{") braceBalance += 1;
                else if (c === "}") braceBalance -= 1;
              }
            }
            const endBrace = acc.lastIndexOf("}");
            const inner = endBrace >= 0 ? acc.slice(0, endBrace) : acc;
            for (const k of parseInlineMcpServerKeys(inner)) names.add(k);
          }
        } else if (currentSection === "mcp_servers") {
          const kv = line.match(/^(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))(?:\s*\.\s*[^=]+)?\s*=/);
          if (kv) {
            const name = kv[1] || kv[2] || kv[3];
            if (name) names.add(name);
          }
        }
      }
    } catch {
      // ignore unreadable optional config
    }
  }
  return [...names].sort();
}

/**
 * Strip bridge-owned `mcp_servers.*` overrides from a saved prefix contract so resuming an older
 * task never replays stale deleted legacy bridge keys onto `codex-cli 0.172.0`.
 */
export function stripBridgeMcpCodexOverrides(overrides = []) {
  if (!Array.isArray(overrides)) return [];
  return overrides.filter((item) => {
    const s = String(item || "").trim();
    if (/^mcp_servers\.(?:"[^"]+"|'[^']+'|[A-Za-z0-9_-]+)\.enabled\s*=\s*false$/i.test(s)) {
      return false;
    }
    const m = s.match(/^mcp_servers\.(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))(?:\.|=)/);
    if (!m) return true;
    const serverName = m[1] || m[2] || m[3] || "";
    return !BRIDGE_SERVER_NAME_RE.test(serverName);
  });
}

function discoverClaudeMcpServers({ homeDir = os.homedir(), cwd = process.cwd() } = {}) {
  const merged = {};
  const files = [
    path.join(homeDir, ".claude.json"),
    path.join(cwd, ".mcp.json"),
  ];
  for (const file of files) {
    try {
      if (!fs.existsSync(file) || fs.lstatSync(file).isSymbolicLink()) continue;
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      if (parsed?.mcpServers && typeof parsed.mcpServers === "object") {
        for (const [k, v] of Object.entries(parsed.mcpServers)) {
          if (v && typeof v === "object") merged[k] = v;
        }
      }
    } catch {
      // ignore unreadable optional config
    }
  }
  return merged;
}

/**
 * Determine worker MCP isolation tier from task metadata and delivery mode.
 */
export function resolveWorkerIsolationMode({
  task = null,
  deliveryMode = "direct",
  blind = false,
  hasWorkRun = false,
} = {}) {
  if (
    blind ||
    task?.metadata?.isolationProfile === "blind" ||
    ["blind_review", "blind_analysis"].includes(task?.metadata?.taskKind) ||
    Boolean(task?.metadata?.workRunBinding?.independent)
  ) {
    return "blind";
  }
  if (
    deliveryMode === "mcp_structured_patch" ||
    hasWorkRun ||
    Boolean(task?.metadata?.workRun) ||
    Boolean(task?.metadata?.workRunBinding)
  ) {
    return "patch_worker";
  }
  return "standard_worker";
}

function pushCodexDisableOverride(name, codexConfigOverrides, codexAppServerConfig) {
  if (/^[A-Za-z0-9_-]+$/.test(name)) {
    codexConfigOverrides.push(`mcp_servers.${name}.enabled=false`);
    codexAppServerConfig[`mcp_servers.${name}.enabled`] = false;
  }
}

/**
 * Build deterministic per-agent MCP isolation arguments for spawned workers.
 * - `blind`: strips all discovered MCP servers.
 * - `standard_worker`: strips discovered bridge orchestration MCPs, keeping productivity MCPs.
 * - `patch_worker`: exposes only the 2-tool `patch_worker` profile (`bridge_inbox` + `bridge_deliver`).
 */
export function buildWorkerMcpIsolation({
  agent,
  isolationMode = "standard_worker",
  cwd = process.cwd(),
  homeDir = os.homedir(),
  dbPath = null,
  runtimeRoot = null,
} = {}) {
  const codexConfigOverrides = [];
  const codexAppServerConfig = {};
  let claudeExtraFlags = [];
  let agyMcpPolicy = {
    mode: isolationMode,
    stripAllMcp: false,
    stripBridgeMcp: false,
    allowBridgeOnly: false,
  };

  if (agent === "codex") {
    const discovered = discoverCodexMcpServers({ homeDir, cwd });
    if (isolationMode === "blind") {
      for (const name of discovered) {
        pushCodexDisableOverride(name, codexConfigOverrides, codexAppServerConfig);
      }
    } else if (isolationMode === "standard_worker") {
      for (const name of discovered) {
        if (BRIDGE_SERVER_NAME_RE.test(name)) {
          pushCodexDisableOverride(name, codexConfigOverrides, codexAppServerConfig);
        }
      }
    } else if (isolationMode === "patch_worker") {
      for (const name of discovered) {
        if (BRIDGE_SERVER_NAME_RE.test(name) && name !== "agent_bridge") {
          pushCodexDisableOverride(name, codexConfigOverrides, codexAppServerConfig);
        }
      }
      if (dbPath && runtimeRoot) {
        const entryScript = path.join(runtimeRoot, "src/servers/agent-bridge-mcp.mjs");
        const inlineTable =
          `{command=${JSON.stringify(process.execPath)},` +
          `args=${JSON.stringify([entryScript])},` +
          `env={AGENT_BRIDGE_DB=${JSON.stringify(dbPath)},MCP_CALLER_AGENT="codex",BRIDGE_TOOL_PROFILE="patch_worker"},` +
          `enabled=true}`;
        codexConfigOverrides.push(`mcp_servers.agent_bridge=${inlineTable}`);
        codexAppServerConfig["mcp_servers.agent_bridge"] = {
          command: process.execPath,
          args: [entryScript],
          env: {
            AGENT_BRIDGE_DB: dbPath,
            MCP_CALLER_AGENT: "codex",
            BRIDGE_TOOL_PROFILE: "patch_worker",
          },
          enabled: true,
        };
      }
    }
  } else if (agent === "claude-code") {
    if (isolationMode === "blind") {
      claudeExtraFlags = ["--strict-mcp-config"];
    } else if (isolationMode === "standard_worker") {
      const allServers = discoverClaudeMcpServers({ homeDir, cwd });
      const kept = {};
      for (const key of Object.keys(allServers).sort()) {
        if (!BRIDGE_SERVER_NAME_RE.test(key)) {
          kept[key] = allServers[key];
        }
      }
      if (Object.keys(kept).length === 0) {
        claudeExtraFlags = ["--strict-mcp-config"];
      } else {
        const cfgPath = writeStableJsonConfig("claude-std", { mcpServers: kept });
        claudeExtraFlags = ["--strict-mcp-config", "--mcp-config", cfgPath];
      }
    } else if (isolationMode === "patch_worker") {
      if (dbPath && runtimeRoot) {
        const entryScript = path.join(runtimeRoot, "src/servers/agent-bridge-mcp.mjs");
        const cfgPath = writeStableJsonConfig("claude-patch", {
          mcpServers: {
            agent_bridge: {
              command: process.execPath,
              args: [entryScript],
              env: {
                AGENT_BRIDGE_DB: dbPath,
                MCP_CALLER_AGENT: "claude-code",
                BRIDGE_TOOL_PROFILE: "patch_worker",
              },
            },
          },
        });
        claudeExtraFlags = ["--strict-mcp-config", "--mcp-config", cfgPath];
      } else {
        claudeExtraFlags = ["--strict-mcp-config"];
      }
    }
  } else if (agent === "antigravity") {
    if (isolationMode === "blind") {
      agyMcpPolicy = {
        mode: "blind",
        stripAllMcp: true,
        stripBridgeMcp: true,
        allowBridgeOnly: false,
      };
    } else if (isolationMode === "standard_worker") {
      agyMcpPolicy = {
        mode: "standard_worker",
        stripAllMcp: false,
        stripBridgeMcp: true,
        allowBridgeOnly: false,
      };
    } else if (isolationMode === "patch_worker") {
      agyMcpPolicy = {
        mode: "patch_worker",
        stripAllMcp: false,
        stripBridgeMcp: false,
        allowBridgeOnly: true,
      };
    }
  }

  return {
    isolationMode,
    codexConfigOverrides,
    codexAppServerConfig,
    claudeExtraFlags,
    agyMcpPolicy,
  };
}
