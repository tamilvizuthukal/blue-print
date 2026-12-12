---
name: deep-code-review
description: Thorough, multi-dimensional code review for correctness, security, state synchronization, edge cases, performance, and maintainability. Use when the user asks for a deep code review, audit of changes, PR/diff inspection, or full-stack verification across UI, API, and database layers.
---

# Deep Code Review Skill

Perform a rigorous, evidence-backed code review across all affected layers before approving or shipping changes.

## 1. Scope & Context Gathering
- Identify all modified or target files (`git diff`, `git status`, or user-specified files).
- Read the surrounding context and callers/callees—never review a diff hunk in isolation.

## 2. Multi-Dimensional Review Checklist
1. **Correctness & Logic Invariants**
   - Off-by-one errors, boundary conditions, null/undefined handling, and race conditions.
   - Consistency between UI previews/validations and backend generation/persistence.
2. **State & Data Synchronization**
   - Client state vs. server/DB state (e.g., flags persisted across devices/sessions).
   - Effect dependencies, stale closures, and unintended side effects during render/memoization.
3. **Security & Access Control**
   - Authentication (`auth`) and role checks (`adminAuth`, ownership checks) on every route.
   - Least-privilege data projection (no leaking passwords, tokens, or private user fields).
   - Injection, XSS, or unvalidated user input risks.
4. **Architecture & Code Quality**
   - Duplicated logic that should be extracted into shared helpers.
   - Overly deep nesting, missing early returns, or leaky abstractions.
   - TypeScript type safety (avoiding `any` casts where concrete types exist).
5. **Performance**
   - Unnecessary re-renders, un-memoized heavy computations, or N+1 database queries.

## 3. Verification & Reporting Format
- Run `npm run build` / `tsc --noEmit` / relevant tests to confirm current status.
- Report findings ordered by severity:
  - **Critical / High**: Bugs, security flaws, or data loss risks (with exact file, line range, and concrete fix).
  - **Medium**: Edge cases, maintainability, or performance issues.
  - **Low / Nit**: Minor cleanup or naming improvements.
- Only cite file paths, symbols, and command outputs directly observed.
- Use [references/review-report-template.md](references/review-report-template.md) for the final review report.
