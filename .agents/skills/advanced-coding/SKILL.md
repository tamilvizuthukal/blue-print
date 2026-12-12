---
name: advanced-coding
description: Senior-level software engineering workflow for complex feature implementation, refactoring, debugging, performance optimization, and full-stack architecture. Use when building non-trivial features, fixing subtle state or backend bugs, refactoring multi-file logic, or whenever high-reliability, production-grade code is required.
---

# Advanced Coding Skill

Apply a disciplined, senior-engineer workflow for designing, implementing, and verifying production code.

## 1. End-to-End Root-Cause & Impact Analysis
- **Trace the full data flow** before editing: UI component -> local state/hooks -> API client (`services/`) -> server route (`server/`) -> database model/schema.
- **Find the true root cause** rather than patching symptoms. When a bug spans client and server (e.g., missing DB flags, role/auth mismatches, stale state), fix the source of truth at the boundary where it originates.
- **Search all call sites** before changing a shared type, helper, or API contract so no consumer is left out of sync.

## 2. Clean, Deterministic Architecture
- **Single source of truth**: Never duplicate business rules across UI preview and backend generation; share pure helper functions or mirror exact invariants.
- **Deterministic logic for UI previews**: Keep UI previews predictable and stable—avoid randomizing or mutating shared module caches during render/memoization.
- **Small, single-purpose functions**: Keep nesting shallow with early returns; extract cohesive helpers when a block has distinct responsibilities.
- **Strict typing**: Update TypeScript interfaces (`types.ts`) first so compiler checks catch mismatches across components.

## 3. Security & Data Integrity
- **Least-privilege endpoints**: Never expose sensitive fields (passwords, personal/bank details) on shared or non-admin endpoints; use explicit field projections.
- **Preserve server-owned invariants**: Guard ownership, lock flags, and workflow state transitions on the server as well as the client.
- **Safe defaults & null handling**: Guard optional fields (`?.`, `??`, `|| ''`) at boundaries where legacy or partial records may exist.

## 4. UI & State Discipline
- **Immediate, unambiguous feedback**: Enforce constraints directly in control states (disable invalid actions with clear tooltips) and require explicit confirmation for destructive actions.
- **Minimal diff scope**: Only modify files and lines required by the task; preserve unrelated comments, formatting, and behavior.

## 5. Mandatory Verification Gate
- Run the project's typechecker and build (`npm run build` / `tsc --noEmit`) and relevant tests after the final edit.
- Report only directly observed results, file paths, and symbol names.
