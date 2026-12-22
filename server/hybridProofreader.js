'use strict';

const crypto = require('node:crypto');
const wasmBridge = require('./wasmBridge');
const dictionary = require('./dictionary');
const nlpBridge = require('./nlpBridge');
const semanticGuard = require('./semanticGuard');
const subjectVerbChecker = require('./subjectVerbChecker');
const contextualGrammarEngine = require('./contextualGrammarEngine');
const contextualReasoner = require('./contextualReasoner');
const oovProtection = require('./oovProtection');
const clauseAnalyzer = require('./clauseAnalyzer');

const RULE_VERSION = 'rust-wasm-rules-v2+contextual-v1';
const HYBRID_MODEL_VERSION = 'hybrid-10layer-v2+mt5-optional';
// Matches non-Tamil Indic scripts (Devanagari..Oriya, Telugu..Malayalam) while preserving Tamil (U+0B80..U+0BFF)
const NON_TAMIL_INDIC_RE = /[\u0900-\u0B7F\u0C00-\u0D7F]/;

function rankAndCalibrateCandidates(candidates) {
  const ranked = candidates.map((ch) => {
    const baseConf = typeof ch.confidence === 'number' ? ch.confidence : 0.7;
    const isDeterministic =
      ch.source_engine === 'rust_wasm' ||
      ch.source_engine === 'subject_verb' ||
      ch.source_engine === 'contextual_grammar' ||
      ch.source_engine === 'contextual_reasoner' ||
      ch.source_engine === 'clause_analyzer' ||
      ch.source_engine === 'learned_rule' ||
      ch.source_engine === 'python_sandhi';
    const corroborations = candidates.filter(
      (other) =>
        other !== ch &&
        other.start < ch.end &&
        other.end > ch.start &&
        other.suggestion === ch.suggestion
    ).length;
    const calibrated = Math.min(
      0.99,
      Number((baseConf + (corroborations > 0 ? 0.06 : 0) + (isDeterministic ? 0.02 : -0.05)).toFixed(3))
    );
    const tier = calibrated >= 0.85 ? 'high' : calibrated >= 0.65 ? 'medium' : 'low';
    const needsHumanReview = Boolean(ch.semantic_risk || calibrated < 0.85 || ch.needs_human_review);
    return {
      ...ch,
      confidence: calibrated,
      confidence_tier: tier,
      corroboration_count: corroborations + 1,
      needs_human_review: needsHumanReview,
      auto_apply: false,
    };
  });
  ranked.sort((a, b) => (b.confidence - a.confidence) || (a.start - b.start));
  return ranked;
}

function splitSentencesWithOffsets(text) {
  const str = String(text || '');
  if (!str.trim()) return [];

  const segments = [];
  let start = 0;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (ch === '.' || ch === '!' || ch === '?' || ch === '\n') {
      const slice = str.slice(start, i + 1);
      if (slice.trim()) {
        const leadingWs = slice.length - slice.trimStart().length;
        const trimmed = slice.trim();
        segments.push({
          text: trimmed,
          offset: start + leadingWs,
        });
      }
      start = i + 1;
    }
  }
  if (start < str.length) {
    const slice = str.slice(start);
    if (slice.trim()) {
      const leadingWs = slice.length - slice.trimStart().length;
      const trimmed = slice.trim();
      segments.push({
        text: trimmed,
        offset: start + leadingWs,
      });
    }
  }
  return segments;
}

function mapRuleCategory(issue) {
  const ruleId = String(issue?.ruleId || '').toLowerCase();
  if (ruleId.includes('agreement') || ruleId.includes('verb')) {
    return 'subject_verb_agreement';
  }
  if (ruleId.includes('marabu') || ruleId.includes('spell')) {
    return 'spelling';
  }
  if (ruleId.includes('oru_or') || ruleId.includes('gram')) {
    return 'grammar';
  }
  return 'sandhi';
}

function locateTokenSpan(sentenceText, word, hintIndex = 0) {
  if (!word) return { start: 0, end: 0 };
  // Approximate character position using prior tokens or direct search
  const tokens = sentenceText.split(/\s+/);
  let searchFrom = 0;
  for (let i = 0; i < Math.min(hintIndex, tokens.length); i += 1) {
    const pos = sentenceText.indexOf(tokens[i], searchFrom);
    if (pos !== -1) {
      searchFrom = pos + tokens[i].length;
    }
  }
  const found = sentenceText.indexOf(word, searchFrom);
  if (found !== -1) {
    return { start: found, end: found + word.length };
  }
  const fallback = sentenceText.indexOf(word);
  if (fallback !== -1) {
    return { start: fallback, end: fallback + word.length };
  }
  return { start: 0, end: word.length };
}

function collectWasmChanges(text, customRules = []) {
  if (!wasmBridge.isAvailable()) return [];
  const sentences = splitSentencesWithOffsets(text);
  const changes = [];

  for (const seg of sentences) {
    const result = wasmBridge.checkSentenceGrammar(seg.text, customRules);
    if (!result || !Array.isArray(result.issues)) continue;

    for (const issue of result.issues) {
      const original = String(issue.word || '');
      const suggestion = String(issue.suggestion || '');
      if (!original || !suggestion || original === suggestion) continue;

      const localSpan = locateTokenSpan(seg.text, original, Number(issue.index) || 0);
      const start = seg.offset + localSpan.start;
      const end = seg.offset + localSpan.end;

      changes.push({
        start,
        end,
        original,
        suggestion,
        category: mapRuleCategory(issue),
        confidence: 0.9,
        explanation:
          issue.reason ||
          issue.ruleTitle ||
          `Rule ${issue.ruleId || 'sandhi'} suggestion`,
        auto_apply: false,
        source_engine: 'rust_wasm',
        rule_id: issue.ruleId || null,
      });
    }
  }
  return changes;
}

function applyNonOverlappingChanges(originalText, approvedChanges) {
  if (!Array.isArray(approvedChanges) || approvedChanges.length === 0) {
    return originalText;
  }
  const sorted = [...approvedChanges].sort((a, b) => a.start - b.start);
  let cursor = 0;
  let out = '';

  for (const ch of sorted) {
    if (ch.start < cursor || ch.end < ch.start || ch.end > originalText.length) {
      continue;
    }
    const actualSlice = originalText.slice(ch.start, ch.end);
    if (actualSlice !== ch.original) {
      continue;
    }
    out += originalText.slice(cursor, ch.start) + ch.suggestion;
    cursor = ch.end;
  }
  out += originalText.slice(cursor);
  return out;
}

function mergeCandidates(ruleChanges, aiChanges) {
  const merged = [...ruleChanges];
  for (const ai of aiChanges) {
    const overlapsRule = merged.some(
      (rc) => ai.start < rc.end && ai.end > rc.start
    );
    if (overlapsRule) continue;
    merged.push({
      start: Number(ai.start) || 0,
      end: Number(ai.end) || 0,
      original: String(ai.original || ''),
      suggestion: String(ai.suggestion || ''),
      category: ai.category || 'grammar',
      confidence: typeof ai.confidence === 'number' ? ai.confidence : 0.0,
      explanation: ai.explanation || 'AI baseline suggestion',
      auto_apply: false,
      source_engine: ai.source_engine || 'mt5_ai',
    });
  }
  return merged.sort((a, b) => a.start - b.start);
}

/**
 * Proofread Tamil text using deterministic WASM rules, optional dictionary
 * checks, optional Python NLP AI service, and the Semantic Guard.
 *
 * @param {string} text
 * @param {object} [options]
 * @returns {Promise<object>} Blueprint Section 3.2 response object
 */
async function proofreadText(text, options = {}) {
  const requestId = options.requestId || options.request_id || crypto.randomUUID();
  // Layer 1: Unicode Engine (NFC canonicalization)
  const inputText = typeof text === 'string' ? text.normalize('NFC') : '';

  if (!inputText.trim()) {
    return {
      request_id: requestId,
      status: 'completed',
      original_text: inputText,
      corrected_text: inputText,
      changes: [],
      model_version: HYBRID_MODEL_VERSION,
      rule_version: RULE_VERSION,
      ai_status: 'skipped',
      semantic_preserved: true,
    };
  }

  // Layers 3, 4 & 5: Morphological + Rust/WASM Rule Engine + Subject-Verb + Contextual Grammar
  const wasmChanges = collectWasmChanges(inputText, options.customRules || []);
  const svChanges = subjectVerbChecker.checkSubjectVerbAgreement(inputText);
  const ctxRes = contextualGrammarEngine.checkContextualGrammar(inputText, { checkStyle: options.checkStyle });
  const ruleChanges = [...wasmChanges];
  for (const sv of svChanges) {
    const overlaps = ruleChanges.some(
      (rc) => sv.start < rc.end && sv.end > rc.start
    );
    if (!overlaps) {
      ruleChanges.push({ ...sv, source_engine: 'subject_verb' });
    }
  }
  for (const cx of ctxRes.issues || []) {
    const overlaps = ruleChanges.some((rc) => cx.start < rc.end && cx.end > rc.start);
    if (!overlaps) {
      ruleChanges.push({ ...cx, source_engine: 'contextual_grammar' });
    }
  }

  // Contextual Reasoner & Long-Sentence Clause Analyzer
  for (const seg of splitSentencesWithOffsets(inputText)) {
    const reasoned = contextualReasoner.reasonOverSentence(seg.text, seg.offset, {
      learnedRules: options.learnedRules || [],
    });
    for (const ri of reasoned.issues) {
      const overlaps = ruleChanges.some((rc) => ri.start < rc.end && ri.end > rc.start);
      if (!overlaps) {
        ruleChanges.push(ri);
      }
    }
    const longAnalysis = clauseAnalyzer.analyzeLongSentence(seg.text, seg.offset);
    for (const ci of longAnalysis.issues) {
      const overlaps = ruleChanges.some((rc) => ci.start < rc.end && ci.end > rc.start);
      if (!overlaps) {
        ruleChanges.push(ci);
      }
    }
  }

  // 2. Optional dictionary spelling check (only when explicitly enabled to avoid cold DB connect)
  const dictChanges = [];
  if (options.useDictionary === true && typeof dictionary.checkSpellingOfText === 'function') {
    try {
      const spellRes = await dictionary.checkSpellingOfText(inputText);
      const misspelled = Array.isArray(spellRes?.misspelledWords)
        ? spellRes.misspelledWords
        : [];
      for (const item of misspelled) {
        if (!item?.word || !Array.isArray(item.suggestions) || item.suggestions.length === 0) {
          continue;
        }
        const protection = oovProtection.classifyOovEntity(item.word, '', '');
        if (protection.protected) continue;
        const idx = inputText.indexOf(item.word);
        if (idx === -1) continue;
        const overlaps = ruleChanges.some(
          (rc) => idx < rc.end && idx + item.word.length > rc.start
        );
        if (overlaps) continue;
        dictChanges.push({
          start: idx,
          end: idx + item.word.length,
          original: item.word,
          suggestion: item.suggestions[0],
          category: 'spelling',
          confidence: 0.75,
          explanation: `அகராதிப் பரிந்துரை: '${item.suggestions[0]}'`,
          auto_apply: false,
          source_engine: 'dictionary',
        });
      }
    } catch {
      // Dictionary unavailable; continue with WASM + AI
    }
  }

  // 3. Optional Python AI service (graceful offline fallback)
  let aiChanges = [];
  let aiStatus = 'skipped';
  let aiModelVersion = null;
  if (options.useAi !== false && options.use_ai !== false) {
    const aiRes = await nlpBridge.checkText(inputText, {
      requestId,
      mode: options.mode || 'sentence',
      language: options.language || 'ta',
      baseUrl: options.nlpBaseUrl,
      timeoutMs: options.aiTimeoutMs || 1500,
    });
    if (aiRes && aiRes.status === 'completed' && !aiRes.offline) {
      aiStatus = 'used';
      aiModelVersion = aiRes.model_version || null;
      const rawAi = Array.isArray(aiRes.changes) ? aiRes.changes : [];
      // Script-purity, span-alignment, and OOV-entity guards for AI/Python NLP suggestions
      aiChanges = rawAi.filter((ch) => {
        if (!ch || typeof ch.suggestion !== 'string') return false;
        if (NON_TAMIL_INDIC_RE.test(ch.suggestion)) return false;
        const start = Number(ch.start);
        const end = Number(ch.end);
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > inputText.length) {
          return false;
        }
        if (inputText.slice(start, end) !== String(ch.original || '')) {
          return false;
        }
        if (ch.category !== 'sandhi') {
          const prot = oovProtection.classifyOovEntity(String(ch.original || ''), '', '');
          if (prot.protected) return false;
        }
        return true;
      }).map((ch) => ({
        ...ch,
        source_engine: ch.category === 'sandhi' ? 'python_sandhi' : 'mt5_ai',
      }));
    } else {
      aiStatus = 'offline';
    }
  }

  // Layers 8, 9 & 10: Neuro-Symbolic Arbitration, Ranking & Calibration
  const arbitrated = contextualReasoner.arbitrateCandidates(
    inputText,
    mergeCandidates([...ruleChanges, ...dictChanges], aiChanges),
    {
      feedbackWeights: options.feedbackWeights,
      forceFormal: Boolean(options.checkStyle),
    }
  );
  const candidateChanges = rankAndCalibrateCandidates(arbitrated);

  // Layer 7: Semantic Guard: evaluate each candidate and abstain on semantic_risk
  const guardedList = candidateChanges.map((ch) =>
    semanticGuard.guardChange(inputText, ch)
  );
  const safeChanges = guardedList.filter(
    (ch) => !ch.semantic_risk && !ch.needs_human_review
  );
  let correctedText = applyNonOverlappingChanges(inputText, safeChanges);

  const preservation = semanticGuard.checkSemanticPreservation(
    inputText,
    correctedText,
    guardedList
  );

  if (!preservation.preserved) {
    // Abstain on sentence-level semantic risk: preserve original text
    correctedText = inputText;
  }

  const finalChanges = preservation.guarded_changes.map((ch) => {
    const item = {
      start: ch.start,
      end: ch.end,
      original: ch.original,
      suggestion: ch.suggestion,
      category: ch.category || 'grammar',
      rule_id: ch.rule_id || ch.ruleId || undefined,
      confidence: typeof ch.confidence === 'number' ? ch.confidence : 0.0,
      confidence_tier: ch.confidence_tier || 'medium',
      corroboration_count: ch.corroboration_count || 1,
      needs_human_review: Boolean(ch.needs_human_review),
      explanation: ch.explanation || ch.reason || '',
      auto_apply: false,
      source_engine: ch.source_engine || 'rust_wasm',
      semantic_risk: Boolean(ch.semantic_risk),
      error_code: ch.error_code || undefined,
      reasoning_trace: ch.reasoning_trace || undefined,
    };
    if (ch.blocked_reason) {
      item.blocked_reason = ch.blocked_reason;
    }
    return item;
  });

  return {
    request_id: requestId,
    status: 'completed',
    original_text: inputText,
    corrected_text: correctedText,
    changes: finalChanges,
    model_version: aiModelVersion || HYBRID_MODEL_VERSION,
    rule_version: wasmBridge.isAvailable() ? RULE_VERSION : 'unavailable',
    ai_status: aiStatus,
    semantic_preserved: preservation.preserved,
  };
}

async function getProofreadHealth(options = {}) {
  const wasmAvailable = wasmBridge.isAvailable();
  const aiHealth =
    options.useAi === false
      ? { ok: false, offline: true, skipped: true }
      : await nlpBridge.checkHealth({
          baseUrl: options.nlpBaseUrl,
          timeoutMs: options.aiTimeoutMs || 1500,
        });

  return {
    status: wasmAvailable ? 'ok' : 'degraded',
    service: 'tamil-hybrid-proofreader',
    engines: {
      rust_wasm: {
        available: wasmAvailable,
        dictionary_ready: wasmBridge.isReady(),
        rule_version: wasmAvailable ? RULE_VERSION : 'unavailable',
      },
      python_ai: {
        available: Boolean(aiHealth.ok),
        offline: Boolean(aiHealth.offline),
        url: nlpBridge.getNlpServiceUrl(options.nlpBaseUrl),
      },
      semantic_guard: {
        available: true,
        auto_apply_default: false,
      },
    },
  };
}

async function getModelInfo(options = {}) {
  const health = await getProofreadHealth(options);
  return {
    model_version: HYBRID_MODEL_VERSION,
    rule_version: wasmBridge.isAvailable() ? RULE_VERSION : 'unavailable',
    language: 'ta',
    auto_apply_default: false,
    engines: health.engines,
  };
}

module.exports = {
  proofreadText,
  getProofreadHealth,
  getModelInfo,
  HYBRID_MODEL_VERSION,
  RULE_VERSION,
};
