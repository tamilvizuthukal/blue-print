# Dataset Quality & Provenance Report (Phase 12)

**Generated:** 2026-12-20T17:51:17.541Z  
**Manifest:** `data/manifests/dataset_manifest.json` (10 entries)

## 1. Raw GEC Sources Ingested

| Source | Original Split | Raw Records | License |
| :--- | :--- | ---: | :--- |
| IndicGEC2025 (train.csv) | train | 91 | MIT |
| IndicGEC2025 (dev.csv) | dev | 16 | MIT |
| tests/fixtures/tamil-smoke.jsonl | train/dev/test | 30 | project_owned |
| tests/linguistic/linguistic-cases.jsonl | test | 77 | project_owned |

## 2. Cleaning, Deduplication & Leakage Metrics

- **Total raw records read:** 214
- **Empty text rejected:** 0
- **Invalid Unicode (U+FFFD / lone surrogates) rejected:** 0
- **Exact duplicates removed (same split):** 1
- **Normalized duplicates removed (same split):** 0
- **Cross-split leakage detected:** 16
- **Cross-split leakage removed (kept highest-priority split test > dev > train):** 16
- **Total clean processed records:** 197

## 3. Processed Output Distribution (`data/processed/`)

- `data/processed/indicgec-train.jsonl`: 75 records
- `data/processed/indicgec-dev.jsonl`: 16 records
- `data/processed/locked-benchmark.jsonl`: 95 records
- `data/processed/noop-collection.jsonl`: 47 records
- `data/processed/all-gec.jsonl`: 197 records
- **Split distribution:** train=81, dev=21, test=95
- **Category distribution:** no_op=47, general_gec=150

## 4. Phase 12 Target Gap Analysis (Human-Verified Gold Policy)

> **Policy:** Auto-generated corrections are NEVER added to the Gold Dataset without human verification.

| Target | Current Clean Count | Phase 12 Target | Status |
| :--- | ---: | ---: | :---: |
| Human-Verified Training Records | 81 | 30,000 | GAP_REQUIRES_ANNOTATION |
| Locked Benchmark Records | 95 | 5,000 | GAP_REQUIRES_ANNOTATION |
| Valid No-Op Test Collection | 47 | 2,000 | GAP_REQUIRES_ANNOTATION |

## 5. License & Commercial-Use Status (from Manifest)

| Dataset | Status | License | Commercial Allowed |
| :--- | :--- | :--- | :--- |
| tamil_grammar_dataset | local_present | Project-derived from Tamil Bible (BSI/OV); verify upstream XML redistribution rights | unverified |
| auto_learned_sandhi_rules | local_present | Project-derived from Tamil Bible (BSI/OV); verify upstream XML redistribution rights | unverified |
| Tamil Bible (BSI/OV) | local_present | BSI/OV (unverified redistribution license in repository) | unverified |
| tamil-smoke | local_present | project_owned | yes |
| IndicGEC2025 (Tamil train.csv) | downloaded | MIT | yes |
| IndicGEC2025 (Tamil dev.csv) | downloaded | MIT | yes |
| IndicGEC2025 (README.md) | downloaded | MIT | yes |
| ThamizhiMorph | metadata_only_not_bundled | Apache-2.0 (note: README states lexicons compiled from books/web sources; verify third-party lexicon provenance before bundling) | yes |
| TamilSpell | gated_http_403_not_downloaded | CC BY-NC 4.0 | no |
| GEC-mT5-Small-Tamil | metadata_only | MIT (base model google/mt5-small: Apache-2.0) | yes |
