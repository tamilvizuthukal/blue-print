# Final Accuracy Comparison Report (Phases 0–16)

**Generated:** 2026-12-20  
**Dataset:** `tests/linguistic/linguistic-cases.jsonl` (77 curated cases: 40 positive, 37 negative/No-Op)  
**Runner:** [qa-agent/run_qa_audit.mjs](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/qa-agent/run_qa_audit.mjs)

---

## 1. Unified 13-Metric Benchmark Comparison

| Engine | Precision | Recall | F1 | Acc | FPR | FNR | No-Op Acc | Exact Match | CER | WER | GLEU | Semantic Pres | p50 (ms) | p95 (ms) | p99 (ms) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| JS Rule Engine (`tamilChecker.ts`) | 100.00% | 100.00% | 100.00% | 100.00% | 0.00% | 0.00% | 100.00% | 89.61% | 0.0085 | 0.0372 | 0.9369 | 98.70% | 0.062 | 0.308 | 2.984 |
| Rust/WASM Engine (`wasmBridge.js`) | 100.00% | 97.50% | 98.73% | 98.70% | 0.00% | 2.50% | 100.00% | 48.05% | 0.0444 | 0.1734 | 0.6635 | 100.00% | 0.176 | 0.446 | 3.972 |
| Hybrid 10-Layer (`hybridProofreader.js`, AI off) | 100.00% | 97.50% | 98.73% | 98.70% | 0.00% | 2.50% | 100.00% | 94.81% | 0.0018 | 0.0188 | 0.9709 | 100.00% | 0.187 | 0.536 | 2.280 |
| AI Baseline (`GEC-mT5-Small-Tamil`, zero-shot) | 51.32% | 97.50% | 67.24% | 50.65% | 100.00% | 2.50% | 0.00% | 0.00% | 0.7231 | 1.1452 | 0.0371 | 90.91% | 373.720 | 553.780 | 797.890 |

---

## 2. Before (Phase 3–7 Baseline) vs. After (Phase 10–16)

| Engine | Metric | Before | After | Delta |
| :--- | :--- | ---: | ---: | ---: |
| **JS Rule Engine** | Overall Accuracy | 85.71% | **100.00%** | +14.29% |
| **JS Rule Engine** | No-Op Accuracy | 78.38% | **100.00%** | +21.62% |
| **JS Rule Engine** | Precision | 82.22% | **100.00%** | +17.78% |
| **Rust/WASM Engine** | Overall Accuracy | 83.12% | **98.70%** | +15.58% |
| **Rust/WASM Engine** | No-Op Accuracy | 81.08% | **100.00%** | +18.92% |
| **Hybrid Engine** | Overall Accuracy (`linguistic`) | 83.12% | **98.70%** | +15.58% |
| **Hybrid Engine** | No-Op Accuracy (`linguistic`) | 81.08% | **100.00%** | +18.92% |
| **Hybrid Engine** | Accuracy (`tamil-smoke`) | 50.00% | **53.33%** | +3.33% |
| **`tamilGrammar.test.ts`** | Pass Rate | 12/19 (63.16%) | **19/19 (100%)** | +7 tests |
