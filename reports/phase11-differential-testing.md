# Phase 11 – JS and Rust/WASM Differential Testing Report

**Branch:** `phase-11-differential-testing`  
**Generated:** 2026-12-20  
**Reference Engine Selected:** JS Rule Engine (`utils/tamilChecker.ts`)  
**Companion Report:** [reports/differential-test-report.md](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/reports/differential-test-report.md)

---

## 1. Files Modified / Added

- [utils/tamilChecker.ts](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/utils/tamilChecker.ts) (added NFC normalization at entry of `runTamilGrammarCheck`)
- [rust-tamil-engine/src/lib.rs](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/rust-tamil-engine/src/lib.rs) (synced punctuation boundary skip, `uyir_sandhi`, `marabu_vazhuu`, `next_idaichol_migaathu`, `peyarecham_migaathu` `-ஆத`, base `-ஐ` / time-adverb exceptions, `sandhi_c` double-pulli bug fix, pro-drop & honorific `ezhuvai_payanilai_agreement` guards)
- `server/wasm-tamil/*` and `src/wasm-tamil/*` (rebuilt via `wasm-pack build`)
- [scripts/differential-test.mjs](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/scripts/differential-test.mjs)
- [reports/differential-test-report.md](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/reports/differential-test-report.md)

---

## 2. Before / After Differential Metrics

| Metric | Before Sync (Baseline) | After Sync (Phase 11) |
| :--- | ---: | ---: |
| **Unicode NFC vs NFD Mismatches (JS)** | 5 / 107 | **0 / 107** |
| **Unicode NFC vs NFD Mismatches (Rust/WASM)** | 0 / 107 | **0 / 107** |
| **Rust/WASM Accuracy (`linguistic-cases`)** | 83.12% | **98.70%** |
| **Rust/WASM Precision (`linguistic-cases`)** | 82.93% | **100.00%** |
| **Rust/WASM Recall (`linguistic-cases`)** | 85.00% | **97.50%** |
| **Rust/WASM No-Op Accuracy (`linguistic-cases`)** | 81.08% | **100.00%** |
| **JS Accuracy (`linguistic-cases`)** | 100.00% | **100.00%** |
| **Flagging Decision Agreement (107 cases)** | - | **104 / 107 (97.20%)** |
| **Suggestion Agreement (107 cases)** | - | **97 / 107 (90.65%)** |
| **Total Divergences (107 cases)** | 59 (63 pre-sandhi_c fix) | **19** |

---

## 3. Rust/WASM Performance & Accuracy (Measured Separately)

- **`linguistic-cases.jsonl` (77 cases):** Acc=98.70%, P=100.00%, R=97.50%, F1=98.73%, No-Op=100.00% | Latency: **p50=0.163ms, p95=0.387ms, p99=3.896ms**
- **`tamil-smoke.jsonl` (30 cases):** Acc=50.00%, P=100.00%, R=34.78%, F1=51.61%, No-Op=100.00% | Latency: **p50=0.179ms, p95=0.264ms, p99=0.371ms**

---

## 4. Remaining Issues & Next Steps

1. **`TA-TEST-025` (`"அந்தக் பையன் வந்தான்."`) in Rust:** `SUTTU_VINA_MIGUM` strips `க்` and `has_attached` is `true`, but `sandhi_c` check needs `has_attached` detection when `prev` already ends in a mismatched sandhi consonant (`க்` vs `ப்`).
2. **Rule ID Naming Normalization:** Rust uses `vetrumai_2_migum`/`vetrumai_4_migum`/`ezhuvai_payanilai_agreement` while JS uses `case_2_migum`/`case_4_migum`/`verb_agreement` (handled via canonical mapping in `differential-test.mjs`).
3. **Contextual `verb_agreement` edge cases:** `TA-TEST-006` (`கிழக்கு பக்கம் சூரியன் உதித்தது` -> `சூரியன்` matched as `male` instead of `neuter_sg`) and `TA-TEST-015` (`நீ கடைக்கு போய் பார்` -> imperative `பார்`) will be addressed in Phase 14 (Contextual Tamil Grammar Engine).
