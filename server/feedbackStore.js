'use strict';

/**
 * Privacy-safe Feedback Store (Blueprint Section 15, Phase 9).
 *
 * Persists feedback events as JSONL with ONLY SHA256 `source_text_hash` (never
 * storing raw user document text), PII redaction on short suggestion snippets,
 * `review_status: "pending"` gating before training, and retention/purge support.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_FEEDBACK_FILE = path.join(
  __dirname,
  '../data/annotations/feedback_events.jsonl'
);
const MAX_SNIPPET_LENGTH = 160;

function sha256Hex(value) {
  return crypto
    .createHash('sha256')
    .update(String(value || ''), 'utf8')
    .digest('hex');
}

function normalizeAction(action) {
  const raw = String(action || '').toLowerCase().trim();
  if (raw === 'accepted' || raw === 'accept') return 'accepted';
  if (raw === 'false_positive' || raw === 'fp') return 'false_positive';
  if (raw === 'rejected' || raw === 'reject' || raw === 'ignore' || raw === 'edit') {
    return 'rejected';
  }
  return null;
}

function redactPii(value) {
  if (value == null) return null;
  const str = String(value)
    // Email addresses
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    // 10+ digit phone / ID numbers
    .replace(/\b(?:\+?\d[\d\s-]{8,}\d)\b/g, '[REDACTED_NUMBER]');
  return str.slice(0, MAX_SNIPPET_LENGTH);
}

function buildFeedbackEvent(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Feedback payload must be an object.');
  }

  const canonicalAction = normalizeAction(payload.action);
  if (!canonicalAction) {
    throw new Error(
      'Field "action" must be one of accepted, rejected, false_positive (or accept/reject/ignore/edit).'
    );
  }

  const sourceTextHash = payload.source_text_hash
    ? String(payload.source_text_hash).trim()
    : typeof payload.source_text === 'string' && payload.source_text.length > 0
    ? sha256Hex(payload.source_text)
    : null;

  if (!sourceTextHash) {
    throw new Error('Either "source_text_hash" or "source_text" is required.');
  }

  return {
    event_id: payload.event_id
      ? String(payload.event_id)
      : `feedback-${crypto.randomUUID().slice(0, 12)}`,
    request_id: payload.request_id ? String(payload.request_id) : null,
    suggestion_id: payload.suggestion_id ? String(payload.suggestion_id) : null,
    action: canonicalAction,
    source_text_hash: sourceTextHash,
    suggested_text: redactPii(payload.suggested_text),
    user_selected_text: redactPii(payload.user_selected_text),
    error_category:
      payload.error_category || payload.category
        ? String(payload.error_category || payload.category)
        : null,
    rule_id: payload.rule_id ? String(payload.rule_id) : null,
    review_status: 'pending',
    created_at: new Date().toISOString(),
  };
}

function recordFeedback(payload, options = {}) {
  const filePath = options.filePath || DEFAULT_FEEDBACK_FILE;
  const event = buildFeedbackEvent(payload);

  if (options.persist !== false) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.appendFileSync(filePath, `${JSON.stringify(event)}\n`, 'utf8');
  }
  return event;
}

function readFeedbackEvents(options = {}) {
  const filePath = options.filePath || DEFAULT_FEEDBACK_FILE;
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  const events = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      events.push(JSON.parse(trimmed));
    } catch {
      // Skip malformed line
    }
  }
  return events;
}

function purgeExpiredFeedback({ maxAgeDays = 90, filePath = DEFAULT_FEEDBACK_FILE, nowMs = Date.now() } = {}) {
  if (!fs.existsSync(filePath)) {
    return { removed: 0, remaining: 0 };
  }
  const events = readFeedbackEvents({ filePath });
  if (maxAgeDays <= 0) {
    fs.writeFileSync(filePath, '', 'utf8');
    return { removed: events.length, remaining: 0 };
  }

  const cutoffMs = nowMs - maxAgeDays * 24 * 60 * 60 * 1000;
  const kept = events.filter((ev) => {
    const ts = Date.parse(ev.created_at);
    return Number.isFinite(ts) ? ts >= cutoffMs : false;
  });
  const content = kept.map((ev) => JSON.stringify(ev)).join('\n');
  fs.writeFileSync(filePath, content ? `${content}\n` : '', 'utf8');
  return { removed: events.length - kept.length, remaining: kept.length };
}

module.exports = {
  DEFAULT_FEEDBACK_FILE,
  sha256Hex,
  normalizeAction,
  redactPii,
  buildFeedbackEvent,
  recordFeedback,
  readFeedbackEvents,
  purgeExpiredFeedback,
};
