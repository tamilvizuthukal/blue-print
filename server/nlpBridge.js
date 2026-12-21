const crypto = require('node:crypto');

function getNlpServiceUrl(overrideUrl) {
  const raw = overrideUrl || process.env.NLP_SERVICE_URL || 'http://127.0.0.1:8001';
  return String(raw).replace(/\/+$/, '');
}

function getDefaultTimeoutMs(overrideTimeout) {
  if (typeof overrideTimeout === 'number' && overrideTimeout > 0) return overrideTimeout;
  const parsed = Number(process.env.NLP_SERVICE_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 5000;
}

async function fetchJsonWithTimeout(url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`NLP service timeout after ${timeoutMs}ms`)), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, rawText: text };
  } finally {
    clearTimeout(timer);
  }
}

async function checkHealth(options = {}) {
  const baseUrl = getNlpServiceUrl(options.baseUrl);
  const timeoutMs = getDefaultTimeoutMs(options.timeoutMs);
  try {
    const res = await fetchJsonWithTimeout(`${baseUrl}/health`, { method: 'GET' }, timeoutMs);
    if (!res.ok) {
      return {
        ok: false,
        offline: false,
        status: res.status,
        error: `HTTP ${res.status}`,
      };
    }
    return {
      ...(res.json && typeof res.json === 'object' ? res.json : {}),
      ok: true,
      offline: false,
      http_status: res.status,
    };
  } catch (err) {
    return {
      ok: false,
      offline: true,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function checkText(text, options = {}) {
  const baseUrl = getNlpServiceUrl(options.baseUrl);
  const timeoutMs = getDefaultTimeoutMs(options.timeoutMs);
  const requestId = options.requestId || crypto.randomUUID();
  const inputText = typeof text === 'string' ? text.normalize('NFC') : '';

  try {
    const res = await fetchJsonWithTimeout(
      `${baseUrl}/check`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Request-ID': requestId,
        },
        body: JSON.stringify({
          request_id: requestId,
          text: inputText,
          mode: options.mode || 'sentence',
          language: options.language || 'ta',
        }),
      },
      timeoutMs
    );

    if (!res.ok || !res.json) {
      return {
        status: 'fallback',
        offline: false,
        http_status: res.status,
        request_id: requestId,
        original_text: inputText,
        corrected_text: inputText,
        changes: [],
        error: `NLP service returned HTTP ${res.status}`,
      };
    }

    return {
      ...res.json,
      request_id: res.json.request_id || requestId,
      offline: false,
    };
  } catch (err) {
    return {
      status: 'fallback',
      offline: true,
      request_id: requestId,
      original_text: inputText,
      corrected_text: inputText,
      changes: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

module.exports = {
  getNlpServiceUrl,
  checkHealth,
  checkText,
};
