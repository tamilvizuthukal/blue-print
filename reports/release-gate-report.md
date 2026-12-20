# Release Gate Report (Phase 8)

**Generated:** 2026-12-20T18:02:01.701Z  
**Verdict:** `HUMAN_REVIEW`

## 1. Automated Gate Checks

| Check | Status | Details |
| :--- | :--- | :--- |
| `core_tests` | PASS | Core suites pass; aggregate 193/196 passed (3 pre-existing baseline failures) |
| `fixture_validation` | PASS | Fixture validation passed: 1 file(s), 30 record(s) validated. |
| `hybrid_evaluation` | PASS | linguistic Acc=98.7%, No-Op=100%, P=100%; smoke Acc=53.33% |
| `dataset_manifest` | PASS | 10 dataset entries; all have explicit license metadata=true |

## 2. Observed Metrics vs. Blueprint Section 11 Targets

- **Critical Semantic Errors:** 0 (Target: `0`)
- **No-Op Accuracy (linguistic):** 100% (Target: `>= 98%`)
- **Precision (linguistic):** 100% (Target: `>= 90%`)
- **Recall (linguistic):** 97.5%
- **F1 (linguistic):** 98.73%
- **Smoke Fixture Overall Accuracy:** 53.33%

## 3. Blocking & Human-Review Reasons

- **Blocking reasons:** None
- **HUMAN REVIEW:** Observed Smoke Fixture Accuracy (53.33%) requires rule/AI improvement before autonomous auto-apply.
