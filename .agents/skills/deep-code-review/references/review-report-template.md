# Deep Code Review Report Template

## 1. Review Overview
- **Target / PR / Diff:** `<Scope description>`
- **Date:** `<YYYY-MM-DD>`
- **Files Reviewed:** `<List of files>`
- **Verdict:** `<Approved | Approved with Minor Comments | Changes Requested>`

---

## 2. Multi-Dimensional Checklist
| Dimension | Status | Notes |
| --- | --- | --- |
| Correctness & Edge Cases | `<Pass / Issue>` | `<Summary>` |
| State & DB Synchronization | `<Pass / Issue>` | `<Summary>` |
| Security & Access Control | `<Pass / Issue>` | `<Summary>` |
| Architecture & Maintainability | `<Pass / Issue>` | `<Summary>` |
| Performance & Memoization | `<Pass / Issue>` | `<Summary>` |

---

## 3. Findings

### Critical / High
- **[REV-001]** `<file_path#Lstart-Lend>` — `<Issue description and recommended fix>`

### Medium
- **[REV-002]** `<file_path#Lstart-Lend>` — `<Issue description and recommended fix>`

### Low / Nit
- **[REV-003]** `<file_path#Lstart-Lend>` — `<Suggestion>`

---

## 4. Verification Evidence
- **Build:** `<Command and observed result>`
- **Typecheck:** `<Command and observed result>`
- **Tests:** `<Command and observed result>`
