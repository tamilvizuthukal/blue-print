#!/usr/bin/env python3
"""
Generate an A4 Portrait Word (.docx) question paper from a Mass View JSON payload,
matching the exact typography, margins, headers, footers, section marks, MCQ grids,
and per-question/per-section layout overrides of the PDF pipeline.
"""

import json
import re
import sys
from html import unescape
from html.parser import HTMLParser
from typing import Any, Dict, List, Optional, Tuple

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Mm, Pt, RGBColor


TAMIL_LABELS = ["அ", "ஆ", "இ", "ஈ", "உ", "ஊ", "எ", "ஏ", "ஐ", "ஒ", "ஓ", "ஔ"]
DEFAULT_NOTES = [
    "முதல் 15 நிமிடம் சிந்தனை நேரமாகும்.",
    "வினாக்களை வாசித்து விடைகளை வரிசைப்படுத்த இந்த நேரத்தைப் பயன்படுத்தலாம்.",
    "வினாக்களையும் குறிப்புகளையும் நன்கு வாசித்துப் புரிந்து விடையளிக்கவும்.",
    "விடையளிக்கும்போது மதிப்பெண், நேரம் போன்றவற்றை கவனித்துச் செயல்படவும்.",
]


class RichTextParser(HTMLParser):
    """Lightweight HTML -> plain paragraphs with inline bold/italic/underline/line-breaks."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.lines: List[List[Tuple[str, bool, bool]]] = [[]]
        self.bold_stack = 0
        self.italic_stack = 0
        self.in_sup = False

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
        t = tag.lower()
        if t in ("b", "strong"):
            self.bold_stack += 1
        elif t in ("i", "em"):
            self.italic_stack += 1
        elif t == "br":
            self.lines.append([])
        elif t in ("p", "div", "li"):
            if self.lines and self.lines[-1]:
                self.lines.append([])

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in ("b", "strong") and self.bold_stack > 0:
            self.bold_stack -= 1
        elif t in ("i", "em") and self.italic_stack > 0:
            self.italic_stack -= 1
        elif t in ("p", "div", "li"):
            if self.lines and self.lines[-1]:
                self.lines.append([])

    def handle_data(self, data: str) -> None:
        cleaned = data.replace("\u00a0", " ")
        if not cleaned:
            return
        self.lines[-1].append((cleaned, self.bold_stack > 0, self.italic_stack > 0))


def parse_html_lines(raw_html: str) -> List[List[Tuple[str, bool, bool]]]:
    if not raw_html:
        return []
    parser = RichTextParser()
    parser.feed(unescape(raw_html))
    parser.close()
    # Trim leading/trailing empty lines
    lines = [line for line in parser.lines if any(seg[0].strip() for seg in line)]
    return lines


def strip_html(raw_html: str) -> str:
    text = re.sub(r"<br\s*/?>", "\n", raw_html or "", flags=re.I)
    text = re.sub(r"</(?:p|div|li)>", "\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", "", text)
    text = unescape(text).replace("\u00a0", " ")
    text = re.sub(r"[ \t]+", " ", text)
    return text.strip()


def set_run_font(run, font_name: str, size_pt: float, bold: bool = False, italic: bool = False, color: Optional[RGBColor] = None) -> None:
    run.font.name = font_name
    run.font.size = Pt(size_pt)
    run.bold = bold
    run.italic = italic
    if color is not None:
        run.font.color.rgb = color
    rPr = run._r.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rPr.insert(0, rFonts)
    rFonts.set(qn("w:ascii"), font_name)
    rFonts.set(qn("w:hAnsi"), font_name)
    rFonts.set(qn("w:cs"), font_name)
    rFonts.set(qn("w:eastAsia"), font_name)


# Split ASCII/Latin/digits from Tamil/Unicode runs
MIXED_SPLIT_RE = re.compile(r"([A-Za-z0-9][A-Za-z0-9.,:/\-+×=()% ]*[A-Za-z0-9]|[A-Za-z0-9]+)")


def add_mixed_runs(
    paragraph,
    text: str,
    tamil_font: str = "TAU-Paalai",
    english_font: str = "Times New Roman",
    size_pt: float = 14.0,
    bold: bool = False,
    italic: bool = False,
    color: Optional[RGBColor] = None,
) -> None:
    if not text:
        return
    pos = 0
    for m in MIXED_SPLIT_RE.finditer(text):
        if m.start() > pos:
            tamil_part = text[pos : m.start()]
            r = paragraph.add_run(tamil_part)
            set_run_font(r, tamil_font, size_pt, bold=bold, italic=italic, color=color)
        eng_part = m.group(0)
        r = paragraph.add_run(eng_part)
        set_run_font(r, english_font, size_pt, bold=bold, italic=italic, color=color)
        pos = m.end()
    if pos < len(text):
        r = paragraph.add_run(text[pos:])
        set_run_font(r, tamil_font, size_pt, bold=bold, italic=italic, color=color)


def add_html_to_cell(
    cell,
    raw_html: str,
    tamil_font: str = "TAU-Paalai",
    english_font: str = "Times New Roman",
    size_pt: float = 14.0,
    line_height: float = 1.55,
    base_bold: bool = False,
    justify: bool = True,
    first_paragraph=None,
):
    lines = parse_html_lines(raw_html)
    if not lines:
        p = first_paragraph if first_paragraph is not None else cell.add_paragraph()
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        p.paragraph_format.line_spacing = line_height
        return p

    last_p = first_paragraph
    for idx, segs in enumerate(lines):
        p = first_paragraph if (idx == 0 and first_paragraph is not None) else cell.add_paragraph()
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.line_spacing = line_height
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY if justify else WD_ALIGN_PARAGRAPH.LEFT
        for text, b, it in segs:
            add_mixed_runs(
                p,
                text,
                tamil_font=tamil_font,
                english_font=english_font,
                size_pt=size_pt,
                bold=base_bold or b,
                italic=it,
            )
        last_p = p
    return last_p


def set_cell_margins(cell, top_mm: float = 0, bottom_mm: float = 0, left_mm: float = 0, right_mm: float = 0) -> None:
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = tcPr.find(qn("w:tcMar"))
    if tcMar is None:
        tcMar = OxmlElement("w:tcMar")
        tcPr.append(tcMar)
    for side, val_mm in (("top", top_mm), ("bottom", bottom_mm), ("left", left_mm), ("right", right_mm)):
        el = tcMar.find(qn(f"w:{side}"))
        if el is None:
            el = OxmlElement(f"w:{side}")
            tcMar.append(el)
        el.set(qn("w:w"), str(int(round(val_mm * 56.6929))))
        el.set(qn("w:type"), "dxa")


def set_cell_shading(cell, fill_hex: str) -> None:
    shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{fill_hex}"/>')
    cell._tc.get_or_add_tcPr().append(shading)


def set_table_borders_none(table) -> None:
    tblPr = table._tbl.tblPr
    borders = parse_xml(
        f'<w:tblBorders {nsdecls("w")}>'
        '<w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:bottom w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:insideH w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        "</w:tblBorders>"
    )
    tblPr.append(borders)


def set_table_box_border(table, sz: str = "4", color: str = "000000") -> None:
    tblPr = table._tbl.tblPr
    borders = parse_xml(
        f'<w:tblBorders {nsdecls("w")}>'
        f'<w:top w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:left w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:bottom w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:right w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        '<w:insideH w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        "</w:tblBorders>"
    )
    tblPr.append(borders)


def set_paragraph_border(paragraph, side: str = "bottom", sz: str = "4", color: str = "000000") -> None:
    pPr = paragraph._p.get_or_add_pPr()
    pBdr = pPr.find(qn("w:pBdr"))
    if pBdr is None:
        pBdr = OxmlElement("w:pBdr")
        pPr.append(pBdr)
    bdr = parse_xml(f'<w:{side} {nsdecls("w")} w:val="single" w:sz="{sz}" w:space="4" w:color="{color}"/>')
    pBdr.append(bdr)


def add_word_field(paragraph, field_name: str, font_name: str = "Times New Roman", size_pt: float = 11.0) -> None:
    run = paragraph.add_run()
    set_run_font(run, font_name, size_pt)
    fldChar1 = parse_xml(r'<w:fldChar %s w:fldCharType="begin"/>' % nsdecls("w"))
    instrText = parse_xml(r'<w:instrText %s xml:space="preserve"> %s </w:instrText>' % (nsdecls("w"), field_name))
    fldChar2 = parse_xml(r'<w:fldChar %s w:fldCharType="separate"/>' % nsdecls("w"))
    fldChar3 = parse_xml(r'<w:fldChar %s w:fldCharType="end"/>' % nsdecls("w"))
    run._r.append(fldChar1)
    run._r.append(instrText)
    run._r.append(fldChar2)
    run._r.append(fldChar3)


def format_mark(val: Any) -> str:
    try:
        num = float(val)
        if num.is_integer():
            return str(int(num))
        return str(num)
    except Exception:
        return str(val or 0)


def parse_mcq_from_text(raw_html: str) -> Optional[Tuple[str, List[Tuple[str, str]]]]:
    text = strip_html(raw_html)
    if not text:
        return None
    # Match அ) ... ஆ) ... இ) ... ஈ)
    pattern = re.compile(r"(?:^|\s)(அ|ஆ|இ|ஈ)\)\s*")
    matches = list(pattern.finditer(text))
    if len(matches) < 2:
        return None
    stem = text[: matches[0].start()].strip()
    opts: List[Tuple[str, str]] = []
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        opts.append((f"{m.group(1)})", text[m.end() : end].strip()))
    return stem, opts


def render_mcq_grid(parent_cell, options: List[Tuple[str, str]], per_line: int, content_width_mm: float, tamil_font: str, english_font: str, size_pt: float, line_height: float) -> None:
    cols = 1 if per_line == 1 else 2
    rows_count = (len(options) + cols - 1) // cols
    tbl = parent_cell.add_table(rows=rows_count, cols=cols)
    tbl.alignment = WD_TABLE_ALIGNMENT.LEFT
    tbl.autofit = False
    set_table_borders_none(tbl)
    col_w = Mm(content_width_mm / cols)

    for idx, (label, opt_text) in enumerate(options):
        r_idx = idx // cols
        c_idx = idx % cols
        cell = tbl.cell(r_idx, c_idx)
        cell.width = col_w
        set_cell_margins(cell, top_mm=0.4, bottom_mm=0.4, left_mm=0, right_mm=2 if cols == 2 else 0)
        p = cell.paragraphs[0]
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(1)
        p.paragraph_format.line_spacing = line_height
        p.paragraph_format.left_indent = Mm(6)
        p.paragraph_format.first_line_indent = Mm(-6)
        # Unbold option labels as requested
        add_mixed_runs(p, f"{label} ", tamil_font=tamil_font, english_font=english_font, size_pt=size_pt, bold=False)
        add_mixed_runs(p, opt_text, tamil_font=tamil_font, english_font=english_font, size_pt=size_pt, bold=False)


ASSERTION_RE = re.compile(r"^(.*?)கூற்று\s*[:：]\s*(.+?)\s*காரணம்\s*[:：]\s*(.+)$", re.S)


def try_render_assertion_reason(
    parent_cell,
    text: str,
    body_width_mm: float,
    tamil_font: str,
    english_font: str,
    size_pt: float,
    line_height: float,
    first_paragraph=None,
) -> bool:
    clean = re.sub(r"\s+", " ", text or "").strip()
    m = ASSERTION_RE.match(clean)
    if not m:
        return False
    intro, kootru, kaaranam = m.group(1).strip(), m.group(2).strip(), m.group(3).strip()
    if intro:
        p = first_paragraph if first_paragraph is not None else parent_cell.add_paragraph()
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.line_spacing = line_height
        add_mixed_runs(p, intro, tamil_font=tamil_font, english_font=english_font, size_pt=size_pt)
    elif first_paragraph is not None:
        first_paragraph.paragraph_format.space_before = Pt(0)
        first_paragraph.paragraph_format.space_after = Pt(0)

    tbl = parent_cell.add_table(rows=2, cols=3)
    tbl.autofit = False
    set_table_borders_none(tbl)
    w_lbl, w_col = 20.0, 4.0
    w_txt = max(40.0, body_width_mm - w_lbl - w_col)
    for row_idx, (lbl, stmt) in enumerate((("கூற்று", kootru), ("காரணம்", kaaranam))):
        c0, c1, c2 = tbl.cell(row_idx, 0), tbl.cell(row_idx, 1), tbl.cell(row_idx, 2)
        c0.width, c1.width, c2.width = Mm(w_lbl), Mm(w_col), Mm(w_txt)
        set_cell_margins(c0, top_mm=0.5, bottom_mm=1.0)
        set_cell_margins(c1, top_mm=0.5, bottom_mm=1.0)
        set_cell_margins(c2, top_mm=0.5, bottom_mm=1.0)
        for cell, content_str, align in (
            (c0, lbl, WD_ALIGN_PARAGRAPH.LEFT),
            (c1, ":", WD_ALIGN_PARAGRAPH.CENTER),
            (c2, stmt, WD_ALIGN_PARAGRAPH.JUSTIFY),
        ):
            cp = cell.paragraphs[0]
            cp.alignment = align
            cp.paragraph_format.space_before = Pt(0)
            cp.paragraph_format.space_after = Pt(0)
            cp.paragraph_format.line_spacing = line_height
            add_mixed_runs(cp, content_str, tamil_font=tamil_font, english_font=english_font, size_pt=size_pt)
    return True


def render_structured_content(
    parent_cell,
    content: Dict[str, Any],
    options_per_line_override: Optional[int],
    body_width_mm: float,
    tamil_font: str,
    english_font: str,
    size_pt: float,
    line_height: float,
    first_paragraph=None,
) -> None:
    qtype = content.get("type")
    if qtype == "multiple_choice":
        mc = content.get("multipleChoice") or {}
        prompt = str(mc.get("prompt") or "").strip()
        if prompt:
            if not try_render_assertion_reason(parent_cell, prompt, body_width_mm, tamil_font, english_font, size_pt, line_height, first_paragraph=first_paragraph):
                p = first_paragraph if first_paragraph is not None else parent_cell.add_paragraph()
                p.paragraph_format.space_before = Pt(0)
                p.paragraph_format.space_after = Pt(2)
                p.paragraph_format.line_spacing = line_height
                p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
                add_mixed_runs(p, prompt, tamil_font=tamil_font, english_font=english_font, size_pt=size_pt)
        opts_raw = mc.get("options") or []
        opts = [(f"{TAMIL_LABELS[i] if i < len(TAMIL_LABELS) else i + 1})", str(o.get("text") or "")) for i, o in enumerate(opts_raw)]
        per_line = options_per_line_override if options_per_line_override in (1, 2) else (1 if mc.get("optionsPerLine") == 1 else 2)
        render_mcq_grid(parent_cell, opts, per_line, body_width_mm, tamil_font, english_font, size_pt, line_height)
        return

    if qtype == "match_pairs":
        mp = content.get("matchPairs") or {}
        prompt = str(mp.get("prompt") or "").strip()
        if prompt:
            p = first_paragraph if first_paragraph is not None else parent_cell.add_paragraph()
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(2)
            p.paragraph_format.line_spacing = line_height
            add_mixed_runs(p, prompt, tamil_font=tamil_font, english_font=english_font, size_pt=size_pt)
        left_items = mp.get("leftItems") or []
        right_items = mp.get("rightItems") or []
        rows = max(len(left_items), len(right_items), 1)
        tbl = parent_cell.add_table(rows=rows, cols=2)
        tbl.autofit = False
        set_table_borders_none(tbl)
        half = Mm(body_width_mm / 2)
        for i in range(rows):
            c_left = tbl.cell(i, 0)
            c_right = tbl.cell(i, 1)
            c_left.width = half
            c_right.width = half
            set_cell_margins(c_left, top_mm=0.5, bottom_mm=0.5, right_mm=2)
            set_cell_margins(c_right, top_mm=0.5, bottom_mm=0.5, left_mm=2)
            if i < len(left_items):
                p = c_left.paragraphs[0]
                p.paragraph_format.space_after = Pt(1)
                p.paragraph_format.line_spacing = line_height
                lbl = TAMIL_LABELS[i] if i < len(TAMIL_LABELS) else str(i + 1)
                add_mixed_runs(p, f"{lbl}) ", tamil_font=tamil_font, english_font=english_font, size_pt=size_pt, bold=False)
                add_mixed_runs(p, str(left_items[i].get("text") or ""), tamil_font=tamil_font, english_font=english_font, size_pt=size_pt)
            if i < len(right_items):
                p = c_right.paragraphs[0]
                p.paragraph_format.space_after = Pt(1)
                p.paragraph_format.line_spacing = line_height
                add_mixed_runs(p, f"{i + 1}. ", tamil_font=tamil_font, english_font=english_font, size_pt=size_pt, bold=False)
                add_mixed_runs(p, str(right_items[i].get("text") or ""), tamil_font=tamil_font, english_font=english_font, size_pt=size_pt)
        return

    if qtype == "profile_table":
        pt = content.get("profileTable") or {}
        prompt = str(pt.get("prompt") or "").strip()
        if prompt:
            p = first_paragraph if first_paragraph is not None else parent_cell.add_paragraph()
            p.paragraph_format.space_after = Pt(2)
            add_mixed_runs(p, prompt, tamil_font=tamil_font, english_font=english_font, size_pt=size_pt)
        rows_data = pt.get("rows") or []
        if rows_data:
            tbl = parent_cell.add_table(rows=len(rows_data), cols=2)
            tbl.autofit = False
            if pt.get("bordered") is False:
                set_table_borders_none(tbl)
            else:
                set_table_box_border(tbl, sz="4", color="000000")
            w1 = Mm(body_width_mm * 0.28)
            w2 = Mm(body_width_mm * 0.72)
            for i, row in enumerate(rows_data):
                c1, c2 = tbl.cell(i, 0), tbl.cell(i, 1)
                c1.width, c2.width = w1, w2
                set_cell_margins(c1, top_mm=1, bottom_mm=1, left_mm=2, right_mm=2)
                set_cell_margins(c2, top_mm=1, bottom_mm=1, left_mm=2, right_mm=2)
                p1 = c1.paragraphs[0]
                p1.paragraph_format.line_spacing = line_height
                add_mixed_runs(p1, str(row.get("label") or ""), tamil_font=tamil_font, english_font=english_font, size_pt=size_pt, bold=True)
                p2 = c2.paragraphs[0]
                p2.paragraph_format.line_spacing = line_height
                add_mixed_runs(p2, str(row.get("value") or ""), tamil_font=tamil_font, english_font=english_font, size_pt=size_pt)
        return

    if qtype == "word_sun":
        ws = content.get("wordSun") or {}
        prompt = str(ws.get("prompt") or "").strip()
        if prompt:
            p = first_paragraph if first_paragraph is not None else parent_cell.add_paragraph()
            p.paragraph_format.space_after = Pt(2)
            add_mixed_runs(p, prompt, tamil_font=tamil_font, english_font=english_font, size_pt=size_pt)
        center = str(ws.get("centerText") or "").strip()
        nodes = [str(n.get("text") or "").strip() for n in (ws.get("nodes") or []) if str(n.get("text") or "").strip()]
        p = parent_cell.add_paragraph() if prompt or first_paragraph is None else first_paragraph
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.line_spacing = line_height
        add_mixed_runs(p, f"[{center}] → {', '.join(nodes)}", tamil_font=tamil_font, english_font=english_font, size_pt=size_pt)


def build_docx(payload: Dict[str, Any], output_path: str) -> None:
    blueprint = payload.get("blueprint") or {}
    layout = payload.get("layout") or {}
    identity = payload.get("identity") or {}
    sections = payload.get("sections") or []
    notes = payload.get("notes") or DEFAULT_NOTES

    typography = layout.get("typography") or {}
    tamil_font = typography.get("bodyFontFamily") or "TAU-Paalai"
    heading_font = typography.get("headingFontFamily") or "TAU-Urai"
    english_font = typography.get("englishFontFamily") or "Times New Roman"
    body_size = float(typography.get("bodyFontSize") or 14)
    default_line_height = float(typography.get("bodyLineHeight") or 1.55)
    question_spacing = float(layout.get("questionSpacing") or 4)
    section_spacing = float(layout.get("sectionSpacing") or 6)

    margins = layout.get("margins") or {}
    m_top = float(margins.get("top") or 14)
    m_right = float(margins.get("right") or 15)
    m_bottom = float(margins.get("bottom") or 14)
    m_left = float(margins.get("left") or 15)
    content_width_mm = max(100.0, 210.0 - m_left - m_right)

    question_overrides = layout.get("questionOverrides") or {}
    section_overrides = layout.get("sectionOverrides") or {}

    doc = Document()
    sec = doc.sections[0]
    sec.page_width = Mm(210)
    sec.page_height = Mm(297)
    sec.top_margin = Mm(m_top)
    sec.right_margin = Mm(m_right)
    sec.bottom_margin = Mm(m_bottom)
    sec.left_margin = Mm(m_left)
    sec.header_distance = Mm(6)
    sec.footer_distance = Mm(7)
    sec.different_first_page_header_footer = True

    # Running Header on Page 2+ (left: தமிழ் AT/BT, right: வகுப்பு X, bottom border)
    if layout.get("runningHeader", True):
        running_left = identity.get("runningLeft") or "தமிழ் AT"
        running_right = identity.get("runningRight") or ""
        hdr = sec.header
        hp_tbl = hdr.add_table(rows=1, cols=2, width=Mm(content_width_mm))
        hp_tbl.autofit = False
        set_table_borders_none(hp_tbl)
        c0, c1 = hp_tbl.cell(0, 0), hp_tbl.cell(0, 1)
        c0.width = Mm(content_width_mm * 0.5)
        c1.width = Mm(content_width_mm * 0.5)
        set_cell_margins(c0, bottom_mm=1)
        set_cell_margins(c1, bottom_mm=1)
        p0 = c0.paragraphs[0]
        p0.paragraph_format.space_after = Pt(0)
        add_mixed_runs(p0, running_left, tamil_font=tamil_font, english_font=english_font, size_pt=10.5)
        p1 = c1.paragraphs[0]
        p1.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        p1.paragraph_format.space_after = Pt(0)
        add_mixed_runs(p1, running_right, tamil_font=tamil_font, english_font=english_font, size_pt=10.5)
        # Bottom rule under running header
        tblPr = hp_tbl._tbl.tblPr
        tblPr.append(parse_xml(
            f'<w:tblBorders {nsdecls("w")}>'
            '<w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            '<w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/>'
            '<w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            '<w:insideH w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            '<w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            "</w:tblBorders>"
        ))

    # Footer on Page 1 and Pages 2+
    paper_code = identity.get("paperCode") or ""
    for ftr in (sec.first_page_footer, sec.footer):
        ft_tbl = ftr.add_table(rows=1, cols=2, width=Mm(content_width_mm))
        ft_tbl.autofit = False
        tblPr = ft_tbl._tbl.tblPr
        tblPr.append(parse_xml(
            f'<w:tblBorders {nsdecls("w")}>'
            '<w:top w:val="single" w:sz="4" w:space="0" w:color="000000"/>'
            '<w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            '<w:bottom w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            '<w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            '<w:insideH w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            '<w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
            "</w:tblBorders>"
        ))
        fc0, fc1 = ft_tbl.cell(0, 0), ft_tbl.cell(0, 1)
        fc0.width = Mm(content_width_mm * 0.5)
        fc1.width = Mm(content_width_mm * 0.5)
        set_cell_margins(fc0, top_mm=1.2)
        set_cell_margins(fc1, top_mm=1.2)
        fp0 = fc0.paragraphs[0]
        fp0.paragraph_format.space_after = Pt(0)
        add_mixed_runs(fp0, paper_code, tamil_font=english_font, english_font=english_font, size_pt=11.0)
        fp1 = fc1.paragraphs[0]
        fp1.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        fp1.paragraph_format.space_after = Pt(0)
        add_mixed_runs(fp1, "Page ", tamil_font=english_font, english_font=english_font, size_pt=11.0)
        add_word_field(fp1, "PAGE", english_font, 11.0)
        add_mixed_runs(fp1, " / ", tamil_font=english_font, english_font=english_font, size_pt=11.0)
        add_word_field(fp1, "NUMPAGES", english_font, 11.0)

    # Page 1 Header Block
    if layout.get("showHeader", True):
        # Set badge (left) and Paper Code badge (right)
        badge_tbl = doc.add_table(rows=1, cols=3)
        badge_tbl.autofit = False
        set_table_borders_none(badge_tbl)
        set_w, mid_w, code_w = 12.0, content_width_mm - 34.0, 22.0
        b_left, b_mid, b_right = badge_tbl.cell(0, 0), badge_tbl.cell(0, 1), badge_tbl.cell(0, 2)
        b_left.width, b_mid.width, b_right.width = Mm(set_w), Mm(mid_w), Mm(code_w)
        set_cell_shading(b_left, "000000")
        set_cell_shading(b_right, "000000")
        set_cell_margins(b_left, top_mm=1, bottom_mm=1, left_mm=2, right_mm=2)
        set_cell_margins(b_right, top_mm=1, bottom_mm=1, left_mm=2, right_mm=2)
        pl = b_left.paragraphs[0]
        pl.alignment = WD_ALIGN_PARAGRAPH.CENTER
        pl.paragraph_format.space_after = Pt(0)
        add_mixed_runs(pl, identity.get("setLetter") or "A", english_font, english_font, 14.0, bold=True, color=RGBColor(255, 255, 255))
        pr = b_right.paragraphs[0]
        pr.alignment = WD_ALIGN_PARAGRAPH.CENTER
        pr.paragraph_format.space_after = Pt(0)
        add_mixed_runs(pr, paper_code, english_font, english_font, 13.0, bold=True, color=RGBColor(255, 255, 255))

        # Center Titles
        for text, font, sz, bld, sp_after in (
            ("சமக்ர சிக்\u200cஷா கேரளம்", "TAU-Marutham", 22.0, True, 2),
            (identity.get("termHeading") or "", tamil_font, 15.0, True, 1),
            (identity.get("subjectTamil") or "", tamil_font, 15.0, True, 1),
            (identity.get("subjectEnglish") or "", english_font, 14.0, True, 3),
        ):
            if not text:
                continue
            tp = doc.add_paragraph()
            tp.alignment = WD_ALIGN_PARAGRAPH.CENTER
            tp.paragraph_format.space_before = Pt(0)
            tp.paragraph_format.space_after = Pt(sp_after)
            add_mixed_runs(tp, text, tamil_font=font, english_font=english_font, size_pt=sz, bold=bld)

        # Metadata row (normal weight, no italic)
        meta_tbl = doc.add_table(rows=1, cols=2)
        meta_tbl.autofit = False
        set_table_borders_none(meta_tbl)
        mc0, mc1 = meta_tbl.cell(0, 0), meta_tbl.cell(0, 1)
        mc0.width, mc1.width = Mm(content_width_mm * 0.55), Mm(content_width_mm * 0.45)
        mp0 = mc0.paragraphs[0]
        mp0.paragraph_format.space_after = Pt(1)
        mp0.paragraph_format.line_spacing = 1.35
        add_mixed_runs(mp0, "நேரம்: 90 நிமிடம்\nசிந்தனை நேரம்: 15 நிமிடம்", tamil_font=tamil_font, english_font=english_font, size_pt=body_size, bold=False, italic=False)
        mp1 = mc1.paragraphs[0]
        mp1.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        mp1.paragraph_format.space_after = Pt(1)
        mp1.paragraph_format.line_spacing = 1.35
        class_text = str(blueprint.get("classLevel") or "")
        marks_text = format_mark(blueprint.get("totalMarks") or 0)
        add_mixed_runs(mp1, f"வகுப்பு: {class_text}\nமதிப்பெண்: {marks_text}", tamil_font=tamil_font, english_font=english_font, size_pt=body_size, bold=False, italic=False)

        sp_p = doc.add_paragraph()
        sp_p.paragraph_format.space_before = Pt(0)
        sp_p.paragraph_format.space_after = Pt(3)

    # Notes Box
    if layout.get("showNotes", True):
        notes_tbl = doc.add_table(rows=1, cols=1)
        notes_tbl.autofit = False
        set_table_box_border(notes_tbl, sz="4", color="000000")
        nc = notes_tbl.cell(0, 0)
        nc.width = Mm(content_width_mm)
        set_cell_margins(nc, top_mm=2, bottom_mm=2, left_mm=3, right_mm=3)
        np0 = nc.paragraphs[0]
        np0.paragraph_format.space_after = Pt(2)
        add_mixed_runs(np0, "குறிப்புகள்:", tamil_font="TAU-Marutham", english_font=english_font, size_pt=body_size * 0.95, bold=True)
        for note in notes:
            np = nc.add_paragraph()
            np.paragraph_format.space_after = Pt(1)
            np.paragraph_format.line_spacing = 1.4
            np.paragraph_format.left_indent = Mm(5)
            np.paragraph_format.first_line_indent = Mm(-5)
            np.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
            add_mixed_runs(np, f"◆  {note}", tamil_font="TAU-Marutham", english_font=english_font, size_pt=body_size * 0.95)

    # Sections & Questions
    for sec_obj in sections:
        sec_items = sec_obj.get("items") or []
        if not sec_items:
            continue
        sec_id = str(sec_obj.get("id") or "")
        sec_ov = section_overrides.get(sec_id) or {}

        sec_sp_before = float(sec_ov.get("spacingBefore") if sec_ov.get("spacingBefore") is not None else section_spacing)
        sec_sp_after = float(sec_ov.get("spacingAfter") if sec_ov.get("spacingAfter") is not None else 2)

        if sec_ov.get("breakBefore"):
            doc.add_page_break()
        elif sec_sp_before > 0:
            gap_p = doc.add_paragraph()
            gap_p.paragraph_format.space_before = Mm(sec_sp_before * 0.5)
            gap_p.paragraph_format.space_after = Pt(0)

        # Section header 3-column table
        sec_tbl = doc.add_table(rows=1, cols=3)
        sec_tbl.autofit = False
        set_table_borders_none(sec_tbl)
        w_rom, w_tot = 7.0, 26.0
        w_title = content_width_mm - w_rom - w_tot
        sc0, sc1, sc2 = sec_tbl.cell(0, 0), sec_tbl.cell(0, 1), sec_tbl.cell(0, 2)
        sc0.width, sc1.width, sc2.width = Mm(w_rom), Mm(w_title), Mm(w_tot)
        set_cell_margins(sc0, bottom_mm=sec_sp_after)
        set_cell_margins(sc1, bottom_mm=sec_sp_after, right_mm=2)
        set_cell_margins(sc2, bottom_mm=sec_sp_after)

        sp0 = sc0.paragraphs[0]
        sp0.paragraph_format.space_after = Pt(0)
        sp0.paragraph_format.keep_with_next = True
        add_mixed_runs(sp0, f"{sec_obj.get('roman', '')}.", tamil_font=english_font, english_font=english_font, size_pt=body_size, bold=True)

        sp1 = sc1.paragraphs[0]
        sp1.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        sp1.paragraph_format.space_after = Pt(0)
        sp1.paragraph_format.keep_with_next = True
        title_text = str(sec_obj.get("title") or "").strip()
        rate_text = f" ({format_mark(sec_obj.get('marks', 1))} மதிப்பெண் வீதம்)"
        add_mixed_runs(sp1, title_text, tamil_font=tamil_font, english_font=english_font, size_pt=body_size, bold=True)
        add_mixed_runs(sp1, rate_text, tamil_font=tamil_font, english_font=english_font, size_pt=body_size, bold=True)

        sp2 = sc2.paragraphs[0]
        sp2.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        sp2.paragraph_format.space_after = Pt(0)
        sp2.paragraph_format.keep_with_next = True
        total_str = str(sec_obj.get("totalFormula") or "")
        add_mixed_runs(sp2, total_str, tamil_font=english_font, english_font=english_font, size_pt=body_size, bold=True)

        # Questions
        for q_obj in sec_items:
            item_id = str(q_obj.get("itemId") or "")
            raw_item = q_obj.get("item") or {}
            has_choice = bool(q_obj.get("hasInternalChoice"))
            base_ov = question_overrides.get(item_id) or {}
            ov_a = (question_overrides.get(f"{item_id}__a") or base_ov) if has_choice else base_ov
            ov_b = (question_overrides.get(f"{item_id}__b") or {}) if has_choice else {}

            if ov_a.get("breakBefore"):
                doc.add_page_break()

            sp_before = float(ov_a.get("spacingBefore") if ov_a.get("spacingBefore") is not None else 0)
            sp_after = float(ov_a.get("spacingAfter") if ov_a.get("spacingAfter") is not None else question_spacing)
            lh_a = float(ov_a.get("lineHeight") if ov_a.get("lineHeight") is not None else default_line_height)
            lh_b = float(ov_b.get("lineHeight") if ov_b.get("lineHeight") is not None else lh_a)

            q_tbl = doc.add_table(rows=1, cols=2)
            q_tbl.autofit = False
            set_table_borders_none(q_tbl)
            w_num = 7.5
            w_body = content_width_mm - w_num
            qc0, qc1 = q_tbl.cell(0, 0), q_tbl.cell(0, 1)
            qc0.width, qc1.width = Mm(w_num), Mm(w_body)
            set_cell_margins(qc0, top_mm=sp_before, bottom_mm=sp_after)
            set_cell_margins(qc1, top_mm=sp_before, bottom_mm=sp_after)

            qp0 = qc0.paragraphs[0]
            qp0.paragraph_format.space_after = Pt(0)
            qp0.paragraph_format.line_spacing = lh_a
            add_mixed_runs(qp0, f"{q_obj.get('numberLabel', '')}.", tamil_font=english_font, english_font=english_font, size_pt=body_size, bold=True)

            body_p = qc1.paragraphs[0]
            q_content_a = raw_item.get("questionContent")
            q_content_b = raw_item.get("questionContentB")
            q_text_a = str(raw_item.get("questionText") or "")
            q_text_b = str(raw_item.get("questionTextB") or "")

            if has_choice:
                body_p.paragraph_format.space_after = Pt(2)
                body_p.paragraph_format.line_spacing = lh_a
                add_mixed_runs(body_p, "ஏதேனும் ஒன்றிற்கு மட்டும் விடையளிக்கவும்.", tamil_font=tamil_font, english_font=english_font, size_pt=body_size, bold=True)

                # Choice A
                ca_tbl = qc1.add_table(rows=1, cols=2)
                ca_tbl.autofit = False
                set_table_borders_none(ca_tbl)
                ca0, ca1 = ca_tbl.cell(0, 0), ca_tbl.cell(0, 1)
                ca0.width, ca1.width = Mm(7.0), Mm(w_body - 7.0)
                cap0 = ca0.paragraphs[0]
                cap0.paragraph_format.line_spacing = lh_a
                add_mixed_runs(cap0, "அ)", tamil_font=tamil_font, english_font=english_font, size_pt=body_size)
                if q_content_a and q_content_a.get("type") not in (None, "text"):
                    render_structured_content(ca1, q_content_a, ov_a.get("optionsPerLine"), w_body - 7.0, tamil_font, english_font, body_size, lh_a, first_paragraph=ca1.paragraphs[0])
                else:
                    add_html_to_cell(ca1, q_text_a or "வினா", tamil_font, english_font, body_size, lh_a, first_paragraph=ca1.paragraphs[0])

                # If choice B has breakBefore, split into page break + continuation table
                if ov_b.get("breakBefore"):
                    doc.add_page_break()
                    cb_wrap = doc.add_table(rows=1, cols=2)
                    cb_wrap.autofit = False
                    set_table_borders_none(cb_wrap)
                    cw0, cw1 = cb_wrap.cell(0, 0), cb_wrap.cell(0, 1)
                    cw0.width, cw1.width = Mm(w_num), Mm(w_body)
                    target_b_parent = cw1
                    cp_cont = cw1.paragraphs[0]
                    cp_cont.paragraph_format.space_after = Pt(2)
                    add_mixed_runs(cp_cont, "(தொடர்ச்சி)", tamil_font=tamil_font, english_font=english_font, size_pt=body_size, italic=True)
                else:
                    target_b_parent = qc1

                or_p = target_b_parent.add_paragraph()
                or_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                or_p.paragraph_format.space_before = Mm(float(ov_b.get("spacingBefore") or 1))
                or_p.paragraph_format.space_after = Pt(2)
                add_mixed_runs(or_p, "(அல்லது)", tamil_font=tamil_font, english_font=english_font, size_pt=body_size, bold=True)

                cb_tbl = target_b_parent.add_table(rows=1, cols=2)
                cb_tbl.autofit = False
                set_table_borders_none(cb_tbl)
                cb0, cb1 = cb_tbl.cell(0, 0), cb_tbl.cell(0, 1)
                cb0.width, cb1.width = Mm(7.0), Mm(w_body - 7.0)
                if ov_b.get("spacingAfter") is not None:
                    set_cell_margins(cb1, bottom_mm=float(ov_b["spacingAfter"]))
                cbp0 = cb0.paragraphs[0]
                cbp0.paragraph_format.line_spacing = lh_b
                add_mixed_runs(cbp0, "ஆ)", tamil_font=tamil_font, english_font=english_font, size_pt=body_size)
                if q_content_b and q_content_b.get("type") not in (None, "text"):
                    render_structured_content(cb1, q_content_b, ov_b.get("optionsPerLine"), w_body - 7.0, tamil_font, english_font, body_size, lh_b, first_paragraph=cb1.paragraphs[0])
                else:
                    add_html_to_cell(cb1, q_text_b or "வினா", tamil_font, english_font, body_size, lh_b, first_paragraph=cb1.paragraphs[0])
            else:
                if q_content_a and q_content_a.get("type") not in (None, "text"):
                    render_structured_content(qc1, q_content_a, ov_a.get("optionsPerLine"), w_body, tamil_font, english_font, body_size, lh_a, first_paragraph=body_p)
                else:
                    parsed_mcq = parse_mcq_from_text(q_text_a) if int(q_obj.get("displayNumber") or 99) <= 8 else None
                    if parsed_mcq:
                        stem, opts = parsed_mcq
                        if not try_render_assertion_reason(qc1, stem, w_body, tamil_font, english_font, body_size, lh_a, first_paragraph=body_p):
                            body_p.paragraph_format.space_after = Pt(2)
                            body_p.paragraph_format.line_spacing = lh_a
                            body_p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
                            add_mixed_runs(body_p, stem, tamil_font=tamil_font, english_font=english_font, size_pt=body_size)
                        per_line = ov_a.get("optionsPerLine") if ov_a.get("optionsPerLine") in (1, 2) else 1
                        render_mcq_grid(qc1, opts, per_line, w_body, tamil_font, english_font, body_size, lh_a)
                    else:
                        if not try_render_assertion_reason(qc1, strip_html(q_text_a), w_body, tamil_font, english_font, body_size, lh_a, first_paragraph=body_p):
                            add_html_to_cell(qc1, q_text_a or "(வினா உரை இல்லை)", tamil_font, english_font, body_size, lh_a, first_paragraph=body_p)

    # Closing decoration
    dec_p = doc.add_paragraph()
    dec_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    dec_p.paragraph_format.space_before = Mm(5)
    add_mixed_runs(dec_p, "──── ✦ ✦ ✦ ────", tamil_font=english_font, english_font=english_font, size_pt=body_size)

    doc.save(output_path)


def main() -> None:
    if len(sys.argv) < 3:
        print("Usage: generate_qp_docx.py <input_json_path> <output_docx_path>", file=sys.stderr)
        sys.exit(1)
    with open(sys.argv[1], "r", encoding="utf-8") as f:
        payload = json.load(f)
    build_docx(payload, sys.argv[2])


if __name__ == "__main__":
    main()
