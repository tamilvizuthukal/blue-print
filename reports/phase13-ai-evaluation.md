# Phase 13 – AI Model Evaluation Report

**Branch:** `phase-13-ai-evaluation`  
**Generated:** 2026-12-20  
**Companion Report:** [reports/model-comparison.md](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/reports/model-comparison.md)

---

## 1. Files Modified / Added

- [nlp/inference/gec_baseline.py](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/nlp/inference/gec_baseline.py) (added `use_fast=False` / `T5Tokenizer` fallback for `transformers 5.x` SentencePiece compatibility)
- [nlp/evaluation/baseline_results.json](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/nlp/evaluation/baseline_results.json) (full 77-case evaluation output)
- [reports/model-comparison.md](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/reports/model-comparison.md)
- [reports/hybrid-evaluation.md](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/reports/hybrid-evaluation.md)

---

## 2. Measured Results Summary (`linguistic-cases.jsonl`, 77 cases)

- **AI Baseline (`manavdhamecha77/GEC-mT5-Small-Tamil`, zero-shot, CPU):**
  - Precision: **51.32%**, Recall: **97.50%**, F1: **67.24%**, Accuracy: **50.65%**
  - No-Op Accuracy: **0.00%** (FPR: **100.00%**), Exact Match: **0.00%**, Over-Correction Rate: **98.70%**
  - Meaning Preserved (heuristic): **97.40%** overall (**87.50%** on semantic suite)
  - Latency: mean **383.00 ms**, p50 **373.72 ms**, p95 **534.41 ms**
- **Comparison vs. JS / Rust / Hybrid:**
  - JS Rule Engine: **100.00% Acc**, **100.00% No-Op**, **0.06 ms p50**
  - Rust/WASM Engine: **98.70% Acc**, **100.00% No-Op**, **0.16 ms p50**
  - Hybrid Engine (WASM + Guard): **98.70% Acc**, **100.00% No-Op**, **< 1 ms**

---

## 3. LoRA Fine-Tuning Gate & Next Steps

- **LoRA Fine-Tuning:** **Skipped** because baseline mT5 model failed quality gate (0% No-Op, 0% Exact Match, Devanagari/Hindi script leakage) and training corpus is 81 records vs. 30,000 target.
- **Production Recommendation:** Keep `enableAi: false` (or strictly behind Semantic Guard + script-purity check) until a clean Tamil-only GEC model is trained on 30,000+ human-verified records.
