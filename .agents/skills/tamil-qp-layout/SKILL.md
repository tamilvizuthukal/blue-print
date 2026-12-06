---
name: tamil-qp-layout
description: Samagra Shiksha Tamil Question Paper (A4) layout, font pairing (TAU-Urai headings, TAU-Paalai 14pt body, Times New Roman English/numbers/codes), hanging-indent geometry for questions/MCQs/match-pairs/poems/internal-choice, right-aligned section marks formula, notes box, and footer specification. Use whenever designing, generating, validating, or updating Tamil question paper HTML, CSS, PDF, or Word outputs.
---

# Tamil Question Paper Layout & Indentation Skill

This skill codifies the exact layout, typography, indentation, marks alignment, and notes-box rules derived from the Samagra Shiksha Kerala Tamil Question Paper reference standard.

## 1. Page Geometry & Margins (A4 Portrait)
- **Page size**: `210mm × 297mm` (A4 Portrait)
- **Margins**: Top `14mm–15mm`, Right `15mm`, Bottom `14mm–15mm`, Left `15mm`
- **Printable content width**: `180mm`

## 2. Font Pairing Rules (Mandatory)
- **Board / Exam / Subject Headings**: `TAU-Urai` (Bold) for Tamil headings; `Times New Roman` (Bold) for English subtitles (`First Term Evaluation`, `First Language - Tamil Paper I`).
- **Tamil Body, Notes (`குறிப்புகள்`), Section Instructions, Questions & Options**: `TAU-Paalai`, `14pt` (line-height `1.5–1.6`).
- **Numbers, Latin Letters, Paper Codes, Marks Formulas, Page Numbers**: `Times New Roman` (`.qp-english`).
  - Question numbers (`1.`, `2.`, … `17.`)
  - Marks formulas (`2x1=2`, `3x2=6`, `5 x 3=15`, `3 x 4=12`, `1 x 5= 5`)
  - Inline numbers/English inside Tamil sentences (e.g., `15 நிமிடம்`, `(AT)`)
  - Footer paper code (`A-T 1002` / `T-912`) and page fraction (`1/3` or `Page 1 / 3`)

## 3. Header & Metadata Block (Page 1)
- **Top Corner Badges**:
  - Left: Solid black rectangular badge (`#000` bg, `#fff` bold `Times New Roman`) for Set (`A`).
  - Right: Solid black rectangular badge (`#000` bg, `#fff` bold `Times New Roman`) for Paper Code (`T 1002`).
- **Center Headings**: Board name (`சமக்ர சிக்‌ஷா கேரளம்` — with ZWNJ `\u200C` between `க்` and `ஷா`), Exam Term (`முதல் பருவ மதிப்பீடு ...` / English line), Medium/Paper (`தமிழ் (AT)`), Sub-title (`தமிழ் முதல் தாள்` / `( First Language -Tamil Paper I )`).
- **Metadata Row**:
  - Left: `வகுப்பு : 10`
  - Right: `நேரம் : 1 1/2 மணி` and `மதிப்பெண் : 40`

## 4. Notes Box (`குறிப்புகள்`)
- **Container**: `0.25mm solid #000` border, square corners (`border-radius: 0`), padding `2mm 3mm`.
- **Title**: `குறிப்புகள்` / `குறிப்புகள்:` in bold `TAU-Paalai`.
- **Bullets**: Hanging indent (`padding-left: 5mm`) with `◆` (`\25C6`) or `•` at `left: 0`, so wrapped lines align cleanly under the text start. Font: `TAU-Paalai` with `Times New Roman` for numbers.

## 5. Section Headers & Right-Aligned Marks Formula
- **3-Column Grid** (`grid-template-columns: 6mm minmax(0, 1fr) auto; column-gap: 2mm`):
  1. **Col 1**: Roman numeral (`I.`, `II.`, `III.`, `IV.`, `V.`) in `Times New Roman` bold (if present). Never duplicate the Roman numeral or range prefix inside the instruction text.
  2. **Col 2**: Section instruction in `TAU-Paalai` bold, justified.
  3. **Col 3**: Right-aligned marks formula (`2x1=2`, `4 × 1 = 4`, etc.) in `Times New Roman` bold, `white-space: nowrap`.

## 6. Question & Sub-Item Indentation Rules
- **Question Block** (`grid-template-columns: 7.5mm 1fr auto`):
  - **Left Gutter (`7.5mm`)**: Question number (`1.`, `10.`, `17.`) in `Times New Roman` bold. All wrapped lines of the question body align at `7.5mm` (true hanging indent).
  - **Right Column**: Question mark `(1)`, `(6)` in `Times New Roman` / `TAU-Paalai`, `padding-left: 2mm`, `white-space: nowrap`.
- **2-Column MCQ Options (`1.`, `2.`)**:
  - Indented `10mm–12mm` under the question body (`grid-template-columns: 1fr 1fr; column-gap: 4mm`).
  - Each option uses a `6mm` label column (`அ)`, `ஆ)`, `இ)`, `ஈ)`) + `1fr` text column.
- **Stacked MCQ / Statement Options (`5.`)**:
  - Indented `10mm–12mm` under the question body (`grid-template-columns: 1fr`), each option with `6mm` hanging-indent label (`அ)`..`ஈ)`).
- **Match the Following (`3.`)**:
  - Indented under the question body (`margin-left: 10mm`): left column `அ)`..`ஈ)` + item, right column `- <match>` aligned vertically.
- **Word List / Sub-Hints (`7.`, `16.`)**:
  - Indented `8mm–10mm` below the stem (e.g., `பரி, கூற்று, கேளிர், துயர்` or `குறிப்புகள் ( தொன்மை - இலக்கிய வளம் ... )`).
- **Poem Stanza (`10.`, `15.`)**:
  - Indented `10mm–12mm` below the stem, preserving line breaks, with poet attribution (`- பாரதிதாசன்.`) right-aligned or indented below.
- **Internal Choice (`15.`, `16/17` style)**:
  - Stem prompt: `ஏதேனும் ஒன்றிற்கு மட்டும் விடையளிக்கவும்.`
  - Option A (`grid-template-columns: 7mm 1fr`): `அ)` + question text (or `வினா` placeholder if empty).
  - Centered separator: `(அல்லது)` in bold.
  - Option B (`grid-template-columns: 7mm 1fr`): `ஆ)` + question text (or `வினா` placeholder if empty).

## 7. Footer (Every Page)
- Top border `0.25mm solid #000`, `padding-top: 1.2mm`.
- **Flex 2-column layout** (`justify-content: space-between`):
  - **Left**: Paper Code (`A-T 1002` / `T-912`) in `Times New Roman`.
  - **Right**: Page fraction (`1/3` or `Page 1 / 3`) in `Times New Roman`.
  - Do **not** print `GENERAL SET` or any set label in the footer.

## 8. Python Layout Spec Helper
Run `python scripts/qp_layout_spec.py --json` to inspect or export the exact geometry, font, and indentation tokens for Python PDF/Word/HTML generators.
