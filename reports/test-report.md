# Unified Test Run Report

**Generated:** 2026-12-20T18:00:48.938Z  
**Core Suites Status:** FAIL

| Suite | Runner | Status | Total | Passed | Failed | Skipped |
| :--- | :--- | :--- | ---: | ---: | ---: | ---: |
| Node Core Unit Suites | `node --test` | passed | 44 | 44 | 0 | 0 |
| Morphology Schema Suite | `node --test` | passed | 3 | 3 | 0 | 0 |
| Subject-Verb Agreement Suite | `node --test` | passed | 3 | 3 | 0 | 0 |
| API Integration Suite | `node --test` | passed | 7 | 7 | 0 | 0 |
| NLP Bridge Integration Suite | `node --test` | passed | 3 | 3 | 0 | 0 |
| Semantic Guard Suite | `node --test` | passed | 4 | 4 | 0 | 0 |
| Proofread API Integration Suite | `node --test` | passed | 7 | 7 | 0 | 0 |
| Phase 9 Monitoring Integration Suite | `node --test` | passed | 2 | 2 | 0 | 0 |
| Phase 10 No-Op & Rule Audit Suite | `node --test` | passed | 3 | 3 | 0 | 0 |
| Phase 14 Contextual Grammar Suite | `node --test` | passed | 4 | 4 | 0 | 0 |
| Phase 15 Hybrid Engine Suite | `node --test` | failed | 3 | 1 | 2 | 0 |
| Tamil Grammar Rules Suite | `node --test` | passed | 19 | 19 | 0 | 0 |
| Question Paper Layout & Renderer (Pre-Existing Baseline) | `node --test` | known-failing | 63 | 60 | 3 | 0 |
| Rust Tamil Engine | `cargo test --manifest-path rust-tamil-engine/Cargo.toml` | passed | 6 | 6 | 0 | 0 |
| Python Tamil Proofreader | `python -m unittest discover -s tests/python -v` | passed | 24 | 24 | 0 | 0 |
| JSONL Fixture Validation | `C:\Program Files\nodejs\node.exe scripts/validate-fixtures.mjs` | passed | 1 | 1 | 0 | 0 |

**Aggregate Totals:** 196 total, 191 passed, 5 failed, 0 skipped.
