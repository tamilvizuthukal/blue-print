# Model & Engine Comparison Report (Phase 13)

**Generated:** 2026-12-20  
**Sources:** [reports/rule-metrics.json](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/reports/rule-metrics.json), [nlp/evaluation/baseline_results.json](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/nlp/evaluation/baseline_results.json), [reports/hybrid-evaluation.md](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/reports/hybrid-evaluation.md)  
**Benchmark Dataset:** `tests/linguistic/linguistic-cases.jsonl` (77 curated cases: 40 positive, 37 negative/No-Op)

## 1. Overall Comparison

| Model / Engine | Status | Total | Precision | Recall | F1 | FPR | No-Op Acc | Overall Acc | Latency (p50 / p95) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| JS Rule Engine (`utils/tamilChecker.ts`) | measured | 77 | 100.00% | 100.00% | 100.00% | 0.00% | 100.00% | 100.00% | 0.06 ms / 0.28 ms |
| Rust/WASM Engine (`server/wasmBridge.js`) | measured | 77 | 100.00% | 97.50% | 98.73% | 0.00% | 100.00% | 98.70% | 0.16 ms / 0.39 ms |
| Hybrid Engine (`server/hybridProofreader.js`, AI off) | measured | 77 | 100.00% | 97.50% | 98.73% | 0.00% | 100.00% | 98.70% | < 1 ms |
| AI Baseline (`manavdhamecha77/GEC-mT5-Small-Tamil`, zero-shot) | measured | 77 | 51.32% | 97.50% | 67.24% | 100.00% | 0.00% | 50.65% | 373.72 ms / 534.41 ms |

## 2. AI Baseline Execution & Resource Usage

- **Environment:** Python 3.14.7, `transformers 5.27.1`, `sentencepiece 0.2.3`, `torch 2.14.0` (CPU wheel; `torch.cuda.is_available() == False` on 20 CPU cores; hardware GPU present: NVIDIA GeForce RTX 4060 Laptop GPU 8GB).
- **FastAPI Service (`nlp/api/main.py`):** Verified via `TestClient` (`/health` -> `status: ok`, `/model-info` -> `missing_dependencies: []`).
- **Over-Correction & Script Drift:** Zero-shot `manavdhamecha77/GEC-mT5-Small-Tamil` achieved **0.00% Exact Match**, **0.00% No-Op Accuracy**, **98.70% Over-Correction Rate**, and **87.50% Meaning Preserved** on semantic cases, emitting Devanagari/Hindi tokens mixed with Tamil (e.g., `அந்த பையன் பள்ளிக்குச் சென்றான்.` -> `उस बையன் स्कிச்சென்று गयी।`).

## 3. LoRA Fine-Tuning Decision

- **Decision:** **DO NOT FINE-TUNE (SKIPPED)** per Phase 13 gating rule (*"முடிவுகள் நன்றாக இருந்தால் மட்டுமே LoRA Fine-tuning செய்யவும்"*).
- **Rationale:** Zero-shot checkpoint exhibits severe cross-script corruption and 100% false positive rate on valid Tamil sentences, and the human-verified training split currently has 81 records (target: 30,000). Deterministic JS/Rust/Hybrid engines already achieve 98.70%–100.00% accuracy at < 1 ms latency without risk of script hallucination.
