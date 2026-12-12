#!/usr/bin/env python3
"""
DesignCraft Question Paper Layout Automation Builder.

Connects all 4 modular QP skills:
1. qp-page-setup     -> page size, margins, columns
2. qp-header-notes   -> header block, set/code badges, rounded Notes box
3. qp-footer-running -> A-Master running header + Page 1 mask + 1/N or - 1 - footer
4. qp-content-styles -> InDesign-extracted styles + Times New Roman GREP for numbers/English
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

sys.path.insert(0, str(Path(__file__).resolve().parent))
from qp_parser import parse_qp_file, load_skill_spec, load_config
from qp_dialogs import (
    build_preview_item,
    show_confirmation_dialog,
    show_completion_alert,
    show_merge_prompt_dialog,
    show_merge_result_dialog,
)
from merge_qp_answers import discover_exam_pairs, merge_exam_qp_and_answers


def _j(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False)


def _utf8_len(s: str) -> int:
    return len(s.encode("utf-8"))


def _run_dc_script(
    cli_path: str,
    commands: List[Tuple[str, Dict[str, Any]]],
    in_path: Optional[str] = None,
    save_path: Optional[str] = None,
    export_path: Optional[str] = None,
    temp_dir: Optional[str] = None,
) -> Dict[str, Any]:
    lines = [f"{cmd} {_j(params)}" for cmd, params in commands]
    script_text = "\n".join(lines) + "\n"

    tmp_root = Path(temp_dir) if temp_dir else (Path(__file__).resolve().parent.parent / ".tmp")
    try:
        tmp_root.mkdir(parents=True, exist_ok=True)
        probe = tmp_root / f".probe_{os.getpid()}"
        probe.write_text("", encoding="utf-8")
        probe.unlink()
    except OSError:
        tmp_root = Path(__file__).resolve().parent.parent / ".tmp"
        tmp_root.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".dcscript", dir=str(tmp_root), delete=False) as tf:
        tf.write(script_text)
        script_file = tf.name

    try:
        args = [cli_path, "script", script_file]
        if in_path:
            args.extend(["--in", in_path])
        if save_path:
            args.extend(["--save", save_path])
        if export_path:
            args.extend(["--export", export_path])

        proc = subprocess.run(args, capture_output=True, text=True, encoding="utf-8")
        if proc.returncode != 0:
            raise RuntimeError(
                f"designcraft-cli failed (code {proc.returncode}):\nSTDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
            )
        return json.loads(proc.stdout)
    finally:
        try:
            os.unlink(script_file)
        except OSError:
            pass


def _split_opt_label(opt: str) -> Tuple[str, str]:
    m = re.match(r"^(\(?[அஆஇஈa-dA-D]\))\s*(.*)$", opt.strip())
    if m:
        return m.group(1), m.group(2).strip()
    return "", opt.strip()


def _build_body_paragraphs(
    blocks: List[Dict[str, Any]],
    content_width: float,
    meta: Dict[str, Any],
    cfg: Dict[str, Any],
) -> Tuple[str, List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]]]:
    paragraphs: List[Tuple[str, str, Optional[Dict[str, Any]]]] = []
    tables_info: List[Dict[str, Any]] = []
    wordsuns_info: List[Dict[str, Any]] = []
    use_samagra_styles = meta["header_template"] == "samagra_exam"
    cw_scale = min(1.0, content_width / 510.23622047244095)

    idx_b = 0
    while idx_b < len(blocks):
        b = blocks[idx_b]
        kind = b["kind"]
        if kind == "instruction":
            txt = b["text"]
            marks = b.get("marks", "")
            if use_samagra_styles and b.get("is_main"):
                # At 14pt TAU-Marutham Bold over 510pt, ~68-72 chars fit on line 1; anything up to 72 chars with marks > 56 needs a clean soft break
                last_line_len = len(txt) if len(txt) <= 72 else (len(txt) - 68)
                if marks and last_line_len + len(marks) > 56:
                    line_txt = f"{txt}\u2028\t{marks}"
                else:
                    line_txt = f"{txt}\t{marks}" if marks else txt
                style = "01 Section_Header"
            else:
                if b.get("is_main"):
                    txt = re.sub(r"^([IVX]+\.)\s+", r"\1\t", txt)
                    style = "QP_Instruction"
                else:
                    style = "QP_SubInstruction"
                line_txt = f"{txt}\t{marks}" if marks else txt
            paragraphs.append((line_txt, style, None))
            idx_b += 1

        elif kind in ("question", "subquestion"):
            is_main_q = kind == "question"
            prefix = f"{b['num']}." if is_main_q else b["label"]
            qtxt = b["text"]
            marks = b.get("marks", "")
            line_txt = f"{prefix}\t{qtxt}\t{marks}" if marks else f"{prefix}\t{qtxt}"
            style_q = "02 Question_Content" if is_main_q else "02 Question_Internal_chooise"
            extra_q: Optional[Dict[str, Any]] = None

            if not marks and idx_b + 1 < len(blocks):
                nxt = blocks[idx_b + 1]
                nxt_kind = nxt.get("kind")
                nxt_txt = (nxt.get("text") or "").strip()
                q_clean = qtxt.strip()

                attach_inline = False
                if nxt_kind == "body" and not nxt.get("indented") and nxt_txt:
                    is_alpha_or_wordlist = (
                        "அகர" in q_clean
                        or (
                            len(nxt_txt) <= 95
                            and ("," in nxt_txt or nxt_txt.startswith("("))
                            and any(k in q_clean for k in ("சொற்களை", "சொற்களுக்கு", "பொருள் எழுதுக", "பொருள் தருக", "தமிழ்ச்சொல்"))
                        )
                    )
                    is_twoline_verse = (
                        len(q_clean) <= 60
                        and len(nxt_txt) <= 65
                        and not q_clean.endswith(("?", ":"))
                        and not nxt_txt.startswith(("கூற்று", "காரணம்", "I ", "I:", "இப்பாடல்", "யாக்கை"))
                        and (
                            q_clean.startswith(("'", "‘", '"', "“"))
                            or (idx_b + 2 < len(blocks) and any(k in (blocks[idx_b + 2].get("text") or "") for k in ("இப்பாடல்", "இக்குறள்", "பொருள்")))
                            or (not q_clean.endswith(".") and not nxt_txt.endswith("?"))
                        )
                    )
                    if is_alpha_or_wordlist or is_twoline_verse:
                        attach_inline = True

                if attach_inline:
                    line_txt = f"{line_txt}\u2028{nxt_txt}"
                    extra_q = {"para_override": {"align": "left"}}
                    paragraphs.append((line_txt, style_q, extra_q))
                    idx_b += 2
                    continue

                if "அகர" in q_clean and nxt_kind == "q_note_bullet":
                    paragraphs.append((line_txt, style_q, {"para_override": {"spaceAfter": 0.5}}))
                    idx_b += 1
                    while idx_b < len(blocks) and blocks[idx_b].get("kind") == "q_note_bullet":
                        paragraphs.append((
                            blocks[idx_b]["text"],
                            "QP_QuestionNoteBullet",
                            {"para_override": {"spaceBefore": 0.5, "spaceAfter": 0.5}},
                        ))
                        idx_b += 1
                    continue

            paragraphs.append((line_txt, style_q, extra_q))
            idx_b += 1

        elif kind in ("match_question", "blank_question"):
            line_txt = f"{b['num']}.\t{b['left']}\t{b['sep']}\t{b['right']}"
            paragraphs.append((line_txt, "QP_Match", None))
            idx_b += 1

        elif kind == "match_subpair":
            if b.get("label"):
                line_txt = f"{b['label']}\t{b['left']}\t{b['right']}"
                paragraphs.append((line_txt, "QP_MatchSub", None))
            else:
                line_txt = f"{b['left']}\t{b['right']}"
                paragraphs.append((
                    line_txt,
                    "QP_MatchSub",
                    {
                        "para_override": {
                            "leftIndent": 42.0,
                            "firstLineIndent": 0.0,
                            "tabs": [{"position": round(content_width * 0.36, 1), "align": "left"}],
                        }
                    },
                ))
            idx_b += 1

        elif kind == "q_note_heading":
            paragraphs.append((b["text"], "QP_QuestionNoteHeading", None))
            idx_b += 1

        elif kind == "q_note_bullet":
            paragraphs.append((b["text"], "QP_QuestionNoteBullet", None))
            idx_b += 1

        elif kind == "q_note_body":
            paragraphs.append((b["text"], "QP_QuestionNoteBody", None))
            idx_b += 1

        elif kind == "end_ornament":
            paragraphs.append((b["text"], "08 End_Ornament", None))
            idx_b += 1

        elif kind == "mcq_row":
            opts = b["options"]
            if len(opts) >= 2:
                l1, t1 = _split_opt_label(opts[0])
                l2, t2 = _split_opt_label(opts[1])
                line_txt = f"\t{l1}\t{t1}\t{l2}\t{t2}"
            else:
                l1, t1 = _split_opt_label(opts[0])
                line_txt = f"\t{l1}\t{t1}"
            paragraphs.append((line_txt, "03 Answer_Option", None))
            idx_b += 1

        elif kind == "word_bank":
            paragraphs.append((b["text"], "04 Word_Bank", None))
            idx_b += 1

        elif kind == "notes_box":
            for nl in b["lines"]:
                paragraphs.append((nl, "QP_NotesBox", None))
            idx_b += 1

        elif kind == "choice_or":
            paragraphs.append((b["text"], "05 Choice_Or", None))
            idx_b += 1

        elif kind == "kv_box":
            rows = b.get("rows") or []
            if rows:
                max_lbl = max((len(r["label"]) for r in rows), default=8)
                box_left = round(42.0 * cw_scale, 1)
                lbl_w = max(84.0, min(185.0, max_lbl * 8.4 + 14.0)) * cw_scale
                sep_x = round(box_left + lbl_w, 1)
                val_x = round(sep_x + 16.0 * cw_scale, 1)
                first_ind = round(-(val_x - box_left), 1)
                kv_tabs = [{"position": sep_x, "align": "left"}, {"position": val_x, "align": "left"}]
                if b.get("title"):
                    paragraphs.append((
                        b["title"],
                        "07 Bio_Box",
                        {
                            "para_override": {
                                "align": "center",
                                "leftIndent": box_left,
                                "firstLineIndent": 0.0,
                                "spaceBefore": 8.0,
                                "spaceAfter": 4.0,
                                "keepWithNext": 1,
                            }
                        },
                    ))
                for r_idx, row in enumerate(rows):
                    p_ov: Dict[str, Any] = {
                        "leftIndent": val_x,
                        "firstLineIndent": first_ind,
                        "tabs": kv_tabs,
                    }
                    if r_idx == 0 and not b.get("title"):
                        p_ov["spaceBefore"] = 8.0
                    if r_idx == len(rows) - 1:
                        p_ov["spaceAfter"] = 8.0
                    if len(rows) <= 10 and r_idx < len(rows) - 1:
                        p_ov["keepWithNext"] = 1
                    elif r_idx == 0 and len(rows) > 1:
                        p_ov["keepWithNext"] = 1
                    paragraphs.append((
                        f"{row['label']}\t{row['sep']}\t{row['value']}",
                        "07 Bio_Box",
                        {"para_override": p_ov},
                    ))
            idx_b += 1

        elif kind == "bio_prose_box":
            bp_paras = b.get("paragraphs") or []
            if bp_paras:
                bp_title = b.get("title") or "வாழ்க்கைக் குறிப்பு"
                bp_li = round(54.0 * cw_scale, 1)
                bp_ri = round(26.0 * cw_scale, 1)
                paragraphs.append((
                    bp_title,
                    "09 Bio_Paragraph_Title",
                    {
                        "para_override": {
                            "leftIndent": bp_li,
                            "rightIndent": bp_ri,
                            "spaceBefore": 8.0,
                            "spaceAfter": 3.5,
                            "keepWithNext": 1,
                        }
                    },
                ))
                for p_idx, p_txt in enumerate(bp_paras):
                    p_ov: Dict[str, Any] = {
                        "leftIndent": bp_li,
                        "rightIndent": bp_ri,
                    }
                    if p_idx == len(bp_paras) - 1:
                        p_ov["spaceAfter"] = 8.0
                    else:
                        p_ov["keepWithNext"] = 1
                    paragraphs.append((p_txt, "09 Bio_Paragraph_Body", {"para_override": p_ov}))
            idx_b += 1

        elif kind == "word_sun":
            paragraphs.append(("", "QP_WordSun_Holder", {"word_sun": b}))
            idx_b += 1

        elif kind == "table":
            paragraphs.append(("@@TABLE@@", "QP_Body", {"rows": b["rows"]}))
            idx_b += 1

        elif kind == "image":
            paragraphs.append((f"[படம் / Image: {b['spec']}]", "04 Word_Bank", None))
            idx_b += 1

        else:
            if b.get("indented"):
                # Join consecutive poem lines with soft line breaks so line spacing stays normal
                # and vertical justification cannot stretch gaps between individual poem lines.
                poem_lines: List[str] = [b["text"]]
                k_p = idx_b + 1
                while k_p < len(blocks):
                    nb = blocks[k_p]
                    if nb.get("kind") != "body" or not nb.get("indented"):
                        break
                    prev_p = poem_lines[-1].strip()
                    nxt_p = (nb.get("text") or "").strip()
                    is_author_line = (
                        prev_p.startswith(("-", "–", "—"))
                        and not prev_p.startswith(("- இப்பாடல்", "- இக்கவிதை", "- இவ்வடிகள்"))
                    )
                    if is_author_line and nxt_p.startswith(('"', '“', "'", "‘")):
                        break
                    if len(poem_lines) >= 12:
                        break
                    poem_lines.append(nb["text"])
                    k_p += 1
                paragraphs.append(("\u2028".join(poem_lines), "06 Poem_Quote", None))
                idx_b = k_p
            else:
                paragraphs.append((b["text"], "QP_Body", None))
                idx_b += 1

    if blocks and cfg["defaults"].get("add_end_ornament", True) and blocks[-1].get("kind") != "end_ornament":
        paragraphs.append(("———— • ————", "08 End_Ornament", None))

    if not paragraphs:
        paragraphs.append(("", "QP_Body", None))

    full_parts: List[str] = []
    para_spans: List[Dict[str, Any]] = []
    cursor = 0

    for idx, (ptxt, pstyle, extra) in enumerate(paragraphs):
        b_start = cursor
        b_len = _utf8_len(ptxt)
        b_end = b_start + b_len
        if extra and "rows" in extra:
            tables_info.append({
                "byte_start": b_start,
                "byte_end": b_end,
                "rows": extra["rows"],
                "table_width": content_width,
            })
        if extra and "word_sun" in extra:
            wordsuns_info.append({
                "byte_start": b_start,
                "spec": extra["word_sun"],
            })
        para_spans.append({
            "byte_start": b_start,
            "byte_end": max(b_start + 1, b_end) if b_len > 0 else b_start,
            "has_text": b_len > 0,
            "char_len": len(ptxt),
            "style": pstyle,
            "para_override": extra.get("para_override") if extra else None,
        })
        full_parts.append(ptxt)
        cursor = b_end + (1 if idx < len(paragraphs) - 1 else 0)

    return "\n".join(full_parts), para_spans, tables_info, wordsuns_info


def _build_header_and_notes(
    meta: Dict[str, Any],
    page_w: float,
    margins: Dict[str, float],
    header_spec: Dict[str, Any],
) -> Tuple[List[Tuple[str, Dict[str, Any]]], float, Optional[int]]:
    """Skill qp-header-notes: builds header block, Set/Code badges, and rounded Notes box."""
    cmds: List[Tuple[str, Dict[str, Any]]] = []
    ml = float(margins["inside"])
    mr = float(margins["outside"])
    mt = float(margins["top"])
    cw = page_w - ml - mr

    tmpl = meta["header_template"]
    set_lbl = meta.get("set_label", "")
    paper_code = meta.get("paper_code", "")
    school = meta["school_name"]
    exam_base = (meta["exam_type_ta"] if meta["is_tamil"] else meta["exam_type_en"]).strip()
    yr_str = str(meta.get("academic_year") or "").strip()
    exam_line = exam_base if (not yr_str or yr_str in exam_base) else f"{exam_base} {yr_str}".strip()
    subject_line = meta["subject_ta"] if meta["is_tamil"] else meta["subject_en"]
    subject_sub = meta.get("subject_en", "") if meta["is_tamil"] and meta.get("subject_en") and meta["subject_en"] != subject_line else ""
    cls_str = str(meta["class_num"]) if meta.get("class_num") else ""

    if tmpl == "samagra_exam":
        top_y = 42.52  # Aligns directly with Samagra INDD coordinates (15mm top badge offset)

        # Page 1 white [Paper] cover rectangle to mask A-Master running header (qp-footer-running)
        cover_idx = len(cmds)
        cmds.append(("frame.create", {
            "rect": [0.5, 0.5, page_w - 0.5, 55.0],
            "content": "unassigned",
        }))
        cmds.append(("object.fill", {"ids": [f"${cover_idx}.id"], "swatch": "[Paper]"}))
        cmds.append(("object.stroke", {"ids": [f"${cover_idx}.id"], "swatch": "[None]"}))

        if set_lbl:
            s_idx = len(cmds)
            cmds.append(("frame.create", {
                "rect": [ml, top_y, ml + 29.0, top_y + 29.0],
                "content": "text",
                "text": set_lbl,
            }))
            cmds.append(("object.fill", {"ids": [f"${s_idx}.id"], "swatch": "[Black]"}))
            cmds.append(("object.stroke", {"ids": [f"${s_idx}.id"], "swatch": "[None]"}))
            cmds.append(("object.textFrameOptions", {"ids": [f"${s_idx}.id"], "verticalJustification": "center"}))
            cmds.append(("text.selectStory", {"frame": f"${s_idx}.id"}))
            cmds.append(("type.alignCenter", {}))
            cmds.append(("type.char", {"attrs": {"fontFamily": "Times New Roman", "fontStyle": "Bold", "size": 18.0, "fill": "[Paper]"}}))

        if paper_code:
            c_idx = len(cmds)
            cmds.append(("frame.create", {
                "rect": [page_w - mr - 63.5, top_y, page_w - mr, top_y + 29.0],
                "content": "text",
                "text": paper_code,
            }))
            cmds.append(("object.fill", {"ids": [f"${c_idx}.id"], "swatch": "[Black]"}))
            cmds.append(("object.stroke", {"ids": [f"${c_idx}.id"], "swatch": "[None]"}))
            cmds.append(("object.textFrameOptions", {"ids": [f"${c_idx}.id"], "verticalJustification": "center"}))
            cmds.append(("text.selectStory", {"frame": f"${c_idx}.id"}))
            cmds.append(("type.alignCenter", {}))
            cmds.append(("type.char", {"attrs": {"fontFamily": "Times New Roman", "fontStyle": "Bold", "size": 15.0, "fill": "[Paper]"}}))

        lines: List[Tuple[str, str, Optional[float]]] = [
            (school, "QP_HeaderCenter", 20.0 if meta["is_tamil"] else 17.0),
            (exam_line, "QP_HeaderCenter", 14.0),
            (subject_line, "QP_HeaderCenter", 14.0),
        ]
        if subject_sub:
            lines.append((subject_sub, "QP_HeaderSubtitle", None))

        if meta["is_tamil"]:
            m1 = f"நேரம்: {meta.get('time') or '90 நிமிடம்'}\tவகுப்பு: {cls_str}"
            m2 = (f"சிந்தனை நேரம் : {meta['cool_off_time']}" if meta.get("cool_off_time") else "") + f"\tமதிப்பெண்: {meta['marks']}"
        else:
            m1 = f"Time: {meta.get('time') or '90 Mins'}\tClass: {cls_str}"
            m2 = (f"Cool-off Time: {meta['cool_off_time']}" if meta.get("cool_off_time") else "") + f"\tMarks: {meta['marks']}"
        lines.append((m1, "QP_HeaderMeta", None))
        lines.append((m2, "QP_HeaderMeta", None))

        header_bottom = top_y + (130.0 if subject_sub else 112.0)
        hdr_idx = len(cmds)
        cmds.append(("frame.create", {
            "rect": [ml, top_y, page_w - mr, header_bottom],
            "content": "text",
            "text": "\n".join(x[0] for x in lines),
        }))
        off = 0
        for txt, st_name, sz in lines:
            bl = _utf8_len(txt)
            if bl > 0:
                cmds.append(("text.select", {"story": f"${hdr_idx}.story", "anchor": off, "focus": off + bl}))
                cmds.append(("style.paragraph.apply", {"name": st_name}))
                if sz is not None:
                    cmds.append(("type.char", {"attrs": {"size": sz, "leading": {"kind": "points", "value": max(20.0, sz + 2.0)}}}))
            off += bl + 1

        next_y = header_bottom + 6.0

        # Rounded Notes Box (குறிப்புகள் :) with exact fitFrameToContent padding
        notes_lines = meta.get("notes_lines") or []
        notes_frame_idx: Optional[int] = None
        if notes_lines:
            note_title = notes_lines[0]
            note_items = notes_lines[1:]
            formatted_notes = [note_title] + [f"•\t{ni}" for ni in note_items]
            nt_idx = len(cmds)
            notes_frame_idx = nt_idx
            cmds.append(("frame.create", {
                "rect": [ml + 0.5, next_y, page_w - mr - 0.5, next_y + 420.0],
                "content": "text",
                "text": "\n".join(formatted_notes),
            }))
            cmds.append(("object.stroke", {"ids": [f"${nt_idx}.id"], "swatch": "[Black]", "weight": 1.0}))
            cmds.append(("object.fill", {"ids": [f"${nt_idx}.id"], "swatch": "[None]"}))
            cmds.append(("object.cornerOptions", {"ids": [f"${nt_idx}.id"], "shape": "rounded", "size": 8.5}))
            cmds.append(("object.textFrameOptions", {"ids": [f"${nt_idx}.id"], "inset": [6.0, 9.0, 6.0, 9.0]}))
            off = 0
            for n_i, ntxt in enumerate(formatted_notes):
                bl = _utf8_len(ntxt)
                if bl > 0:
                    cmds.append(("text.select", {"story": f"${nt_idx}.story", "anchor": off, "focus": off + bl}))
                    cmds.append(("style.paragraph.apply", {"name": "QP_NoteHeading" if n_i == 0 else "QP_NoteBullet"}))
                    if n_i == len(formatted_notes) - 1:
                        cmds.append(("type.para", {"attrs": {"spaceAfter": 0.0}}))
                off += bl + 1
            cmds.append(("object.fit", {"mode": "fitFrameToContent", "axis": "height", "ref": 0, "ids": [f"${nt_idx}.id"]}))

        return cmds, next_y, notes_frame_idx

    elif tmpl == "gonzaga_box":
        cover_idx = len(cmds)
        cmds.append(("frame.create", {
            "rect": [0.5, 0.5, page_w - 0.5, 32.0],
            "content": "unassigned",
        }))
        cmds.append(("object.fill", {"ids": [f"${cover_idx}.id"], "swatch": "[Paper]"}))
        cmds.append(("object.stroke", {"ids": [f"${cover_idx}.id"], "swatch": "[None]"}))

        header_top = mt + (14.0 if set_lbl else 0.0)
        if set_lbl:
            set_box_idx = len(cmds)
            cmds.append(("frame.create", {
                "rect": [page_w - mr - 24, mt - 18, page_w - mr, mt + 6],
                "content": "text",
                "text": set_lbl,
            }))
            cmds.append(("object.stroke", {"ids": [f"${set_box_idx}.id"], "swatch": "[Black]", "weight": 1.0}))
            cmds.append(("object.textFrameOptions", {"ids": [f"${set_box_idx}.id"], "verticalJustification": "center"}))
            cmds.append(("text.selectStory", {"frame": f"${set_box_idx}.id"}))
            cmds.append(("type.alignCenter", {}))
            cmds.append(("type.char", {"attrs": {"fontFamily": "Times New Roman", "fontStyle": "Bold", "size": 15.0}}))

        hlines: List[str] = [school, exam_line, subject_line]
        if meta["is_tamil"]:
            name_line = "பெயர் : " + ("_" * (17 if cw < 420 else 26))
            meta1 = f"{name_line}\tமதிப்பெண் : {meta['marks']}" if meta.get("show_name_line") else f"நேரம் : {meta.get('time') or '90 நிமிடம்'}\tமதிப்பெண் : {meta['marks']}"
            meta2 = f"வகுப்பு : {cls_str}" + (f"\tநேரம் : {meta['time']}" if meta.get("show_name_line") and meta.get("time") else "")
        else:
            name_line = "Name : " + ("_" * (17 if cw < 420 else 26))
            meta1 = f"{name_line}\tMarks : {meta['marks']}" if meta.get("show_name_line") else f"Time : {meta.get('time') or '90 Mins'}\tMarks : {meta['marks']}"
            meta2 = f"Class : {cls_str}" + (f"\tTime : {meta['time']}" if meta.get("show_name_line") and meta.get("time") else "")

        hlines.extend([meta1, meta2])
        header_h = 124.0 if cw < 420 else 116.0
        header_bottom = header_top + header_h

        hdr_idx = len(cmds)
        cmds.append(("frame.create", {
            "rect": [ml - 4, header_top, page_w - mr + 4, header_bottom],
            "content": "text",
            "text": "\n".join(hlines),
        }))
        cmds.append(("object.stroke", {"ids": [f"${hdr_idx}.id"], "swatch": "[Black]", "weight": 1.0}))
        cmds.append(("object.cornerOptions", {"ids": [f"${hdr_idx}.id"], "shape": "rounded", "size": 7.0}))
        cmds.append(("object.textFrameOptions", {"ids": [f"${hdr_idx}.id"], "inset": [6, 10, 6, 10]}))

        off = 0
        for p_i, ln in enumerate(hlines):
            bl = _utf8_len(ln)
            if bl > 0:
                cmds.append(("text.select", {"story": f"${hdr_idx}.story", "anchor": off, "focus": off + bl}))
                if p_i < 3:
                    cmds.append(("style.paragraph.apply", {"name": "QP_HeaderCenter"}))
                    cmds.append(("type.char", {"attrs": {"size": meta["title_size"] if p_i == 0 else max(12.0, meta["title_size"] - 1.0)}}))
                else:
                    cmds.append(("style.paragraph.apply", {"name": "QP_HeaderMeta"}))
            off += bl + 1

        return cmds, header_bottom + 10.0, None

    else:  # clean_rule
        cover_idx = len(cmds)
        cmds.append(("frame.create", {
            "rect": [0.5, 0.5, page_w - 0.5, 32.0],
            "content": "unassigned",
        }))
        cmds.append(("object.fill", {"ids": [f"${cover_idx}.id"], "swatch": "[Paper]"}))
        cmds.append(("object.stroke", {"ids": [f"${cover_idx}.id"], "swatch": "[None]"}))

        if set_lbl:
            s_idx = len(cmds)
            cmds.append(("frame.create", {
                "rect": [page_w - mr - 24, mt - 14, page_w - mr, mt + 8],
                "content": "text",
                "text": set_lbl,
            }))
            cmds.append(("object.stroke", {"ids": [f"${s_idx}.id"], "swatch": "[Black]", "weight": 1.0}))
            cmds.append(("object.textFrameOptions", {"ids": [f"${s_idx}.id"], "verticalJustification": "center"}))
            cmds.append(("text.selectStory", {"frame": f"${s_idx}.id"}))
            cmds.append(("type.alignCenter", {}))
            cmds.append(("type.char", {"attrs": {"fontFamily": "Times New Roman", "fontStyle": "Bold", "size": 14.0}}))

        clines: List[str] = [school, exam_line, subject_line]
        if meta["is_tamil"]:
            m1 = (f"பெயர் : {'_' * 22}" if meta.get("show_name_line") else f"வகுப்பு : {cls_str}") + f"\tமதிப்பெண் : {meta['marks']}"
            m2 = f"வகுப்பு : {cls_str}" + (f"\tநேரம் : {meta['time']}" if meta.get("time") else "")
        else:
            m1 = (f"Name : {'_' * 22}" if meta.get("show_name_line") else f"Class : {cls_str}") + f"\tMarks : {meta['marks']}"
            m2 = f"Class : {cls_str}" + (f"\tTime : {meta['time']}" if meta.get("time") else "")
        clines.extend([m1, m2])

        header_bottom = mt + 108.0
        hdr_idx = len(cmds)
        cmds.append(("frame.create", {
            "rect": [ml, mt, page_w - mr, header_bottom - 6],
            "content": "text",
            "text": "\n".join(clines),
        }))
        off = 0
        for p_i, ln in enumerate(clines):
            bl = _utf8_len(ln)
            if bl > 0:
                cmds.append(("text.select", {"story": f"${hdr_idx}.story", "anchor": off, "focus": off + bl}))
                cmds.append(("style.paragraph.apply", {"name": "QP_HeaderCenter" if p_i < 3 else "QP_HeaderMeta"}))
            off += bl + 1

        rule_idx = len(cmds)
        cmds.append(("line.create", {"a": [ml, header_bottom], "b": [page_w - mr, header_bottom]}))
        cmds.append(("object.stroke", {"ids": [f"${rule_idx}.id"], "swatch": "[Black]", "weight": 2.0, "type": {"kind": "thickThin"}}))
        return cmds, header_bottom + 10.0, None


def _build_footer_and_running(
    meta: Dict[str, Any],
    page_w: float,
    page_h: float,
    margins: Dict[str, float],
    grep_list: List[Dict[str, str]],
) -> List[Tuple[str, Dict[str, Any]]]:
    """Skill qp-footer-running: builds A-Master running header & footer."""
    cmds: List[Tuple[str, Dict[str, Any]]] = []
    ml = float(margins["inside"])
    mr = float(margins["outside"])
    cw = page_w - ml - mr

    if meta["footer_style"] == "samagra_master":
        # Top running header on A-Master (hidden on Page 1 by white cover rectangle)
        subj_short = meta.get("subject_short") or (meta["subject_ta"] if meta["is_tamil"] else meta["subject_en"])
        rh_idx = len(cmds)
        cmds.append(("frame.create", {
            "spread": {"kind": "parent", "index": 0},
            "rect": [ml, 23.0, page_w - mr, 43.0],
            "content": "text",
            "text": subj_short,
        }))
        cmds.append(("text.selectStory", {"frame": f"${rh_idx}.id"}))
        cmds.append(("type.alignRight", {}))
        cmds.append(("type.char", {
            "attrs": {
                "fontFamily": "TAU-Paalai" if meta["is_tamil"] else "Times New Roman",
                "fontStyle": "Unicode" if meta["is_tamil"] else "Regular",
                "size": 13.0,
            }
        }))
        if meta["is_tamil"] and grep_list:
            cmds.append(("type.para", {"attrs": {"align": "right", "grepStyles": grep_list}}))

        # Top horizontal rule on A-Master (hidden on Page 1 by white cover rectangle, visible on Pages 2+)
        top_rule_y = 46.5
        tln_idx = len(cmds)
        cmds.append(("line.create", {"spread": {"kind": "parent", "index": 0}, "a": [ml, top_rule_y], "b": [page_w - mr, top_rule_y]}))
        cmds.append(("object.stroke", {"ids": [f"${tln_idx}.id"], "swatch": "[Black]", "weight": 1.0}))

        # Bottom rule at page_h - 46 pt
        rule_y = page_h - 46.0
        ln_idx = len(cmds)
        cmds.append(("line.create", {"spread": {"kind": "parent", "index": 0}, "a": [ml, rule_y], "b": [page_w - mr, rule_y]}))
        cmds.append(("object.stroke", {"ids": [f"${ln_idx}.id"], "swatch": "[Black]", "weight": 1.0}))

        # Bottom footer: Paper Code left + 1/N dynamic page fraction right
        pcode = meta.get("paper_code", "")
        foot_prefix = f"{pcode}\t\ue000/" if pcode else "\t\ue000/"
        insert_pos = _utf8_len(foot_prefix)
        f_idx = len(cmds)
        cmds.append(("frame.create", {
            "spread": {"kind": "parent", "index": 0},
            "rect": [ml, rule_y + 4.0, page_w - mr, rule_y + 24.0],
            "content": "text",
            "text": foot_prefix,
        }))
        cmds.append(("text.select", {"story": f"${f_idx}.story", "anchor": insert_pos, "focus": insert_pos}))
        cmds.append(("variables.insert", {"name": "Last Page Number"}))
        cmds.append(("text.selectStory", {"frame": f"${f_idx}.id"}))
        cmds.append(("type.char", {"attrs": {"fontFamily": "Times New Roman", "fontStyle": "Regular", "size": 12.5}}))
        cmds.append(("type.para", {"attrs": {"align": "left", "tabs": [{"position": cw, "align": "right"}]}}))
        return cmds

    else:  # dash_page
        # Top horizontal rule on A-Master (hidden on Page 1 by white cover rectangle, visible on Pages 2+)
        top_rule_y = 26.0
        tln_idx = len(cmds)
        cmds.append(("line.create", {"spread": {"kind": "parent", "index": 0}, "a": [ml, top_rule_y], "b": [page_w - mr, top_rule_y]}))
        cmds.append(("object.stroke", {"ids": [f"${tln_idx}.id"], "swatch": "[Black]", "weight": 0.75}))

        rule_y = page_h - 32.0
        ln_idx = len(cmds)
        cmds.append(("line.create", {"spread": {"kind": "parent", "index": 0}, "a": [ml, rule_y], "b": [page_w - mr, rule_y]}))
        cmds.append(("object.stroke", {"ids": [f"${ln_idx}.id"], "swatch": "[Black]", "weight": 0.75}))

        f_idx = len(cmds)
        footer_text = f"{meta['paper_code']}\t- \ue000 -" if meta.get("paper_code") else "- \ue000 -"
        cmds.append(("frame.create", {
            "spread": {"kind": "parent", "index": 0},
            "rect": [ml, rule_y + 3.0, page_w - mr, page_h - 10.0],
            "content": "text",
            "text": footer_text,
        }))
        cmds.append(("text.selectStory", {"frame": f"${f_idx}.id"}))
        cmds.append(("type.char", {"attrs": {"fontFamily": "Times New Roman", "fontStyle": "Regular", "size": 10.5}}))
        if meta.get("paper_code"):
            cmds.append(("type.para", {"attrs": {"align": "left", "tabs": [{"position": cw / 2.0, "align": "center"}]}}))
        else:
            cmds.append(("type.alignCenter", {}))
        return cmds


def _build_wordsun_commands(
    spec: Dict[str, Any],
    content_width: float,
    body_story_ref: str,
    insert_pos: int,
    body_font: str,
    body_style: str,
    body_size: float,
    grep_list: List[Dict[str, str]],
    ws_scale: float = 1.0,
) -> List[Tuple[str, Dict[str, Any]]]:
    """Build grouped vector boxes + curved arrows for சொற்சூரியன் and anchor inline."""
    cmds: List[Tuple[str, Dict[str, Any]]] = []

    def add(cmd: str, params: Dict[str, Any]) -> int:
        idx = len(cmds)
        cmds.append((cmd, params))
        return idx

    layout = spec.get("layout", "radial4")
    center_txt = spec.get("center", "").strip()
    branches = spec.get("branches", ["", "", "", ""])
    s = min(1.0, (content_width - 20.0) / 410.0) * max(0.82, min(1.0, ws_scale))
    ws_font_sz = max(11.5, min(body_size, 13.5))
    ws_lead = round(ws_font_sz + 3.0, 1)
    stroke_w = round(max(1.2, 1.55 * s), 2)
    arrow_w = round(max(0.75, 0.9 * s), 2)
    corner_sz = round(10.0 * s, 1)

    arrow_specs: List[Tuple[List[float], List[float]]] = []
    box_specs: List[Tuple[List[float], str]] = []

    if layout == "tree3":
        b_list = (branches + ["", "", ""])[:3]
        W = round(min(content_width - 4.0, 496.0), 1)
        top_w = round(max(W * 0.52, min(W * 0.72, (len(center_txt) * 7.6 + 26.0) * s)), 1)
        top_x0 = round((W - top_w) / 2.0, 1)
        top_h = round((38.0 if len(center_txt) > 32 or "\n" in center_txt else 30.0) * s, 1)
        mid_w = round(W * 0.465, 1)
        mid_y0 = round(top_h + 30.0 * s, 1)
        mid_h = round((36.0 if max(len(b_list[0]), len(b_list[1])) > 27 else 29.0) * s, 1)
        bot_w = round(max(W * 0.52, min(W * 0.74, (len(b_list[2]) * 7.8 + 26.0) * s)), 1)
        bot_x0 = round((W - bot_w) / 2.0, 1)
        bot_y0 = round(mid_y0 + mid_h + 28.0 * s, 1)
        bot_h = round((36.0 if len(b_list[2]) > 32 else 29.0) * s, 1)

        arrow_specs = [
            ([round(top_x0 + top_w * 0.25, 1), top_h], [round(mid_w * 0.52, 1), round(mid_y0 - 2.5 * s, 1)]),
            ([round(top_x0 + top_w * 0.75, 1), top_h], [round(W - mid_w * 0.52, 1), round(mid_y0 - 2.5 * s, 1)]),
            ([round(W * 0.50, 1), top_h], [round(W * 0.50, 1), round(bot_y0 - 2.5 * s, 1)]),
        ]
        box_specs = [
            ([0.0, mid_y0, mid_w, mid_y0 + mid_h], b_list[0]),
            ([W - mid_w, mid_y0, W, mid_y0 + mid_h], b_list[1]),
            ([bot_x0, bot_y0, bot_x0 + bot_w, bot_y0 + bot_h], b_list[2]),
            ([top_x0, 0.0, top_x0 + top_w, top_h], center_txt),
        ]

    elif layout == "radial6":
        b_list = (branches + ["", "", "", "", "", ""])[:6]
        W = round(min(content_width - 8.0, 446.0 * s), 1)
        H = round(138.0 * s, 1)
        o_w = round(120.0 * s, 1)
        o_h = round(28.0 * s, 1)
        c_w = round(min(170.0 * s, max(126.0 * s, (len(center_txt) * 6.5 + 24.0) * s)), 1)
        c_h = round((40.0 if len(center_txt) > 16 or "\n" in center_txt else 32.0) * s, 1)
        cx, cy = W / 2.0, H / 2.0
        centers_6 = [
            (o_w / 2.0, o_h / 2.0),
            (cx, o_h / 2.0),
            (W - o_w / 2.0, o_h / 2.0),
            (o_w / 2.0, H - o_h / 2.0),
            (cx, H - o_h / 2.0),
            (W - o_w / 2.0, H - o_h / 2.0),
        ]
        targets_6 = [
            [o_w * 0.65, o_h + 2.5 * s],
            [cx, o_h + 2.5 * s],
            [W - o_w * 0.65, o_h + 2.5 * s],
            [o_w * 0.65, H - o_h - 2.5 * s],
            [cx, H - o_h - 2.5 * s],
            [W - o_w * 0.65, H - o_h - 2.5 * s],
        ]
        for idx6 in range(6):
            arrow_specs.append(([round(cx, 1), round(cy, 1)], [round(targets_6[idx6][0], 1), round(targets_6[idx6][1], 1)]))
        for idx6, (bx, by) in enumerate(centers_6):
            box_specs.append(([round(bx - o_w / 2.0, 1), round(by - o_h / 2.0, 1), round(bx + o_w / 2.0, 1), round(by + o_h / 2.0, 1)], b_list[idx6]))
        box_specs.append(([round(cx - c_w / 2.0, 1), round(cy - c_h / 2.0, 1), round(cx + c_w / 2.0, 1), round(cy + c_h / 2.0, 1)], center_txt))

    else:  # radial4 (matches D:\DesignCraft-QP\assets 4-spoke சொற்சூரியன்)
        b_list = (branches + ["", "", "", ""])[:4]
        max_b = max((len(x) for x in b_list), default=8)
        o_w = round(min(168.0 * s, max(112.0 * s, (max_b * 7.6 + 22.0) * s)), 1)
        o_h = round((42.0 if max_b > 17 else 30.0) * s, 1)
        is_three_line_c = len(center_txt) > 34
        is_two_line_c = len(center_txt) > 16 or "\n" in center_txt
        c_w = round(min(176.0 * s, max(128.0 * s, ((len(center_txt) * (4.6 if is_two_line_c else 7.2)) + 24.0) * s)), 1)
        c_h = round((48.0 if is_three_line_c else (40.0 if is_two_line_c else 32.0)) * s, 1)
        W = round(min(content_width - 8.0, max(416.0 * s, 2 * o_w + c_w + 46.0 * s)), 1)
        H = round(max(114.0 * s, c_h + 2 * o_h + 18.0 * s), 1)
        cx, cy = W / 2.0, H / 2.0

        arrow_specs = [
            ([round(cx - c_w * 0.22, 1), round(cy - c_h * 0.15, 1)], [round(o_w + 2.5 * s, 1), round(o_h * 0.65, 1)]),
            ([round(cx + c_w * 0.22, 1), round(cy - c_h * 0.15, 1)], [round(W - o_w - 2.5 * s, 1), round(o_h * 0.65, 1)]),
            ([round(cx - c_w * 0.22, 1), round(cy + c_h * 0.15, 1)], [round(o_w + 2.5 * s, 1), round(H - o_h * 0.65, 1)]),
            ([round(cx + c_w * 0.22, 1), round(cy + c_h * 0.15, 1)], [round(W - o_w - 2.5 * s, 1), round(H - o_h * 0.65, 1)]),
        ]
        box_specs = [
            ([0.0, 0.0, o_w, o_h], b_list[0]),
            ([W - o_w, 0.0, W, o_h], b_list[1]),
            ([0.0, H - o_h, o_w, H], b_list[2]),
            ([W - o_w, H - o_h, W, H], b_list[3]),
            ([round(cx - c_w / 2.0, 1), round(cy - c_h / 2.0, 1), round(cx + c_w / 2.0, 1), round(cy + c_h / 2.0, 1)], center_txt),
        ]

    group_ids: List[str] = []
    for a_pt, b_pt in arrow_specs:
        li = add("line.create", {"a": a_pt, "b": b_pt})
        add("object.stroke", {"ids": [f"${li}.id"], "swatch": "[Black]", "weight": arrow_w, "end": "curved"})
        group_ids.append(f"${li}.id")

    for rect, btxt in box_specs:
        fi = add("frame.create", {"rect": rect, "content": "text", "text": btxt})
        add("object.fill", {"ids": [f"${fi}.id"], "swatch": "[Paper]"})
        add("object.stroke", {"ids": [f"${fi}.id"], "swatch": "[Black]", "weight": stroke_w})
        add("object.cornerOptions", {"ids": [f"${fi}.id"], "shape": "rounded", "size": corner_sz})
        add("object.textFrameOptions", {"ids": [f"${fi}.id"], "verticalJustification": "center", "inset": [3.0, 6.0, 3.0, 6.0]})
        if btxt:
            add("text.selectStory", {"frame": f"${fi}.id"})
            add("type.alignCenter", {})
            add("type.char", {"attrs": {"fontFamily": body_font, "fontStyle": body_style, "size": ws_font_sz, "leading": {"kind": "points", "value": ws_lead}}})
            if grep_list:
                add("type.para", {"attrs": {"align": "center", "hyphenate": False, "grepStyles": grep_list}})
        group_ids.append(f"${fi}.id")

    grp_idx = add("object.group", {"ids": group_ids})
    add("anchored.insert", {
        "ids": [f"${grp_idx}.id"],
        "story": "@@BODY_STORY@@",
        "pos": insert_pos,
        "position": "inline",
    })
    add("text.select", {"story": "@@BODY_STORY@@", "anchor": insert_pos, "focus": insert_pos + 3})
    add("style.paragraph.apply", {"name": "QP_WordSun_Holder"})
    return cmds


def _rebase_cmds(cmds: List[Tuple[str, Dict[str, Any]]], offset: int) -> List[Tuple[str, Dict[str, Any]]]:
    def _rb(obj: Any) -> Any:
        if isinstance(obj, str):
            return re.sub(r"\$(\d+)\.", lambda m: f"${int(m.group(1)) + offset}.", obj)
        if isinstance(obj, list):
            return [_rb(x) for x in obj]
        if isinstance(obj, dict):
            return {k: _rb(v) for k, v in obj.items()}
        return obj

    return [(cmd, _rb(params)) for cmd, params in cmds]


def build_single_qp(
    txt_path: str | Path,
    out_path: Optional[str | Path] = None,
    config_path: Optional[str] = None,
    export_pdf: bool = False,
    export_preview: bool = False,
) -> Dict[str, Any]:
    txt_p = Path(txt_path).resolve()
    parsed = parse_qp_file(txt_p, config_path=config_path)
    meta = parsed["meta"]
    blocks = parsed["blocks"]
    cfg = parsed["config"]
    cli_path = cfg["designcraft_cli"]
    temp_dir = cfg.get("temp_dir")

    # Load modular skill specs
    _page_spec = load_skill_spec(cfg, "qp-page-setup", "page_presets.json")
    header_spec = load_skill_spec(cfg, "qp-header-notes", "header_specs.json")

    if out_path is None:
        out_dc = txt_p.with_suffix(".designcraft")
    else:
        out_dc = Path(out_path).resolve()
        if out_dc.suffix.lower() != ".designcraft":
            out_dc = out_dc.with_suffix(".designcraft")

    psize_name = meta["paper_size"] if meta["paper_size"] in cfg["paper_sizes"] else "A4"
    psize = cfg["paper_sizes"][psize_name]
    page_w = float(psize["width"])
    page_h = float(psize["height"])
    margins = meta["margins"]
    ml = float(margins["inside"])
    mr = float(margins["outside"])
    mt = float(margins["top"])
    mb = float(margins["bottom"])
    cw = page_w - ml - mr

    body_font = meta["body_font"]
    body_style = "Unicode" if body_font.startswith("TAU-") else "Regular"
    instr_font = meta["instr_font"]
    instr_style = "Unicode" if instr_font.startswith("TAU-") else "Bold"
    title_font = meta["title_font"]
    title_style = "Unicode" if title_font.startswith("TAU-") else "Bold"

    grep_pat = cfg["defaults"]["numeral_grep_pattern"]
    char_style_name = cfg["defaults"].get("numeral_char_style_name", "Times New Roman")
    instr_char_style_name = cfg["defaults"].get("instr_numeral_char_style_name", "Times New Roman Bold")
    grep_list = [{"style": char_style_name, "pattern": grep_pat}] if meta["is_tamil"] else []
    instr_grep_list = [{"style": instr_char_style_name, "pattern": grep_pat}] if meta["is_tamil"] else []

    cmds: List[Tuple[str, Dict[str, Any]]] = []

    # 1. Skill: qp-page-setup
    cmds.append(("file.new", {
        "preset": psize["preset"],
        "intent": "print",
        "units": "millimeters",
        "facingPages": False,
        "margins": margins,
        "title": meta["stem"],
    }))

    # 2. Skill: qp-content-styles (Character Style + Exact INDD Styles)
    cmds.append(("style.character.create", {
        "name": char_style_name,
        "chars": {
            "fontFamily": "Times New Roman",
            "fontStyle": "Regular",
            "size": meta["body_size"],
            "leading": {"kind": "points", "value": meta["body_leading"]},
            "ligatures": False,
        },
    }))

    cmds.append(("style.character.create", {
        "name": instr_char_style_name,
        "chars": {
            "fontFamily": "Times New Roman",
            "fontStyle": "Bold",
            "size": max(14.0, meta["instr_size"]),
            "leading": {"kind": "points", "value": meta["instr_leading"]},
            "ligatures": False,
        },
    }))

    cmds.append(("style.paragraph.create", {
        "name": "QP_HeaderCenter",
        "para": {"align": "center", "spaceBefore": 1.0, "spaceAfter": 2.0, "hyphenate": False, "grepStyles": grep_list},
        "chars": {"fontFamily": title_font, "fontStyle": title_style, "size": meta["title_size"], "leading": {"kind": "points", "value": meta["title_size"] + 4.0}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "QP_HeaderSubtitle",
        "para": {"align": "center", "spaceBefore": 0.5, "spaceAfter": 3.0, "hyphenate": False},
        "chars": {"fontFamily": "Times New Roman", "fontStyle": "Regular", "size": 12.0, "leading": {"kind": "points", "value": 16.0}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "QP_HeaderMeta",
        "para": {
            "align": "left",
            "spaceBefore": 2.5,
            "spaceAfter": 1.5,
            "hyphenate": False,
            "tabs": [{"position": cw - 15.0 if meta["header_template"] == "gonzaga_box" else cw, "align": "right"}],
            "grepStyles": grep_list,
        },
        "chars": {
            "fontFamily": body_font,
            "fontStyle": body_style,
            "size": 14.0 if meta["header_template"] == "samagra_exam" else 12.0,
            "leading": {"kind": "points", "value": 18.0 if meta["header_template"] == "samagra_exam" else 16.0},
        },
    }))

    cmds.append(("style.paragraph.create", {
        "name": "QP_NoteHeading",
        "para": {"align": "left", "spaceBefore": 0.0, "spaceAfter": 3.0, "keepWithNext": 1, "keepLinesTogether": True, "keepAllLines": True, "hyphenate": False, "grepStyles": grep_list},
        "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": 13.0, "leading": {"kind": "points", "value": 18.0}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "QP_NoteBullet",
        "para": {
            "align": "left",
            "leftIndent": 36.0,
            "firstLineIndent": -20.0,
            "spaceBefore": 1.5,
            "spaceAfter": 2.0,
            "hyphenate": False,
            "tabs": [{"position": 16.0, "align": "left"}, {"position": 36.0, "align": "left"}],
            "grepStyles": grep_list,
        },
        "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": 13.0, "leading": {"kind": "points", "value": 18.0}},
    }))

    # Exact InDesign Paragraph Styles (Section instructions in TAU-Marutham Bold + Times New Roman Bold numerals)
    cmds.append(("style.paragraph.create", {
        "name": "01 Section_Header",
        "para": {
            "align": "left",
            "spaceBefore": 5.669291338582678,
            "spaceAfter": 5.669291338582678,
            "keepWithNext": 1,
            "keepLinesTogether": True,
            "keepAllLines": True,
            "hyphenate": False,
            "tabs": [{"position": cw, "align": "right"}],
            "grepStyles": instr_grep_list,
        },
        "chars": {
            "fontFamily": instr_font,
            "fontStyle": instr_style,
            "size": max(14.0, meta["instr_size"]),
            "leading": {"kind": "points", "value": meta["instr_leading"]},
        },
    }))

    cmds.append(("style.paragraph.create", {
        "name": "02 Question_Content",
        "para": {
            "align": "leftJustified" if meta["header_template"] == "samagra_exam" else "left",
            "leftIndent": 28.34645669291339,
            "firstLineIndent": -28.34645669291339,
            "spaceBefore": meta["space_after_question"],
            "spaceAfter": meta["space_after_question"],
            "keepLinesTogether": True,
            "keepAllLines": True,
            "hyphenate": False,
            "tabs": [{"position": 28.34645669291339, "align": "left"}, {"position": cw, "align": "right"}],
            "grepStyles": grep_list,
        },
        "chars": {
            "fontFamily": body_font,
            "fontStyle": body_style,
            "size": meta["body_size"],
            "leading": {"kind": "points", "value": meta["body_leading"]},
        },
    }))

    cmds.append(("style.paragraph.create", {
        "name": "02 Question_Internal_chooise",
        "para": {
            "align": "leftJustified",
            "leftIndent": 56.0,
            "firstLineIndent": -28.34645669291339,
            "spaceBefore": 3.0,
            "spaceAfter": 4.0,
            "keepLinesTogether": True,
            "keepAllLines": True,
            "hyphenate": False,
            "tabs": [{"position": 56.0, "align": "left"}, {"position": cw, "align": "right"}],
            "grepStyles": grep_list,
        },
        "chars": {
            "fontFamily": body_font,
            "fontStyle": body_style,
            "size": meta["body_size"],
            "leading": {"kind": "points", "value": meta["body_leading"]},
        },
    }))

    scale = cw / 510.23622047244095
    t1 = round(max(24.0, 28.35 * scale), 1)
    t2 = round(t1 + max(24.0, 29.65 * scale), 1)
    t3 = round(max(cw * 0.50, 257.0 * scale), 1)
    t4 = round(t3 + max(24.0, 28.0 * scale), 1)
    opt_tabs = [
        {"position": t1, "align": "left"},
        {"position": t2, "align": "left"},
        {"position": t3, "align": "left"},
        {"position": t4, "align": "left"},
        {"position": cw, "align": "right"},
    ]
    cmds.append(("style.paragraph.create", {
        "name": "03 Answer_Option",
        "para": {
            "align": "left",
            "spaceBefore": 1.5,
            "spaceAfter": 3.0,
            "hyphenate": False,
            "tabs": opt_tabs,
            "grepStyles": grep_list,
        },
        "chars": {
            "fontFamily": body_font,
            "fontStyle": body_style,
            "size": meta["body_size"],
            "leading": {"kind": "points", "value": meta["body_leading"]},
        },
    }))

    cmds.append(("style.paragraph.create", {
        "name": "04 Word_Bank",
        "para": {
            "align": "center",
            "leftIndent": 10.0,
            "rightIndent": 10.0,
            "spaceBefore": 5.0,
            "spaceAfter": 6.0,
            "hyphenate": False,
            "borderOn": True,
            "borderWeights": [0.8, 0.8, 0.8, 0.8],
            "borderColor": "[Black]",
            "borderOffsets": [4.0, 6.0, 4.0, 6.0],
            "borderCorners": [{"shape": "rounded", "size": 5.0}] * 4,
            "shadingOn": True,
            "shadingColor": "[Black]",
            "shadingTint": 0.04,
            "shadingOffsets": [4.0, 6.0, 4.0, 6.0],
            "grepStyles": grep_list,
        },
        "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": max(12.0, meta["body_size"] - 0.5), "leading": {"kind": "points", "value": meta["body_leading"] - 1.0}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "05 Choice_Or",
        "para": {"align": "center", "spaceBefore": 3.0, "spaceAfter": 3.0, "hyphenate": False, "grepStyles": grep_list},
        "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": meta["body_leading"]}},
    }))

    poem_lead = round(max(meta["body_size"] + 2.5, meta["body_leading"] - 1.5), 1)
    cmds.append(("style.paragraph.create", {
        "name": "06 Poem_Quote",
        "para": {"align": "left", "leftIndent": 48.0, "spaceBefore": 1.5, "spaceAfter": 2.0, "keepLinesTogether": True, "keepAllLines": True, "hyphenate": False, "grepStyles": grep_list},
        "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": poem_lead}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "07 Bio_Box",
        "para": {
            "align": "left",
            "leftIndent": 168.0,
            "firstLineIndent": -126.0,
            "rightIndent": 10.0,
            "spaceBefore": 2.5,
            "spaceAfter": 2.5,
            "keepLinesTogether": True,
            "keepAllLines": True,
            "hyphenate": False,
            "borderOn": True,
            "borderMerge": True,
            "borderWeights": [0.9, 0.9, 0.9, 0.9],
            "borderColor": "[Black]",
            "borderOffsets": [5.0, 12.0, 5.0, 10.0],
            "borderCorners": [{"shape": "rounded", "size": 8.5}] * 4,
            "tabs": [{"position": 152.0, "align": "left"}, {"position": 168.0, "align": "left"}],
            "grepStyles": grep_list,
        },
        "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": meta["body_leading"]}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "09 Bio_Paragraph_Title",
        "para": {
            "align": "center",
            "leftIndent": 54.0,
            "rightIndent": 26.0,
            "spaceBefore": 8.0,
            "spaceAfter": 3.5,
            "keepWithNext": 1,
            "keepLinesTogether": True,
            "keepAllLines": True,
            "hyphenate": False,
            "borderOn": True,
            "borderMerge": True,
            "borderWeights": [0.9, 0.9, 0.9, 0.9],
            "borderColor": "[Black]",
            "borderOffsets": [6.0, 12.0, 6.0, 12.0],
            "borderCorners": [{"shape": "rounded", "size": 6.0}] * 4,
            "grepStyles": instr_grep_list,
        },
        "chars": {"fontFamily": instr_font, "fontStyle": instr_style, "size": meta["body_size"], "leading": {"kind": "points", "value": meta["body_leading"]}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "09 Bio_Paragraph_Body",
        "para": {
            "align": "leftJustified",
            "leftIndent": 54.0,
            "rightIndent": 26.0,
            "spaceBefore": 2.0,
            "spaceAfter": 3.0,
            "keepLinesTogether": True,
            "keepAllLines": True,
            "hyphenate": False,
            "borderOn": True,
            "borderMerge": True,
            "borderWeights": [0.9, 0.9, 0.9, 0.9],
            "borderColor": "[Black]",
            "borderOffsets": [6.0, 12.0, 6.0, 12.0],
            "borderCorners": [{"shape": "rounded", "size": 6.0}] * 4,
            "grepStyles": grep_list,
        },
        "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": meta["body_leading"]}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "QP_WordSun_Holder",
        "para": {"align": "center", "spaceBefore": 6.0, "spaceAfter": 8.0, "keepWithNext": 0, "hyphenate": False},
        "chars": {"fontFamily": "Times New Roman", "fontStyle": "Regular", "size": 12.0, "leading": {"kind": "auto"}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "08 End_Ornament",
        "para": {"align": "center", "spaceBefore": 8.0, "spaceAfter": 4.0, "hyphenate": False},
        "chars": {"fontFamily": "Times New Roman", "fontStyle": "Regular", "size": 12.0, "leading": {"kind": "points", "value": 16.0}},
    }))

    # LP/UP Gonzaga Instruction + Match styles
    cmds.append(("style.paragraph.create", {
        "name": "QP_Instruction",
        "para": {
            "align": "left",
            "leftIndent": 28.0,
            "firstLineIndent": -28.0,
            "spaceBefore": 8.0,
            "spaceAfter": 3.5,
            "keepWithNext": 1,
            "keepLinesTogether": True,
            "keepAllLines": True,
            "hyphenate": False,
            "tabs": [{"position": 28.0, "align": "left"}, {"position": cw, "align": "right"}],
            "grepStyles": instr_grep_list,
        },
        "chars": {"fontFamily": instr_font, "fontStyle": instr_style, "size": meta["instr_size"], "leading": {"kind": "points", "value": meta["instr_leading"]}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "QP_SubInstruction",
        "para": {
            "align": "left",
            "leftIndent": 28.0,
            "firstLineIndent": 0.0,
            "spaceBefore": 6.0,
            "spaceAfter": 3.0,
            "keepWithNext": 1,
            "keepLinesTogether": True,
            "keepAllLines": True,
            "hyphenate": False,
            "tabs": [{"position": 46.0, "align": "left"}, {"position": cw, "align": "right"}],
            "grepStyles": instr_grep_list,
        },
        "chars": {"fontFamily": instr_font, "fontStyle": instr_style, "size": meta["instr_size"], "leading": {"kind": "points", "value": meta["instr_leading"]}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "QP_Match",
        "para": {
            "align": "left",
            "leftIndent": 24.0,
            "firstLineIndent": -24.0,
            "spaceBefore": 1.5,
            "spaceAfter": meta["space_after_question"],
            "hyphenate": False,
            "tabs": [
                {"position": 24.0, "align": "left"},
                {"position": round(cw * (0.48 if cw < 420 else 0.40), 1), "align": "left"},
                {"position": round(cw * (0.53 if cw < 420 else 0.44), 1), "align": "left"},
            ],
            "grepStyles": grep_list,
        },
        "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": meta["body_leading"]}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "QP_MatchSub",
        "para": {
            "align": "left",
            "leftIndent": 56.0,
            "firstLineIndent": -28.34645669291339,
            "spaceBefore": 2.0,
            "spaceAfter": 3.0,
            "hyphenate": False,
            "tabs": [
                {"position": 56.0, "align": "left"},
                {"position": round(cw * 0.50, 1), "align": "left"},
            ],
            "grepStyles": grep_list,
        },
        "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": meta["body_leading"]}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "QP_QuestionNoteHeading",
        "para": {"align": "left", "leftIndent": 56.0, "spaceBefore": 5.0, "spaceAfter": 2.0, "keepWithNext": 1, "keepLinesTogether": True, "keepAllLines": True, "hyphenate": False, "grepStyles": grep_list},
        "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": meta["body_leading"]}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "QP_QuestionNoteBullet",
        "para": {
            "align": "left",
            "leftIndent": 84.0,
            "firstLineIndent": -16.0,
            "spaceBefore": 1.5,
            "spaceAfter": 2.0,
            "hyphenate": False,
            "tabs": [{"position": 84.0, "align": "left"}],
            "grepStyles": grep_list,
        },
        "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": meta["body_leading"]}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "QP_QuestionNoteBody",
        "para": {"align": "left", "leftIndent": 56.0, "spaceBefore": 1.5, "spaceAfter": 3.0, "hyphenate": False, "grepStyles": grep_list},
        "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": meta["body_leading"]}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "QP_NotesBox",
        "para": {
            "align": "left",
            "leftIndent": 10.0,
            "rightIndent": 10.0,
            "spaceBefore": 2.0,
            "spaceAfter": 2.0,
            "hyphenate": False,
            "borderOn": True,
            "borderMerge": True,
            "borderWeights": [0.8, 0.8, 0.8, 0.8],
            "borderColor": "[Black]",
            "borderOffsets": [4.0, 6.0, 4.0, 6.0],
            "borderCorners": [{"shape": "rounded", "size": 5.0}] * 4,
            "shadingOn": True,
            "shadingColor": "[Black]",
            "shadingTint": 0.03,
            "shadingOffsets": [4.0, 6.0, 4.0, 6.0],
            "grepStyles": grep_list,
        },
        "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": max(11.5, meta["body_size"] - 1.0), "leading": {"kind": "points", "value": meta["body_leading"] - 1.5}},
    }))

    cmds.append(("style.paragraph.create", {
        "name": "QP_Body",
        "para": {"align": "left", "leftIndent": 28.35, "spaceBefore": 2.0, "spaceAfter": 3.0, "keepLinesTogether": True, "keepAllLines": True, "hyphenate": False, "grepStyles": grep_list},
        "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": meta["body_leading"]}},
    }))

    # 3. Skill: qp-footer-running
    foot_cmds = _build_footer_and_running(meta, page_w, page_h, margins, grep_list)
    cmds.extend(_rebase_cmds(foot_cmds, len(cmds)))

    # 4. Skill: qp-header-notes
    hdr_cmds, body_top_y, notes_rel_idx = _build_header_and_notes(meta, page_w, margins, header_spec)
    hdr_offset = len(cmds)
    cmds.extend(_rebase_cmds(hdr_cmds, hdr_offset))
    notes_abs_idx = (hdr_offset + notes_rel_idx) if notes_rel_idx is not None else None
    if notes_abs_idx is not None:
        cmds.append(("document.inspect", {}))

    # Execute Pass 1a (header + auto-fitted Notes box)
    res1a = _run_dc_script(cli_path, cmds, save_path=str(out_dc), temp_dir=temp_dir)
    if notes_abs_idx is not None:
        notes_frame_id = res1a["results"][notes_abs_idx]["id"]
        inspect_info = res1a["results"][-1]
        for sp in inspect_info.get("spreads", []):
            for item in sp.get("items", []):
                if item.get("id") == notes_frame_id and item.get("bounds"):
                    body_top_y = float(item["bounds"][3]) + 8.0
                    break

    # 5. Main Body Frame on Page 1 + Auto-pagination + Bottom-gap optimization
    body_bottom_y = page_h - mb
    cont_top_y = max(mt, 62.0) if meta["footer_style"] == "samagra_master" else max(mt, 38.0)
    footer_rule_y = (page_h - 46.0) if meta["footer_style"] == "samagra_master" else (page_h - 32.0)
    body_text, para_spans, tables_info, wordsuns_info = _build_body_paragraphs(blocks, cw, meta, cfg)
    body_text_bytes = body_text.encode("utf-8")

    # Pre-compute whole-question keepWithNext chains so questions never split across pages
    CHILD_STYLES = {
        "02 Question_Internal_chooise", "03 Answer_Option", "QP_MatchSub",
        "06 Poem_Quote", "07 Bio_Box", "09 Bio_Paragraph_Title", "09 Bio_Paragraph_Body",
        "QP_WordSun_Holder", "04 Word_Bank",
        "05 Choice_Or", "QP_QuestionNoteHeading", "QP_QuestionNoteBullet",
        "QP_QuestionNoteBody", "QP_Body",
    }
    keep_next_indices: set[int] = set()
    idx_q = 0
    while idx_q < len(para_spans):
        st_q = para_spans[idx_q]["style"]
        if st_q in ("02 Question_Content", "QP_Match"):
            grp = [idx_q]
            total_ch = para_spans[idx_q].get("char_len", 0)
            k_q = idx_q + 1
            while k_q < len(para_spans) and para_spans[k_q]["style"] in CHILD_STYLES:
                grp.append(k_q)
                total_ch += para_spans[k_q].get("char_len", 0)
                k_q += 1
            if len(grp) > 1:
                # Keep entire question atomic when <= 16 paragraphs and <= 1150 chars
                if len(grp) <= 16 and total_ch <= 1150:
                    for g_i in grp[:-1]:
                        if para_spans[g_i]["has_text"]:
                            keep_next_indices.add(g_i)
                else:
                    # Huge passage-based question: keep stem attached to first child
                    if para_spans[grp[0]]["has_text"]:
                        keep_next_indices.add(grp[0])
            idx_q = k_q
        else:
            idx_q += 1

    def _run_body_layout(space_q: float, lead_pt: float, ws_scale: float = 1.0) -> Tuple[int, Dict[str, Any]]:
        b_cmds: List[Tuple[str, Dict[str, Any]]] = []
        lead_delta = lead_pt - meta["body_leading"]
        if abs(space_q - meta["space_after_question"]) > 1e-6 or abs(lead_delta) > 1e-6:
            sp_factor = max(0.55, space_q / max(1.0, meta["space_after_question"]))
            b_cmds.append(("style.paragraph.create", {
                "name": "01 Section_Header",
                "para": {
                    "align": "left",
                    "spaceBefore": round(5.67 * sp_factor, 2),
                    "spaceAfter": round(5.67 * sp_factor, 2),
                    "keepWithNext": 1,
                    "keepLinesTogether": True,
                    "keepAllLines": True,
                    "hyphenate": False,
                    "tabs": [{"position": cw, "align": "right"}],
                    "grepStyles": instr_grep_list,
                },
                "chars": {
                    "fontFamily": instr_font,
                    "fontStyle": instr_style,
                    "size": max(14.0, meta["instr_size"]),
                    "leading": {"kind": "points", "value": max(16.5, meta["instr_leading"] + lead_delta * 0.5)},
                },
            }))
            b_cmds.append(("style.paragraph.create", {
                "name": "QP_WordSun_Holder",
                "para": {"align": "center", "spaceBefore": round(6.0 * sp_factor, 2), "spaceAfter": round(8.0 * sp_factor, 2), "keepWithNext": 0, "hyphenate": False},
                "chars": {"fontFamily": "Times New Roman", "fontStyle": "Regular", "size": 12.0, "leading": {"kind": "auto"}},
            }))
            b_cmds.append(("style.paragraph.create", {
                "name": "02 Question_Content",
                "para": {
                    "align": "leftJustified" if meta["header_template"] == "samagra_exam" else "left",
                    "leftIndent": 28.34645669291339,
                    "firstLineIndent": -28.34645669291339,
                    "spaceBefore": round(space_q, 2),
                    "spaceAfter": round(space_q, 2),
                    "keepLinesTogether": True,
                    "keepAllLines": True,
                    "hyphenate": False,
                    "tabs": [{"position": 28.34645669291339, "align": "left"}, {"position": cw, "align": "right"}],
                    "grepStyles": grep_list,
                },
                "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": lead_pt}},
            }))
            b_cmds.append(("style.paragraph.create", {
                "name": "02 Question_Internal_chooise",
                "para": {
                    "align": "leftJustified",
                    "leftIndent": 56.0,
                    "firstLineIndent": -28.34645669291339,
                    "spaceBefore": round(3.0 * sp_factor, 2),
                    "spaceAfter": round(4.0 * sp_factor, 2),
                    "keepLinesTogether": True,
                    "keepAllLines": True,
                    "hyphenate": False,
                    "tabs": [{"position": 56.0, "align": "left"}, {"position": cw, "align": "right"}],
                    "grepStyles": grep_list,
                },
                "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": lead_pt}},
            }))
            b_cmds.append(("style.paragraph.create", {
                "name": "03 Answer_Option",
                "para": {
                    "align": "left",
                    "spaceBefore": round(1.5 * sp_factor, 2),
                    "spaceAfter": round(3.0 * sp_factor, 2),
                    "hyphenate": False,
                    "tabs": opt_tabs,
                    "grepStyles": grep_list,
                },
                "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": lead_pt}},
            }))
            b_cmds.append(("style.paragraph.create", {
                "name": "05 Choice_Or",
                "para": {"align": "center", "spaceBefore": round(3.0 * sp_factor, 2), "spaceAfter": round(3.0 * sp_factor, 2), "hyphenate": False, "grepStyles": grep_list},
                "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": lead_pt}},
            }))
            poem_lead_c = round(max(meta["body_size"] + 2.0, lead_pt - 1.5), 1)
            b_cmds.append(("style.paragraph.create", {
                "name": "06 Poem_Quote",
                "para": {"align": "left", "leftIndent": 48.0, "spaceBefore": round(1.5 * sp_factor, 2), "spaceAfter": round(2.0 * sp_factor, 2), "keepLinesTogether": True, "keepAllLines": True, "hyphenate": False, "grepStyles": grep_list},
                "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": poem_lead_c}},
            }))
            b_cmds.append(("style.paragraph.create", {
                "name": "07 Bio_Box",
                "para": {
                    "align": "left",
                    "leftIndent": 168.0,
                    "firstLineIndent": -126.0,
                    "rightIndent": 10.0,
                    "spaceBefore": round(2.5 * sp_factor, 2),
                    "spaceAfter": round(2.5 * sp_factor, 2),
                    "keepLinesTogether": True,
                    "keepAllLines": True,
                    "hyphenate": False,
                    "borderOn": True,
                    "borderMerge": True,
                    "borderWeights": [0.9, 0.9, 0.9, 0.9],
                    "borderColor": "[Black]",
                    "borderOffsets": [round(max(3.5, 5.0 * sp_factor), 1), 12.0, round(max(3.5, 5.0 * sp_factor), 1), 10.0],
                    "borderCorners": [{"shape": "rounded", "size": 8.5}] * 4,
                    "tabs": [{"position": 152.0, "align": "left"}, {"position": 168.0, "align": "left"}],
                    "grepStyles": grep_list,
                },
                "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": lead_pt}},
            }))
            b_cmds.append(("style.paragraph.create", {
                "name": "09 Bio_Paragraph_Title",
                "para": {
                    "align": "center",
                    "leftIndent": 54.0,
                    "rightIndent": 26.0,
                    "spaceBefore": round(8.0 * sp_factor, 2),
                    "spaceAfter": round(3.5 * sp_factor, 2),
                    "keepWithNext": 1,
                    "keepLinesTogether": True,
                    "keepAllLines": True,
                    "hyphenate": False,
                    "borderOn": True,
                    "borderMerge": True,
                    "borderWeights": [0.9, 0.9, 0.9, 0.9],
                    "borderColor": "[Black]",
                    "borderOffsets": [round(max(4.0, 6.0 * sp_factor), 1), 12.0, round(max(4.0, 6.0 * sp_factor), 1), 12.0],
                    "borderCorners": [{"shape": "rounded", "size": 6.0}] * 4,
                    "grepStyles": instr_grep_list,
                },
                "chars": {"fontFamily": instr_font, "fontStyle": instr_style, "size": meta["body_size"], "leading": {"kind": "points", "value": lead_pt}},
            }))
            b_cmds.append(("style.paragraph.create", {
                "name": "09 Bio_Paragraph_Body",
                "para": {
                    "align": "leftJustified",
                    "leftIndent": 54.0,
                    "rightIndent": 26.0,
                    "spaceBefore": round(2.0 * sp_factor, 2),
                    "spaceAfter": round(3.0 * sp_factor, 2),
                    "keepLinesTogether": True,
                    "keepAllLines": True,
                    "hyphenate": False,
                    "borderOn": True,
                    "borderMerge": True,
                    "borderWeights": [0.9, 0.9, 0.9, 0.9],
                    "borderColor": "[Black]",
                    "borderOffsets": [round(max(4.0, 6.0 * sp_factor), 1), 12.0, round(max(4.0, 6.0 * sp_factor), 1), 12.0],
                    "borderCorners": [{"shape": "rounded", "size": 6.0}] * 4,
                    "grepStyles": grep_list,
                },
                "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": lead_pt}},
            }))
            b_cmds.append(("style.paragraph.create", {
                "name": "QP_Body",
                "para": {"align": "left", "leftIndent": 28.35, "spaceBefore": round(2.0 * sp_factor, 2), "spaceAfter": round(3.0 * sp_factor, 2), "keepLinesTogether": True, "keepAllLines": True, "hyphenate": False, "grepStyles": grep_list},
                "chars": {"fontFamily": body_font, "fontStyle": body_style, "size": meta["body_size"], "leading": {"kind": "points", "value": lead_pt}},
            }))

        b_idx = len(b_cmds)
        b_cmds.append(("frame.create", {
            "rect": [ml, body_top_y, page_w - mr, body_bottom_y],
            "content": "text",
            "text": body_text,
        }))

        for idx_sp, sp in enumerate(para_spans):
            if not sp["has_text"]:
                continue
            b_cmds.append(("text.select", {"story": f"${b_idx}.story", "anchor": sp["byte_start"], "focus": sp["byte_end"]}))
            b_cmds.append(("style.paragraph.apply", {"name": sp["style"]}))
            para_attrs = dict(sp.get("para_override") or {})
            if idx_sp in keep_next_indices:
                para_attrs["keepWithNext"] = 1
            if para_attrs:
                b_cmds.append(("type.para", {"attrs": para_attrs}))

        # Apply table inserts and anchored Word Sun diagrams in strict reverse byte-offset order
        inserts_queue: List[Tuple[int, str, Dict[str, Any]]] = []
        for tbl in tables_info:
            inserts_queue.append((tbl["byte_start"], "table", tbl))
        for ws in wordsuns_info:
            inserts_queue.append((ws["byte_start"], "word_sun", ws))
        inserts_queue.sort(key=lambda item: item[0], reverse=True)

        for _, ins_kind, ins_obj in inserts_queue:
            if ins_kind == "table":
                rows = ins_obj["rows"]
                nrows = len(rows)
                ncols = max((len(r) for r in rows), default=1)
                b_cmds.append(("text.select", {"story": f"${b_idx}.story", "anchor": ins_obj["byte_start"], "focus": ins_obj["byte_end"]}))
                b_cmds.append(("table.insert", {
                    "rows": max(1, nrows - 1) if nrows > 1 else 1,
                    "headerRows": 1 if nrows > 1 else 0,
                    "cols": ncols,
                    "width": cw,
                }))
                for r_i, row_vals in enumerate(rows):
                    for c_i in range(ncols):
                        val = row_vals[c_i] if c_i < len(row_vals) else ""
                        b_cmds.append(("table.setCell", {
                            "story": f"${b_idx}.story",
                            "row": r_i,
                            "col": c_i,
                            "text": val,
                            "insets": [4, 6, 4, 6],
                            "verticalJustification": "center",
                            "stroke": {"weight": 0.75, "color": "[Black]", "edges": "all"},
                        }))
            elif ins_kind == "word_sun":
                ws_cmds = _build_wordsun_commands(
                    ins_obj["spec"],
                    cw,
                    f"${b_idx}.story",
                    ins_obj["byte_start"],
                    body_font,
                    body_style,
                    meta["body_size"],
                    grep_list,
                    ws_scale=ws_scale,
                )
                rebased_ws = _rebase_cmds(ws_cmds, len(b_cmds))
                body_story_token = f"${b_idx}.story"
                for c_name, c_params in rebased_ws:
                    if isinstance(c_params, dict) and c_params.get("story") == "@@BODY_STORY@@":
                        c_params["story"] = body_story_token
                    b_cmds.append((c_name, c_params))

        b_cmds.append(("story.get", {"story": f"${b_idx}.story"}))
        res_b = _run_dc_script(cli_path, b_cmds, in_path=str(out_dc), save_path=str(out_dc), temp_dir=temp_dir)
        b_res = res_b["results"][b_idx]
        b_story_id = b_res["story"]
        last_fid = b_res["id"]
        frame_ids: List[int] = [last_fid]
        s_info = res_b["results"][-1]

        pg_added = 0
        max_extra = 25
        ornament_only_spill = False
        while s_info.get("overset") is not None and pg_added < max_extra:
            ov_off = s_info["overset"]
            live_text = s_info.get("text")
            rem_bytes = live_text.encode("utf-8") if isinstance(live_text, str) else body_text_bytes
            rem_text = rem_bytes[ov_off:].decode("utf-8", "ignore").strip()
            if not rem_text:
                break
            if "\ue00e" not in rem_text and (rem_text in ("———— • ————", "_______ • _______") or len(rem_text) <= 24):
                ornament_only_spill = True
            pg_added += 1
            new_spread_idx = pg_added
            page_cmds: List[Tuple[str, Dict[str, Any]]] = [
                ("layout.pages.insert", {"count": 1}),
                ("frame.create", {
                    "spread": new_spread_idx,
                    "rect": [ml, cont_top_y, page_w - mr, body_bottom_y],
                    "content": "text",
                }),
                ("text.thread", {"from": last_fid, "to": "$1.id"}),
                ("story.get", {"story": b_story_id}),
            ]
            res_p = _run_dc_script(cli_path, page_cmds, in_path=str(out_dc), save_path=str(out_dc), temp_dir=temp_dir)
            last_fid = res_p["results"][1]["id"]
            frame_ids.append(last_fid)
            s_info = res_p["results"][-1]
        return pg_added, {"story": s_info, "ornament_only_spill": ornament_only_spill, "frame_ids": frame_ids}

    def _measure_page_gaps() -> Tuple[List[float], List[float]]:
        try:
            import fitz
        except ImportError:
            return [], []
        tmp_root = Path(temp_dir) if temp_dir else (Path(__file__).resolve().parent.parent / ".tmp")
        tmp_root.mkdir(parents=True, exist_ok=True)
        probe_pdf = tmp_root / f"_probe_{os.getpid()}.pdf"
        try:
            _run_dc_script(cli_path, [("file.exportPdf", {"path": str(probe_pdf)})], in_path=str(out_dc), temp_dir=temp_dir)
            doc = fitz.open(str(probe_pdf))
            gaps: List[float] = []
            used_hs: List[float] = []
            for pno, page in enumerate(doc):
                top_lim = (body_top_y - 2.0) if pno == 0 else (cont_top_y - 4.0)
                bot_lim = footer_rule_y - 2.0
                ys: List[float] = []
                for blk in page.get_text("dict").get("blocks", []):
                    if "lines" not in blk:
                        continue
                    bx0, by0, bx1, by1 = blk["bbox"]
                    if by0 >= top_lim and by1 <= bot_lim:
                        txt_blk = "".join(sp.get("text", "") for ln in blk["lines"] for sp in ln.get("spans", [])).strip()
                        if txt_blk:
                            ys.append(float(by1))
                for drw in page.get_drawings():
                    dx0, dy0, dx1, dy1 = drw["rect"]
                    if dy0 >= top_lim and dy1 <= bot_lim and (dy1 - dy0) < page_h * 0.7:
                        ys.append(float(dy1))
                last_y = max(ys) if ys else top_lim
                gaps.append(max(0.0, body_bottom_y - last_y))
                used_hs.append(max(0.0, last_y - ((body_top_y) if pno == 0 else cont_top_y)))
            doc.close()
            return gaps, used_hs
        finally:
            try:
                if probe_pdf.exists():
                    probe_pdf.unlink()
            except OSError:
                pass

    # Save clean header-only base and evaluate spacing profiles to minimize bottom empty gaps & sparse trailing pages
    base_dc_bytes = out_dc.read_bytes()
    base_sq = meta["space_after_question"]
    base_ld = meta["body_leading"]
    candidates = [
        (base_sq, base_ld, 1.0),
        (max(2.6, base_sq - 1.2), max(meta["body_size"] + 3.0, base_ld - 0.9), 0.94),
        (max(1.6, base_sq - 2.4), max(meta["body_size"] + 2.2, base_ld - 1.9), 0.87),
    ]

    best_score: Optional[Tuple[int, int, float, float]] = None
    best_dc_bytes: Optional[bytes] = None
    best_pages_added = 0
    best_layout_res: Dict[str, Any] = {}
    best_gaps: List[float] = []

    for c_sq, c_ld, c_ws in candidates:
        out_dc.write_bytes(base_dc_bytes)
        p_added, l_res = _run_body_layout(c_sq, c_ld, ws_scale=c_ws)
        gaps, used_hs = _measure_page_gaps()
        nf_gaps = gaps[:-1] if len(gaps) > 1 else []
        max_nf_gap = max(nf_gaps, default=0.0)
        sum_nf_gap = sum(nf_gaps)
        sparse_last = 1 if (len(gaps) > 1 and used_hs[-1] < 130.0) else 0
        orn_pen = 1 if l_res["ornament_only_spill"] else 0
        score = (orn_pen, sparse_last, round(max_nf_gap, 1), round(sum_nf_gap, 1))
        if best_score is None or score < best_score:
            best_score = score
            best_dc_bytes = out_dc.read_bytes()
            best_pages_added = p_added
            best_layout_res = l_res
            best_gaps = gaps
        # Stop early if non-final pages have minimal empty space and no sparse trailing page
        if orn_pen == 0 and sparse_last == 0 and max_nf_gap <= 80.0:
            break

    # Extra fallback compaction only if an ornament-only or sparse (<55pt) trailing page remains
    if best_score is not None and (best_score[0] == 1 or best_score[1] == 1):
        extra_cands = [
            (1.2, max(meta["body_size"] + 1.8, base_ld - 2.4), 0.82),
            (0.8, max(meta["body_size"] + 1.2, base_ld - 3.0), 0.78),
        ]
        for c_sq, c_ld, c_ws in extra_cands:
            out_dc.write_bytes(base_dc_bytes)
            p_added, l_res = _run_body_layout(c_sq, c_ld, ws_scale=c_ws)
            gaps, used_hs = _measure_page_gaps()
            nf_gaps = gaps[:-1] if len(gaps) > 1 else []
            max_nf_gap = max(nf_gaps, default=0.0)
            sum_nf_gap = sum(nf_gaps)
            sparse_last = 1 if (len(gaps) > 1 and used_hs[-1] < 130.0) else 0
            orn_pen = 1 if l_res["ornament_only_spill"] else 0
            score = (orn_pen, sparse_last, round(max_nf_gap, 1), round(sum_nf_gap, 1))
            if score < best_score:
                best_score = score
                best_dc_bytes = out_dc.read_bytes()
                best_pages_added = p_added
                best_layout_res = l_res
                best_gaps = gaps
            if orn_pen == 0 and sparse_last == 0:
                break

    if best_dc_bytes is not None:
        out_dc.write_bytes(best_dc_bytes)
    pages_added = best_pages_added
    layout_res = best_layout_res
    story_info = layout_res["story"]

    # Smoothly balance any remaining non-final page gap (42..185 pt) across paragraphs on that frame only
    fids = layout_res.get("frame_ids") or []
    bal_cmds: List[Tuple[str, Dict[str, Any]]] = []
    for pg_i in range(max(0, len(best_gaps) - 1)):
        if pg_i < len(fids) and 42.0 < best_gaps[pg_i] <= 185.0:
            bal_cmds.append(("object.textFrameOptions", {
                "ids": [fids[pg_i]],
                "verticalJustification": "justify",
                "paragraphSpacingLimit": 6.0,
            }))
    if bal_cmds:
        _run_dc_script(cli_path, bal_cmds, in_path=str(out_dc), save_path=str(out_dc), temp_dir=temp_dir)

    # Mandatory Even-Page Rule: Question paper must ONLY have 2, 4, 6... pages.
    # If content ends on an odd page count, append 1 completely empty page (no A-Master header/footer).
    content_pages = 1 + pages_added
    blank_page_added = False
    enforce_even = bool(cfg.get("defaults", {}).get("enforce_even_pages", True))
    if enforce_even and (content_pages % 2 == 1):
        _run_dc_script(
            cli_path,
            [("layout.pages.insert", {"count": 1, "parent": None})],
            in_path=str(out_dc),
            save_path=str(out_dc),
            temp_dir=temp_dir,
        )
        blank_page_added = True

    total_pages = content_pages + (1 if blank_page_added else 0)

    exported_pdf = None
    exported_pngs: List[str] = []

    if export_pdf or cfg["defaults"].get("export_pdf"):
        pdf_path = str(out_dc.with_suffix(".pdf"))
        _run_dc_script(cli_path, [("file.exportPdf", {"path": pdf_path})], in_path=str(out_dc), temp_dir=temp_dir)
        exported_pdf = pdf_path

    if export_preview or cfg["defaults"].get("export_preview_png"):
        for pg_idx in range(total_pages):
            png_path = str(out_dc.with_name(f"{out_dc.stem}_page{pg_idx + 1}.png"))
            proc = subprocess.run(
                [cli_path, "run", "--in", str(out_dc), "--page", str(pg_idx), "--export", png_path],
                capture_output=True, text=True, encoding="utf-8"
            )
            if proc.returncode == 0 and Path(png_path).exists():
                exported_pngs.append(png_path)

    return {
        "source_txt": str(txt_p),
        "output_designcraft": str(out_dc),
        "pages": total_pages,
        "content_pages": content_pages,
        "blank_page_added": blank_page_added,
        "overset": story_info.get("overset"),
        "overset_chars": story_info.get("oversetChars", 0),
        "meta": {
            "teacher": meta.get("teacher_name", ""),
            "paper_type": meta.get("paper_type", ""),
            "class": meta.get("class_num"),
            "class_band": meta.get("class_band"),
            "set": meta.get("set_label"),
            "paper_code": meta.get("paper_code"),
            "exam_type": meta.get("exam_type_ta") if meta.get("is_tamil") else meta.get("exam_type_en"),
            "subject": meta.get("subject_ta") if meta.get("is_tamil") else meta.get("subject_en"),
            "paper_size": psize_name,
            "template": meta.get("header_template"),
            "footer_style": meta.get("footer_style"),
            "font": f"{body_font} {meta['body_size']}pt + {char_style_name} GREP",
        },
        "exported_pdf": exported_pdf,
        "exported_pngs": exported_pngs,
    }


def build_folder(
    target: str | Path,
    recursive: bool = False,
    config_path: Optional[str] = None,
    export_pdf: bool = False,
    export_preview: bool = False,
    show_ui: bool = False,
    merge_with_answers: Optional[bool] = None,
    ask_merge: Optional[bool] = None,
) -> Dict[str, Any]:
    target_path = Path(target).resolve()
    if not target_path.exists():
        raise FileNotFoundError(f"Target path not found: {target_path}")

    if target_path.is_file():
        parsed = parse_qp_file(target_path, config_path=config_path)
        preview_item = build_preview_item(parsed, target_path)
        if show_ui and not show_confirmation_dialog([preview_item]):
            return {"cancelled": True, "processed": 0, "succeeded": 0, "failed": 0, "results": []}
        res = build_single_qp(
            target_path,
            config_path=config_path,
            export_pdf=export_pdf,
            export_preview=export_preview,
        )
        if show_ui:
            done_item = {**preview_item, "pages": res.get("pages", "-"), "output_dc": res.get("output_designcraft", "")}
            show_completion_alert([done_item], extra_info={"Target File": str(target_path)})
        return {"processed": 1, "succeeded": 1, "failed": 0, "results": [res]}

    pattern = "**/*.txt" if recursive else "*.txt"
    txt_files = sorted(
        p for p in target_path.glob(pattern)
        if p.is_file() and p.name.lower() not in ("readme.txt", "notes.txt", "status.txt")
    )

    preview_items: List[Dict[str, Any]] = []
    for tf in txt_files:
        parsed = parse_qp_file(tf, config_path=config_path)
        preview_items.append(build_preview_item(parsed, tf))

    if show_ui and preview_items and not show_confirmation_dialog(preview_items):
        return {
            "target_folder": str(target_path),
            "cancelled": True,
            "processed": 0,
            "succeeded": 0,
            "failed": 0,
            "results": [],
        }

    results: List[Dict[str, Any]] = []
    completed_alerts: List[Dict[str, Any]] = []
    failed_alerts: List[Dict[str, Any]] = []
    succeeded = 0
    failed = 0
    for tf, prev in zip(txt_files, preview_items):
        try:
            r = build_single_qp(
                tf,
                config_path=config_path,
                export_pdf=export_pdf,
                export_preview=export_preview,
            )
            results.append({"status": "ok", **r})
            completed_alerts.append({**prev, "pages": r.get("pages", "-"), "output_dc": r.get("output_designcraft", "")})
            succeeded += 1
        except Exception as exc:
            results.append({"status": "error", "source_txt": str(tf), "error": str(exc)})
            failed_alerts.append({**prev, "error": str(exc)})
            failed += 1

    if show_ui and txt_files:
        show_completion_alert(
            completed_alerts,
            failed_items=failed_alerts,
            extra_info={"Target Folder": str(target_path)},
        )

    merge_result = None
    cfg_folder = load_config(config_path=config_path, target_dir=str(target_path))
    should_ask_merge = bool(cfg_folder.get("defaults", {}).get("ask_merge_after_build", True)) if ask_merge is None else bool(ask_merge)

    do_merge = merge_with_answers is True
    if not do_merge and merge_with_answers is None and show_ui and should_ask_merge and txt_files:
        discovery = discover_exam_pairs(target_path)
        do_merge = show_merge_prompt_dialog(
            discovery["pairs"],
            target_path,
            unpaired_qps=discovery["unpaired_qps"],
            unpaired_aks=discovery["unpaired_answer_keys"],
        )

    if do_merge:
        merge_result = merge_exam_qp_and_answers(
            target_path,
            pad_designcraft=True,
            pad_all_pdfs=True,
            config_path=config_path,
        )
        if show_ui:
            show_merge_result_dialog(merge_result)

    return {
        "target_folder": str(target_path),
        "processed": len(txt_files),
        "succeeded": succeeded,
        "failed": failed,
        "results": results,
        "merge_result": merge_result,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Automate DesignCraft Question Paper creation from .txt files.")
    parser.add_argument("target", help="Target .txt file or folder containing .txt question files")
    parser.add_argument("--out", help="Optional output .designcraft path (single-file mode only)")
    parser.add_argument("--config", help="Optional custom qp_config.json path")
    parser.add_argument("--recursive", "-r", action="store_true", help="Scan subfolders for .txt files")
    parser.add_argument("--pdf", action="store_true", help="Also export .pdf alongside .designcraft")
    parser.add_argument("--preview", action="store_true", help="Also export page PNG previews")
    parser.add_argument("--merge", action="store_true", help="Merge QPs and AnswerKeys into a single Master PDF after build")
    parser.add_argument("--no-merge-prompt", action="store_true", help="Do not ask post-build merge prompt")
    parser.add_argument("--yes", "-y", "--no-ui", dest="no_ui", action="store_true", help="Skip confirmation and alert GUI windows")
    args = parser.parse_args()

    show_ui = not args.no_ui
    t = Path(args.target)
    if t.is_file():
        parsed = parse_qp_file(t, config_path=args.config)
        out_dc_preview = Path(args.out).resolve() if args.out else t.resolve().with_suffix(".designcraft")
        prev = build_preview_item(parsed, t, out_dc=out_dc_preview)
        if show_ui and not show_confirmation_dialog([prev]):
            print(json.dumps({"cancelled": True, "source_txt": str(t.resolve())}, ensure_ascii=False, indent=2))
            return
        out = build_single_qp(t, out_path=args.out, config_path=args.config, export_pdf=args.pdf, export_preview=args.preview)
        if show_ui:
            done_item = {**prev, "pages": out.get("pages", "-"), "output_dc": out.get("output_designcraft", "")}
            show_completion_alert([done_item], extra_info={"Source": str(t.resolve())})
    else:
        out = build_folder(
            t,
            recursive=args.recursive,
            config_path=args.config,
            export_pdf=args.pdf,
            export_preview=args.preview,
            show_ui=show_ui,
            merge_with_answers=True if args.merge else None,
            ask_merge=False if args.no_merge_prompt else None,
        )
    print(json.dumps(out, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
