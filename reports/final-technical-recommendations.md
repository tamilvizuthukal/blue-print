# Final Technical Recommendations (Post-Phase 16)

**Generated:** 2026-12-20

---

## 1. Immediate Production Posture

1. **Keep `enableAi: false` by default** in `server/monitoring.js` / `server/hybridProofreader.js`. Zero-shot `manavdhamecha77/GEC-mT5-Small-Tamil` showed 0.00% No-Op accuracy and Devanagari script leakage; the 10-layer deterministic Hybrid Engine (`hybrid-10layer-v2+mt5-optional`) achieves **100.00% Precision**, **100.00% No-Op Accuracy**, **94.81% Exact Match**, and **100.00% Semantic Preservation** at **0.187 ms p50 latency**.
2. **Keep `auto_apply: false`** across all proofread endpoints (`POST /api/proofread/check`, `POST /api/proofread/sentence`), surfacing `confidence_tier` (`high`/`medium`/`low`) and `needs_human_review` in the UI.

## 2. Prioritized Engineering Roadmap

1. **Human-Verified Dataset Expansion (Phase 12 Gap):**
   - Run an educator/linguist annotation workflow on `data/annotations/feedback_events.jsonl` and licensed Tamil educational texts to reach the **30,000 train / 5,000 locked benchmark / 2,000 No-Op** targets.
2. **Tamil-Only Neural GEC Model (Phase 13 Follow-Up):**
   - Once >= 30,000 human-verified records are available, fine-tune a Tamil-clean seq2seq model (e.g., `google/mt5-small` or `ai4bharat/IndicBART` with CUDA PyTorch) and enforce the script-purity + Semantic Guard before enabling AI suggestions.
3. **Close Remaining `tamil-smoke.jsonl` Recall Gap (53.33% -> 90%+):**
   - Expand `contextualGrammarEngine.js` real-word mayangoli confusion pairs (e.g., `பரந்தன` -> `பறந்தன`, `வலி` -> `வழி`) and `thogai_migum` / `case_2_migum` coverage in Rust/WASM (`TA-TEST-025` mismatched sandhi consonant).
4. **GitHub Remote Push & PR Creation:**
   - Update the local GitHub PAT with `repo` write scope and push branches `phase-10-noop-accuracy-repair` through `phase-16-qa-validation` to `https://github.com/tamilvizuthukal/blue-print.git`.
