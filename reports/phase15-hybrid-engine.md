# Phase 15 – Advanced 10-Layer Hybrid Engine Report

**Branch:** `phase-15-hybrid-engine`  
**Generated:** 2026-12-20  
**Companion Report:** [reports/hybrid-evaluation.md](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/reports/hybrid-evaluation.md)

---

## 1. Files Modified / Added

- [server/hybridProofreader.js](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/server/hybridProofreader.js)
- [tests/unit/phase15Hybrid.test.ts](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/tests/unit/phase15Hybrid.test.ts)
- [scripts/run-all-tests.mjs](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/scripts/run-all-tests.mjs)
- [reports/hybrid-evaluation.md](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/reports/hybrid-evaluation.md)

---

## 2. 10-Layer Architecture Implemented (`server/hybridProofreader.js`)

1. **Unicode Engine:** NFC canonicalization at entry.
2. **Dictionary Engine:** Optional dictionary lookup gated by `oovProtection.js` (proper nouns, places, schools, technical terms protected).
3. **Morphological Analyzer & 4. Rule Engine:** Rust/WASM FST + deterministic sandhi/marabu + `subjectVerbChecker`.
4. **Contextual Spell Checker:** `contextualGrammarEngine.js` (real-word errors, tense/postposition/question/paragraph context).
5. **Grammar Correction Model:** Optional `nlpBridge.js` with **Tamil script-purity guard** rejecting Devanagari/non-Tamil Indic hallucinations.
6. **Semantic Preservation Guard:** `semanticGuard.js` (`guardChange` + `checkSemanticPreservation`).
7. **Candidate Ranking & 9. Confidence Calibration:** `rankAndCalibrateCandidates()` scores multi-layer corroboration and assigns `confidence_tier` (`high >= 0.85`, `medium >= 0.65`, `low < 0.65`).
8. **Human Review Decision:** Low-confidence / advisory edits (`confidence < 0.85` or `needs_human_review: true`) are surfaced as suggestions with `auto_apply: false` and never forced into `corrected_text`.

---

## 3. Before / After Hybrid Metrics

| Dataset | Before (Phase 7) | After (Phase 15) |
| :--- | :---: | :---: |
| `tests/linguistic/linguistic-cases.jsonl` (77) | Acc=83.12%, No-Op=81.08%, F1=83.95% | **Acc=98.70%, No-Op=100.00%, F1=98.73%** |
| `tests/fixtures/tamil-smoke.jsonl` (30) | Acc=50.00%, No-Op=85.71%, F1=54.55% | **Acc=53.33%, No-Op=100.00%, F1=56.25%** |
