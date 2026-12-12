---
name: security-penetration-audit
description: Defensive security audit and vulnerability assessment workflow for web applications, APIs, and database layers. Use when auditing authentication, authorization (RBAC/IDOR), input validation, XSS/injection risks, sensitive data exposure, or hardening backend and frontend code.
---

# Security Penetration Audit Skill

Conduct a systematic, defensive security audit of the codebase to identify and remediate vulnerabilities before deployment.

## 1. Authentication & Authorization (RBAC / IDOR)
- **Route protection**: Verify every Express/API endpoint enforces `auth` and, where required, `adminAuth` or role checks.
- **Object-level ownership (IDOR)**: Confirm users can only read/modify/delete resources they own (`ownerId === req.user.id`) or are explicitly shared with (`SharedBlueprint`), unless `ADMIN`/`WEBMASTER`.
- **Privilege escalation**: Ensure client-supplied fields (`role`, `ownerId`, `isLocked`, `status`) cannot overwrite protected server fields.

## 2. Sensitive Data Exposure
- **Field projections**: Check all database queries (`User.find`, `Blueprint.find`, etc.) to ensure passwords, hashes, tokens, and private personal/bank fields are never returned to unauthorized callers.
- **Secrets & environment**: Verify `.env`, JWT secrets, and DB URIs are never hardcoded or committed in client bundles.

## 3. Injection, XSS & Input Validation
- **NoSQL / Query injection**: Validate `req.params`, `req.query`, and `req.body` types; avoid passing raw unvalidated objects directly into MongoDB filter/update operators.
- **XSS & HTML rendering**: Audit `dangerouslySetInnerHTML`, rich-text/HTML export templates, and user-supplied strings for sanitization.
- **File / Path safety**: Ensure upload/export paths cannot traverse outside intended directories.

## 4. Transport, Headers & Error Handling
- **Error leakage**: Confirm production error handlers do not leak stack traces, internal paths, or DB connection strings.
- **Rate limiting & CORS**: Check CORS origins, token expiration, and brute-force protections on login/auth routes.

## 5. Remediation & Verification Report
- Classify findings by severity (**Critical**, **High**, **Medium**, **Low**) with exact file paths, line ranges, impact, and concrete remediation steps.
- Verify fixes with `npm run build` / `tsc --noEmit` and targeted checks without bypassing any security controls.
- Use [references/audit-report-template.md](references/audit-report-template.md) for the final report structure.
