# Phase 12 – Dataset Expansion & Quality Report

**Branch:** `phase-12-dataset-expansion`  
**Generated:** 2026-12-20  
**Companion Report:** [reports/dataset-quality-report.md](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/reports/dataset-quality-report.md)

---

## 1. Files Modified / Added

- [scripts/prepare-datasets.mjs](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/scripts/prepare-datasets.mjs)
- `data/processed/all-gec.jsonl` (197 clean deduplicated records)
- `data/processed/locked-benchmark.jsonl` (95 locked `test` split records)
- `data/processed/noop-collection.jsonl` (47 valid No-Op sentences)
- `data/processed/by-category/*.jsonl` (category-stratified outputs)
- [reports/dataset-quality-report.md](file:///e:/Tamil%20Vizuthukal%20App/blueprint%20V2/reports/dataset-quality-report.md)

---

## 2. License & Provenance Verification

- **IndicGEC2025:** `MIT` (`commercial_allowed: true`) — ingested (75 train + 16 dev clean).
- **tests/fixtures/tamil-smoke.jsonl & tests/linguistic/linguistic-cases.jsonl:** `project_owned` (`commercial_allowed: true`) — ingested with `human_verified` status.
- **GEC-mT5-Small-Tamil:** `MIT` (base `google/mt5-small`: `Apache-2.0`, `commercial_allowed: true`).
- **ThamizhiMorph:** `Apache-2.0` (lexicon provenance note logged; not bundled into Gold GEC).
- **TamilSpell (`https://doi.org/10.15132/10000260`):** `CC BY-NC 4.0` (`commercial_allowed: false`, gated HTTP 403) — **excluded** to protect commercial licensing compliance.
- **Tamil Bible (`public/Tamil Bible.xml`):** `BSI/OV` (unverified redistribution rights) — **excluded** from Gold GEC dataset.

---

## 3. Before / After Dataset Metrics

| Metric | Before (Phase 2) | After (Phase 12) | Phase 12 Target |
| :--- | ---: | ---: | ---: |
| **Raw Records Read** | 137 | **214** | - |
| **Clean Processed Records** | 121 | **197** | - |
| **Train / Dev / Test Split** | 81 / 21 / 19 | **81 / 21 / 95** | 30,000 / - / 5,000 |
| **No-Op Collection** | 7 | **47** | 2,000 |
| **Cross-Split Leakage** | 16 removed | **17 removed (0 remaining)** | 0 |

---

## 4. Remaining Gaps & Next Steps

- **Human-Verified Volume Gap:** Because unverified auto-generated corrections are strictly barred from the Gold Dataset, reaching 30,000 training records, 5,000 locked benchmark records, and 2,000 No-Op sentences requires human annotation campaigns (e.g., via `POST /api/proofread/feedback` review queue and licensed educational corpora).
