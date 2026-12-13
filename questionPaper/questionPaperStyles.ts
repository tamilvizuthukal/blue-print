/**
 * questionPaper/questionPaperStyles.ts
 * ---------------------------------------------------------------------------
 * The only stylesheet for the question paper. It is generated from the layout
 * so the browser preview, the print view and the Puppeteer export cannot drift
 * apart, and it is fully scoped: every selector starts with `.qp-` and no bare
 * element selector is ever emitted (the old global `body { font-family }` and
 * `.pdf-page { overflow: hidden }` rules caused silent font/pagination bugs).
 */

import type { PageGeometry, QuestionPaperLayout } from './layoutTypes';
import { TIMES_NEW_ROMAN } from './typography';

export interface StyleOptions {
  /** Adds preview-only chrome (shadow, gaps, zoom). Never used when printing. */
  screenPreview?: boolean;
  /** Zoom factor for the screen preview. */
  previewZoom?: number;
}

export function buildQuestionPaperCss(
  layout: QuestionPaperLayout,
  geometry: PageGeometry,
  options: StyleOptions = {}
): string {
  const { screenPreview = false, previewZoom = 1 } = options;
  const t = layout.typography;
  const m = layout.margins;

  const pageBox = `
  width: ${geometry.pageWidthMm}mm;
  height: ${geometry.pageHeightMm}mm;
  padding: ${m.top}mm ${m.right}mm ${m.bottom + geometry.footerHeightMm}mm ${m.left}mm;
  box-sizing: border-box;
`;

  return `
.qp-root {
  --qp-tamil: '${t.bodyFontFamily}', 'Noto Serif Tamil', serif;
  --qp-heading: '${t.headingFontFamily}', '${TIMES_NEW_ROMAN}', serif;
  --qp-english: '${t.englishFontFamily}', serif;
  --qp-body-size: ${t.bodyFontSize}pt;
  --qp-heading-size: ${t.headingFontSize}pt;
  --qp-line-height: ${t.bodyLineHeight};
  font-family: var(--qp-tamil);
  font-size: var(--qp-body-size);
  line-height: var(--qp-line-height);
  color: #000;
  background: #fff;
  text-align: left;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.qp-root .qp-english { font-family: var(--qp-english); }
.qp-root .qp-tamil { font-family: var(--qp-tamil); }
.qp-root .qp-tamil-bold,
.qp-root .qp-heading { font-family: var(--qp-heading); font-weight: 700; }
/* The box-sizing reset used to require a nested .qp-root descendant, which never
   matched: bordered and padded blocks such as .qp-notes then overflowed the
   right margin by their padding plus border. */
.qp-root *, .qp-root *::before, .qp-root *::after { box-sizing: border-box; }
.qp-page {
  position: relative;
  display: flex;
  flex-direction: column;
  background: #fff;
  overflow: hidden;
  break-after: page;
  page-break-after: always;
${pageBox}}
.qp-page:last-child { break-after: auto; page-break-after: auto; }
.qp-page__body { flex: 0 0 auto; width: 100%; }
.qp-page__footer {
  position: absolute;
  left: ${m.left}mm;
  right: ${m.right}mm;
  bottom: ${m.bottom}mm;
  height: ${geometry.footerHeightMm}mm;
  width: auto;
}

/* ---------------------------------------------------------------- blocks */
.qp-block { width: 100%; }
.qp-block[data-kind='question'] {
  display: grid;
  grid-template-columns: 7.5mm minmax(0, 1fr);
  column-gap: 0;
  align-items: start;
  text-align: justify;
}
.qp-block[data-kind='question'] > .qp-q__number { text-align: left; font-family: var(--qp-english); font-weight: 700; }
.qp-block[data-kind='question'] > .qp-q__marks { text-align: left; padding-left: 2mm; font-family: var(--qp-english); font-style: normal; white-space: nowrap; }
.qp-q__body { min-width: 0; text-align: justify; }
.qp-q__stem > p:first-child, .qp-q__body > p:first-child { margin-top: 0; }
.qp-q__stem p, .qp-q__body p { margin: 0 0 1mm 0; }
.qp-root [data-word], .qp-root [data-type], .qp-root .tamil-spelling-highlight, .qp-root .tamil-usage-highlight, .qp-root .tamil-alert-highlight, .qp-root .tamil-grammar-highlight, .qp-root mark,
.qp-root .qp-q__body span, .qp-root .qp-q__body font, .qp-root .qp-option span, .qp-root .qp-option font {
  background: transparent !important;
  background-color: transparent !important;
  color: inherit !important;
  border-bottom: 0 !important;
  text-decoration-color: currentColor !important;
}
.qp-root [data-word], .qp-root [data-type], .qp-root .tamil-spelling-highlight, .qp-root .tamil-usage-highlight, .qp-root .tamil-alert-highlight, .qp-root .tamil-grammar-highlight, .qp-root mark {
  font-weight: inherit !important;
  text-decoration: none !important;
  padding: 0 !important;
}
.qp-q__stem ul, .qp-q__stem ol { margin: 0 0 1mm 6mm; padding-left: 4mm; }
.qp-q__stem img, .qp-q__body img { max-width: 100%; height: auto; }
.qp-q__continued { font-style: italic; margin-bottom: 1mm; }
.qp-q__choice-prompt { font-weight: 400; margin-bottom: 1.8mm; }
.qp-q__choice { display: grid; grid-template-columns: 8.5mm minmax(0, 1fr); column-gap: 1.5mm; margin-left: 2mm; align-items: start; text-align: justify; }
.qp-q__choice .qp-option-label { font-weight: 400; }
.qp-q__choice-text { min-width: 0; }
.qp-q__choice-or { text-align: center; font-weight: 700; margin: 1.2mm 0; }
.qp-assertion-grid { display: grid; grid-template-columns: 20mm 4mm minmax(0, 1fr); row-gap: 1.5mm; align-items: start; margin: 1mm 0 2mm 0; text-align: justify; }
.qp-assertion-label { font-weight: 400; text-align: left; white-space: nowrap; }
.qp-assertion-colon { font-weight: 400; text-align: center; }
.qp-assertion-text { min-width: 0; text-align: justify; }
.qp-block[data-kind='question'].qp-q--continuation { grid-template-columns: 7.5mm minmax(0, 1fr); }
.qp-q--continuation > .qp-q__body { grid-column: 2; min-width: 0; }
.qp-structured-prompt { display:flex; flex-wrap:wrap; align-items:baseline; gap:2mm; margin:0 0 2mm; text-align:left; }
.qp-structured-prompt strong { font-weight:700; }
.qp-structured-prompt span { white-space:pre-wrap; }
.qp-structured-match { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:6mm; margin-top:1.5mm; text-align:left; }
.qp-structured-match__column { min-width:0; }
.qp-structured-match__column h4 { margin:0 0 1mm; padding-bottom:1mm; border-bottom:.2mm solid #777; font-weight:700; }
.qp-structured-match__row { display:grid; grid-template-columns:7mm minmax(0,1fr); gap:1mm; align-items:start; padding:.7mm 0; }
.qp-structured-match__row b { font-weight:400; }
.qp-structured-match__row span { white-space:pre-wrap; overflow-wrap:anywhere; }
.qp-structured-match--rows { display:block; }
.qp-structured-match--rows .qp-structured-match__pair { grid-template-columns:minmax(0,1fr) 6mm minmax(0,1fr); gap:1.5mm; align-items:start; }
.qp-structured-match__cell { display:grid; grid-template-columns:7mm minmax(0,1fr); gap:1mm; align-items:start; min-width:0; }
.qp-structured-match__dash { text-align:center; font-weight:400; }
.qp-structured-mcq { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); column-gap:6mm; row-gap:1.5mm; text-align:left; }
.qp-structured-mcq--single { grid-template-columns:minmax(0,1fr); }
.qp-structured-mcq__option { display:grid; grid-template-columns:7mm minmax(0,1fr); gap:1mm; align-items:start; break-inside:avoid; }
.qp-structured-mcq__option .qp-option-label { font-weight:400; text-align:left; }
.qp-structured-mcq__option span { white-space:pre-wrap; overflow-wrap:anywhere; }
.qp-structured-profile-box { border:1px solid #333; border-radius:2mm; padding:2.5mm 3.5mm; margin-top:1.5mm; break-inside:avoid; }
.qp-structured-profile-box--plain { border:0; padding:0; }
.qp-structured-profile-title { text-align:center; font-weight:700; margin-bottom:1.5mm; }
.qp-structured-profile { width:100%; text-align:left; }
.qp-structured-profile-row { display:flex; align-items:flex-start; gap:2mm; padding:1mm 0; break-inside:avoid; }
.qp-structured-profile-label { flex:0 1 auto; min-width:20%; max-width:35%; font-weight:700; text-align:left; white-space:pre-wrap; overflow-wrap:anywhere; word-break:break-word; }
.qp-structured-profile-colon { flex:0 0 auto; font-weight:700; text-align:center; }
.qp-structured-profile-val { flex:1 1 0%; min-width:0; white-space:pre-wrap; overflow-wrap:anywhere; }
.qp-structured-sun { display:block; width:100%; max-width:120mm; height:auto; margin:1mm auto; overflow:visible; break-inside:avoid; page-break-inside:avoid; }
.qp-structured-sun line { stroke:#111; stroke-width:1.5; }
.qp-structured-sun rect { fill:#fff; stroke:#111; stroke-width:1.5; }
.qp-structured-sun__center rect { stroke-width:2; }
.qp-structured-sun text { fill:#111; font-family:var(--qp-tamil); font-size:14px; }
@media(max-width:600px) { .qp-structured-match { grid-template-columns:1fr; gap:3mm; } }

/* ------------------------------------------------------------------- MCQ */
.qp-mcq { list-style: none; margin: 1mm 0 0 0; padding: 0; display: grid; row-gap: 1mm; }
.qp-mcq--grid { grid-template-columns: 1fr 1fr; column-gap: 4mm; }
.qp-mcq--stacked { grid-template-columns: 1fr; }
.qp-mcq__option { display: grid; grid-template-columns: 6mm minmax(0, 1fr); align-items: start; text-align: justify; }
.qp-mcq__option .qp-option-label { text-align: left; font-weight: 400; }
.qp-mcq--indented { margin-left: 5mm; }
.qp-mcq--indented .qp-mcq__option { column-gap: 2mm; break-inside: avoid; }
.qp-mcq--indented .qp-mcq__text { white-space: pre-wrap; }

/* --------------------------------------------------------------- section */
.qp-section__row { display: grid; grid-template-columns: 6.5mm minmax(0, 1fr) auto; align-items: start; column-gap: 1.5mm; font-family: 'TAU-Marutham', var(--qp-tamil); }
.qp-section__roman { grid-column: 1; grid-row: 1; font-family: var(--qp-english); font-weight: 700; width: auto; }
.qp-section__title { grid-column: 2; grid-row: 1; min-width: 0; font-family: 'TAU-Marutham', var(--qp-tamil); font-weight: 700; text-align: justify; }
.qp-section__rate { font-family: 'TAU-Marutham', var(--qp-tamil); font-weight: 700; font-style: normal; white-space: nowrap; }
.qp-section__total { grid-column: 3; grid-row: 1; align-self: end; font-weight: 700; font-family: var(--qp-english); font-style: normal; white-space: nowrap; text-align: right; }

/* ---------------------------------------------------------------- header */
.qp-header__codes { display: flex; justify-content: space-between; align-items: flex-start; }
.qp-code-box {
  background: #000;
  color: #fff;
  font-family: var(--qp-english);
  font-weight: 700;
  font-size: 1.05em;
  padding: 1mm 3.5mm;
  border-radius: 0;
  min-width: 8mm;
  text-align: center;
}
.qp-header__title {
  font-family: 'TAU-Marutham', 'TAU-Paalai', var(--qp-heading);
  font-weight: 700;
  font-size: 1.8em;
  line-height: 1.15;
  text-align: center;
  margin: 0.6mm 0 0 0;
  letter-spacing: 0.2px;
  -webkit-text-stroke: 0.25px currentColor;
  white-space: nowrap;
}
.qp-header__titles { text-align: center; margin-top: 0.6mm; }
.qp-header__term { font-size: 1.15em; font-weight: 700; line-height: 1.25; margin: 0; }
.qp-header__subject { font-size: 1.15em; font-weight: 700; line-height: 1.25; margin: 0.4mm 0 0 0; }
.qp-header__subject-en { font-family: var(--qp-english); font-size: 1.05em; font-weight: 700; line-height: 1.2; margin: 0.4mm 0 0 0; }
.qp-header__meta { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 1.5mm; font-weight: 400; font-style: normal; }
.qp-header__meta-block { line-height: 1.5; font-weight: 400; font-style: normal; }
.qp-header__meta-block--right { text-align: right; }

/* ----------------------------------------------------------------- notes */
.qp-notes { border: 0.3mm solid #111; border-radius: 2.5mm; padding: 2mm 3.5mm; font-size: 0.95em; font-family: var(--qp-tamil); }
.qp-notes__title { font-weight: 700; margin: 0 0 1mm 0; font-size: 1em; font-family: var(--qp-tamil); }
.qp-notes__list { list-style: none; margin: 0; padding: 0 0 0 2mm; font-family: var(--qp-tamil); }
.qp-notes__item { position: relative; padding-left: 5mm; margin-bottom: 0.7mm; text-align: justify; font-family: var(--qp-tamil); }
.qp-notes__item::before { content: '\\2756'; position: absolute; left: 0; top: 0; font-size: 0.9em; }

/* ------------------------------------------------------------ decoration */
.qp-decoration { text-align: center; font-family: var(--qp-english); letter-spacing: 1px; }

/* ---------------------------------------------------------------- footer */
.qp-footer {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  border-top: 0.25mm solid #000;
  padding-top: 1.2mm;
  font-size: 0.9em;
  font-weight: 700;
  font-family: var(--qp-english);
}
.qp-footer__code { text-align: left; font-family: var(--qp-english); }
.qp-footer__page { text-align: right; font-family: var(--qp-english); }

/* --------------------------------------------------------- running head */
.qp-running-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  border-bottom: 0.25mm solid #000;
  padding-bottom: 1mm;
  margin-bottom: 2.5mm;
  font-size: 0.78em;
  line-height: 1.2;
  color: #111;
}
.qp-running-header__left { text-align: left; }
.qp-running-header__right { text-align: right; }

/* ------------------------------------------------------------- overflow */
.qp-page--overflow { outline: 0.5mm solid #d92b2b; }
.qp-page[data-overflow='true'] .qp-page__body::after {
  content: 'overflow';
  color: #d92b2b;
  font-size: 8pt;
}

${screenPreview ? previewCss(previewZoom) : ''}
`;
}

function previewCss(zoom: number): string {
  return `
.qp-root--screen { background: #eef1f6; padding: 6mm 0; }
.qp-root--screen .qp-page {
  margin: 0 auto 6mm auto;
  box-shadow: 0 2mm 6mm rgba(15, 23, 42, 0.18);
  transform-origin: top center;
}
.qp-root--screen-zoom { zoom: ${zoom}; }
`;
}

export interface PrintCssOptions {
  /**
   * `isolate` hides the rest of the app when printing (browser print dialog).
   * The PDF export uses the standalone document, so it must stay false.
   */
  isolate?: boolean;
  orientation?: 'portrait' | 'landscape';
}

export function buildPrintPageRuleCss(options: PrintCssOptions = {}): string {
  const isolate = options.isolate === true;
  const orientation = options.orientation === 'landscape' ? 'landscape' : 'portrait';
  return `
@page { size: A4 ${orientation}; margin: 0; }
@media print {
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
${isolate ? '  body * { visibility: hidden; }\n  .qp-print-root, .qp-print-root * { visibility: visible; }\n  .qp-print-root { position: absolute; left: 0; top: 0; width: 100%; }\n' : ''}}
`;
}

export const FONT_CSS_HINT = `
/* The exact TAU faces are declared by questionPaper/typography.ts (buildFontFaceCss). */
`;
