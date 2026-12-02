import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { CONSUMPTION_GRACE_MS, PROCESSING_LEASE_MS, deliveryState } from "../core/wakeup-policy.mjs";

// Existing databases can contain both host aliases (such as /tmp) and physical paths.
export function taskInWorkspace(cwd, workspace) {
  if (!cwd) return false;
  const resolve = directory => {
    try { return fs.realpathSync(directory); } catch { return path.resolve(directory); }
  };
  const relative = path.relative(resolve(workspace), resolve(cwd));
  return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}

export const PHASE_LABELS = {
  waiting_external: "Waiting for external event",
  waiting_user: "Waiting for decision",
  retry_scheduled: "Retry scheduled",
  blocked: "Blocked",
  pending_preflight: "Awaiting preflight",
  ready: "Ready",
  in_progress: "In progress",
  cli_turn_ended: "CLI turn ended (delivery unconfirmed)",
  patch_delivered: "Patch delivered",
  awaiting_validation: "Delivered / awaiting validation",
  validation_failed: "Validation failed",
  awaiting_revision: "Awaiting revision",
  awaiting_review: "Awaiting review",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
};

export const ROUTER_MODES = ["off", "observe", "auto"];
export const ISOLATION_PROFILES = ["shared", "blind_analysis", "blind_review"];
export const SUBSCRIPTION_MODES = ["direct", "context"];
export const EPISTEMIC_STANCES = [
  "abductive_pioneer",
  "deductive_auditor",
  "zero_drift_executor",
];
export const MODEL_ADAPTERS = [
  "pro_macro",
  "gpt_contract",
  "claude_synthesis",
  "gemini_panoramic",
];
export const AUDIT_TRACKS = [
  "formal_falsification",
  "mechanistic_reconstruction",
  "prior_art_isomorphism",
];
export const EFFORT_TIERS = Object.freeze([
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "pro_max",
]);
export const RISK_LEVELS = Object.freeze(["L0", "L1", "L2", "L3", "L4"]);
export const EFFECT_KINDS = [
  "wakeup",
  "launch",
  "fanout",
  "control_notice",
  "channel_check",
  "task_continue",
];

export const HANDOFF_REASON_CODES = [
  "scientific_ambiguity",
  "mechanism_change_needed",
  "permission_delta",
  "budget_exceeded",
  "constraint_conflict",
  "out_of_mandate",
  "external_dependency",
];

export const LEAD_ESCALATION_REASONS = new Set([
  "scientific_ambiguity",
  "mechanism_change_needed",
  "out_of_mandate",
]);

export const HUMAN_ATTENTION_REASONS = new Set([
  "permission_delta",
  "budget_exceeded",
  "constraint_conflict",
  "external_dependency",
]);

export const REASONS = Object.freeze({
  BRIDGE_PAUSED: "BRIDGE_PAUSED",
  MISSING_RECIPIENT: "MISSING_RECIPIENT",
  SELF_ROUTING_REJECTED: "SELF_ROUTING_REJECTED",
  REPLY_TARGET_NOT_FOUND: "REPLY_TARGET_NOT_FOUND",
  TASK_NOT_FOUND: "TASK_NOT_FOUND",
  TASK_SCOPE_CONFLICT: "TASK_SCOPE_CONFLICT",
  MODEL_UNVERIFIED: "MODEL_UNVERIFIED",
  MODEL_MISMATCH: "MODEL_MISMATCH",
  CONVERSATION_MISMATCH: "CONVERSATION_MISMATCH",
  BLIND_ISOLATION_VIOLATION: "BLIND_ISOLATION_VIOLATION",
  PARAPHRASE_GUARD_VIOLATION: "PARAPHRASE_GUARD_VIOLATION",
  MANDATE_REVOKED: "MANDATE_REVOKED",
  MANDATE_MODE_DOWNGRADED: "MANDATE_MODE_DOWNGRADED",
  CONTROL_VERSION_CHANGED: "CONTROL_VERSION_CHANGED",
  PEER_DISALLOWED: "PEER_DISALLOWED",
  INVALID_ROUTER_MODE: "INVALID_ROUTER_MODE",
  INVALID_SUBSCRIPTION_MODE: "INVALID_SUBSCRIPTION_MODE",
  INVALID_HANDBACK_REASON: "INVALID_HANDBACK_REASON",
  INVALID_CARD_URI: "INVALID_CARD_URI",
  CARD_NOT_FOUND: "CARD_NOT_FOUND",
  DECISION_NOT_FOUND: "DECISION_NOT_FOUND",
  DELIVERY_CIRCUIT_OPEN: "DELIVERY_CIRCUIT_OPEN",
  INVALID_COGNITIVE_PROFILE: "INVALID_COGNITIVE_PROFILE",
  PRO_MACRO_PROMPT_CLUTTER: "PRO_MACRO_PROMPT_CLUTTER",
  MODEL_CHANNEL_MISMATCH: "MODEL_CHANNEL_MISMATCH",
  MODEL_ROLE_MISMATCH: "MODEL_ROLE_MISMATCH",
  COORDINATOR_CODING_FORBIDDEN: "COORDINATOR_CODING_FORBIDDEN",
  WRITE_ROOT_CONFLICT: "WRITE_ROOT_CONFLICT",
  SYNTHETIC_FIXTURE_FORBIDDEN: "SYNTHETIC_FIXTURE_FORBIDDEN",
  FALLBACK_DESIGN_FORBIDDEN: "FALLBACK_DESIGN_FORBIDDEN",
  CLAIM_BINDING_REQUIRED: "CLAIM_BINDING_REQUIRED",
  UNSUPPORTED_MODEL_PROVIDER: "UNSUPPORTED_MODEL_PROVIDER",
  PRO_SHA_CEREMONY_SKIPPED: "PRO_SHA_CEREMONY_SKIPPED",
  DISPATCH_PLAN_MISMATCH: "DISPATCH_PLAN_MISMATCH",
  EFFORT_JUDGE_UNAVAILABLE: "EFFORT_JUDGE_UNAVAILABLE",
  PI_SESSION_BUSY: "PI_SESSION_BUSY",
});

export class BridgeUserError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {Record<string, unknown>} [values]
   */
  constructor(code, message, values = {}) {
    super(message);
    this.name = "BridgeUserError";
    this.code = code;
    this.values = values;
  }
}

/**
 * Compute SHA-256 hex digest of UTF-8 string or Buffer.
 * Pure deterministic helper with zero filesystem/network I/O.
 * @param {string | Buffer} content
 */
export function sha256Hex(content) {
  return crypto.createHash("sha256").update(content ?? "", "utf8").digest("hex");
}

export const BUILTIN_MODEL_EQUIVALENCE_GROUPS = Object.freeze([
  Object.freeze([
    "gemini-4-carbon",
    "gemini-pro-orchestrator",
  ]),
  Object.freeze([
    "gemini-4-argon",
    "gemini-pro-orchestrator-argon",
  ]),
  Object.freeze([
    "kimi-3.1-pro",
    "kimi-k3.1-pro",
    "auto/kimi-k3.1-pro",
    "auto/kimi-3.1-pro",
    "magpie/auto/kimi-k3.1-pro",
    "magpie/auto/kimi-3.1-pro",
  ]),
  Object.freeze([
    "deepseek-v4.1-flash",
    "auto/deepseek-v4.1-flash",
    "magpie/auto/deepseek-v4.1-flash",
  ]),
]);

/**
 * Canonicalize model IDs so aliases like "Synthetic Model (High)" and "synthetic-model-high"
 * can be compared deterministically while preserving exact model strings.
 * @param {string | null | undefined} model
 */
export function normalizeModelId(model) {
  if (!model || typeof model !== "string") return "";
  return model
    .trim()
    .toLowerCase()
    .replace(/[()[\]]/g, " ")
    .replace(/[^a-z0-9.+-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Resolve canonical equivalence key across built-in and optional project-declared display/native aliases.
 * @param {string | null | undefined} model
 * @param {Record<string, string[]> | Array<string[]> | null | undefined} [customAliases]
 */
export function canonicalModelIdentity(model, customAliases = null) {
  const norm = normalizeModelId(model);
  if (!norm) return "";
  const extraGroups = [];
  if (Array.isArray(customAliases)) {
    for (const grp of customAliases) {
      if (Array.isArray(grp) && grp.length > 0) extraGroups.push(grp);
    }
  } else if (customAliases && typeof customAliases === "object") {
    for (const [k, aliases] of Object.entries(customAliases)) {
      extraGroups.push([k, ...(Array.isArray(aliases) ? aliases : [aliases])]);
    }
  }
  const allGroups = [...extraGroups, ...BUILTIN_MODEL_EQUIVALENCE_GROUPS];
  for (const grp of allGroups) {
    const normed = grp.map((item) => normalizeModelId(item)).filter(Boolean);
    if (normed.includes(norm)) {
      return normed[0];
    }
  }
  return norm;
}

/**
 * Returns true when two model identifiers refer to the same canonical model identity.
 */
export function areModelsEquivalent(a, b, customAliases = null) {
  const na = normalizeModelId(a);
  const nb = normalizeModelId(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  return canonicalModelIdentity(na, customAliases) === canonicalModelIdentity(nb, customAliases);
}

/**
 * Returns true if the given model or provider belongs to the Gemini / Google family
 * (whose `target="pi"` / `pi_exec` / `pi_pinned` / `google-vertex` channel is disabled machine-wide).
 */
export function isGeminiModelOrProvider(model = null, provider = null, customAliases = null) {
  const raw = `${model || ""} ${provider || ""}`;
  if (/(?:^|[^a-z0-9])(?:gemini|carbon|argon|neon|hydrogen)(?:$|[^a-z0-9])/i.test(raw)) {
    return true;
  }
  if (/^google(?:-vertex|-antigravity|-gemini-cli|-genai)?$/i.test(String(provider || "").trim())) {
    return true;
  }
  if (model) {
    const canon = canonicalModelIdentity(model, customAliases);
    if (/(?:^|[^a-z0-9])(?:gemini|carbon|argon|neon|hydrogen)(?:$|[^a-z0-9])/i.test(canon)) {
      return true;
    }
  }
  return false;
}

/**
 * Verify whether `actualModel` satisfies `requiredModel`.
 * Never silently falls back when `requiredModel` is specified.
 */
export function verifyModelMatch(
  requiredModel,
  actualModel,
  source = "runtime_init_metadata",
  { customAliases = null } = {}
) {
  if (!requiredModel) {
    return {
      ok: true,
      requiredModel: null,
      actualModel: actualModel || null,
      verifiedBy: source,
      normalizedRequired: null,
      normalizedActual: normalizeModelId(actualModel),
    };
  }

  if (!actualModel) {
    return {
      ok: false,
      code: REASONS.MODEL_UNVERIFIED,
      requiredModel,
      actualModel: null,
      verifiedBy: source,
      error: `Task strictly requires model '${requiredModel}', but actual runtime model metadata was not present (source: ${source}). Silent fallback to default CLI model is forbidden.`,
    };
  }

  const normReq = normalizeModelId(requiredModel);
  const normAct = normalizeModelId(actualModel);

  if (!areModelsEquivalent(requiredModel, actualModel, customAliases)) {
    return {
      ok: false,
      code: REASONS.MODEL_MISMATCH,
      requiredModel,
      actualModel,
      verifiedBy: source,
      normalizedRequired: normReq,
      normalizedActual: normAct,
      error: `Model mismatch: task strictly requires '${requiredModel}' (normalized: '${normReq}'), but runtime metadata reported '${actualModel}' (normalized: '${normAct}'). Silent fallback is forbidden.`,
    };
  }

  return {
    ok: true,
    requiredModel,
    actualModel,
    verifiedBy: source,
    normalizedRequired: normReq,
    normalizedActual: normAct,
  };
}

/**
 * Resolve isolation profile from mandate or task metadata.
 * @param {object | null | undefined} target
 * @returns {'shared' | 'blind_analysis' | 'blind_review'}
 */
export function resolveIsolationProfile(target) {
  if (!target || typeof target !== "object") return "shared";
  const explicit =
    target.isolation_profile ||
    target.isolationProfile ||
    target.metadata?.isolationProfile ||
    target.metadata?.isolation_profile ||
    null;
  if (explicit === "blind_analysis" || explicit === "blind_review") {
    return explicit;
  }
  const role = String(
    target.role || target.metadata?.role || target.metadata?.researchRole || ""
  )
    .trim()
    .toLowerCase();
  if (
    role === "blind_review" ||
    role === "blind-reviewer" ||
    role === "reviewer_blind" ||
    target.metadata?.blindReview === true
  ) {
    return "blind_review";
  }
  if (
    role === "blind_analysis" ||
    role === "blind-analyst" ||
    target.metadata?.blindAnalysis === true ||
    target.metadata?.blindIsolated === true
  ) {
    return "blind_analysis";
  }
  return "shared";
}

/**
 * Returns true when a mandate or task operates under blind analysis or blind review isolation.
 * Router must strictly block cross-thread fan-out and ambient history inheritance for isolated tasks.
 * @param {object | null | undefined} mandateOrTask
 */
export function isBlindIsolated(mandateOrTask) {
  const profile = resolveIsolationProfile(mandateOrTask);
  return profile === "blind_analysis" || profile === "blind_review";
}

/**
 * Infer default model cognitive adapter from agent / requiredModel when not explicitly specified.
 * @param {{ assignedTo?: string | null, requiredModel?: string | null }} [input]
 * @returns {'pro_macro' | 'gpt_contract' | 'claude_synthesis' | 'gemini_panoramic' | null}
 */
export function inferModelAdapter({ assignedTo = null, requiredModel = null } = {}) {
  const normModel = normalizeModelId(requiredModel);
  if (normModel && /(?:^|-)astra(?:-|$)/.test(normModel)) {
    return "gpt_contract";
  }
  if (
    normModel &&
    /(^|-)(chatgpt-pro|gpt-[0-9.a-z]*-pro|o1-pro|o3-pro)(-|$)/.test(normModel)
  ) {
    return "pro_macro";
  }
  if (normModel.includes("gemini") || normModel.includes("carbon") || normModel.includes("argon") || assignedTo === "antigravity") {
    return "gemini_panoramic";
  }
  if (normModel.includes("claude") || assignedTo === "claude-code") {
    return "claude_synthesis";
  }
  if (
    normModel.includes("gpt") ||
    normModel.includes("codex") ||
    normModel.includes("luna") ||
    normModel.includes("sol") ||
    assignedTo === "codex"
  ) {
    return "gpt_contract";
  }
  return null;
}

/**
 * Validate and normalize an optional `cognitiveProfile` (`{ stance, adapter, auditTrack }`)
 * from task, contract, or metadata.
 * @param {object | null | undefined} target
 */
export function resolveCognitiveProfile(target) {
  if (!target || typeof target !== "object") return null;
  const raw =
    target.cognitiveProfile ||
    target.cognitive_profile ||
    target.metadata?.cognitiveProfile ||
    target.metadata?.cognitive_profile ||
    target.contract?.cognitiveProfile ||
    null;

  const assignedTo =
    target.assignedTo ||
    target.assigned_to ||
    target.scope?.assignedTo ||
    null;
  const requiredModel =
    target.requiredModel ||
    target.required_model ||
    target.metadata?.requiredModel ||
    target.metadata?.model ||
    target.scope?.requiredModel ||
    null;
  const inferredAdapter = inferModelAdapter({ assignedTo, requiredModel });

  if (!raw && inferredAdapter !== "pro_macro") {
    return null;
  }
  if (raw !== null && typeof raw !== "object") {
    throw new BridgeUserError(
      REASONS.INVALID_COGNITIVE_PROFILE,
      "cognitiveProfile must be an object when provided."
    );
  }

  const adapter = raw?.adapter ?? inferredAdapter ?? null;
  if (adapter !== null && !MODEL_ADAPTERS.includes(adapter)) {
    throw new BridgeUserError(
      REASONS.INVALID_COGNITIVE_PROFILE,
      `Invalid cognitiveProfile.adapter '${adapter}'. Expected one of: ${MODEL_ADAPTERS.join(", ")}.`,
      { adapter }
    );
  }

  let stance = raw?.stance ?? null;
  if (stance !== null && !EPISTEMIC_STANCES.includes(stance)) {
    throw new BridgeUserError(
      REASONS.INVALID_COGNITIVE_PROFILE,
      `Invalid cognitiveProfile.stance '${stance}'. Expected one of: ${EPISTEMIC_STANCES.join(", ")}.`,
      { stance }
    );
  }
  if (!stance && adapter === "pro_macro") {
    stance = "abductive_pioneer";
  }

  const auditTrack = raw?.auditTrack ?? null;
  if (auditTrack !== null && !AUDIT_TRACKS.includes(auditTrack)) {
    throw new BridgeUserError(
      REASONS.INVALID_COGNITIVE_PROFILE,
      `Invalid cognitiveProfile.auditTrack '${auditTrack}'. Expected one of: ${AUDIT_TRACKS.join(", ")}.`,
      { auditTrack }
    );
  }

  const effortTier = raw?.effortTier ?? null;
  if (effortTier !== null && !EFFORT_TIERS.includes(effortTier)) {
    throw new BridgeUserError(
      REASONS.INVALID_COGNITIVE_PROFILE,
      `Invalid cognitiveProfile.effortTier '${effortTier}'. Expected one of: ${EFFORT_TIERS.join(", ")}.`,
      { effortTier }
    );
  }

  const riskLevel = raw?.riskLevel ?? null;
  if (riskLevel !== null && !RISK_LEVELS.includes(riskLevel)) {
    throw new BridgeUserError(
      REASONS.INVALID_COGNITIVE_PROFILE,
      `Invalid cognitiveProfile.riskLevel '${riskLevel}'. Expected one of: ${RISK_LEVELS.join(", ")}.`,
      { riskLevel }
    );
  }

  return {
    stance,
    adapter,
    auditTrack,
    ...(effortTier ? { effortTier } : {}),
    ...(riskLevel ? { riskLevel } : {}),
  };
}

/**
 * Compact one-line behavioral reminder injected into wakeup prompts when a task binds a cognitiveProfile.
 * @param {object | null | undefined} profile
 */
export function stanceWakeupGuidance(profile) {
  if (!profile || typeof profile !== "object") return null;
  const tags = [
    profile.stance ? `stance=${profile.stance}` : null,
    profile.adapter ? `adapter=${profile.adapter}` : null,
    profile.auditTrack ? `auditTrack=${profile.auditTrack}` : null,
    profile.riskLevel ? `risk=${profile.riskLevel}` : null,
    profile.effortTier ? `effort=${profile.effortTier}` : null,
  ].filter(Boolean);
  if (tags.length === 0) return null;

  let rule = "";
  if (profile.stance === "zero_drift_executor") {
    rule =
      "Fix routine engineering errors within writeRoots; NEVER make silent assumptions on scientific semantics—call bridge_handback(reasonCode='scientific_ambiguity') on semantic ambiguity.";
  } else if (profile.stance === "deductive_auditor") {
    rule =
      "Enforce strict burden of proof; hunt <5% boundary degeneracies, hidden leaks, and silent object substitution.";
  } else if (profile.stance === "abductive_pioneer") {
    rule =
      "Operate in cohesive continuous prose; amplify structural positive signals and bridge gaps constructively without listicle fragmentation.";
  }
  return `[Cognitive Profile: ${tags.join(", ")}]${rule ? ` ${rule}` : ""}`;
}

/**
 * Deterministic runtime escalation advice surfaced on validation/patch retries.
 * Prompts dynamic effort escalation (medium -> high/xhigh) and Two-Patch Escape Law checks.
 */
export function buildValidationEscalationGuidance({
  passed = null,
  consecutiveFailures = 0,
  patchCount = 0,
} = {}) {
  const repeatedFailure = passed === false && consecutiveFailures >= 2;
  const twoPatchThreshold = patchCount >= 2 && passed !== true;
  if (!repeatedFailure && !twoPatchThreshold) {
    return null;
  }
  return {
    trigger: repeatedFailure ? "repeated_validation_failure" : "two_patch_threshold",
    consecutiveFailures,
    patchCount,
    recommendedEffort: consecutiveFailures >= 2 && patchCount >= 2 ? "xhigh" : "high",
    checklist: [
      "Escalate reasoning effort (medium -> high/xhigh) and deduce root cause from raw failure invariants before editing code again.",
      "Prefer endogenous core-operator repair over stacking auxiliary regularizers, gates, or fallback branches.",
      ...(patchCount >= 2
        ? [
            "Two-Patch Escape Law triggered (>=2 patches): if core causal explanation is not simpler, freeze local patching and escalate purified paradox to pro_macro / lead synthesis.",
          ]
        : []),
    ],
  };
}

/**
 * Filter messages that reached phase 1 (`wakeup_status === 'delivered'`)
 * but have NOT reached phase 2 (`consumed_at` / `read_at` / `processed_at`) within `graceMs`.
 *
 * @param {Array<object>} messages
 * @param {{ nowMs?: number, graceMs?: number }} [options]
 */
export function unconsumedMessages(
  messages = [],
  { nowMs = Date.now(), graceMs = CONSUMPTION_GRACE_MS } = {}
) {
  if (!Array.isArray(messages)) return [];
  const results = [];
  for (const m of messages) {
    if (!m) continue;
    const wakeupStatus = m.wakeup_status || m.wakeupStatus || "none";
    if (wakeupStatus !== "delivered") continue;
    const consumedAt = m.consumed_at || m.consumedAt || null;
    const processedAt = m.processed_at || m.processedAt || null;
    const status = m.status || "unread";
    if (consumedAt || processedAt || status !== "unread") continue;
    const state = deliveryState(m);
    const processingUntil = Date.parse(state.processingUntil || "");
    if (Number.isFinite(processingUntil) && nowMs < processingUntil) continue;

    const deliveredIso =
      m.wakeup_delivered_at ||
      m.wakeupDeliveredAt ||
      m.created_at ||
      m.createdAt ||
      null;
    const deliveredMs = deliveredIso ? Date.parse(deliveredIso) : 0;
    const activeReceipt = m.wakeup_receipt?.turnStatus === "inProgress" ||
      m.wakeup_receipt?.turnStatus === "running" ||
      m.wakeup_receipt?.method === "thread-follower-steer-turn";
    const waitMs = activeReceipt ? Math.max(graceMs, PROCESSING_LEASE_MS) : graceMs;
    if (!Number.isFinite(deliveredMs) || nowMs - deliveredMs >= waitMs) {
      results.push(m);
    }
  }
  return results;
}

/**
 * Deterministically classify a task/system item into a single canonical attention stage.
 * Priority order:
 * 1. person/delivery_failed
 * 2. person/permission_delta
 * 3. person/answer
 * 4. person/stall_detected
 * 5. person/review
 * 6. observe/would_dispatch
 * 7. working/queued
 * 8. working
 * 9. idle
 */
export function attentionStage(
  task,
  route = null,
  health = null,
  { pendingDecisions = [], queuedEffects = [], stallAlert = null } = {}
) {
  if (task?.metadata?.dispatchBlock && task.status === "blocked") return "lead/dispatch_blocked";
  const consecutiveFailures = Number(
    route?.consecutive_failures ?? route?.consecutiveFailures ?? 0
  );
  const circuitOpen =
    consecutiveFailures >= 3 ||
    task?.metadata?.deliveryCircuitOpen === true ||
    health?.state === "error";
  if (circuitOpen) {
    return "person/delivery_failed";
  }

  const handback = task?.metadata?.handback || null;
  const unresolvedHandback = handback && !handback.resolvedAt ? handback : null;
  const attentionMeta =
    task?.metadata?.attention && !task.metadata.attention.resolvedAt
      ? task.metadata.attention
      : null;

  if (
    attentionMeta?.kind === "permission_delta" ||
    (unresolvedHandback &&
      HUMAN_ATTENTION_REASONS.has(unresolvedHandback.reasonCode))
  ) {
    return "person/permission_delta";
  }

  const humanAction =
    (task?.metadata?.humanAction && !task.metadata.humanAction.resolvedAt
      ? task.metadata.humanAction
      : null) ||
    (unresolvedHandback?.humanAction ? unresolvedHandback.humanAction : null);
  if (humanAction && humanAction.question) {
    return "person/answer";
  }

  if (stallAlert || (task?.metadata?.stallAlert && !task.metadata.stallAlert.resolvedAt)) {
    return "person/stall_detected";
  }

  if (
    task?.phase === "awaiting_review" ||
    (unresolvedHandback &&
      LEAD_ESCALATION_REASONS.has(unresolvedHandback.reasonCode))
  ) {
    return "person/review";
  }

  const hasObserveProposal = Array.isArray(pendingDecisions) &&
    pendingDecisions.some(
      (d) =>
        d &&
        d.outcome === "would_dispatch" &&
        (!task?.id || !d.target_task_id || d.target_task_id === task.id)
    );
  if (hasObserveProposal) {
    return "observe/would_dispatch";
  }

  const taskId = task?.id || null;
  const isQueued =
    taskId &&
    Array.isArray(queuedEffects) &&
    queuedEffects.some((e) => e && e.effect_key === taskId);
  if (isQueued) {
    return "working/queued";
  }

  if (
    task &&
    !["completed", "failed", "cancelled"].includes(task.status) &&
    [
      "in_progress",
      "awaiting_validation",
      "awaiting_revision",
      "patch_delivered",
      "cli_turn_ended",
    ].includes(task.phase)
  ) {
    return "working";
  }

  return "idle";
}

/**
 * Pure topological sort over active patches for a task.
 * Throws deterministic errors on missing prerequisites or dependency cycles.
 * @param {Array<{ patchId: string, dependsOn?: string[] }>} patches
 * @returns {string[]}
 */
export function computePatchApplyOrder(patches = []) {
  const byId = new Map(patches.map((p) => [p.patchId, p]));
  const visited = new Set();
  const visiting = new Set();
  const order = [];

  const visit = (p) => {
    if (visited.has(p.patchId)) return;
    if (visiting.has(p.patchId)) {
      throw new Error(`Patch dependency cycle at ${p.patchId}`);
    }
    visiting.add(p.patchId);
    for (const depId of p.dependsOn || []) {
      if (!byId.has(depId)) {
        throw new Error(`Missing active patch prerequisite: ${depId}`);
      }
      visit(byId.get(depId));
    }
    visiting.delete(p.patchId);
    visited.add(p.patchId);
    order.push(p.patchId);
  };

  for (const p of patches) {
    visit(p);
  }
  return order;
}

const canonicalStringSet = (values) =>
  [...new Set((Array.isArray(values) ? values : []).map(String))].sort();

// Keep the operation and literal root alongside the display command so binding
// can narrow a preflight recommendation without parsing arbitrary shell text.
export function rootCommandRules(readRoots = [], writeRoots = []) {
  function rule(operation, root) {
    const operand = /^[-!(]/u.test(root) ? "./" + root : root;
    const literal = /^[\p{L}\p{N}_.\/:@%+=,-]+$/u.test(operand) ? operand :
      "'" + operand.replaceAll("'", "'\\''") + "'";
    const command = operation === "find" ? `find ${literal} -type f` : `mkdir -p ${literal}`;
    return { operation, root, command };
  }
  const rules = [];
  for (const root of Array.isArray(readRoots) ? readRoots : []) rules.push(rule("find", root));
  for (const root of Array.isArray(writeRoots) ? writeRoots : []) rules.push(rule("mkdir", root), rule("find", root));
  return rules;
}

export function deriveRootRecommendedCommands(readRoots = [], writeRoots = []) {
  return rootCommandRules(readRoots, writeRoots).map(rule => rule.command);
}

/**
 * Verify that incoming task-reuse `permissions` do not conflict with the original task's scope.
 * Handles order/duplicate differences in array fields and preflight-derived root commands in `allowedCommands`.
 * @param {Record<string, any>} [incomingPermissions]
 * @param {Record<string, any>} [existingPermissions]
 * @returns {string[]} Conflicting permission field keys (prefixed with `permissions.`)
 */
export function areTaskPermissionsCompatible(
  incomingPermissions = {},
  existingPermissions = {}
) {
  const conflicts = [];
  const incoming = incomingPermissions || {};
  const existing = existingPermissions || {};
  const effectiveReadRoots = Array.isArray(incoming.readRoots)
    ? incoming.readRoots
    : Array.isArray(existing.readRoots)
      ? existing.readRoots
      : [];
  const effectiveWriteRoots = Array.isArray(incoming.writeRoots)
    ? incoming.writeRoots
    : Array.isArray(existing.writeRoots)
      ? existing.writeRoots
      : [];

  for (const key of Object.keys(incoming)) {
    const value = incoming[key];
    if (value === null || value === undefined || value === "") continue;
    const original = existing[key];

    if (key === "mcpTools") {
      if (original === undefined) continue;
      if (
        !Array.isArray(value) ||
        !Array.isArray(original) ||
        JSON.stringify(canonicalStringSet(value)) !==
          JSON.stringify(canonicalStringSet(original))
      ) {
        conflicts.push(`permissions.${key}`);
      }
      continue;
    }

    if (key === "allowedCommands") {
      if (!Array.isArray(value)) {
        conflicts.push(`permissions.${key}`);
        continue;
      }
      const existingList = Array.isArray(original) ? original : [];
      const incomingCanon = canonicalStringSet(value);
      const existingCanon = canonicalStringSet(existingList);
      if (JSON.stringify(incomingCanon) === JSON.stringify(existingCanon)) {
        continue;
      }
      const derived = deriveRootRecommendedCommands(
        effectiveReadRoots,
        effectiveWriteRoots
      );
      const incomingWithDerived = canonicalStringSet([...value, ...derived]);
      const existingWithDerived = canonicalStringSet([
        ...existingList,
        ...derived,
      ]);
      if (
        JSON.stringify(incomingWithDerived) !== JSON.stringify(existingCanon) &&
        JSON.stringify(incomingCanon) !== JSON.stringify(existingWithDerived)
      ) {
        conflicts.push(`permissions.${key}`);
      }
      continue;
    }

    if (
      [
        "readRoots",
        "writeRoots",
        "requestedTools",
        "allowedTools",
        "forbiddenOperations",
      ].includes(key) ||
      (Array.isArray(value) && Array.isArray(original))
    ) {
      const existingList = Array.isArray(original) ? original : [];
      if (
        !Array.isArray(value) ||
        JSON.stringify(canonicalStringSet(value)) !==
          JSON.stringify(canonicalStringSet(existingList))
      ) {
        conflicts.push(`permissions.${key}`);
      }
      continue;
    }

    if (JSON.stringify(value) !== JSON.stringify(original)) {
      conflicts.push(`permissions.${key}`);
    }
  }

  return conflicts;
}

export const WAKEUP_DRIVERS = Object.freeze([
  "host_poll",
  "codex_ipc",
  "app_server_ws",
  "cli_resume",
  "agy_cli",
  "antigravity_desktop",
  "claude_cli",
  "claude_desktop",
  "custom_command",
  "manual",
]);

export const ALLOWED_WAKEUP_DRIVERS_BY_AGENT = Object.freeze({
  codex: ["host_poll", "codex_ipc", "app_server_ws", "cli_resume", "custom_command", "manual"],
  "claude-code": ["claude_cli", "claude_desktop", "custom_command", "manual"],
  antigravity: ["agy_cli", "antigravity_desktop", "custom_command", "manual"],
});

export function inferDefaultWakeupAgent(driver, fallback = "codex") {
  if (driver === "agy_cli" || driver === "antigravity_desktop") return "antigravity";
  if (driver === "claude_cli" || driver === "claude_desktop") return "claude-code";
  return fallback;
}
