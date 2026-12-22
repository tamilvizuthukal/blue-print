'use strict';

const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const hybridProofreader = require('./hybridProofreader');
const monitoring = require('./monitoring');
const feedbackStore = require('./feedbackStore');
const selfLearningEngine = require('./selfLearningEngine');
const dictionary = require('./dictionary');

const MAX_TEXT_LENGTH = 50000;

function validateTextPayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, status: 400, error: 'Request body must be a JSON object.' };
  }
  if (typeof body.text !== 'string') {
    return { ok: false, status: 400, error: 'Field "text" must be a string.' };
  }
  if (body.text.length > MAX_TEXT_LENGTH) {
    return {
      ok: false,
      status: 413,
      error: `Field "text" exceeds maximum allowed length of ${MAX_TEXT_LENGTH} characters.`,
    };
  }
  return { ok: true };
}

function createProofreadRouter(routerOptions = {}) {
  const router = express.Router();

  async function handleProofread(req, res, next, defaultMode) {
    const startMs = Date.now();
    const check = validateTextPayload(req.body);
    if (!check.ok) {
      monitoring.recordRequest({ latencyMs: Date.now() - startMs, error: true });
      return res.status(check.status).json({ error: check.error });
    }

    try {
      const rollback = monitoring.getRollbackFlags();
      const useAi = rollback.enableAi && req.body.use_ai !== false;
      const learnedRules = await selfLearningEngine.getApprovedLearnedRules().catch(() => []);
      const feedbackWeights = selfLearningEngine.getFeedbackWeightsMap();
      const result = await hybridProofreader.proofreadText(req.body.text, {
        requestId: req.body.request_id || req.header('x-request-id'),
        mode: req.body.mode || defaultMode,
        useAi,
        learnedRules,
        feedbackWeights,
        checkStyle: req.body.check_style === true,
      });

      if (rollback.disabledRuleIds.length > 0 && Array.isArray(result.changes)) {
        const disabled = new Set(rollback.disabledRuleIds);
        result.changes = result.changes.filter((c) => !c.rule_id || !disabled.has(c.rule_id));
      }

      const aiFallback = Boolean(result.ai_fallback || result.engines_used?.ai_offline);
      monitoring.recordRequest({
        latencyMs: Date.now() - startMs,
        error: false,
        aiFallback,
        ruleVersion: result.rule_version,
        modelVersion: result.model_version,
      });
      res.json(result);
    } catch (err) {
      monitoring.recordRequest({ latencyMs: Date.now() - startMs, error: true });
      next(err);
    }
  }

  router.post('/check', (req, res, next) => handleProofread(req, res, next, 'document'));
  router.post('/sentence', (req, res, next) => handleProofread(req, res, next, 'sentence'));

  router.post('/feedback', (req, res) => {
    try {
      const persist =
        req.body && req.body.persist === false
          ? false
          : routerOptions.persistFeedback !== false;
      const event = feedbackStore.recordFeedback(req.body, {
        filePath: routerOptions.feedbackFilePath,
        persist,
      });
      monitoring.recordFeedback(event.action);
      res.json({ ok: true, privacy_safe: true, ...event });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/metrics', (req, res) => {
    res.json(monitoring.getMetrics());
  });

  router.get('/health', async (req, res, next) => {
    try {
      const health = await hybridProofreader.getProofreadHealth();
      res.json(health);
    } catch (err) {
      next(err);
    }
  });

  router.get('/model-info', async (req, res, next) => {
    try {
      const info = await hybridProofreader.getModelInfo();
      res.json(info);
    } catch (err) {
      next(err);
    }
  });

  router.get('/rules', (req, res) => {
    const catalogPath = path.join(__dirname, '../tests/linguistic/rules-catalog.json');
    if (fs.existsSync(catalogPath)) {
      try {
        const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
        return res.json({
          source: 'tests/linguistic/rules-catalog.json',
          total_rules: Array.isArray(catalog.rules) ? catalog.rules.length : 0,
          rules: catalog.rules || [],
        });
      } catch {
        // Fallback below
      }
    }
    res.json({ source: 'builtin', total_rules: 0, rules: [] });
  });

  // --- Self-Learning, OOV Ingestion & Weighted Approval Routes ---
  router.post('/submit-word', async (req, res) => {
    try {
      const body = req.body || {};
      const role = req.user?.role || body.role || 'USER';
      const userId = req.user?.id || req.user?.username || body.userId || 'anonymous';
      const doc = await selfLearningEngine.submitWord({
        word: body.word,
        role,
        userId,
        autoExtracted: Boolean(body.autoExtracted),
        occurrences: body.occurrences || 1,
        autoPromote: body.autoPromote !== false,
      });
      if (doc.status === 'approved' && typeof dictionary.addWordToDictionary === 'function') {
        dictionary.addWordToDictionary(doc.word, 1, { status: 'approved', source: doc.source, approvalWeight: doc.approvalWeight }).catch(() => {});
      }
      res.json({ ok: true, item: doc });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/submit-rule', async (req, res) => {
    try {
      const body = req.body || {};
      const role = req.user?.role || body.role || 'USER';
      const userId = req.user?.id || req.user?.username || body.userId || 'anonymous';
      const ruleType = String(body.type || 'grammar').toLowerCase();

      if (ruleType === 'sandhi') {
        const doc = await selfLearningEngine.submitSandhiRule({
          precedingWord: body.precedingWord,
          succeedingWord: body.succeedingWord,
          behavior: body.behavior || 'no-double',
          reason: body.reason || '',
          role,
          userId,
          autoExtracted: Boolean(body.autoExtracted),
          occurrences: body.occurrences || 1,
          autoPromote: body.autoPromote !== false,
        });
        return res.json({ ok: true, type: 'sandhi', item: doc });
      }

      const doc = await selfLearningEngine.submitGrammarRule({
        pattern: body.pattern,
        suggestion: body.suggestion,
        category: body.category || 'grammar',
        contextWords: body.contextWords || [],
        explanation: body.explanation || '',
        role,
        userId,
        autoExtracted: Boolean(body.autoExtracted),
        occurrences: body.occurrences || 1,
        autoPromote: body.autoPromote !== false,
      });
      res.json({ ok: true, type: 'grammar', item: doc });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/learning-queue', async (req, res, next) => {
    try {
      const status = req.query.status !== undefined ? String(req.query.status) : 'pending';
      const source = req.query.source ? String(req.query.source) : null;
      const limit = req.query.limit ? Number(req.query.limit) : 100;
      const queue = await selfLearningEngine.getLearningQueue({ status, source, limit });
      res.json({ ok: true, ...queue });
    } catch (err) {
      next(err);
    }
  });

  router.post('/learning-queue/review', async (req, res) => {
    try {
      const body = req.body || {};
      const reviewerId = req.user?.id || req.user?.username || body.reviewerId || 'admin';
      const updated = await selfLearningEngine.reviewQueueItem({
        itemType: body.itemType,
        identifier: body.identifier,
        decision: body.decision,
        reviewerId,
        weightOverride: typeof body.weightOverride === 'number' ? body.weightOverride : null,
        rejectionReason: body.rejectionReason || '',
      });
      if (!updated) {
        return res.status(404).json({ ok: false, error: 'Queue item not found.' });
      }
      if (body.itemType === 'word' && updated.status === 'approved' && typeof dictionary.addWordToDictionary === 'function') {
        dictionary.addWordToDictionary(updated.word, 1, { status: 'approved', source: updated.source, approvalWeight: updated.approvalWeight }).catch(() => {});
      }
      res.json({ ok: true, item: updated });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/self-improve', async (req, res, next) => {
    try {
      const report = await selfLearningEngine.runSelfImprovementCycle({
        feedbackFilePath: routerOptions.feedbackFilePath,
        autoPromote: req.body?.autoPromote !== false,
      });
      res.json({ ok: true, report });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = {
  createProofreadRouter,
  MAX_TEXT_LENGTH,
};
