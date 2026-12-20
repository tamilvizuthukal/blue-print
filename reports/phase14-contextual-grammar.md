# Phase 14 – Contextual Tamil Grammar Engine Report

**Branch:** `phase-14-contextual-grammar`  
**Generated:** 2026-12-20

---

## 1. Files Modified / Added

- [server/contextualGrammarEngine.js](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/server/contextualGrammarEngine.js)
- [utils/tamilChecker.ts](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/utils/tamilChecker.ts) (fixed `INANIMATE_N_ENDINGS` for `சூரியன்` and imperative `பார்` length guard)
- [tests/unit/contextualGrammar.test.ts](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/tests/unit/contextualGrammar.test.ts)
- [scripts/run-all-tests.mjs](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/scripts/run-all-tests.mjs)

---

## 2. 20 Linguistic Phenomena & Discourse Context Architecture

`server/contextualGrammarEngine.js` analyzes full sentence structure and multi-sentence paragraph context across all 20 required phenomena:
1. Subject–Verb Agreement, Singular–Plural, Gender, Person (`subjectVerbChecker.js` + `semanticGuard.js`)
2. Tense Agreement (past/future time-cue vs. finite verb tense mismatch)
3. Case Markers & Postpositions (`இருந்து`, `பற்றி` case compatibility)
4. Sandhi, Morphological Agreement, Word Order, Negation, Conditional, Complex, Compound, Relative Clauses
5. Question Formation (interrogative cues ending in `.` -> `?`)
6. Multi-Sentence Pronoun Reference (tracks previous sentence subject gender across pro-drop follow-up sentences)
7. Real-Word Contextual Errors (`வலி` vs `வழி`, `பனி` vs `பணி`, `மலை` vs `மழை`, `கரை` vs `கறை`)
8. Formal / Colloquial Style advisory (`-இச்சு`, `போச்சு`, `வந்துச்சு`, `-இட்டான்/-இட்டாள்`)

Every candidate edit passes through `validateCandidateEdit` (`server/semanticGuard.js`) to guarantee zero unintended changes to meaning, negation, tense intent, numbers, or named entities.

---

## 3. Test Results & Next Steps

- **Phase 14 Contextual Grammar Suite (`tests/unit/contextualGrammar.test.ts`):** 4/4 tests passing.
- **Next Step:** Phase 15 will integrate this contextual engine as Layer 5/6 inside the 10-layer Advanced Hybrid Engine (`server/hybridProofreader.js`) with candidate ranking, confidence calibration, and human-review decisioning.
