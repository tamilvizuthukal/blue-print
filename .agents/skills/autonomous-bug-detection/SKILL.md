---
name: autonomous-bug-detection
description: Systematic, autonomous bug detection and root-cause isolation workflow across frontend, backend API, and database layers. Use when asked to hunt for hidden bugs, diagnose intermittent issues, audit a module for regressions, or proactively verify runtime invariants.
---

# Autonomous Bug Detection Skill

Proactively detect, isolate, and verify bugs across the full stack without waiting for manual reproduction.

## 1. Automated Static & Build Triage
- Run typechecking (`npx tsc --noEmit`) and production build (`npm run build`) to surface type mismatches, missing imports, and dead code.
- Run existing unit/integration tests and inspect any skipped or failing assertions.

## 2. High-Probability Bug Pattern Scan
Systematically inspect target modules for common failure classes:
- **State Desynchronization**: Local React state (`useState` / `useRef`) drifting from persisted database state across devices or reloads.
- **Non-Deterministic UI Previews**: Randomization (`Math.random`, `crypto.getRandomValues`, `shuffle`) or shared cache mutation inside `useMemo` / render paths.
- **API / Auth Mismatches**: Client calling `adminAuth`-protected routes from non-admin views, missing error handling, or unprojected sensitive fields.
- **Boundary & Constraint Drift**: UI validation rules diverging from backend generation/persistence rules (e.g., weightage totals, internal choice pairing, section counts).
- **Null / Legacy Record Crashes**: Calling `.toLowerCase()`, `.map()`, or `.split()` on optional properties without guards.

## 3. Root-Cause Isolation
- Trace each suspect from user action → handler → state/API → DB write → reload/readback.
- Verify whether the issue is in UI state, shared utility logic, API route, or schema normalization.

## 4. Fix & Regression Verification
- Apply minimal, targeted fixes that enforce the invariant at the source of truth.
- Re-run build, typecheck, and targeted checks after the final edit and report exact file paths, root causes, and verified outcomes.
- Use [references/bug-audit-report-template.md](references/bug-audit-report-template.md) for the final audit report.
