# Hybrid Proofreader Evaluation Report (Phase 7)

**Generated:** 2026-12-20T17:57:40.649Z  
**Engine:** `server/hybridProofreader.js` (WASM + Dictionary + Semantic Guard; AI service offline/disabled)

| Dataset | Total | TP | FP | FN | TN | Precision | Recall | F1 | FPR | No-Op Acc | Overall Acc | Semantic Risks Flagged |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `tests/linguistic/linguistic-cases.jsonl` | 77 | 39 | 0 | 1 | 37 | 100.00% | 97.50% | 98.73% | 0.00% | 100.00% | 98.70% | 0 |
| `tests/fixtures/tamil-smoke.jsonl` | 30 | 8 | 0 | 15 | 7 | 100.00% | 34.78% | 51.61% | 0.00% | 100.00% | 50.00% | 0 |
