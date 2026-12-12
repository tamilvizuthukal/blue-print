# Question Paper Design Ideas & Learned Playbook

This living knowledge base records layout conventions, typography refinements, and design improvements learned from existing `.designcraft`, `.pdf`, and `.txt` question papers. Always update this file (or run `scripts/learn_from_qp.py`) when discovering new patterns or receiving user feedback.

## 1. Typography & Font Rules
- **Tamil Body Text**: Always prefer **`TAU-Paalai`** at **`14 pt`** (leading `19 pt`) per user preference; fall back to `13 pt` only if compacting dense multi-page high-school papers is explicitly requested.
- **Tamil Headings / School Title**: **`TAU-Marutham Bold`** (`14–15 pt`).
- **Tamil Section Instructions**: **`TAU-Urai Bold`** (`12.5–13 pt`, hanging indent `14 pt`, right-aligned tab stop for marks).
- **Numerals, Punctuation & English**: Always attach a **GREP Character Style** (`Times New Roman`, regex `[A-Za-z0-9.,;:()/%!@#&*-_=+*^#$×÷\\[\\]]+`) so question numbers (`1.`), marks (`(5 × 2 = 10)`), years (`2026-27`), and English terms look crisp alongside TAU Tamil glyphs.

## 2. Class-Band Layout Presets
- **LP (Std 1–4)**:
  - Default **A5** (`148 × 210 mm`, `419.53 × 595.28 pt`) or **A4** when picture-heavy.
  - Generous blank writing lines (`______`) after each question for students writing directly on the paper.
  - Rounded header box (`gonzaga_box`) with `பெயர் : _________`, `வகுப்பு : X`, `மதிப்பெண் : 60`, and top-right `[ A ]` / `[ B ]` Set box.
- **UP (Std 5–7)**:
  - **A4** (`210 × 297 mm`, `595.28 × 841.89 pt`), `14 pt` `TAU-Paalai` body, clear section grouping (`I.`, `II.`, `III.`), match columns aligned with clean tab stops.
- **HS & HSS (Std 8–12 / SSLC)**:
  - **A4**, structured Roman numeral parts (`I.` to `V.`), optional `குறிப்புகள் :` bordered notes box on Page 1, `நேரம்` + `சிந்தனை நேரம் : 15 நிமிடம்` + `மதிப்பெண்` + `வகுப்பு`, centered `(அல்லது)` choice dividers, `T-XXXX   1/N` or `- 1 -` footer.

## 3. Structural & Visual Ideas to Apply Automatically
1. **Inline Reflowing Boxes (`borderOn` + `shadingOn`)**: Use paragraph borders with rounded corners and subtle `4%` shading for Word Banks (`[...]`), `குறிப்புகள்` boxes, and Activity boxes instead of static floating rectangles that collide with text when questions reflow.
2. **2-Column MCQ Grid**: Automatically pair 4 options (`அ)`, `ஆ)`, `இ)`, `ஈ)` or `a)`, `b)`, `c)`, `d)`) onto 2 rows using a `50%` content-width left tab stop (`contentWidth * 0.52`).
3. **Aligned Match-the-Following**: When lines contain `left - right` or `left — right` under a Match (`பொருத்துக` / `இணைத்து எழுதுக`) section, align the `-` separator and right column cleanly at fixed tab stops (`38%` and `44%` of content width).
4. **Zero-Overset Auto-Pagination & No Blank/Ornament-Only Pages (`காலி பக்கத்தில் எதையும் அமைக்க வேண்டாம்`)**: After inserting all question text, check `story.get` for `overset`. Automatically add pages and thread text frames (`text.thread`) only when real content overflows, never create blank pages, and if only the end ornament spills onto a trailing page, compact spacing slightly so it fits cleanly on the preceding page. Also fit the Page 1 `குறிப்புகள்:` box with `object.fit fitFrameToContent` (`inset: [6, 9, 6, 9]`, `spaceAfter: 0` on last bullet) so zero empty padding is wasted at the bottom.
5. **Never Orphan or Split Section Instructions (`வினா பிரிவின் குறிப்புகள் தனியாக வரக்கூடாது`)**: Always set `keepWithNext: 1`, `keepLinesTogether: true`, and `keepAllLines: true` on `01 Section_Header`, `QP_Instruction`, `QP_SubInstruction`, `QP_QuestionNoteHeading`, and `QP_NoteHeading` so section instructions and note headings never appear alone at a page bottom or split across a page break without their first question/item.
6. **Never Leave a Single Line of a Question Alone on a Page (`வினாவில் ஒரு வரி மட்டும் ஒரு பக்கத்தில் வரக்கூடாது`)**: Always set `keepLinesTogether: true`, `keepFirst: 2`, and `keepLast: 2` on `02 Question_Content`, `02 Question_Internal_chooise`, `06 Poem_Quote`, and `QP_Body` (plus `keepWithNext: 1` on stem questions followed by subquestions/options/poems) so if only 1 line of a question fits on a page, the question moves cleanly to the next page.
7. **Standard Exam Folder Hierarchy (`question txt` -> `<Exam Name>/{A,B,C}/{8,9,10}/{Tamil AT,Tamil BT}`)**: Keep source `.txt` files in `D:\DesignCraft-QP\question txt\` and run `scripts/organize_exam.py` to output `.designcraft` + `.pdf` into `<Exam Name>\<Set>\<Class>\<Subject>\` with all `.png` images removed.
6. **Dual-Language & Subject Adaptability**:
   - Maths / Science: preserve equations cleanly; support `[MATH: latex]` via DesignCraft `math.insert`!
   - English QPs: switch primary font to `Times New Roman` (`12–13 pt`) with `Bold` section headers and `2-column` / `boxed` comprehension blocks.

## 4. Continuous Training Log

- **[2026-12-05 08:03] (feedback)**: On A5 Gonzaga header boxes, set first tab inside header to cw-12pt and limit name blank to 17 underscores; set QP_Instruction first tab stop to 28pt so Roman numerals III./IV. never overflow into the right-aligned mark tab.

- **[2026-12-05 08:33] (feedback)**: Extracted Samagra Shiksha Kerala HS INDD standards (Std 8-10 AT/BT): 20mm top/bottom & 15mm left/right A4 margins (510.24pt content width); Times New Roman GREP character style for all digits/English; 01 Section_Header (TAU-Paalai 14pt), 02 Question_Content (13pt justified, 28.35pt hanging indent), 02 Question_Internal_chooise (56pt indent), 03 Answer_Option (4-tab 2-col grid); top-left/right solid black Set & Code badges; rounded 8.5pt Notes box; A-Master running header hidden on Page 1 via [Paper] mask; and 1/N footer.

- **[2026-12-05 08:38] (feedback)**: Use 03 Answer_Option 2-column grid only for short MCQ options (<=30 chars); route long statement options, sub-questions ending with (marks), and single alternatives before (அல்லது) to 02 Question_Internal_chooise; use U+2022 bullet in Times New Roman GREP to guarantee zero missing-glyph boxes.

- **[2026-12-08 22:32] (feedback)**: Join split Roman numeral section lines (II./III./IV./V.) with trailing (N x M = T) marks; use soft line break before right-aligned marks when heading+marks > 77 chars; support 2-column match_subpair (அ..ஈ + 1..4), non-bulleted Page-1 குறிப்புகள் lines, and indented Q-level குறிப்பு bullets at TAU-Paalai 14pt/18pt leading.

- **[2026-12-08 22:34] (feedback)**: வினா பிரிவின் குறிப்புகள் தனியாக வரக்கூடாது: enforce keepWithNext=1, keepLinesTogether=true, keepAllLines=true on 01 Section_Header, QP_Instruction, QP_SubInstruction, QP_QuestionNoteHeading, and QP_NoteHeading so section instructions never orphan or split across pages.

- **[2026-12-08 22:41] (feedback)**: காலி பக்கத்தில் எதையும் அமைக்க வேண்டாம் (never leave blank or ornament-only trailing pages; tighten spacing if <=24 chars spill); fit Page-1 குறிப்புகள் box with object.fit fitFrameToContent + inset [6,9,6,9] + spaceAfter=0 on final bullet for exact symmetric bottom padding.

- **[2026-12-08 22:43] (feedback)**: வினாவில் ஒரு வரி மட்டும் ஒரு பக்கத்தில் அமையும் சூழல் வந்தால் அதை அடுத்தப் பக்கத்திற்கு அமைக்கவேண்டும்: enforce keepLinesTogether=true, keepFirst=2, keepLast=2 on 02 Question_Content, 02 Question_Internal_chooise, 06 Poem_Quote, and QP_Body, plus keepWithNext=1 on stem questions followed by subquestions/options/poems.

- **[2026-12-09 08:01] (feedback)**: Pages 2+ Top Horizontal Rule & Breathing Room: add a 1.0pt [Black] horizontal rule on A-Master at y=46.5pt (0.75pt at y=26pt for dash_page), masked on Page 1 via [Paper] cover rect, and start Page 2+ body frames at y=62.0pt (15.5pt gap below rule) / y=38.0pt (12pt gap) so questions never crowd the top rule.

- **[2026-12-09 08:29] (feedback)**: Section Instructions Bold Font Rule: format all section header instructions starting with I., II., III., IV., V. (01 Section_Header, QP_Instruction, QP_SubInstruction) in TAU-Marutham Bold (E:\Tamil Vizuthukal App\blueprint V2\public\fonts\TAU-Marutham Bold.ttf) with Times New Roman Bold GREP character style for Roman numerals, numbers, and marks.

- **[2026-12-11 09:00] (feedback)**: 2-Column Bio/Catalog Box (நூலடைவு, தன்விவரப்பட்டியல், நிகழ்ச்சி நிரல்): format key-value pairs in two aligned columns with - or : in the middle inside a rounded 8.5pt merged-border 07 Bio_Box (dynamic sep_tab & val_tab + hanging indent so multi-line values wrap cleanly under column 2).

- **[2026-12-11 09:00] (feedback)**: Word Sun (சொற்சூரியன்) Diagram: render radial4, tree3, and radial6 Word Sun questions as grouped vector diagrams (rounded 10pt [Paper]-filled boxes + 0.9pt curved-arrowhead lines) anchored inline below the question stem (keepWithNext=1, QP_WordSun_Holder leading=auto), matching D:\\DesignCraft-QP\\assets\\Summative II - 2026.

- **[2026-12-11 09:13] (feedback)**: பகுதி குறிப்புகள் தனியாக வரக்கூடாது + வினாக்கள் பிரிந்து வரக்கூடாது + அதிக காலி இடம் அமைக்கூடாது: enforce keepAllLines=true on question/poem/bio/body styles and chain keepWithNext=1 across whole question groups (<=16 paras / <=1150 chars); run adaptive spacing compaction + non-final-frame verticalJustification=justify (paragraphSpacingLimit=32pt) via _measure_page_gaps so non-final pages never end with large empty gaps.

- **[2026-12-11 09:22] (feedback)**: வாழ்க்கைக் குறிப்பு Box Rule (09 Bio_Paragraph_Title + 09 Bio_Paragraph_Body): place வாழ்க்கைக் குறிப்பு prose questions inside a rounded merged-border box with increased left/right indents (54pt / 26pt) and centered bold 'வாழ்க்கைக் குறிப்பு' (TAU-Marutham Bold) on the first line inside the box.

- **[2026-12-11 09:22] (feedback)**: Section Header 2-Line Mark Tab Rule (9 tamil at.pdf 100% match): only insert soft line break before right-aligned (marks) when the last wrapped line would collide with marks (> 60 chars), keeping (N x M = T) right-aligned on line 2 cleanly.

- **[2026-12-11 14:15] (feedback)**: Mandatory Even-Page Duplex Rule & Post-Build Merge Prompt (வினாத்தாள், விடைத்தாள் 2, 4, 6 பக்கங்கள் மட்டுமே + மெர்ஜ் கேள்வி): Both Question Papers (.designcraft/.pdf) and Answer Keys (*_AnswerKey.pdf) MUST ONLY end on an even page count (2, 4, 6...). Whenever either ends on an odd page count (1, 3, 5...), automatically append 1 completely empty page (no A-Master header/footer via layout.pages.insert parent=null) so it becomes even/duplex-ready. After QP generation finishes, ask the user whether to merge Question Papers and Answer Keys ('வினாத்தாள்களையும் விடைத்தாள்களையும் மெர்ஜ் செய்து அமைக்க வேண்டுமா?'); if Yes, combine all matched (QP + AnswerKey) pairs in Set -> Class -> Subject order into a single Master PDF (<Exam>_Merged_All.pdf).

- **[2026-12-11 14:45] (feedback)**: Normal Poem Line Spacing & Compact அகரவரிசை Word Lists (பாடல் வரிகள் சாதாரண இடைவெளி + அகரவரிசை கீழ் இடைவெளி குறைப்பு): Group consecutive 06 Poem_Quote lines with soft line breaks (\u2028) at compact normal verse leading (body_leading - 1.5 pt, e.g. 16.5 pt) so vertical justification never stretches gaps between poem lines. Attach single-line அகரவரிசை word lists (and 2-line verse continuations) directly to the stem with \u2028 and align=left (plus tighten spaceAfter/spaceBefore to 0.5 pt for bulleted அகரவரிசை items and cap verticalJustification paragraphSpacingLimit at 6.0 pt).
