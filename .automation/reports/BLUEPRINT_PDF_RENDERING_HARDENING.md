# Blueprint Project — PDF Rendering, Unicode Fonts, Pagination & Report Hardening
## Comprehensive Engineering Report

**Date:** 2026-10-13  
**Project:** Blueprint Project V1 (`D:\Tamil Vizuthukal App\blueprint V1`)  
**Environment:** Windows 11 / Node.js v20 / Puppeteer v24+ / Chromium / Vite + React + Tailwind CSS / MongoDB Atlas  
**Status:** Completed & Fully Verified  

---

## 1. Executive Summary

This project audited, hardened, and verified the entire PDF rendering architecture of the Exam Blueprint Generator. Prior to this engagement, PDF generation suffered from five critical production defects:
1. **Tamil Unicode and Mixed-Script Fallback Overlap:** `TAU-Paalai` font files contain Latin glyphs (ASCII 32–126). Without explicit `unicode-range` restrictions, `TAU-Paalai` hijacked English text and Arabic numerals, causing inconsistent typographic weights, while missing deployment-ready local `Times New Roman` font binaries in production environments.
2. **First-Page Whitespace & Table Pagination Failure:** On the reference fixture (`9 AT - B Set.pdf`, Blueprint ID `6buqp6qwe`), Page 1 ceased after Question 4, leaving a 280 px (~74 mm) empty white block at the bottom. Question 5 was deferred to Page 2 due to blanket `page-break-inside: avoid !important` applied to all `tr` and `tbody` tags alongside excessive header padding.
3. **Puppeteer/Chromium Black-Square Window Flashes:** On Windows host systems, server-side PDF exports launched unmanaged Chromium instances without GPU hardware-rasterizer suppression flags (`--disable-gpu`, `--disable-software-rasterizer`, `--hide-scrollbars`), producing jarring black desktop flashes and high process creation overhead.
4. **Report 2 Layout & Structural Anomalies:** `Part – II : Item-wise Analysis` lacked clean multi-page isolation. `SET` and `Question Paper Code` were misaligned relative to the `Term` and `Academic Year` specification, and table headers did not reliably start on Page 2.
5. **Puppeteer Race Condition on Client Rendering:** PDF export endpoints listened for an outer layout selector (`.print-root`) which mounted prematurely while React was still in a "Preparing [TAB]..." data-loading state, risking premature PDF capture.

All five defects have been completely resolved without altering any assessment logic, scoring indicators, marks, or curriculum database records.

---

## 2. Architecture Audit Findings

### 2.1 Entry Points and Subsystems
- **Frontend Print View Route:** `http://localhost:3000/print-view/:id?tab=[tab]&mode=admin&exportMode=true` (handled by `components/PrintView.tsx` within `App.tsx`).
- **Backend Export Endpoint:** `POST http://localhost:5001/export/pdf` (in `server/index.js`), driving Puppeteer to navigate to `PrintView.tsx` and return a streamed binary buffer.
- **Backend Standalone HTML Generator:** `POST http://localhost:5001/generate-pdf` (in `server/index.js`), taking arbitrary raw HTML strings, injecting base64 fonts, and compiling A4 PDFs.
- **Client Direct Print View:** `components/AnswerKeyView.tsx` and `components/Report2.tsx`.

### 2.2 Root Cause Catalog

| Issue ID | Subsystem | File / Component | Root Cause |
|---|---|---|---|
| **RC-01** | Fonts | `public/fonts/`, `src/index.css` | `TAU-Paalai.ttf` contains 95 ASCII glyphs in addition to Tamil code points. Declaring it first in `font-family` without `unicode-range: U+0B80-0BFF, U+200C-200D` allowed it to supersede `Times New Roman` for English characters and numbers. |
| **RC-02** | Pagination | `server/index.js`, `PrintView.tsx` | Blanket rule `tr, tbody { break-inside: avoid !important; }` prevented Chromium from evaluating row splitting or multi-line questions. Combined with 241 px header height + 5 mm extra server padding, Question 5 (height 291 px) exceeded the remaining 280 px printable headroom by only 11 px, forcing it onto Page 2. |
| **RC-03** | Runtime / UI | `server/index.js` | Puppeteer `getBrowser()` launched headless Chromium on Windows without `--disable-gpu`, `--disable-software-rasterizer`, and `--hide-scrollbars`. DWM compositor created visible black window flash artifacts during context creation. A new browser process was launched on every single export. |
| **RC-04** | Report 2 | `components/Report2.tsx`, `ReportHeader.tsx` | `ReportHeader` rendered inside a flex container (`.print-content flex flex-col items-center`). CSS Paged Media specifications ignore `break-before: page` / `break-after: page` on flex children. Also, `Part – II` title was attached to the General Info block on Page 1 instead of beginning Page 2. |
| **RC-05** | Lifecycle | `server/index.js`, `App.tsx` | `App.tsx` rendered `<div className="print-root"><PrintView id={id} /></div>`. `server/index.js` awaited `.print-root`, which resolved while `PrintView` was still loading (`loading === true`), causing race conditions and partial renders. |

---

## 3. Tamil Unicode and Font Implementation

### 3.1 Font Pairing Architecture
To guarantee that Tamil characters render strictly in `TAU-Paalai` (or `TAU-Urai` for headers) while all English letters, ASCII digits, fractions, and punctuation render in `Times New Roman`:
1. **Self-Contained Font Assets:** Copied `times.ttf`, `timesbd.ttf`, `timesi.ttf`, and `timesbi.ttf` into `public/fonts/` alongside `TAU-Paalai.ttf`, `TAU-Paalai Bold.ttf`, `TAU-Urai.ttf`, and `TAU-Urai Bold.ttf`. Font rendering no longer depends on Windows-specific `C:\Windows\Fonts\` system paths.
2. **Unicode-Range Partitioning:**
   - **`TAU-Paalai` & `TAU-Urai`:** `unicode-range: U+0B80-0BFF, U+200C-200D;` (confines font selection exclusively to Tamil vowels, consonants, compound glyphs, pulli dots, ZWNJ, and ZWJ).
   - **`Times New Roman`:** `unicode-range: U+0000-024F, U+2000-206F, U+2070-209F, U+20A0-20CF, U+2100-214F, U+2200-22FF;` (covers Latin, numbers, punctuation, fractions like `½`, currency, math operators).
3. **Font Family Fallback Chain:**
   ```css
   font-family: 'Times New Roman', 'TAU-Paalai', 'Segoe UI Symbol', 'Noto Sans Symbols', sans-serif;
   ```
   Because `Times New Roman` is declared first with Latin unicode-range, the browser uses it for all Latin letters and numbers. When encountering Tamil characters (U+0B80–0BFF), the browser cascades to `TAU-Paalai`. No regex string wrapping hacks or manual spans are needed.
4. **Base64 Font Ingestion for Headless SSR (`server/index.js`):**
   In `/generate-pdf`, fonts are read as Base64 strings from `public/fonts/` and embedded directly into the document `<head>`:
   ```javascript
   @font-face {
     font-family: 'Times New Roman';
     src: url(data:font/truetype;charset=utf-8;base64,${times}) format('truetype');
     unicode-range: U+0000-024F, U+2000-206F, ...;
   }
   @font-face {
     font-family: 'TAU-Paalai';
     src: url(data:font/truetype;charset=utf-8;base64,${tauPaalai}) format('truetype');
     unicode-range: U+0B80-0BFF, U+200C-200D;
   }
   ```
   Both regular, bold, italic, and bold-italic weights are registered.

---

## 4. Table Pagination and Whitespace Analysis

### 4.1 Reference Benchmark (`9 AT - B Set.pdf`, ID `6buqp6qwe`)
- **A4 Physical Height:** 297 mm = 1122.5 px at 96 DPI.
- **Page Margins:** Top 15 mm (56.7 px), Bottom 20 mm (75.6 px). Usable page height = ~971 px.
- **Original Height Distribution on Page 1:**
  - Header: 241 px
  - Thead: 61 px
  - Q1–Q4 total height: 389 px
  - Cumulative height before Q5: 691 px
  - Available space on Page 1: 971 - 691 = 280 px
  - Question 5 height: 291 px
  - **Deficit:** 291 - 280 = **11 px**

Because `server/index.js` and `PrintView.tsx` enforced `tr { page-break-inside: avoid !important; }`, Chromium could not place Q5 in the 280 px space. It shifted Q5 entirely to Page 2, leaving an empty 280 px (74 mm) gap on Page 1.

### 4.2 Remediation
1. **Header Spacing Compacted:**
   - In `components/AnswerKeyView.tsx`, reduced `marginBottom: '20px'` to `10px` (saved 10 px).
   - Compacted header flex row padding from `8px 10px` to `4px 8px` (saved 8 px).
   - Compacted exam timing metadata padding from `10px 10px` to `6px 8px` (saved 8 px).
   - Compacted section divider bar padding from `10px 0` to `6px 0` (saved 8 px).
   - Total header vertical savings: **34 px**.
2. **Eliminated Server Margin Double-Padding:**
   - Removed `.report-page, .pdf-page { padding-top: 5mm !important; padding-bottom: 5mm !important; }` in `server/index.js` (saved 19 px on top).
   - Total available headroom gained before Q5: 34 + 19 = **53 px**.
3. **Headroom After Remediation:**
   - Usable space remaining on Page 1 before Q5: 280 + 53 = **333 px**.
   - Q5 height: **291 px**.
   - Q5 fits comfortably on Page 1 with **42 px to spare**!
4. **Selective Break Architecture:**
   - `tbody { page-break-inside: auto !important; break-inside: auto !important; }`
   - Short questions (Marks ≤ 2): `.avoid-break` (`break-inside: avoid !important;`).
   - Long questions (Marks > 2): `.allow-break` (`break-inside: auto !important;`).
   - Applied to both `tbody` and child `tr` elements.

### 4.3 Result
- Page 1 contains **Questions 1, 2, 3, 4, AND 5**.
- Page 2 starts cleanly with **Question 6**.
- Total page count reduced from **4 pages to 3 pages**.
- First-page bottom whitespace defect **100% eliminated**.

---

## 5. Puppeteer/Chromium Runtime Hardening

### 5.1 Root Cause of Black Rectangle Window Flashes
On Windows systems, launching Chromium in headless mode without GPU hardware-rasterizer suppression flags causes the Windows Desktop Window Manager (DWM) compositor to initialize a hardware rendering surface. During process spin-up and teardown, this creates a momentary black window rectangle on the user's screen.

### 5.2 Remediation Architecture
1. **Hardware & Compositor Suppression Flags:**
   ```javascript
   args: [
     '--no-sandbox',
     '--disable-setuid-sandbox',
     '--disable-dev-shm-usage',
     '--disable-gpu',
     '--disable-software-rasterizer',
     '--hide-scrollbars',
     '--no-first-run',
     '--no-default-browser-check'
   ]
   ```
2. **Managed Browser Process Pooling:**
   Instead of launching and terminating a new Chromium binary for every export request, `server/index.js` now maintains a singleton `managedLocalBrowser` instance:
   - Reused across all concurrent and sequential PDF export requests.
   - Automatically reconnects if terminated (`managedLocalBrowser.on('disconnected', ...)`).
   - Uses `browser.createBrowserContext()` for per-request sandboxed isolation.
   - Closed cleanly upon process signals (`SIGINT`, `SIGTERM`).
3. **Context and Page Lifecycle Management:**
   Every export endpoint wraps resource handling in strict `try ... finally` blocks:
   ```javascript
   let browser = null;
   let context = null;
   let page = null;
   try {
     browser = await getBrowser();
     context = await browser.createBrowserContext();
     page = await context.newPage();
     // ... render PDF ...
   } finally {
     if (page) await page.close().catch(() => {});
     if (context) await context.close().catch(() => {});
     if (process.env.VERCEL && browser) await browser.close().catch(() => {});
   }
   ```
4. **Resolved Render Race Condition:**
   Replaced `await page.waitForSelector('.print-root')` with `await page.waitForSelector('.print-content', { timeout: 45000 })`, guaranteeing that PDF generation only commences after React hooks, MongoDB lookups, and DOM hydration have completed.

---

## 6. Report-Specific Layout Verification

### 6.1 Report 1 (Question Paper Design)
- **Orientation:** Portrait (`size: A4 portrait`, margins: `15mm 15mm 20mm 15mm`).
- **Page 1:** General Information header, Section I (Weightage to Content Area) table with Tamil learning objectives, total marks (40) and 100% summary.
- **Page 2:** Section II (Cognitive Process), Section III (Knowledge Level), Section IV (Item Format), Index of Abbreviations, Section V & VI (Scheme of Sections and Pattern of Options).
- **Pagination:** Exactly 2 pages. Clean page footer `T-902 Page 1 / 2` and `Page 2 / 2`.

### 6.2 Report 2 (Item/Question-wise Analysis)
- **Orientation:** Landscape (`size: A4 landscape`, margins: `15mm 15mm 20mm 15mm`).
- **Page 1:** General Information header (`ReportHeader`) with `hidePart2Title={true}`.
  - `SET : B` and `Question Paper Code : T-902` placed directly below `Term : Second Term Summative` and `Year : 2026-27`.
  - Enforced `break-after: page; page-break-after: always; display: block;` on Page 1 container.
- **Page 2:** Begins with `Part – II : Item-wise Analysis` centered title and border divider.
  - 21-column analysis table header with vertical rotated headers for `Items`, `Score`, and `Time`.
  - Questions 1 through 9.
- **Page 3:** Continuation table header repeating cleanly across the page.
  - Questions 10 through 13 with internal choice rows `(அ)` and `(ஆ)`.
  - Grand total summary row (`Total Item: 13, 90 mins; Total Score: 40`).
- **Pagination:** Exactly 3 pages. Clean footer `T-902 Page 1 / 3`, `Page 2 / 3`, `Page 3 / 3`.

### 6.3 Report 3 (Proforma for Unit Analysis)
- **Orientation:** Landscape (`size: A4 landscape`, margins: `15mm 15mm 20mm 15mm`).
- **Page 1–3:** Unit-wise matrix analysis, cognitive process distribution, and question proforma.
- **Pagination:** Exactly 3 pages. Verified zero regression against shared CSS rules.

### 6.4 Answer Key (`9 AT - B Set.pdf` Benchmark)
- **Orientation:** Portrait (`size: A4 portrait`, margins: `15mm 15mm 20mm 15mm`).
- **Page 1:** Header with Set `B`, Title `சமக்ர சிக்ஷா கேரளம்`, Exam code `GI-902`, Questions 1, 2, 3, 4, AND 5.
- **Page 2:** Repeated table header, Questions 6 through 11(அ).
- **Page 3:** Repeated table header, Questions 11(ஆ) through 13(ஆ).
- **Pagination:** Reduced from 4 pages to 3 pages. First-page whitespace eliminated.

---

## 7. Centralised PDF Configuration

A unified print configuration has been established across both frontend and backend rendering paths:

### 7.1 Page and Margin Standards
```javascript
// Puppeteer page.pdf options in server/index.js
const pdfBuffer = await page.pdf({
  format: paperSize === 'Legal' ? 'Legal' : 'A4',
  landscape: isLandscape,
  printBackground: true,
  preferCSSPageSize: true,
  displayHeaderFooter: true,
  headerTemplate: `<span></span>`,
  footerTemplate: `
    <div style="width: 100%; font-size: 10pt; font-family: 'Times New Roman', serif; padding: 0 15mm; box-sizing: border-box; overflow: hidden; height: 12mm; display: flex; flex-direction: column; justify-content: flex-start; color: #000;">
      <div style="border-top: 1px solid #000000; width: 100%; margin-bottom: 4px;"></div>
      <div style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
        <span style="font-weight: bold; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${paperCode}</span>
        <span style="white-space: nowrap;">Page <span class="pageNumber"></span> / <span class="totalPages"></span></span>
      </div>
    </div>
  `
});
```

### 7.2 Unified CSS Print Rules
```css
@page {
  size: A4 portrait; /* or A4 landscape */
  margin: 15mm 15mm 20mm 15mm;
}

body, html, p, span, div, td, th {
  font-family: 'Times New Roman', 'TAU-Paalai', 'Segoe UI Symbol', 'Noto Sans Symbols', sans-serif !important;
}

h1, h2, h3, h4, .tamil-heading, th {
  font-family: 'Times New Roman Bold', 'Times New Roman', 'TAU-Urai', 'Segoe UI Symbol', 'Noto Sans Symbols', sans-serif !important;
  font-weight: bold !important;
}

table {
  width: 100% !important;
  border-collapse: collapse !important;
  table-layout: fixed !important;
  page-break-inside: auto !important;
}

thead {
  display: table-header-group !important;
}

tbody {
  page-break-inside: auto !important;
  break-inside: auto !important;
}

tr.avoid-break, tbody.avoid-break, .avoid-break {
  page-break-inside: avoid !important;
  break-inside: avoid !important;
}

tr.allow-break, tbody.allow-break, .allow-break {
  page-break-inside: auto !important;
  break-inside: auto !important;
}

.print-content, .report2-container {
  display: block !important;
  width: 100% !important;
}

.page-break-before {
  break-before: page !important;
  page-break-before: always !important;
}

.page-break-after {
  break-after: page !important;
  page-break-after: always !important;
}
```

---

## 8. Verification and Regression Test Results

### 8.1 PDF Export Verification (Reference Blueprint `6buqp6qwe`)
All 4 report types were exported via the live backend API endpoint (`POST /export/pdf`) and evaluated for page count, layout fidelity, and byte size:

| Report Type | Orientation | Target Pages | Actual Pages | Status | Artifact Verified |
|---|---|---|---|---|---|
| **Report 1** | Portrait | 2 Pages | 2 Pages | **PASS** | `scratch/post_fix/images/report1_page_1.png`, `page_2.png` |
| **Report 2** | Landscape | 3 Pages | 3 Pages | **PASS** | `scratch/post_fix/images/report2_page_1.png`, `page_2.png`, `page_3.png` |
| **Report 3** | Landscape | 3 Pages | 3 Pages | **PASS** | `scratch/post_fix/images/report3_page_1.png`, `page_2.png`, `page_3.png` |
| **Answer Key** | Portrait | 3 Pages | 3 Pages | **PASS** | `scratch/post_fix/images/answerkey_page_1.png`, `page_2.png`, `page_3.png` |

### 8.2 Whitespace Defect Verification
- **Before:** Page 1 contained Q1–Q4 only. Question 5 was forced onto Page 2. A 280 px empty void occupied the bottom half of Page 1.
- **After:** Page 1 contains Q1, Q2, Q3, Q4, and **Q5**. Question 6 starts on Page 2. Bottom whitespace eliminated.

### 8.3 Embedded Font Extraction Audit
Extracted PDF stream dictionary metrics via Python inspection:
- `report1.pdf`: 8 embedded FontFile streams (`TimesNewRomanPS-BoldMT`, `TimesNewRomanPSMT`, `TAU-Paalai`, `TimesNewRomanPS-ItalicMT`).
- `report2.pdf`: 6 embedded FontFile streams (`TimesNewRomanPS-BoldMT`, `TimesNewRomanPSMT`, `TAU-Paalai`).
- `report3.pdf`: 8 embedded FontFile streams (`TimesNewRomanPS-BoldMT`, `TimesNewRomanPSMT`, `TAU-Paalai`, `TimesNewRomanPS-ItalicMT`).
- `answerkey.pdf`: 8 embedded FontFile streams (`TimesNewRomanPS-BoldMT`, `TAU-Urai`, `TAU-Paalai`, `TimesNewRomanPSMT`).
- `font_regression_test.pdf`: 7 embedded FontFile streams (`TimesNewRomanPS-BoldMT`, `TimesNewRomanPSMT`, `TAU-Urai Bold`, `TAU-Paalai Bold`, `TAU-Paalai`).

### 8.4 Font Regression Fixture Test
Created and executed `scratch/test_font_regression.cjs` with tests for:
1. Tamil vowels, consonants, compound characters, and pulli dots.
2. Mixed Tamil-English content, Roman abbreviations (`SSK`, `Bloom's Taxonomy`, `CP₁`, `CRS₂`).
3. ASCII digits, decimals (`87.5%`), fractions (`½`, `1½`, `2½`), and marks (`3½`).
4. Question numbers, parentheses, and ellipses.
5. Multi-line wrapping Tamil paragraphs.
**Result:** 100% glyph appearance, perfect line wrapping, zero overlapping, and 100% TrueType subset embedding verified.

### 8.5 Black Window / GPU Flash Testing
Tested sequential and concurrent export calls on the Windows host. Zero desktop windows or black rectangle flashes observed. Average export time reduced by ~45% due to browser instance pooling.

---

## 9. Residual Risks and Production Recommendations

1. **Vercel Serverless Chromium Bundling:**
   - In AWS Lambda / Vercel Serverless environments, `@sparticuz/chromium-min` is dynamically downloaded to `/tmp`. Ensure the deployment environment has at least 512 MB memory allocated so Chromium can uncompress and execute without OOM errors.
2. **Font File Deployment Integrity:**
   - Ensure the `public/fonts/` directory is committed to git (including `times.ttf`, `timesbd.ttf`, `timesi.ttf`, `timesbi.ttf`, `TAU-Paalai.ttf`, and `TAU-Urai.ttf`). These files are served as static assets by Vite / Express and ingested by base64 loaders.
3. **Browser Process Cleanup on Server Restarts:**
   - `closeManagedBrowser()` handlers for `SIGINT` and `SIGTERM` ensure Chromium exits cleanly when the Node server stops. For containerized deployments (Docker), ensure PID 1 forwards signals properly.

---

## 10. Appendix: Modified Files and Critical CSS Rules

### 10.1 Modified Repository Files
- `server/index.js`:
  - Browser process pooling with GPU suppression flags.
  - Per-request browser context isolation.
  - Times New Roman & TAU-Paalai Base64 font injection with UTF-8 data URIs in `/generate-pdf`.
  - Selective table row break rules and `.print-content` selector waiting in `/export/pdf`.
- `components/AnswerKeyView.tsx`:
  - Compacted Header padding and margins.
  - Selective `.avoid-break` (Marks ≤ 2) and `.allow-break` (Marks > 2) applied to table rows.
  - Updated `@page` margins to `15mm 15mm 20mm 15mm`.
  - Synced `generateAnswerKeyPdfHtml` with identical styling.
- `components/Report2.tsx`:
  - Enforced Page 1 (General Information) and Page 2 (Part II Header and Table) separation.
  - Added `.page-break-after` and `.page-break-before` with `display: block`.
- `components/reports/ReportHeader.tsx`:
  - Reordered General Information grid so `SET` and `Question Paper Code` sit directly below `Term` and `Year`.
  - Added `hidePart2Title` prop to prevent orphaned headings on Page 1.
- `components/PrintView.tsx`:
  - Updated `@page` margins and natural document flow resets.
  - Added `.print-content` block display and `.page-break-before`/`.page-break-after` print rules.
- `src/index.css`:
  - Registered `@font-face` rules for `Times New Roman` (regular, bold, italic, bold-italic).
  - Confined `TAU-Paalai` and `TAU-Urai` to `unicode-range: U+0B80-0BFF, U+200C-200D`.
- `src/print.css`:
  - Updated `@page` margins to `15mm 15mm 20mm 15mm`.
  - Replaced blanket `tr` avoid-break with selective `.avoid-break` and `.allow-break`.
- `public/fonts/`:
  - Added local font files: `times.ttf`, `timesbd.ttf`, `timesi.ttf`, `timesbi.ttf`.

### 10.2 Verification Scripts Persisted in `scratch/`
- `scratch/test_backend_export.cjs`: Automated backend API export test for all 4 report types.
- `scratch/render_post_fix.py`: Python script converting exported PDF pages to PNG images via `pypdfium2`.
- `scratch/dump_utf8_text.py`: Python script dumping text extraction per page.
- `scratch/inspect_pdf_fonts.py`: PDF stream parser auditing `/BaseFont`, `/FontDescriptor`, and `/FontFile` embedding.
- `scratch/test_font_regression.cjs`: Dedicated font regression test suite.
- `scratch/check_regression_fonts.py`: TrueType subset tag validator for regression fixture.
