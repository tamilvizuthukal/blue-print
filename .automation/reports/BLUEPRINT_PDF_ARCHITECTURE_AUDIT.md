# Blueprint Project — PDF Rendering, Unicode Fonts, Pagination & Report Hardening
## Phase 1 Architecture & Subsystem Audit Report

**Date:** 2026-10-12  
**Target Repository:** `D:\Tamil Vizuthukal App\blueprint V1`  
**Reference Fixture:** `C:\Users\Dominic\Downloads\9 AT - B Set.pdf` (Blueprint ID: `6buqp6qwe`, Class 9, Subject: Tamil AT, Set B)

---

### 1. Executive Summary & Audit Scope

This audit reviews the PDF-generation architecture of the Exam Blueprint Generator. It covers:
1. Server and client PDF export routes and Puppeteer lifecycle management.
2. Font assets, `@font-face` definitions, Unicode ranges, and Tamil/Latin font fallback.
3. Print stylesheets (`src/print.css`, `src/index.css`), inline print styles, and table pagination mechanics.
4. Puppeteer/Chromium black window/square symptoms on Windows.
5. Individual report templates: Report 1, Report 2, Report 3, and Answer Key.

---

### 2. Repository & Architectural Inventory

#### 2.1 PDF Generation Entry Points and Routes
- **Server Entry Points:** `server/index.js`
  - `POST /export/pdf` (lines 1760–1960): Navigates Puppeteer to `http://localhost:3000/print-view/:id?tab=...&mode=...&exportMode=true`. Injects authentication token into `localStorage` via `page.evaluateOnNewDocument`. Waits for `.print-root` and `document.fonts.ready`. Calls `page.pdf(...)`.
  - `POST /generate-pdf` (lines 1622–1758): Direct HTML injection route. Accepts raw HTML, inlines base64 fonts for `TAU-Paalai` and `TAU-Urai`, and generates PDF.
  - `POST /export/save-merged-pdf` (lines 1964–1996): Merges generated report blobs and writes them to disk.
- **Client Entry Points:**
  - `services/pdfExportService.ts`: Exports `generateAllPDFs`, `generateReport1PDF`, `generateReport2PDF`, `generateReport3PDF`, `generateAnswerKeyPDF`, `mergePdfBlobs`.
  - `services/db.ts`: `exportPDF()` helper that invokes `POST /export/pdf`.
  - `components/PrintView.tsx`: Host container for print and export views. Handles `@page` sizing, theme, and tab dispatching.
  - `components/AnswerKeyView.tsx`: Renders Answer Key interactive view, print layout, and contains a secondary generator `generateAnswerKeyPdfHtml()`.
  - `components/Report1.tsx`: Question Paper Analysis Report 1.
  - `components/Report2.tsx`: Item/Question-wise Analysis Report 2.
  - `components/Report3.tsx`: Unit Wise Analysis Report 3.
  - `components/reports/ReportHeader.tsx`: Shared proforma header for Report 1, Report 2, and Report 3.

---

### 3. Root Cause Analysis by Subsystem

#### 3.1 Problem 1: First-Page Whitespace & Table Pagination in Answer Key (Reference: `9 AT - B Set.pdf`)

##### Observed Evidence & Exact Measurements
- In `9 AT - B Set.pdf`, Page 1 terminates after Question 4. Question 5 begins at the top of Page 2. A 74.4 mm (211 pt / ~281 px) blank area remains below Question 4 on Page 1.
- In DOM measurements (`http://localhost:3000/print-view/6buqp6qwe?tab=answerkey`):
  - **Usable A4 Page Height:** 1122.5 px - (Margins: 15mm top [56.7px] + 20mm bottom [75.6px] + 5mm padding [18.9px] + 12mm footer [45.4px]) = **926 px to 971 px**.
  - **Header Height:** 241 px (`marginBottom: 20px`, large typography, 10px row paddings).
  - **Thead Height:** 61 px (`p-2` on `th`).
  - **Q1–Q4 Cumulative Height:** Q1 (45px) + Q2 (45px) + Q3 (105px) + Q4 (194px) = 389 px.
  - **Total Height before Question 5:** 241 + 61 + 389 = **691 px**.
  - **Remaining Usable Space on Page 1:** ~280 px.
  - **Question 5 Height:** **291 px** (Question paragraph: 85px + Discourse template: 140px + cell padding).
  - **Collision:** Question 5 (291px) > Remaining Space (280px).
- **The Core Defect:**
  In `server/index.js` (lines 1898–1901) and `components/PrintView.tsx` (lines 167–169), print styles enforce:
  ```css
  .question-block, tr, tbody, .avoid-break {
    page-break-inside: avoid !important;
    break-inside: avoid !important;
  }
  ```
  Even though `AnswerKeyView.tsx` set `tbody.className = "allow-break"` for questions with marks > 2, the `!important` rule on `tr` and `tbody` in `server/index.js` and `PrintView.tsx` overrode it completely.
  Because Question 5 was treated as an indivisible 291px monolith and could not fit in the remaining 280px, Chromium was forced to push the entire question to Page 2, leaving the bottom 280px on Page 1 empty.
  Furthermore, header padding and excessive margins (`marginBottom: 20px` + double padding) ate away the 15–20 px that would have allowed Question 5 to fit cleanly on Page 1 even without row splitting.

##### Proposed Fix
1. Remove indiscriminate `tr { break-inside: avoid !important; }` and `tbody { break-inside: avoid !important; }` from `server/index.js` and `PrintView.tsx`.
2. Compact the `AnswerKeyView` header spacing (adjust excessive padding and `marginBottom` from 20px to 10px), saving ~30px.
3. Eliminate duplicate padding (`.report-page, .pdf-page { padding-top: 5mm !important; }`).
4. Implement controlled sub-row structure for multi-part answer entries (answer text + discourse rubrics) so that individual rubrics or scoring indicators can paginate cleanly if a question row exceeds remaining space, while ordinary 1–2 mark rows stay intact with `avoid-break`.

---

#### 3.2 Problem 2: Tamil Unicode, Mixed-Script Fonts & Deployment Resilience

##### Observed Evidence
- Using Python `fonttools` to inspect cmap tables:
  - `TAU-Paalai.ttf` has **303 glyphs**: 72 Tamil codepoints (`U+0B80–U+0BFF`) and **95 ASCII codepoints** (`< 128`).
  - `TAU-Urai.ttf` has **303 glyphs**: 72 Tamil codepoints and **95 ASCII codepoints**.
  - `times.ttf` has **3,678 glyphs**: 95 ASCII codepoints and **0 Tamil codepoints**.
- Because `TAU-Paalai` contains ASCII glyphs, any CSS declaration of `font-family: 'TAU-Paalai', 'Times New Roman'` without a `unicode-range` causes `TAU-Paalai` to override English characters, numbers, and symbols with its own Latin glyphs.
- `Times New Roman` font files (`times.ttf`, `timesbd.ttf`, `timesi.ttf`) were completely absent from `public/fonts/`. Font rendering relied on `C:\Windows\Fonts`, which fails in headless Linux, Docker, or Vercel production deployments.
- In `components/pdfEngine.ts` and `components/AnswerKeyView.tsx`, mixed fonts were handled by regex character splitting (`wrapEnglishAndNumbers`, `applyMixedFonts`), chopping text into hundreds of `<span style="font-family: 'Times New Roman'">` elements, which risks breaking Tamil cluster ligatures (pulli and kombu signs).

##### Proposed Fix
1. Bundle `times.ttf`, `timesbd.ttf`, `timesi.ttf`, `timesbi.ttf` directly in `public/fonts/` (now completed).
2. Register `@font-face` rules in `src/index.css` and `src/print.css` with explicit `unicode-range`:
   - `TAU-Paalai`: `unicode-range: U+0B80-0BFF, U+200C-200D;`
   - `TAU-Urai`: `unicode-range: U+0B80-0BFF, U+200C-200D;`
   - `Times New Roman`: registered as primary Latin/numerical font.
3. Set unified font stack: `font-family: 'Times New Roman', 'TAU-Paalai', serif;`.
   - ASCII letters and digits `0-9` are fulfilled by Times New Roman.
   - Tamil characters (`U+0B80-0BFF`) automatically fall back to TAU-Paalai at the browser engine level without manual regex chopping.
4. Add `await document.fonts.ready` prior to all `page.pdf()` invocations.

---

#### 3.3 Problem 3: Puppeteer / Chromium Black-Square Artifact

##### Root Cause
- In `server/index.js` (lines 933–938):
  ```javascript
  const puppeteer = require('puppeteer');
  return await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  ```
  On Windows laptops with hybrid GPUs (Intel Iris Xe + Nvidia/AMD), Chromium launched in headless mode without `--disable-gpu` attempts to initialize the GPU process and Direct3D 11/12 swapchain with Desktop Window Manager (DWM).
  Because no window handle exists, DWM renders an offscreen/dummy compositor black rectangle on the laptop screen while Chromium is executing.
  When `page.pdf()` completes and `browser.close()` terminates the process, the window disappears.
- Additionally, `server/index.js` launches a brand new Chromium process on **every individual PDF request**, causing repeated flashing and high process overhead (each report taking ~3.5s of browser launch/init time).

##### Proposed Fix
1. Add GPU and compositor suppression flags in local development launch configuration:
   `'--disable-gpu'`, `'--disable-software-rasterizer'`, `'--disable-dev-shm-usage'`, `'--hide-scrollbars'`, `'--no-first-run'`, `'--no-default-browser-check'`.
2. Configure `headless: 'new'` (or modern supported headless flag).
3. Introduce managed browser instance lifecycle: reuse a shared browser instance across requests, using isolated `browser.createBrowserContext()` for each PDF export, with graceful error handling and crash recovery.

---

#### 3.4 Problem 4: Report 2 Header & Table Alignment

##### Observed Evidence
- In `scratch/baseline/report2.pdf`:
  - Page 1 contains `Proforma for Analysing Question Paper`, `Part – I : General Information`, and `Part – II : Item-wise Analysis` title at the bottom.
  - Page 2 contains the Item-wise Analysis table.
  - The Section Title `Part – II : Item-wise Analysis` is stranded on Page 1, while the actual table starts on Page 2 without its section heading.
- In `components/reports/ReportHeader.tsx`:
  - `Term` and `Year` are on Row 2 (`Term : ...`, `Year : ...`).
  - Row 3 is currently `Time Allotted` and `Max. Score`.
  - Row 4 is `Set`, and Row 5 is `Paper Code`.
  - The specification explicitly requires: `Place SET and Question Paper Code below the line containing Term : Third Term Summative Year : 2026-27`.

##### Proposed Fix
1. In `ReportHeader.tsx`, reorder the grid rows:
   - Row 1: `Class` / `Subject`
   - Row 2: `Term` / `Year`
   - Row 3: `SET : [setLetter]` / `Question Paper Code : [paperCode]` (placed immediately below Term and Year)
   - Row 4: `Time Allotted` / `Max. Score`
   - Row 5: `Type` / `Sections, if any`
2. In `Report2.tsx`, move `Part – II : Item-wise Analysis` header to be grouped immediately above the table on Page 2, so that Page 1 cleanly holds `Part – I : General Information` and Page 2 starts with the Part II header and table.

---

### 4. Audit Decision & Next Steps
- **Audit Decision:** Root causes confirmed with direct numerical measurements, DOM inspection, font analysis, and baseline PDF generation.
- **Next Phase:** Proceed with targeted, minimal implementation:
  1. Font registration and CSS `unicode-range` rules.
  2. Server launch configuration and browser lifecycle management.
  3. Spacing, padding, and break rule hardening in `PrintView.tsx`, `AnswerKeyView.tsx`, `ReportHeader.tsx`, and `Report2.tsx`.
  4. Regression and acceptance verification against `9 AT - B Set.pdf`.
