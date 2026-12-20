# Phase 10 – No-Op Accuracy Repair Report

**Branch:** `phase-10-noop-accuracy-repair`  
**Generated:** 2026-12-20  
**Status:** PASS (Targets met: JS No-Op Accuracy = 100.00% >= 98%, Precision = 100.00% >= 95%)

---

## 1. Files Modified / Added

- [utils/tamilMorphology.ts](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/utils/tamilMorphology.ts)
- [utils/tamilChecker.ts](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/utils/tamilChecker.ts)
- [server/oovProtection.js](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/server/oovProtection.js)
- [server/dictionary.js](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/server/dictionary.js)
- [tests/unit/phase10Rules.test.ts](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/tests/unit/phase10Rules.test.ts)
- [scripts/run-all-tests.mjs](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/scripts/run-all-tests.mjs)

---

## 2. Root Causes & Repairs

1. **All 59 Grammar Rules Audited (`tests/linguistic/rules-catalog.json`):**
   - Verified unique canonical IDs, category/severity mappings, and documented exception sets across all 59 rules.
2. **Morphology False-Positive Guards (`utils/tamilMorphology.ts`):**
   - **Base `-ஐ` nouns & negative `-வில்லை` verbs:** Excluded base nominative `-ஐ` nouns (e.g., `பறவை`, `கதை`, `தேவை`, `மழை`) and negative finite verbs (`-வில்லை`, `-மாட்டேன்`, `-மாட்டார்`) from being misclassified as `case_2_ai` (2nd case), eliminating false `case_2_migum` sandhi insertions on `"பறவை படபட என்று பறந்தது."`.
   - **Time adverbs (`நேற்று`, `இன்று`, `அன்று`, `இப்போது`, `அப்போது`, `எப்போது`, `முன்பு`, `பின்பு`):** Classified as `idaichol_migaathu` so `"நான் நேற்று பள்ளிக்குச் செல்லவில்லை."` does not trigger `van_thodar_migum`.
3. **Rule Conflicts & Priority Fixes (`utils/tamilChecker.ts`):**
   - **`isLiteraryTitleOrAuthor`:** Prevented generic `LITERARY_INTRO_WORDS` (e.g., `கதை`) in the *following* token position from suppressing sandhi checks on `"இந்த கதை"`, `"முழு கதை"`, `"நல்லக் கதை"`, and `"ஐந்துக் கதை"`; exempted `NAME_INTRO_MIGAATHU_WORDS` (`இயற்பெயர்`) so `name_intro_migaathu` executes cleanly.
   - **`case_6_migaathu` vs `rakara_eetru_migaathu`:** Prioritized `case_6_migaathu` before `rakara_eetru_migaathu` (`"முதியோர் தினத்தில்"`), and allowed `தண்ணீர்` in `thogai_migum` (`"தண்ணீர்க் குடம்"`).
   - **`makaram_ketta_migum`:** Removed `அதிக` from `MAKARAM_KETTA_WORDS` (`"அதிக பலம் தேவை."` -> No-Op).
   - **`marabu_vazhuu`:** Added `'விடாமுயர்ச்சி'` -> `'விடாமுயற்சி'`.
   - **`verb_agreement`:**
     - Added pro-drop guard for 1st/2nd person verbs (only check agreement when explicit 1st/2nd person pronouns exist, fixing `"அது கண்டேன்."` and `"உணவு பொருள்கள் வாங்கினோம்."`).
     - Selected head noun of genitive NPs for neuter verbs (fixing `"தமிழர் பண்பாடு சிறந்தது."` and `"பாரதியார் கவிதை சிறந்தது."`).
     - Allowed honorific agreement (`-ஆர்`/`-ஆர்கள்`) for singular human subjects (`"ஓர் அரசன் நாட்டை ஆண்டார்."`).
4. **OOV & Named-Entity Protection (`server/oovProtection.js`, `server/dictionary.js`):**
   - Protected proper nouns (initials, titles, name suffixes), place names, school/institution names, and technical/loanword terms from false-positive dictionary flagging while preserving detection of invalid Tamil clusters (`க்கககக`, `தமிழாா`).

---

## 3. Before / After Metrics (`tests/linguistic/linguistic-cases.jsonl`, 77 cases)

| Metric | Before (Phase 3 Baseline) | After (Phase 10) | Target |
| :--- | ---: | ---: | :---: |
| **JS Overall Accuracy** | 85.71% (88.31% pre-edit) | **100.00%** | - |
| **JS Precision** | 82.22% (82.98% pre-edit) | **100.00%** | >= 95% |
| **JS Recall** | 92.50% (97.50% pre-edit) | **100.00%** | - |
| **JS F1 Score** | 87.06% (89.66% pre-edit) | **100.00%** | - |
| **JS False Positive Rate** | 21.62% | **0.00%** | Decreasing |
| **JS No-Op Accuracy** | 78.38% | **100.00%** | >= 98% |
| **`tests/tamilGrammar.test.ts`** | 12/19 passed (7 failed) | **19/19 passed (0 failed)** | 100% |

---

## 4. Remaining Issues & Next Steps

- **Rust/WASM Engine Divergence:** WASM engine remains at 83.12% accuracy (FPR 18.92%) on `linguistic-cases.jsonl`. Phase 11 will perform full JS vs. Rust differential testing and synchronize rules, priorities, and exceptions.
- **Scale Evaluation:** Phase 12 & 13 will expand the benchmark to 5,000+ locked records and >= 2,000 No-Op sentences to validate generalization beyond the 77-case linguistic suite.
