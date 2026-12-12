# Autonomous Bug Detection Audit Report Template

## 1. Scan Summary
- **Target Scope:** `<Modules / Flows audited>`
- **Date:** `<YYYY-MM-DD>`
- **Total Bugs Found:** `<N>` (`<Fixed: X | Open: Y>`)

---

## 2. Detected Bugs & Root-Cause Matrix

### [BUG-001] `<Short Bug Title>`
- **Severity:** `<Critical | High | Medium | Low>`
- **Pattern:** `<State Desync | Non-Deterministic Preview | Auth Mismatch | Constraint Drift | Null Crash>`
- **Location:** `<file_path#Lstart-Lend>`
- **Root Cause:** `<Why the bug occurs end-to-end>`
- **Fix Applied:** `<Summary of code change>`
- **Regression Check:** `<Command/verification observed after final edit>`

---

## 3. Build & Test Verification
- **Typecheck:** `<Result>`
- **Production Build:** `<Result>`
- **Automated Tests:** `<Result>`
