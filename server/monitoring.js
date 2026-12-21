'use strict';

/**
 * Privacy-safe in-memory aggregate metrics & runtime rollback controller (Phase 9).
 *
 * Never stores or logs raw user document text. Tracks request counts, error rates,
 * AI fallback counts, latency percentiles (p50/p95/p99), feedback aggregates,
 * active rule/model versions, and runtime rollback flags.
 */

const MAX_LATENCY_SAMPLES = 2000;

const state = {
  startedAt: Date.now(),
  requestCount: 0,
  errorCount: 0,
  aiFallbackCount: 0,
  latencySamples: [],
  feedback: {
    accepted: 0,
    rejected: 0,
    false_positive: 0,
  },
  versions: {
    rule_version: 'rust-wasm-rules-v1',
    model_version: 'hybrid-v1+mt5-optional',
  },
  rollbackFlags: {
    enableAi: true,
    disabledRuleIds: [],
  },
};

function computePercentile(sorted, pct) {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return Number(sorted[0].toFixed(2));
  const idx = (sorted.length - 1) * (pct / 100);
  const lo = Math.floor(idx);
  const hi = Math.min(lo + 1, sorted.length - 1);
  const frac = idx - lo;
  return Number((sorted[lo] * (1 - frac) + sorted[hi] * frac).toFixed(2));
}

function recordRequest({
  latencyMs = 0,
  error = false,
  aiFallback = false,
  ruleVersion,
  modelVersion,
} = {}) {
  state.requestCount += 1;
  if (error) state.errorCount += 1;
  if (aiFallback) state.aiFallbackCount += 1;

  if (typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0) {
    state.latencySamples.push(latencyMs);
    if (state.latencySamples.length > MAX_LATENCY_SAMPLES) {
      state.latencySamples.shift();
    }
  }

  if (ruleVersion) state.versions.rule_version = String(ruleVersion);
  if (modelVersion) state.versions.model_version = String(modelVersion);
}

function normalizeFeedbackAction(action) {
  const raw = String(action || '').toLowerCase().trim();
  if (raw === 'accepted' || raw === 'accept') return 'accepted';
  if (raw === 'false_positive' || raw === 'fp') return 'false_positive';
  if (raw === 'rejected' || raw === 'reject' || raw === 'ignore' || raw === 'edit') {
    return 'rejected';
  }
  return null;
}

function recordFeedback(action) {
  const canonical = normalizeFeedbackAction(action);
  if (!canonical) return false;
  state.feedback[canonical] += 1;
  return true;
}

function setRollbackFlags({ enableAi, disabledRuleIds, ruleVersion, modelVersion } = {}) {
  if (typeof enableAi === 'boolean') {
    state.rollbackFlags.enableAi = enableAi;
  }
  if (Array.isArray(disabledRuleIds)) {
    state.rollbackFlags.disabledRuleIds = Array.from(
      new Set(disabledRuleIds.map((id) => String(id).trim()).filter(Boolean))
    );
  }
  if (ruleVersion) state.versions.rule_version = String(ruleVersion);
  if (modelVersion) state.versions.model_version = String(modelVersion);
  return getRollbackFlags();
}

function getRollbackFlags() {
  return {
    enableAi: state.rollbackFlags.enableAi,
    disabledRuleIds: [...state.rollbackFlags.disabledRuleIds],
  };
}

function getMetrics() {
  const sorted = [...state.latencySamples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sorted.length > 0 ? Number((sum / sorted.length).toFixed(2)) : null;

  const totalFeedback =
    state.feedback.accepted + state.feedback.rejected + state.feedback.false_positive;

  return {
    request_count: state.requestCount,
    error_count: state.errorCount,
    error_rate_pct:
      state.requestCount > 0
        ? Number(((state.errorCount / state.requestCount) * 100).toFixed(2))
        : 0,
    ai_fallback_count: state.aiFallbackCount,
    ai_fallback_rate_pct:
      state.requestCount > 0
        ? Number(((state.aiFallbackCount / state.requestCount) * 100).toFixed(2))
        : 0,
    latency_ms: {
      count: sorted.length,
      mean,
      p50: computePercentile(sorted, 50),
      p95: computePercentile(sorted, 95),
      p99: computePercentile(sorted, 99),
    },
    feedback: {
      ...state.feedback,
      total: totalFeedback,
    },
    versions: {
      ...state.versions,
    },
    rollback_flags: getRollbackFlags(),
    uptime_ms: Date.now() - state.startedAt,
  };
}

function resetMetrics() {
  state.startedAt = Date.now();
  state.requestCount = 0;
  state.errorCount = 0;
  state.aiFallbackCount = 0;
  state.latencySamples = [];
  state.feedback = { accepted: 0, rejected: 0, false_positive: 0 };
  state.rollbackFlags = { enableAi: true, disabledRuleIds: [] };
}

module.exports = {
  recordRequest,
  recordFeedback,
  getMetrics,
  setRollbackFlags,
  getRollbackFlags,
  resetMetrics,
};
