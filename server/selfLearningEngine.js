'use strict';

/**
 * Self-Improvement, OOV Ingestion & Weighted Approval Engine
 *
 * Implements:
 * 1. OOV Word & Unseen Grammar Rule Ingestion (Admin, User, Auto-Extracted)
 * 2. Role-based Approval Workflow:
 *    - ADMIN / WEBMASTER -> immediately `approved` (weight = 1.0) and activated
 *    - USER -> `pending` approval in DB with computed weight
 *    - AUTO_EXTRACTED -> `pending` with dynamic `approvalWeight` (frequency,
 *      morphological validity, feedback consensus, context diversity);
 *      auto-promotes only when weight >= threshold AND occurrences >= minOccurrences.
 * 3. Self-Improvement Loop from feedbackStore events -> updates contextual
 *    confidence deltas & proposes candidate LearnedGrammarRules.
 */

const crypto = require('node:crypto');
const mongoose = require('mongoose');
const morph = require('./morphologicalAnalyzer');
const feedbackStore = require('./feedbackStore');

const AUTO_PROMOTE_WEIGHT_THRESHOLD = 0.90;
const AUTO_PROMOTE_MIN_OCCURRENCES = 5;

// In-memory store (used as fast cache AND offline/test fallback when MongoDB is disconnected)
const memoryStore = {
  words: new Map(),         // word -> doc
  grammarRules: new Map(),  // `${pattern}=>${suggestion}` -> doc
  sandhiRules: new Map(),   // `${precedingWord}=>${succeedingWord}` -> doc
  feedbackWeights: new Map(), // `${original}=>${suggestion}` -> delta (-0.25..+0.15)
};

function isMongoReady() {
  return mongoose.connection && mongoose.connection.readyState === 1;
}

function normalizeRole(role) {
  const r = String(role || 'USER').toUpperCase().trim();
  if (r === 'ADMIN' || r === 'WEBMASTER') return r;
  if (r === 'SYSTEM' || r === 'AUTO') return 'SYSTEM';
  return 'USER';
}

function isAdminRole(role) {
  const r = normalizeRole(role);
  return r === 'ADMIN' || r === 'WEBMASTER';
}

/**
 * Computes approval weight (0.0 to 1.0) for words and grammar/sandhi rules.
 */
function computeApprovalWeight({
  source = 'auto_extracted',
  occurrences = 1,
  acceptedCount = 0,
  rejectedCount = 0,
  morphValid = true,
  contextCount = 0,
} = {}) {
  if (source === 'admin' || source === 'standard') {
    return 1.0;
  }

  const base = source === 'user' ? 0.45 : 0.25;
  const occ = Math.max(1, Number(occurrences) || 1);
  // Log-scaled frequency bonus up to +0.25
  const freqBonus = Math.min(0.25, Math.log2(occ + 1) * 0.08);
  const morphBonus = morphValid ? 0.15 : -0.15;
  const ctxBonus = Math.min(0.05, Math.max(0, Number(contextCount) || 0) * 0.015);

  const acc = Math.max(0, Number(acceptedCount) || 0);
  const rej = Math.max(0, Number(rejectedCount) || 0);
  const totalFb = acc + rej;
  let fbDelta = 0;
  if (totalFb > 0) {
    const ratio = (acc - rej) / totalFb; // -1 to +1
    fbDelta = ratio * 0.25;
  }

  const raw = base + freqBonus + morphBonus + ctxBonus + fbDelta;
  return Number(Math.max(0.05, Math.min(0.99, raw)).toFixed(3));
}

function shouldAutoPromote({ source, approvalWeight, occurrences, autoPromote = true }) {
  if (!autoPromote || source !== 'auto_extracted') return false;
  return (
    Number(approvalWeight) >= AUTO_PROMOTE_WEIGHT_THRESHOLD &&
    Number(occurrences) >= AUTO_PROMOTE_MIN_OCCURRENCES
  );
}

/**
 * Submit a new Tamil word (Admin -> approved; User -> pending; Auto -> weighted pending/auto-promote).
 */
async function submitWord({
  word,
  role = 'USER',
  userId = 'anonymous',
  autoExtracted = false,
  occurrences = 1,
  autoPromote = true,
} = {}) {
  const cleanWord = String(word || '')
    .normalize('NFC')
    .replace(/[.,;:!?'"“”‘’()[\]{}]/g, '')
    .trim();

  if (!cleanWord || cleanWord.length < 2) {
    throw new Error('Invalid Tamil word.');
  }

  const phonotactics = morph.validateTamilPhonotactics(cleanWord);
  const morphology = morph.analyzeMorphology(cleanWord);
  const normRole = autoExtracted ? 'SYSTEM' : normalizeRole(role);
  const source = autoExtracted ? 'auto_extracted' : isAdminRole(normRole) ? 'admin' : 'user';

  let existing = memoryStore.words.get(cleanWord) || null;
  if (isMongoReady()) {
    const { DictionaryWord } = require('./models');
    existing = (await DictionaryWord.findOne({ word: cleanWord }).lean()) || existing;
  }

  const totalOcc = (existing?.occurrences || 0) + Math.max(1, Number(occurrences) || 1);
  const weight =
    source === 'admin'
      ? 1.0
      : computeApprovalWeight({
          source,
          occurrences: totalOcc,
          morphValid: phonotactics.valid,
        });

  let status = existing?.status === 'approved' ? 'approved' : 'pending';
  let reviewedBy = existing?.reviewedBy || null;
  let reviewedAt = existing?.reviewedAt || null;

  if (source === 'admin') {
    status = 'approved';
    reviewedBy = String(userId || 'admin');
    reviewedAt = new Date();
  } else if (status !== 'approved' && shouldAutoPromote({ source, approvalWeight: weight, occurrences: totalOcc, autoPromote })) {
    status = 'approved';
    reviewedBy = 'auto_weight_threshold';
    reviewedAt = new Date();
  }

  const doc = {
    word: cleanWord,
    isCustom: 1,
    status,
    source: existing?.status === 'approved' ? existing.source : source,
    approvalWeight: status === 'approved' && existing?.status === 'approved' ? existing.approvalWeight : weight,
    occurrences: totalOcc,
    submittedBy: String(userId || 'anonymous'),
    submittedByRole: normRole,
    reviewedBy,
    reviewedAt,
    morphologicalInfo: { phonotactics, morphology },
  };

  memoryStore.words.set(cleanWord, doc);

  if (isMongoReady()) {
    const { DictionaryWord } = require('./models');
    await DictionaryWord.findOneAndUpdate(
      { word: cleanWord },
      { $set: doc },
      { upsert: true, new: true }
    );
  }

  return doc;
}

/**
 * Submit a new or unseen grammar/contextual/spelling rule with approval & weight.
 */
async function submitGrammarRule({
  pattern,
  suggestion,
  category = 'grammar',
  contextWords = [],
  explanation = '',
  role = 'USER',
  userId = 'anonymous',
  autoExtracted = false,
  occurrences = 1,
  acceptedCount = 0,
  rejectedCount = 0,
  autoPromote = true,
} = {}) {
  const cleanPattern = String(pattern || '').normalize('NFC').trim();
  const cleanSuggestion = String(suggestion || '').normalize('NFC').trim();
  if (!cleanPattern || !cleanSuggestion || cleanPattern === cleanSuggestion) {
    throw new Error('Both "pattern" and "suggestion" are required and must differ.');
  }

  const key = `${cleanPattern}=>${cleanSuggestion}`;
  const normRole = autoExtracted ? 'SYSTEM' : normalizeRole(role);
  const source = autoExtracted ? 'auto_extracted' : isAdminRole(normRole) ? 'admin' : 'user';
  const morphValid = morph.validateTamilPhonotactics(cleanSuggestion).valid;
  const errorCode = morph.classifyTamilSpellErrorCode(cleanPattern, cleanSuggestion, category);

  let existing = memoryStore.grammarRules.get(key) || null;
  if (isMongoReady()) {
    const { LearnedGrammarRule } = require('./models');
    existing = (await LearnedGrammarRule.findOne({ pattern: cleanPattern, suggestion: cleanSuggestion }).lean()) || existing;
  }

  const totalOcc = (existing?.occurrences || 0) + Math.max(1, Number(occurrences) || 1);
  const totalAcc = (existing?.acceptedCount || 0) + Math.max(0, Number(acceptedCount) || 0);
  const totalRej = (existing?.rejectedCount || 0) + Math.max(0, Number(rejectedCount) || 0);
  const cleanCtx = Array.isArray(contextWords)
    ? [...new Set(contextWords.map((w) => String(w || '').normalize('NFC').trim()).filter(Boolean))]
    : [];

  const weight =
    source === 'admin'
      ? 1.0
      : computeApprovalWeight({
          source,
          occurrences: totalOcc,
          acceptedCount: totalAcc,
          rejectedCount: totalRej,
          morphValid,
          contextCount: cleanCtx.length,
        });

  let status = existing?.status === 'approved' ? 'approved' : 'pending';
  let reviewedBy = existing?.reviewedBy || null;
  let reviewedAt = existing?.reviewedAt || null;

  if (source === 'admin') {
    status = 'approved';
    reviewedBy = String(userId || 'admin');
    reviewedAt = new Date();
  } else if (status !== 'approved' && shouldAutoPromote({ source, approvalWeight: weight, occurrences: totalOcc, autoPromote })) {
    status = 'approved';
    reviewedBy = 'auto_weight_threshold';
    reviewedAt = new Date();
  }

  const doc = {
    id: existing?.id || `lgr-${crypto.randomUUID().slice(0, 10)}`,
    pattern: cleanPattern,
    suggestion: cleanSuggestion,
    category: String(category || 'grammar').trim(),
    errorCode,
    contextWords: cleanCtx.length > 0 ? cleanCtx : existing?.contextWords || [],
    explanation: String(explanation || existing?.explanation || '').trim(),
    status,
    source: existing?.status === 'approved' ? existing.source : source,
    approvalWeight: status === 'approved' && existing?.status === 'approved' ? existing.approvalWeight : weight,
    occurrences: totalOcc,
    acceptedCount: totalAcc,
    rejectedCount: totalRej,
    submittedBy: String(userId || 'anonymous'),
    submittedByRole: normRole,
    reviewedBy,
    reviewedAt,
  };

  memoryStore.grammarRules.set(key, doc);

  if (isMongoReady()) {
    const { LearnedGrammarRule } = require('./models');
    await LearnedGrammarRule.findOneAndUpdate(
      { pattern: cleanPattern, suggestion: cleanSuggestion },
      { $set: doc },
      { upsert: true, new: true }
    );
  }

  return doc;
}

/**
 * Submit a custom Sandhi rule with Admin/User approval & weight.
 */
async function submitSandhiRule({
  precedingWord,
  succeedingWord,
  behavior = 'no-double',
  reason = '',
  role = 'USER',
  userId = 'anonymous',
  autoExtracted = false,
  occurrences = 1,
  autoPromote = true,
} = {}) {
  const cleanP = String(precedingWord || '').normalize('NFC').trim();
  const cleanS = String(succeedingWord || '').normalize('NFC').trim();
  if (!cleanP || !cleanS) {
    throw new Error('Preceding and succeeding words are required.');
  }
  if (behavior !== 'double' && behavior !== 'no-double') {
    throw new Error('Behavior must be "double" or "no-double".');
  }

  const key = `${cleanP}=>${cleanS}`;
  const normRole = autoExtracted ? 'SYSTEM' : normalizeRole(role);
  const source = autoExtracted ? 'auto_extracted' : isAdminRole(normRole) ? 'admin' : 'user';

  let existing = memoryStore.sandhiRules.get(key) || null;
  if (isMongoReady()) {
    const { CustomSandhiRule } = require('./models');
    existing = (await CustomSandhiRule.findOne({ precedingWord: cleanP, succeedingWord: cleanS }).lean()) || existing;
  }

  const totalOcc = (existing?.occurrences || 0) + Math.max(1, Number(occurrences) || 1);
  const weight =
    source === 'admin'
      ? 1.0
      : computeApprovalWeight({ source, occurrences: totalOcc, morphValid: true });

  let status = existing?.status === 'approved' ? 'approved' : 'pending';
  let reviewedBy = existing?.reviewedBy || null;
  let reviewedAt = existing?.reviewedAt || null;

  if (source === 'admin') {
    status = 'approved';
    reviewedBy = String(userId || 'admin');
    reviewedAt = new Date();
  } else if (status !== 'approved' && shouldAutoPromote({ source, approvalWeight: weight, occurrences: totalOcc, autoPromote })) {
    status = 'approved';
    reviewedBy = 'auto_weight_threshold';
    reviewedAt = new Date();
  }

  const doc = {
    precedingWord: cleanP,
    succeedingWord: cleanS,
    behavior,
    reason: String(reason || existing?.reason || '').trim(),
    status,
    source: existing?.status === 'approved' ? existing.source : source,
    approvalWeight: status === 'approved' && existing?.status === 'approved' ? existing.approvalWeight : weight,
    occurrences: totalOcc,
    submittedBy: String(userId || 'anonymous'),
    submittedByRole: normRole,
    reviewedBy,
    reviewedAt,
  };

  memoryStore.sandhiRules.set(key, doc);

  if (isMongoReady()) {
    const { CustomSandhiRule } = require('./models');
    await CustomSandhiRule.findOneAndUpdate(
      { precedingWord: cleanP, succeedingWord: cleanS },
      { $set: doc },
      { upsert: true, new: true }
    );
  }

  return doc;
}

/**
 * Admin review (approve / reject / weight override) for pending words, grammar rules, or sandhi rules.
 */
async function reviewQueueItem({
  itemType,
  identifier,
  decision,
  reviewerId = 'admin',
  weightOverride = null,
  rejectionReason = '',
} = {}) {
  if (!['approve', 'reject'].includes(decision)) {
    throw new Error('Decision must be "approve" or "reject".');
  }
  const newStatus = decision === 'approve' ? 'approved' : 'rejected';
  const now = new Date();

  if (itemType === 'word') {
    const key = String(identifier || '').normalize('NFC').trim();
    const existing = memoryStore.words.get(key);
    const nextWeight = typeof weightOverride === 'number' ? weightOverride : newStatus === 'approved' ? 1.0 : 0.0;
    if (existing) {
      existing.status = newStatus;
      existing.approvalWeight = nextWeight;
      existing.reviewedBy = String(reviewerId);
      existing.reviewedAt = now;
      existing.rejectionReason = newStatus === 'rejected' ? String(rejectionReason || '') : '';
    }
    if (isMongoReady()) {
      const { DictionaryWord } = require('./models');
      const updated = await DictionaryWord.findOneAndUpdate(
        { word: key },
        {
          $set: {
            status: newStatus,
            approvalWeight: nextWeight,
            reviewedBy: String(reviewerId),
            reviewedAt: now,
            rejectionReason: newStatus === 'rejected' ? String(rejectionReason || '') : '',
          },
        },
        { new: true }
      ).lean();
      if (updated) memoryStore.words.set(key, updated);
      return updated || existing || null;
    }
    return existing || null;
  }

  if (itemType === 'grammar_rule') {
    const idOrKey = String(identifier || '').trim();
    let existing = memoryStore.grammarRules.get(idOrKey);
    if (!existing) {
      for (const val of memoryStore.grammarRules.values()) {
        if (val.id === idOrKey) {
          existing = val;
          break;
        }
      }
    }
    const nextWeight = typeof weightOverride === 'number' ? weightOverride : newStatus === 'approved' ? 1.0 : 0.0;
    if (existing) {
      existing.status = newStatus;
      existing.approvalWeight = nextWeight;
      existing.reviewedBy = String(reviewerId);
      existing.reviewedAt = now;
      existing.rejectionReason = newStatus === 'rejected' ? String(rejectionReason || '') : '';
    }
    if (isMongoReady()) {
      const { LearnedGrammarRule } = require('./models');
      const updated = await LearnedGrammarRule.findOneAndUpdate(
        { id: idOrKey },
        {
          $set: {
            status: newStatus,
            approvalWeight: nextWeight,
            reviewedBy: String(reviewerId),
            reviewedAt: now,
            rejectionReason: newStatus === 'rejected' ? String(rejectionReason || '') : '',
          },
        },
        { new: true }
      ).lean();
      if (updated) memoryStore.grammarRules.set(`${updated.pattern}=>${updated.suggestion}`, updated);
      return updated || existing || null;
    }
    return existing || null;
  }

  if (itemType === 'sandhi_rule') {
    const idOrKey = String(identifier || '').trim();
    const existing = memoryStore.sandhiRules.get(idOrKey);
    const nextWeight = typeof weightOverride === 'number' ? weightOverride : newStatus === 'approved' ? 1.0 : 0.0;
    if (existing) {
      existing.status = newStatus;
      existing.approvalWeight = nextWeight;
      existing.reviewedBy = String(reviewerId);
      existing.reviewedAt = now;
    }
    if (isMongoReady()) {
      const { CustomSandhiRule } = require('./models');
      const query = idOrKey.includes('=>')
        ? { precedingWord: idOrKey.split('=>')[0], succeedingWord: idOrKey.split('=>')[1] }
        : { _id: idOrKey };
      const updated = await CustomSandhiRule.findOneAndUpdate(
        query,
        {
          $set: {
            status: newStatus,
            approvalWeight: nextWeight,
            reviewedBy: String(reviewerId),
            reviewedAt: now,
          },
        },
        { new: true }
      ).lean();
      if (updated) memoryStore.sandhiRules.set(`${updated.precedingWord}=>${updated.succeedingWord}`, updated);
      return updated || existing || null;
    }
    return existing || null;
  }

  throw new Error('Unsupported itemType. Must be word, grammar_rule, or sandhi_rule.');
}

async function getLearningQueue({ status = 'pending', source = null, limit = 100 } = {}) {
  const cap = Math.min(500, Math.max(1, Number(limit) || 100));
  if (isMongoReady()) {
    const { DictionaryWord, LearnedGrammarRule, CustomSandhiRule } = require('./models');
    const filter = {};
    if (status) filter.status = status;
    if (source) filter.source = source;

    const [words, grammarRules, sandhiRules] = await Promise.all([
      DictionaryWord.find(filter).sort({ approvalWeight: -1, occurrences: -1 }).limit(cap).lean(),
      LearnedGrammarRule.find(filter).sort({ approvalWeight: -1, occurrences: -1 }).limit(cap).lean(),
      CustomSandhiRule.find(filter).sort({ approvalWeight: -1, occurrences: -1 }).limit(cap).lean(),
    ]);
    return { words, grammarRules, sandhiRules };
  }

  const filterArr = (arr) =>
    arr
      .filter((item) => (!status || item.status === status) && (!source || item.source === source))
      .sort((a, b) => (b.approvalWeight || 0) - (a.approvalWeight || 0) || (b.occurrences || 0) - (a.occurrences || 0))
      .slice(0, cap);

  return {
    words: filterArr(Array.from(memoryStore.words.values())),
    grammarRules: filterArr(Array.from(memoryStore.grammarRules.values())),
    sandhiRules: filterArr(Array.from(memoryStore.sandhiRules.values())),
  };
}

async function getApprovedLearnedRules() {
  if (isMongoReady()) {
    const { LearnedGrammarRule } = require('./models');
    return LearnedGrammarRule.find({ status: 'approved' }).sort({ approvalWeight: -1 }).lean();
  }
  return Array.from(memoryStore.grammarRules.values()).filter((r) => r.status === 'approved');
}

function getFeedbackWeightsMap() {
  return memoryStore.feedbackWeights;
}

/**
 * Self-Improvement Cycle: aggregates feedbackStore events, updates confidence deltas,
 * and auto-extracts repeated accepted corrections into LearnedGrammarRule (with approvalWeight).
 */
async function runSelfImprovementCycle({
  feedbackFilePath = feedbackStore.DEFAULT_FEEDBACK_FILE,
  autoPromote = true,
} = {}) {
  const events = feedbackStore.readFeedbackEvents({ filePath: feedbackFilePath });
  const stats = new Map();

  for (const ev of events) {
    const orig = String(ev.suggested_text || '').trim();
    const sel = String(ev.user_selected_text || '').trim();
    if (!orig || !sel) continue;
    const key = `${orig}=>${sel}`;
    if (!stats.has(key)) {
      stats.set(key, {
        original: orig,
        suggestion: sel,
        category: ev.error_category || 'grammar',
        accepted: 0,
        rejected: 0,
      });
    }
    const row = stats.get(key);
    if (ev.action === 'accepted') row.accepted += 1;
    else row.rejected += 1;
  }

  let extractedRules = 0;
  let promotedRules = 0;

  for (const [key, row] of stats.entries()) {
    const total = row.accepted + row.rejected;
    if (total === 0) continue;
    const ratio = (row.accepted - row.rejected) / total;
    // Update live feedback delta (-0.25 to +0.15)
    const delta = Number(Math.max(-0.25, Math.min(0.15, ratio * 0.15)).toFixed(3));
    memoryStore.feedbackWeights.set(key, delta);

    // If users accepted a correction at least twice with positive consensus, ingest as candidate rule
    if (row.accepted >= 2 && row.accepted > row.rejected && row.original !== row.suggestion) {
      const rule = await submitGrammarRule({
        pattern: row.original,
        suggestion: row.suggestion,
        category: row.category,
        explanation: `பயனர் பின்னூட்டத்திலிருந்து தானாகக் கற்ற விதி (ஏற்பு: ${row.accepted}, நிராகரிப்பு: ${row.rejected})`,
        autoExtracted: true,
        occurrences: total,
        acceptedCount: row.accepted,
        rejectedCount: row.rejected,
        autoPromote,
      });
      extractedRules += 1;
      if (rule.status === 'approved') promotedRules += 1;
    }
  }

  return {
    eventsProcessed: events.length,
    uniquePatterns: stats.size,
    extractedRules,
    promotedRules,
    feedbackWeightEntries: memoryStore.feedbackWeights.size,
  };
}

function _resetMemoryStoreForTests() {
  memoryStore.words.clear();
  memoryStore.grammarRules.clear();
  memoryStore.sandhiRules.clear();
  memoryStore.feedbackWeights.clear();
}

module.exports = {
  AUTO_PROMOTE_WEIGHT_THRESHOLD,
  AUTO_PROMOTE_MIN_OCCURRENCES,
  computeApprovalWeight,
  shouldAutoPromote,
  submitWord,
  submitGrammarRule,
  submitSandhiRule,
  reviewQueueItem,
  getLearningQueue,
  getApprovedLearnedRules,
  getFeedbackWeightsMap,
  runSelfImprovementCycle,
  _resetMemoryStoreForTests,
};
