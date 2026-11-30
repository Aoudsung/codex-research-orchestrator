import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const string = { type: 'string' };
const ids = { type: 'array', items: { type: 'integer', minimum: 1 } };
const kinds = ['source', 'evidence', 'claim', 'decision', 'evaluation', 'checkpoint', 'proposal', 'question'];
const profiles = { type: 'string', enum: ['resume', 'analysis', 'review'] };
const recipientProfiles = { type: 'string', enum: ['default', 'pro_macro', 'focused_curated', 'gemini_panoramic'] };
const filters = Object.fromEntries(['topic', 'round', 'author', 'state', 'claim_status', 'object_key'].map(key => [key, string]));
const roles = { type: 'string', enum: ['researcher', 'reviewer', 'implementer', 'brainstormer', 'optimizer', 'fact_observer'], description: 'Role header compiled deterministically.' };
const stances = { type: 'string', enum: ['abductive_pioneer', 'deductive_auditor', 'zero_drift_executor'], description: 'Stance contract compiled deterministically.' };
const schemas = {
  record: {
    required: ['kind', 'title', 'summary', 'scope', 'body'],
    properties: {
      kind: { type: 'string', enum: kinds }, title: string, summary: string, scope: string, body: string,
      author: string, topic: string, round: string, origin: string, external_key: string, object_key: string,
      aliases: { type: 'array', items: string }, claim_status: { type: 'string', enum: ['conjecture', 'derived', 'supported', 'refuted'] },
      depends_on: ids, relations: { type: 'array', items: { type: 'object', additionalProperties: false,
        required: ['type', 'target'], properties: { type: { type: 'string', enum: ['depends_on', 'supports', 'refutes', 'limits', 'conflicts'] }, target: { type: 'integer', minimum: 1 } } } },
      supersedes: { type: 'integer', minimum: 1 }, expected_revision: { type: 'integer', minimum: 1 }, reason: string,
    },
  },
  search: { properties: { query: string, limit: { type: 'integer', minimum: 1, maximum: 100 },
    kind: { type: 'string', enum: kinds }, ...filters, include_history: { type: 'boolean' }, profile: profiles, allow: ids, target: { type: 'integer', minimum: 1 } } },
  read: { required: ['id'], properties: { id: { type: 'integer', minimum: 1 }, offset: { type: 'integer', minimum: 0 }, limit: { type: 'integer', minimum: 1, maximum: 20000 } } },
  context: { properties: { query: string, profile: profiles, recipient_profile: recipientProfiles, role: roles, stance: stances, max_chars: { type: 'integer', minimum: 1, maximum: 400000 }, allow: ids, required: ids, target: { type: 'integer', minimum: 1 } } },
  export: { required: ['format', 'output'], properties: { format: { type: 'string', enum: ['jsonl', 'markdown'] }, ids,
    output: { type: 'string', description: 'New project-relative output path.' } } },
};
const descriptions = {
  record: 'Save research record to project SQLite. Revisions require supersedes + reason; reuse external_key for idempotency.',
  search: 'Search compact records (status, scope, provenance); supports short/Chinese queries and aliases.',
  read: 'Read record version by ID in Unicode pages (default 6000 chars).',
  context: 'Assemble bounded context with verbatim controls, compiled role/stance header, JIT checks, and allowed evidence.',
  export: 'Export project SQLite records to a derived Markdown or JSONL file.',
};
const RESEARCH_MEMORY_MODES = Object.freeze(['full', 'readonly', 'none']);

function bounded(value, fallback, minimum, maximum, name) {
  const result = value ?? fallback;
  if (!Number.isInteger(result) || result < minimum || result > maximum) throw new Error(`${name} must be an integer from ${minimum} to ${maximum}`);
  return result;
}

function invoke(python, helper, project, operation, payload) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [helper, '--project', project, 'api', operation], { cwd: project, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', bytes = 0, failure;
    const timer = setTimeout(() => { failure = new Error('Research memory operation timed out after 60 seconds'); child.kill(); }, 60000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > 16 * 1024 * 1024) { failure = new Error('Research memory response exceeded 16 MiB; use a bounded read or file export'); child.kill(); }
      else stdout += chunk;
    });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-16000); });
    child.on('error', error => { clearTimeout(timer); reject(new Error(`Cannot launch research memory Python: ${error.message}`)); });
    child.on('close', code => {
      clearTimeout(timer);
      if (failure) return reject(failure);
      if (code !== 0) return reject(new Error(`Research memory ${operation} failed (exit ${code}): ${stderr.trim() || stdout.trim()}`));
      try { resolve(JSON.parse(stdout)); } catch { reject(new Error(`Research memory returned invalid JSON: ${stdout.slice(0, 300)}`)); }
    });
    child.stdin.on('error', error => { failure = new Error(`Cannot send research memory input: ${error.message}`); });
    child.stdin.end(JSON.stringify(payload));
  });
}

export function registerResearchMemoryTools(server, {
  projectRoot = process.env.RESEARCH_MEMORY_PROJECT,
  python = process.env.RESEARCH_MEMORY_PYTHON || 'python3',
  caller = process.env.MCP_CALLER_AGENT || 'codex',
  mode = 'full',
} = {}) {
  if (!RESEARCH_MEMORY_MODES.includes(mode)) {
    throw new Error(`Invalid research memory mode "${mode}". Expected one of: ${RESEARCH_MEMORY_MODES.join(', ')}`);
  }
  if (mode === 'none' || !projectRoot) return false;
  const project = fs.realpathSync(projectRoot);
  if (!fs.statSync(project).isDirectory()) throw new Error('RESEARCH_MEMORY_PROJECT must be an existing directory');
  const installed = path.join(project, '.agents/skills/codex-research-orchestrator/scripts/research_memory.py');
  const workspacePkg = path.join(project, 'packages/codex-research-orchestrator/skills/codex-research-orchestrator/scripts/research_memory.py');
  const bundled = fileURLToPath(new URL('../../../../skills/codex-research-orchestrator/scripts/research_memory.py', import.meta.url));
  const siblingProjectDir = fileURLToPath(new URL('../../../../project', import.meta.url));
  const siblingCandidates = fs.existsSync(siblingProjectDir) && fs.statSync(siblingProjectDir).isDirectory()
    ? fs.readdirSync(siblingProjectDir).map(name => path.join(siblingProjectDir, name, 'packages/codex-research-orchestrator/skills/codex-research-orchestrator/scripts/research_memory.py'))
    : [];
  const helper = [installed, workspacePkg, bundled, ...siblingCandidates].find(candidate => fs.existsSync(candidate)) || bundled;
  if (!fs.existsSync(helper)) throw new Error('Research memory Python helper is missing; install the project skill');
  const operations = mode === 'readonly' ? ['search', 'read'] : Object.keys(schemas);
  const readOnlyOps = new Set(['search', 'read', 'context']);
  for (const operation of operations) {
    const isReadOnly = readOnlyOps.has(operation);
    server.registerTool({
      name: `research_${operation}`,
      description: descriptions[operation],
      inputSchema: { type: 'object', additionalProperties: false, ...schemas[operation] },
      annotations: {
        readOnlyHint: isReadOnly,
        destructiveHint: false,
        idempotentHint: isReadOnly,
        openWorldHint: false,
      },
    }, args => {
      const payload = { ...args };
      if (operation === 'record' && !payload.author) payload.author = caller;
      if (operation === 'read') {
        payload.offset = bounded(payload.offset, 0, 0, Number.MAX_SAFE_INTEGER, 'offset');
        payload.limit = bounded(payload.limit, 6000, 1, 20000, 'limit');
      }
      if (operation === 'search') payload.limit = bounded(payload.limit, 10, 1, 100, 'limit');
      if (operation === 'context') {
        const hasPreset = payload.recipient_profile && payload.recipient_profile !== 'default';
        if (payload.max_chars !== undefined || !hasPreset) {
          payload.max_chars = bounded(payload.max_chars, 12000, 1, 400000, 'max_chars');
        }
      }
      if (operation === 'export' && (typeof payload.output !== 'string' || !payload.output.trim())) throw new Error('A project-relative export output path is required');
      return invoke(python, helper, project, operation, payload);
    });
  }
  return true;
}
