# Security Penetration Audit Report Template

## 1. Executive Summary
- **Application / Target:** `<App Name / Repo>`
- **Audit Date:** `<YYYY-MM-DD>`
- **Scope:** `<Frontend, API Routes, Auth/RBAC, Database Models, Build/Config>`
- **Overall Risk Posture:** `<Critical | High | Medium | Low>`

### Findings Summary
| Severity | Count | Remediated | Open |
| --- | ---: | ---: | ---: |
| Critical | 0 | 0 | 0 |
| High | 0 | 0 | 0 |
| Medium | 0 | 0 | 0 |
| Low | 0 | 0 | 0 |

---

## 2. Audit Coverage Checklist
- [ ] Authentication & Session / JWT Handling
- [ ] Role-Based Access Control (RBAC) & Admin Boundaries
- [ ] Object-Level Authorization (IDOR / Ownership / Sharing)
- [ ] Sensitive Data Projections & Secret Management
- [ ] Injection (NoSQL / Command / Path Traversal)
- [ ] Cross-Site Scripting (XSS) & HTML/Rich-Text Sanitization
- [ ] CORS, Rate Limiting & Error Handling

---

## 3. Detailed Findings

### [SEC-001] `<Short Vulnerability Title>`
- **Severity:** `<Critical | High | Medium | Low>`
- **Category:** `<Auth | IDOR | Data Exposure | Injection | XSS | Config>`
- **Location:** `<file_path#Lstart-Lend>`
- **Description:** `<Clear explanation of the vulnerability and how it can be triggered>`
- **Impact:** `<What data or privilege is at risk>`
- **Remediation:** `<Exact code or configuration fix>`
- **Verification Status:** `<Verified Fixed | Open>` (`<command/test output>`)

---

## 4. Verification & Sign-Off
- **Build / Typecheck:** `<npm run build / npx tsc --noEmit result>`
- **Residual Risks / Follow-ups:** `<Any remaining operational notes, e.g., server restart or env rotation>`
