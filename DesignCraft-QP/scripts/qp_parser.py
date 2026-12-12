#!/usr/bin/env python3
"""
Question Paper Parser for DesignCraft Automation.
Integrates metadata inference (filename, path, KV frontmatter, natural headers)
and structural parsing for all 4 QP skills:
- qp-page-setup
- qp-header-notes
- qp-footer-running
- qp-content-styles
"""

from __future__ import annotations

import html
import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

sys.path.insert(0, str(Path(__file__).resolve().parent))
from exam_config import load_exam_assignments, match_assignment, _extract_exam_base_and_year


ROMAN_CLASS_MAP = {
    "I": 1, "II": 2, "III": 3, "IV": 4, "V": 5,
    "VI": 6, "VII": 7, "VIII": 8, "IX": 9, "X": 10,
    "XI": 11, "XII": 12,
}

TAMIL_LETTER_RE = re.compile(r"[\u0B80-\u0BFF]")
LATIN_LETTER_RE = re.compile(r"[A-Za-z]")
MARKS_TAIL_RE = re.compile(
    r"^(.*?)\s*(\(\s*\d+\s*[×xX*]\s*[\d½¼¾.]+\s*=\s*[\d½¼¾.]+\s*\)|"
    r"\(\s*\d+\s*(?:மதிப்பெண்(?:கள்)?|Mark(?:s)?)\s*(?:வீதம்|மட்டும்)?\s*\)|"
    r"\[\s*\d+\s*(?:மதிப்பெண்(?:கள்)?|Mark(?:s)?)\s*\])\s*$"
)
SECTION_MAIN_RE = re.compile(
    r"^(?:[IVX]+\.(?:\s|$)|(?i:PART|SECTION)\s*[-–:]?\s*[A-Z0-9]+|"
    r"பகுதி\s*[-–:]?\s*[அ-ஒIVX0-9]+|செயல்பாடு\s*[-–:]?\s*[IVX0-9]+)"
)
SUB_INSTR_RE = re.compile(r"^[அஆஇஈஉஊ]\.\s+")
QUESTION_NUM_RE = re.compile(r"^(\d+)[.)]\s*(.+)$")
SUB_QUESTION_RE = re.compile(
    r"^(\([அஆஇஈa-dA-DiIvVxX]+\)|[அஆஇஈa-dA-D]\)|[iIvVxX]+[.)])\s+(.+)$"
)
WORD_BANK_RE = re.compile(r"^\[([^\[\]]{4,})\]$")
CHOICE_OR_RE = re.compile(r"^\(?\s*(?:அல்லது|OR)\s*\)?$", re.IGNORECASE)
BULLET_RE = re.compile(r"^[•*❖◆\-–]\s+(.+)$")
KEY_VALUE_RE = re.compile(r"^([A-Za-z_ \u0B80-\u0BFF]+?)\s*[:=]\s*(.+)$")
KV_BOX_KEYWORDS = (
    "தன்விவர", "நூலடை", "வாழ்க்கைக் குறிப்பு", "விவரப் பட்டியல்",
    "நிகழ்ச்சி நிரல்", "bio", "catalog", "index", "profile", "schedule",
)
WORDSUN_KEYWORDS = (
    "சொற்சூரிய", "சொற்ச்சூரிய", "சொற் சூரிய", "சொச்சூரிய",
    "word sun", "wordsun",
)
KV_LINE_COLON_RE = re.compile(r"^([^\t:\n]{2,44}?)\s*([:：])\s*(.*)$")
KV_LINE_DASH_RE = re.compile(r"^([^\t\-\u2013\n]{2,44}?)(?:\t|\s+)([\-–])(?:\t|\s*)(.*)$")
KV_LINE_TAB_RE = re.compile(r"^([^\t]{2,44})\t([:：\-–])\t(.*)$")


def load_config(config_path: Optional[str] = None, target_dir: Optional[str] = None) -> Dict[str, Any]:
    default_cfg_path = Path(__file__).resolve().parent.parent / "references" / "qp_config.json"
    with open(default_cfg_path, "r", encoding="utf-8") as f:
        cfg = json.load(f)

    if config_path and Path(config_path).exists():
        with open(config_path, "r", encoding="utf-8") as f:
            _deep_merge(cfg, json.load(f))

    if target_dir:
        local_cfg = Path(target_dir) / "qp_config.json"
        if local_cfg.exists():
            with open(local_cfg, "r", encoding="utf-8") as f:
                _deep_merge(cfg, json.load(f))

    # Fall back to workspace-local paths if any configured D:\ path is missing or inaccessible
    ws_root = Path(__file__).resolve().parent.parent
    dir_fallbacks = {
        "storage_root": ws_root,
        "temp_dir": ws_root / ".tmp",
        "templates_dir": ws_root / "templates",
        "assets_dir": ws_root / "assets",
        "default_workspace": ws_root / "workspace",
        "question_txt_dir": ws_root / "question txt",
        "config_dir": ws_root / "config",
        "skills_dir": ws_root / "skills",
    }
    for key, fb in dir_fallbacks.items():
        val = cfg.get(key)
        use_fb = not val
        if not use_fb:
            try:
                p = Path(val)
                use_fb = not p.exists()
            except OSError:
                use_fb = True
        if use_fb and fb.exists():
            cfg[key] = str(fb)
    return cfg


def load_skill_spec(cfg: Dict[str, Any], skill_name: str, spec_file: str) -> Dict[str, Any]:
    skills_dir = Path(cfg.get("skills_dir", Path(__file__).resolve().parent.parent / "skills"))
    p = skills_dir / skill_name / spec_file
    if p.exists():
        with open(p, "r", encoding="utf-8") as f:
            return json.load(f)
    return {}


def _deep_merge(base: Dict[str, Any], override: Dict[str, Any]) -> Dict[str, Any]:
    for k, v in override.items():
        if isinstance(v, dict) and isinstance(base.get(k), dict):
            _deep_merge(base[k], v)
        else:
            base[k] = v
    return base


def detect_tamil_ratio(text: str) -> float:
    ta = len(TAMIL_LETTER_RE.findall(text))
    la = len(LATIN_LETTER_RE.findall(text))
    total = ta + la
    return (ta / total) if total > 0 else 0.0


def class_to_band(class_num: Optional[int], hint_text: str = "") -> str:
    low = hint_text.lower()
    if class_num is not None:
        if 1 <= class_num <= 4:
            return "LP"
        if 5 <= class_num <= 7:
            return "UP"
        if 8 <= class_num <= 10:
            return "HS"
        if 11 <= class_num <= 12:
            return "HSS"
    if re.search(r"\blp\b", low):
        return "LP"
    if re.search(r"\bup\b", low):
        return "UP"
    if re.search(r"\bhss\b", low):
        return "HSS"
    if re.search(r"\bhs\b|\bsslc\b", low):
        return "HS"
    return "LP"


def infer_metadata_from_path(txt_path: Path, cfg: Dict[str, Any]) -> Dict[str, Any]:
    stem = txt_path.stem
    full_hint = f"{txt_path.parent.name} {stem}"
    full_path_str = str(txt_path)

    meta: Dict[str, Any] = {
        "source_file": str(txt_path),
        "stem": stem,
        "class_num": None,
        "class_band": None,
        "set_label": "",
        "exam_type_key": "",
        "exam_type_ta": "",
        "exam_type_en": "",
        "subject_key": "",
        "subject_ta": "",
        "subject_en": "",
        "subject_short": "",
        "paper_code": "",
        "academic_year": cfg["defaults"]["academic_year"],
        "school_name": "",
        "marks": "",
        "time": "",
        "cool_off_time": "",
        "paper_size": "",
        "header_template": cfg["defaults"]["header_template"],
        "footer_style": cfg["defaults"].get("footer_style", "auto"),
        "is_tamil": True,
        "notes_lines": [],
        "teacher_name": "",
        "teacher_pen": "",
        "paper_type": "",
        "assignment_index": None,
        "assignment_exam_name": "",
    }

    m_code = re.search(r"\b([A-Z]-?\d{3,4})\b", stem)
    if m_code:
        meta["paper_code"] = m_code.group(1)

    m_pen_stem = re.search(r"(?:^|[_\-\s])(\d{5,7})(?:[_\-\s]|$)", stem)
    if m_pen_stem:
        meta["teacher_pen"] = m_pen_stem.group(1)

    m_yr = re.search(r"\b(20\d{2}(?:\s*[-–]\s*\d{2,4})?)\b", full_path_str)
    if m_yr:
        yr = re.sub(r"\s+", "", m_yr.group(1))
        if len(yr) == 4:
            next_yr = str((int(yr) + 1) % 100).zfill(2)
            yr = f"{yr}-{next_yr}"
        meta["academic_year"] = yr

    m_cls = re.search(
        r"(?:வகுப்பு|std(?:andard)?|class|grade)\s*[-_.:~ ]*\s*(\d{1,2})\b",
        full_hint,
        re.IGNORECASE,
    )
    if not m_cls:
        m_cls = re.search(
            r"(?:^|[\s_\-~])(\d{1,2})\s*(?:std|class|th|st|nd|rd|tamil|maths|science|evs|english|at|bt)\b",
            stem,
            re.IGNORECASE,
        )
    if m_cls:
        val = int(m_cls.group(1))
        if 1 <= val <= 12:
            meta["class_num"] = val
    else:
        m_rom = re.search(r"(?:^|[\s_\-])(XII|XI|X|IX|VIII|VII|VI|V|IV|III|II|I)(?:[\s_\-]|$)", stem)
        if m_rom and m_rom.group(1) in ROMAN_CLASS_MAP:
            meta["class_num"] = ROMAN_CLASS_MAP[m_rom.group(1)]

    meta["class_band"] = class_to_band(meta["class_num"], full_path_str)

    set_patterns = [
        r"\bset\s*[-_~ ]*\s*([A-D])\b",
        r"\b([A-D])\s*[-_~ ]*set\b",
        r"(?:வகுப்பு|std|class)\s*\d{1,2}\s*[-_~ ]+\s*([A-D])\b",
        r"[-_~ ]\s*([A-D])$",
    ]
    for pat in set_patterns:
        ms = re.search(pat, stem, re.IGNORECASE)
        if ms:
            meta["set_label"] = ms.group(1).upper()
            break
    if not meta["set_label"]:
        m_type = re.search(r"\btype\s*[-_ ]*([1-3])\b", stem, re.IGNORECASE)
        if m_type:
            meta["set_label"] = {"1": "A", "2": "B", "3": "C"}[m_type.group(1)]

    low_hint = full_path_str.lower()
    for key in sorted(cfg["subject_aliases"].keys(), key=len, reverse=True):
        if re.search(rf"(?:^|[\s_\-~\\/]){re.escape(key)}(?:$|[\s_\-~\\/])", low_hint):
            alias = cfg["subject_aliases"][key]
            meta["subject_key"] = key
            meta["subject_ta"] = alias["ta"]
            meta["subject_en"] = alias["en"]
            meta["subject_short"] = alias.get("short_ta", alias["ta"])
            break

    for key in sorted(cfg["exam_type_aliases"].keys(), key=len, reverse=True):
        if re.search(rf"\b{re.escape(key)}\b", low_hint):
            meta["exam_type_key"] = key
            meta["exam_type_ta"] = cfg["exam_type_aliases"][key]["ta"]
            meta["exam_type_en"] = cfg["exam_type_aliases"][key]["en"]
            break

    return meta


def _split_kv_frontmatter(lines: List[str]) -> Tuple[Dict[str, str], int]:
    kv: Dict[str, str] = {}
    idx = 0
    if lines and lines[0].strip() == "---":
        idx = 1
        while idx < len(lines) and lines[idx].strip() != "---":
            m = KEY_VALUE_RE.match(lines[idx].strip())
            if m:
                kv[m.group(1).strip().lower()] = m.group(2).strip()
            idx += 1
        if idx < len(lines) and lines[idx].strip() == "---":
            idx += 1
        return kv, idx

    known_keys = {
        "school", "பள்ளி", "board", "exam", "type", "தேர்வு", "subject", "பாடம்",
        "class", "std", "வகுப்பு", "set", "தொகுப்பு", "marks", "மதிப்பெண்",
        "time", "நேரம்", "cooloff", "cool_off", "சிந்தனை நேரம்",
        "papersize", "paper_size", "size", "template", "layout", "footer",
        "fontsize", "font_size", "font", "code", "paper_code", "year", "logo",
        "subtitle", "subject_en", "teacher", "ஆசிரியர்", "teacher_name", "pen", "name",
    }
    while idx < len(lines):
        s = lines[idx].strip()
        if not s:
            if kv:
                idx += 1
                break
            idx += 1
            continue
        m = KEY_VALUE_RE.match(s)
        if m and m.group(1).strip().lower() in known_keys:
            kv[m.group(1).strip().lower()] = m.group(2).strip()
            idx += 1
            continue
        break
    return kv, idx


def _parse_natural_header(lines: List[str], start_idx: int, meta: Dict[str, Any]) -> int:
    top_lines: List[str] = []
    scan = start_idx
    while scan < len(lines) and len(top_lines) < 12:
        s = lines[scan].strip()
        if not s:
            scan += 1
            continue
        if SECTION_MAIN_RE.match(s) or QUESTION_NUM_RE.match(s) or SUB_INSTR_RE.match(s):
            break
        if re.match(r"^(?:குறிப்புகள்|instructions|notes)\s*[:：]?$", s, re.IGNORECASE):
            break
        if len(s) > 120:
            break
        top_lines.append(s)
        scan += 1

    if not top_lines:
        return start_idx

    consumed = 0
    for ln in top_lines:
        low = ln.lower()
        is_header_line = False
        if re.match(r"^[A-G]$", ln):
            is_header_line = True
            if not meta.get("set_label") and ln in ("A", "B", "C", "D"):
                meta["set_label"] = ln
        elif re.match(r"^[A-Z]-?\d{3,4}$", ln):
            is_header_line = True
            if not meta.get("paper_code"):
                meta["paper_code"] = ln
        elif any(w in ln for w in ("பள்ளி", "School", "சமக்ர", "Samagra", "வினாத்தாள்", "தேர்வு", "Examination", "Term", "Model", "Assessment", "மதிப்பீடு")):
            is_header_line = True
            if "பள்ளி" in ln or "school" in low or "சமக்ர" in ln or "samagra" in low:
                meta["school_name"] = ln
            else:
                my = re.search(r"(20\d{2}(?:\s*[-–]\s*\d{2,4})?)", ln)
                if my:
                    meta["academic_year"] = re.sub(r"\s+", "", my.group(1))
                    exam_clean = re.sub(r"\s*20\d{2}(?:\s*[-–]\s*\d{2,4})?\s*", " ", ln).strip()
                else:
                    exam_clean = ln
                meta["exam_type_ta"] = exam_clean
                meta["exam_type_en"] = exam_clean
        elif any(w in ln for w in ("மதிப்பெண்", "Marks", "வகுப்பு", "Class", "Std", "நேரம்", "Time", "பெயர்", "Name")):
            is_header_line = True
            mm = re.search(r"(?:மதிப்பெண்|Marks)\s*[:：]\s*(\d+)", ln, re.IGNORECASE)
            if mm:
                meta["marks"] = mm.group(1)
            mc = re.search(r"(?:வகுப்பு|Class|Std)\s*[:：]\s*(\d{1,2})", ln, re.IGNORECASE)
            if mc:
                meta["class_num"] = int(mc.group(1))
                meta["class_band"] = class_to_band(meta["class_num"])
            mcool = re.search(r"(?:சிந்தனை\s*நேரம்|Cool[- ]?off\s*Time)\s*[:：]\s*([^\t|]+)", ln, re.IGNORECASE)
            if mcool:
                meta["cool_off_time"] = mcool.group(1).strip()
            else:
                mt = re.search(r"(?:நேரம்|Time)\s*[:：]\s*([^\t|]+)", ln, re.IGNORECASE)
                if mt:
                    meta["time"] = mt.group(1).strip()
        elif len(ln) <= 45 and not re.search(r"[.?]$", ln):
            is_header_line = True
            if detect_tamil_ratio(ln) > 0.2:
                meta["subject_ta"] = ln
            else:
                meta["subject_en"] = ln
            if "AT" in ln or "முதல் தாள்" in ln:
                meta["subject_short"] = "தமிழ் AT"
            elif "BT" in ln or "இரண்டாம் தாள்" in ln:
                meta["subject_short"] = "தமிழ் BT"

        if is_header_line:
            consumed += 1
        else:
            break

    if consumed == 0:
        return start_idx

    rem = consumed
    pos = start_idx
    while pos < len(lines) and rem > 0:
        if lines[pos].strip():
            rem -= 1
        pos += 1
    while pos < len(lines) and not lines[pos].strip():
        pos += 1
    return pos


def _split_mcq_options(line: str) -> Optional[List[str]]:
    matches = list(re.finditer(r"(?<!\S)(\(?[அஆஇஈ]\)|\(?[a-dA-D]\))(?=\s|$)", line))
    if len(matches) < 2:
        return None
    opts: List[str] = []
    for i, m in enumerate(matches):
        start = m.start(1)
        end = matches[i + 1].start(1) if i + 1 < len(matches) else len(line)
        opts.append(line[start:end].strip())
    return opts


def _is_single_mcq_option(line: str) -> Optional[str]:
    m = re.match(r"^(\(?[அஆஇஈ]\)|\(?[a-dA-D]\))\s+(.+)$", line)
    if not m:
        return None
    body = m.group(2).strip()
    # Long statements (> 30 chars) or items ending with marks like (1) or (2) are sub-questions, not short 2-col MCQs
    if len(body) > 30 or re.search(r"\(\d+\)\s*$", body):
        return None
    return f"{m.group(1)} {body}"


def _extract_leading_notes(lines: List[str], start_idx: int) -> Tuple[List[str], int]:
    """Extract top Page-1 'குறிப்புகள் :' block if it appears before section I / question 1."""
    pos = start_idx
    while pos < len(lines) and not lines[pos].strip():
        pos += 1
    if pos >= len(lines):
        return [], start_idx
    first = lines[pos].strip()
    if not re.match(r"^(?:குறிப்புகள்|instructions|notes)\s*[:：]?$", first, re.IGNORECASE):
        return [], start_idx

    notes = [first if first.endswith((":", "：")) else f"{first} :"]
    pos += 1
    while pos < len(lines):
        s = lines[pos].strip()
        if not s:
            pos += 1
            break
        bm = BULLET_RE.match(s)
        if bm:
            notes.append(bm.group(1).strip())
            pos += 1
            continue
        if SECTION_MAIN_RE.match(s) or QUESTION_NUM_RE.match(s) or SUB_INSTR_RE.match(s):
            break
        notes.append(s)
        pos += 1
    while pos < len(lines) and not lines[pos].strip():
        pos += 1
    return notes, pos


def _normalize_wordsun_branch(text: str) -> str:
    t = text.strip()
    if not t or re.match(r"^[_\-\s.]+$", t) or t.lower() in ("(blank)", "blank"):
        return ""
    return t


def _build_wordsun_block(center: str, raw_branches: List[str], layout: str = "auto") -> Dict[str, Any]:
    branches = [_normalize_wordsun_branch(b) for b in raw_branches]
    # Remove trailing/all whitespace-only only if > 6
    if layout == "auto":
        if len(branches) == 3:
            layout = "tree3"
        elif len(branches) in (5, 6):
            layout = "radial6"
        else:
            layout = "radial4"

    if layout == "radial4":
        if len(branches) == 0:
            spokes = ["", "", "", ""]
        elif len(branches) == 1:
            spokes = ["", branches[0], "", ""]
        elif len(branches) == 2:
            # Matches D:\DesignCraft-QP\assets 4-spoke Word Sun: Top-Right & Bottom-Left pre-filled, TL & BR blank
            spokes = ["", branches[0], branches[1], ""]
        elif len(branches) == 3:
            spokes = [branches[0], branches[1], branches[2], ""]
        else:
            spokes = branches[:4]
    elif layout == "tree3":
        spokes = (branches + ["", "", ""])[:3]
    else:  # radial6
        spokes = (branches + ["", "", "", "", "", ""])[:6]

    return {
        "kind": "word_sun",
        "center": center.strip(),
        "branches": spokes,
        "layout": layout,
    }


def _parse_inline_wordsun(spec: str) -> Optional[Dict[str, Any]]:
    parts = [p.strip() for p in spec.split("|")]
    parts = [p for p in parts if p != "" or len(parts) > 1]
    if not parts:
        return None
    layout = "auto"
    center = ""
    branches: List[str] = []
    for idx_p, p in enumerate(parts):
        m_kv = re.match(r"^(?:மையம்|தலைப்பு|center|topic)\s*[:=]\s*(.+)$", p, re.IGNORECASE)
        m_lay = re.match(r"^(?:layout|வடிவம்)\s*[:=]\s*(\w+)$", p, re.IGNORECASE)
        if m_lay:
            layout = m_lay.group(1).lower()
        elif m_kv:
            center = m_kv.group(1).strip()
        elif idx_p == 0 and not center:
            center = p.strip()
        else:
            branches.append(p)
    if not center and not branches:
        return None
    return _build_wordsun_block(center, branches, layout=layout)


def _match_kv_line(s: str) -> Optional[Tuple[str, str, str]]:
    if (
        not s
        or SECTION_MAIN_RE.match(s)
        or SUB_INSTR_RE.match(s)
        or QUESTION_NUM_RE.match(s)
        or SUB_QUESTION_RE.match(s)
        or CHOICE_OR_RE.match(s)
        or BULLET_RE.match(s)
        or WORD_BANK_RE.match(s)
    ):
        return None
    m = KV_LINE_TAB_RE.match(s) or KV_LINE_COLON_RE.match(s) or KV_LINE_DASH_RE.match(s)
    if not m:
        return None
    label = m.group(1).strip()
    sep = "-" if m.group(2) in ("-", "–") else ":"
    val = m.group(3).strip()
    if re.match(r"^(?:கூற்று|காரணம்|குறிப்பு(?:கள்)?|notes?|instructions?|மையம்|தலைப்பு|center)\b", label, re.IGNORECASE):
        return None
    if re.match(r"^(?:நேரம்|சிந்தனை\s*நேரம்|வகுப்பு|மதிப்பெண்|time|cool[- ]?off\s*time|class|marks)$", label, re.IGNORECASE):
        return ("__META_HDR__" + label, sep, val)
    return label, sep, val


def _is_bio_prose_stem(text: str) -> bool:
    m_bio = re.search(r"வாழ்க்கை(?:க்)?\s*குறிப்", text)
    if not m_bio:
        return False
    m_kv = re.search(r"தன்\s*விவர|நூலடை", text)
    if m_kv and m_kv.start() < m_bio.start():
        return False
    return True


def _preprocess_body_lines(lines: List[str]) -> List[str]:
    """Normalize common export/paste glitches before structural block parsing."""
    cleaned: List[str] = []
    i = 0
    while i < len(lines):
        raw = lines[i]
        s = raw.strip()

        # Drop stray 'குறிப்புகள்' immediately followed by '• ──── ...' end ornament
        if re.match(r"^(?:குறிப்பு(?:கள்)?|notes?)\s*[:：.\-–]*$", s, re.IGNORECASE) and i + 1 < len(lines):
            nxt_s = lines[i + 1].strip()
            if re.match(r"^[•*❖◆\-–]\s*[─—_\-=*\s✦❖•◆]+$", nxt_s) and any(ch in nxt_s for ch in ("✦", "❖", "─")):
                cleaned.append("──── • ————")
                i += 2
                continue

        # Strip bullet prefix glued onto an end ornament (e.g. "• ──── ✦ ✦ ✦ ────")
        m_end = re.match(r"^[•*❖◆\-–]\s*([─—_\-=*\s✦❖•◆]+)$", s)
        if m_end and any(ch in m_end.group(1) for ch in ("✦", "❖", "─")):
            cleaned.append(m_end.group(1).strip())
            i += 1
            continue

        # Separate trailing question number stuck onto empty option line (e.g. "இ) 4." or "உ) 2.")
        m_stuck = re.match(r"^(\(?[அஆஇஈஉa-dA-D]\)(?:\s+\(?[அஆஇஈஉa-dA-D]\))*)\s+(\d+\.)\s*$", s)
        if m_stuck:
            opt_part = m_stuck.group(1).strip()
            qnum_part = m_stuck.group(2).strip()
            if not opt_part.startswith("உ)"):
                cleaned.append(opt_part)
            if i + 1 < len(lines) and lines[i + 1].strip() and not QUESTION_NUM_RE.match(lines[i + 1].strip()):
                cleaned.append(f"{qnum_part} {lines[i + 1].strip()}")
                i += 2
            else:
                cleaned.append(qnum_part)
                i += 1
            continue

        # Strip accidental duplicate question number ("3. 1. உழவுத்..." -> "3. உழவுத்...")
        s_fixed = re.sub(r"^(\d+[.)])\s+\d+[.)]\s+", r"\1 ", s)
        # Strip accidental leading comma after question number ("1. , பிராணன்..." -> "1. பிராணன்...")
        s_fixed = re.sub(r"^(\d+[.)])\s*,\s+", r"\1 ", s_fixed)
        # Strip duplicated "ஆ) ஆ. <text>" -> "ஆ) <text>"
        s_fixed = re.sub(r"^(\(?[அஆஇஈ]\))\s+[அஆஇஈ]\.\s+", r"\1 ", s_fixed)

        # Normalize "குறிப்புகள்: item1" followed by ": item2"
        m_inline_note = re.match(r"^(குறிப்பு(?:கள்)?)\s*[:：]\s*(.+)$", s_fixed)
        if m_inline_note and i + 1 < len(lines) and lines[i + 1].strip().startswith(":"):
            cleaned.append(f"{m_inline_note.group(1)}:")
            cleaned.append(f"• {m_inline_note.group(2).strip()}")
            i += 1
            while i < len(lines) and lines[i].strip().startswith(":"):
                item_txt = lines[i].strip().lstrip(":").strip()
                if item_txt:
                    cleaned.append(f"• {item_txt}")
                i += 1
            continue

        # Join standalone "அ." / "ஆ." / "இ." / "ஈ." with the following text line
        if re.match(r"^[அஆஇஈ]\.\s*$", s_fixed) and i + 1 < len(lines):
            nxt = lines[i + 1].strip()
            if nxt and not QUESTION_NUM_RE.match(nxt) and not SECTION_MAIN_RE.match(nxt):
                cleaned.append(f"{s_fixed} {nxt}")
                i += 2
                continue

        # Join broken mid-sentence question stem ("11. கீழ்காணும் வாழ்க்கைக் குறிப்பைத் தன்" + "விவரப் பட்டியலாக...")
        m_q = QUESTION_NUM_RE.match(s_fixed)
        if m_q and i + 1 < len(lines):
            q_body = m_q.group(2).strip()
            nxt = lines[i + 1].strip()
            if (
                nxt
                and not s_fixed.endswith((".", "?", "!", ":", "：", "\"", "'", "”", "’"))
                and not q_body.startswith(('"', "'", "“", "‘"))
                and len(q_body) <= 55
                and (
                    "விவரப் பட்டிய" in nxt
                    or "ஞான சபையின்" in nxt
                    or (len(q_body.split()) <= 2 and len(nxt.split()) >= 2 and not BULLET_RE.match(nxt) and not _match_kv_line(nxt))
                )
                and not SECTION_MAIN_RE.match(nxt)
                and not QUESTION_NUM_RE.match(nxt)
                and not SUB_QUESTION_RE.match(nxt)
                and not CHOICE_OR_RE.match(nxt)
            ):
                joiner = "" if (q_body.endswith("தன்") and nxt.startswith("விவர")) else " "
                cleaned.append(f"{s_fixed}{joiner}{nxt}")
                i += 2
                continue

        # Strip accidental pasted section header lines right after "அ)" / "ஆ)"
        if re.match(r"^\(?[அஆ]\)\s+(?:பின்வரும் வினாவிற்கு விரிவான விடையளிக்கவும்|ஏதேனும் ஒன்றிற்கு விடையளிக்கவும்)\s*$", s_fixed):
            lbl = s_fixed.split()[0]
            j = i + 1
            while j < len(lines) and lines[j].strip() in (
                "பின்வரும் வினாவிற்கு விரிவான விடையளிக்கவும்",
                "ஏதேனும் ஒன்றிற்கு விடையளிக்கவும்",
            ):
                j += 1
            if j < len(lines):
                nxt = re.sub(r"^[அஆஇஈ]\.\s+", "", lines[j].strip())
                cleaned.append(f"{lbl} {nxt}")
                i = j + 1
                continue

        cleaned.append(raw if s_fixed == s else s_fixed)
        i += 1
    return cleaned


def _mark_unquoted_poems(blocks: List[Dict[str, Any]]) -> None:
    """Indent unquoted multi-line poems inside questions as 06 Poem_Quote."""
    n = len(blocks)
    i = 0
    while i < n:
        b = blocks[i]
        if b.get("kind") in ("question", "subquestion"):
            stem_txt = b.get("text", "")
            # Collect consecutive body blocks immediately following this question/subquestion
            j = i + 1
            body_idxs: List[int] = []
            while j < n and blocks[j].get("kind") == "body":
                body_idxs.append(j)
                j += 1
            if len(body_idxs) >= 3:
                # Check if the body sequence looks like poem lines ending with "- <author>" or "- இப்பாடல்..."
                last_txt = blocks[body_idxs[-1]].get("text", "").strip()
                penult_txt = blocks[body_idxs[-2]].get("text", "").strip()
                has_poem_marker = (
                    last_txt.startswith(("-", "–", "—"))
                    or penult_txt.startswith(("-", "–", "—"))
                    or any(k in stem_txt for k in ("பாடல்", "நயம் பாராட்ட", "விமர்சனம்"))
                    or any(k in last_txt for k in ("இப்பாடல்", "இக்கவிதை", "இவ்வடிகள்"))
                )
                short_lines = sum(1 for k in body_idxs[:-1] if len(blocks[k].get("text", "")) <= 58)
                if has_poem_marker and short_lines >= 2:
                    for idx_b in body_idxs:
                        bt = blocks[idx_b].get("text", "").strip()
                        # Keep long trailing question instruction unindented if it's an instruction rather than author
                        if idx_b == body_idxs[-1] and any(k in bt for k in ("இப்பாடல்", "இக்கவிதை", "இவ்வடிகள்", "எழுதுக", "செய்க")) and len(bt) > 36:
                            continue
                        blocks[idx_b]["indented"] = True
            i = j
            continue
        i += 1


def _parse_body_blocks(body_lines: List[str], blank_underscores: int) -> List[Dict[str, Any]]:
    body_lines = _preprocess_body_lines(body_lines)
    blocks: List[Dict[str, Any]] = []
    i = 0
    in_match_section = False
    in_match_question = False
    in_question_context = False
    last_main_qnum = 0
    in_kv_context = False
    in_bio_prose_context = False
    in_wordsun_context = False
    in_poem = False
    just_closed_poem = False
    in_notes = False
    in_q_notes = False
    notes_buf: List[str] = []
    pending_opts: List[str] = []

    def flush_notes() -> None:
        nonlocal in_notes, notes_buf
        if notes_buf:
            blocks.append({"kind": "notes_box", "lines": notes_buf[:]})
            notes_buf.clear()
        in_notes = False

    def flush_opts(force_subquestion: bool = False) -> None:
        nonlocal pending_opts
        if not pending_opts:
            return
        # Only pair into 2-column MCQ grid if we have 2+ short options; if any option > 30 chars, keep all uniform
        if force_subquestion or len(pending_opts) == 1 or any(len(re.sub(r"^\(?[அஆஇஈa-dA-D]\)\s*", "", o)) > 30 for o in pending_opts):
            for po in pending_opts:
                m_sq = SUB_QUESTION_RE.match(po)
                if m_sq:
                    blocks.append({"kind": "subquestion", "label": m_sq.group(1), "text": m_sq.group(2).strip(), "marks": ""})
                else:
                    blocks.append({"kind": "body", "text": po, "indented": True})
            pending_opts.clear()
            return
        while pending_opts:
            pair = pending_opts[:2]
            pending_opts = pending_opts[2:]
            blocks.append({"kind": "mcq_row", "options": pair})

    while i < len(body_lines):
        raw = body_lines[i]
        s = raw.strip()
        if not s:
            flush_opts()
            in_q_notes = False
            if in_notes and notes_buf:
                flush_notes()
            i += 1
            continue

        if re.match(r"^(?:குறிப்பு(?:கள்)?|instructions|notes)\s*[:：.\-–]*$", s, re.IGNORECASE):
            flush_opts()
            in_poem = False
            just_closed_poem = False
            if any(b.get("kind") in ("question", "subquestion") for b in blocks):
                in_q_notes = True
                heading_clean = re.sub(r"[:：.\-–]+$", "", s).strip() + " :"
                blocks.append({"kind": "q_note_heading", "text": heading_clean})
            else:
                in_notes = True
                notes_buf = [s if s.endswith((":", "：")) else f"{s} :"]
            i += 1
            continue

        if in_q_notes:
            bm = BULLET_RE.match(s)
            if bm:
                blocks.append({"kind": "q_note_bullet", "text": f"•\t{bm.group(1).strip()}"})
                i += 1
                continue
            elif not (
                SECTION_MAIN_RE.match(s)
                or QUESTION_NUM_RE.match(s)
                or SUB_QUESTION_RE.match(s)
                or CHOICE_OR_RE.match(s)
                or (re.match(r"^[─—_\-=*\s✦❖•◆]+$", s) and any(ch in s for ch in ("✦", "❖", "•", "◆", "─")))
            ):
                if len(s) <= 65:
                    blocks.append({"kind": "q_note_bullet", "text": f"•\t{s.lstrip(':').strip()}"})
                else:
                    blocks.append({"kind": "q_note_body", "text": s})
                i += 1
                continue
            else:
                in_q_notes = False

        if in_notes:
            bm = BULLET_RE.match(s)
            if bm:
                notes_buf.append(f"•\t{bm.group(1).strip()}")
                i += 1
                continue
            else:
                flush_notes()

        if s.startswith("|") and s.endswith("|"):
            flush_opts()
            table_rows: List[List[str]] = []
            while i < len(body_lines):
                ts = body_lines[i].strip()
                if not (ts.startswith("|") and ts.endswith("|")):
                    break
                cells = [c.strip() for c in ts.strip("|").split("|")]
                if not all(re.match(r"^[-:]+$", c) for c in cells if c):
                    table_rows.append(cells)
                i += 1
            if table_rows:
                # Convert 3-col "label | : or - | value" or 2-col Bio/Catalog tables to 2-column kv_box
                if all(len(r) == 3 and r[1] in (":", "-", "–") for r in table_rows):
                    blocks.append({
                        "kind": "kv_box",
                        "title": "",
                        "rows": [
                            {
                                "label": r[0],
                                "sep": "-" if r[1] in ("-", "–") else ":",
                                "value": r[2] or ("_" * min(20, blank_underscores)),
                            }
                            for r in table_rows
                        ],
                    })
                elif in_kv_context and all(len(r) == 2 for r in table_rows):
                    blocks.append({
                        "kind": "kv_box",
                        "title": "",
                        "rows": [
                            {
                                "label": r[0],
                                "sep": ":",
                                "value": r[1] or ("_" * min(20, blank_underscores)),
                            }
                            for r in table_rows
                        ],
                    })
                else:
                    blocks.append({"kind": "table", "rows": table_rows})
            continue

        # Explicit [WORDSUN] / [சொற்சூரியன்] block or single-line tag
        m_ws_block = re.match(r"^\[(WORDSUN|சொற்சூரியன்|சொற்ச்சூரியன்)(?:\s*[:=]\s*(.+?))?\]$", s, re.IGNORECASE)
        if m_ws_block:
            flush_opts()
            in_poem = False
            just_closed_poem = False
            in_wordsun_context = False
            inline_spec = (m_ws_block.group(2) or "").strip()
            if inline_spec:
                ws = _parse_inline_wordsun(inline_spec)
                if ws:
                    blocks.append(ws)
                i += 1
                continue
            # Multi-line [WORDSUN] ... [/WORDSUN]
            ws_lines: List[str] = []
            i += 1
            while i < len(body_lines):
                ws_s = body_lines[i].strip()
                if re.match(r"^\[/(?:WORDSUN|சொற்சூரியன்|சொற்ச்சூரியன்)\]$", ws_s, re.IGNORECASE):
                    i += 1
                    break
                if ws_s:
                    ws_lines.append(ws_s)
                i += 1
            ws_center = ""
            ws_branches: List[str] = []
            ws_layout = "auto"
            for wl in ws_lines:
                mlay = re.match(r"^(?:layout|வடிவம்)\s*[:=]\s*(\w+)$", wl, re.IGNORECASE)
                mcen = re.match(r"^(?:மையம்|தலைப்பு|center|topic)\s*[:=]\s*(.+)$", wl, re.IGNORECASE)
                mbr = re.match(r"^(?:கிளைகள்|சொற்கள்|branches|words)\s*[:=]\s*(.+)$", wl, re.IGNORECASE)
                bm = BULLET_RE.match(wl)
                if mlay:
                    ws_layout = mlay.group(1).lower()
                elif mcen:
                    ws_center = mcen.group(1).strip()
                elif mbr:
                    ws_branches.extend([x.strip() for x in re.split(r"[|,;]", mbr.group(1))])
                elif bm:
                    ws_branches.append(bm.group(1).strip())
                elif not ws_center:
                    ws_center = wl
                else:
                    ws_branches.append(wl)
            if ws_center or ws_branches:
                blocks.append(_build_wordsun_block(ws_center, ws_branches, layout=ws_layout))
            continue

        # Explicit [BIO_NOTE] / [வாழ்க்கைக் குறிப்பு] block
        m_bp_block = re.match(
            r"^\[(BIO_NOTE|BIO_PROSE|வாழ்க்கை(?:க்)?\s*குறிப்பு)(?:\s*[:=]\s*(.+?))?\]$",
            s,
            re.IGNORECASE,
        )
        if m_bp_block:
            flush_opts()
            in_poem = False
            just_closed_poem = False
            in_bio_prose_context = False
            bp_title = (m_bp_block.group(2) or "வாழ்க்கைக் குறிப்பு").strip()
            bp_paras: List[str] = []
            i += 1
            while i < len(body_lines):
                bs = body_lines[i].strip()
                if re.match(r"^\[/(?:BIO_NOTE|BIO_PROSE|வாழ்க்கை(?:க்)?\s*குறிப்பு)\]$", bs, re.IGNORECASE):
                    i += 1
                    break
                if bs:
                    bp_paras.append(bs)
                i += 1
            if bp_paras:
                blocks.append({"kind": "bio_prose_box", "title": bp_title, "paragraphs": bp_paras})
            continue

        # Explicit [BIO] / [CATALOG] / [KV_BOX] / [நூலடைவு] / [தன்விவரம்] block
        m_kv_block = re.match(
            r"^\[(BIO|CATALOG|KV_BOX|நூலடைவு|தன்விவரம்|தன்விவரப்பட்டியல்|நிகழ்ச்சி\s*நிரல்)(?:\s*[:=]\s*(.+?))?\]$",
            s,
            re.IGNORECASE,
        )
        if m_kv_block:
            flush_opts()
            in_poem = False
            just_closed_poem = False
            kv_title = (m_kv_block.group(2) or "").strip()
            kv_rows: List[Dict[str, str]] = []
            i += 1
            while i < len(body_lines):
                ks = body_lines[i].strip()
                if re.match(r"^\[/(?:BIO|CATALOG|KV_BOX|நூலடைவு|தன்விவரம்|தன்விவரப்பட்டியல்|நிகழ்ச்சி\s*நிரல்)\]$", ks, re.IGNORECASE):
                    i += 1
                    break
                if ks:
                    mk = _match_kv_line(ks)
                    if mk:
                        kv_rows.append({
                            "label": mk[0],
                            "sep": mk[1],
                            "value": mk[2] or ("_" * min(20, blank_underscores)),
                        })
                i += 1
            if kv_rows:
                blocks.append({"kind": "kv_box", "title": kv_title, "rows": kv_rows})
            continue

        m_img = re.match(r"^\[IMAGE\s*:\s*(.+?)\]$", s, re.IGNORECASE)
        if m_img:
            flush_opts()
            blocks.append({"kind": "image", "spec": m_img.group(1).strip()})
            i += 1
            continue

        if CHOICE_OR_RE.match(s):
            flush_opts()
            blocks.append({"kind": "choice_or", "text": s if s.startswith("(") else f"({s})"})
            i += 1
            continue

        m_wb = WORD_BANK_RE.match(s)
        if m_wb:
            flush_opts()
            blocks.append({"kind": "word_bank", "text": s})
            i += 1
            continue

        if re.match(r"^[─—_\-=*\s✦❖•◆]+$", s) and any(ch in s for ch in ("✦", "❖", "•", "◆", "─")):
            flush_opts()
            in_poem = False
            just_closed_poem = False
            blocks.append({"kind": "end_ornament", "text": "———— • ————"})
            i += 1
            continue

        is_sub_instr = bool(SUB_INSTR_RE.match(s)) and not in_question_context
        if SECTION_MAIN_RE.match(s) or is_sub_instr:
            flush_opts()
            in_match_question = False
            in_question_context = False
            in_kv_context = False
            in_bio_prose_context = False
            in_wordsun_context = False
            in_poem = False
            just_closed_poem = False
            is_main = bool(SECTION_MAIN_RE.match(s))
            in_match_section = any(k in s for k in ("பொருத்துக", "இணைத்து", "Match"))
            combined = s
            # Join split section headers (e.g. "II." on its own line followed by instruction + "(3 × 2 = 6)")
            if is_main and re.match(r"^[IVX]+\.?$", s):
                j = i + 1
                while j < len(body_lines):
                    nxt = body_lines[j].strip()
                    if not nxt:
                        break
                    if QUESTION_NUM_RE.match(nxt) or SECTION_MAIN_RE.match(nxt) or SUB_INSTR_RE.match(nxt):
                        break
                    if re.match(r"^\(\s*\d+\s*[×xX*]\s*[\d½¼¾.]+\s*=\s*[\d½¼¾.]+\s*\)$", nxt):
                        combined = f"{combined} {nxt}".strip()
                        i = j
                        break
                    combined = f"{combined} {nxt}".strip()
                    i = j
                    j += 1
            else:
                # Attach standalone trailing marks line if present
                if i + 1 < len(body_lines):
                    nxt = body_lines[i + 1].strip()
                    if re.match(r"^\(\s*\d+\s*[×xX*]\s*[\d½¼¾.]+\s*=\s*[\d½¼¾.]+\s*\)$", nxt) and not MARKS_TAIL_RE.match(combined):
                        combined = f"{combined} {nxt}".strip()
                        i += 1
            m_marks = MARKS_TAIL_RE.match(combined)
            if m_marks:
                heading_txt = m_marks.group(1).strip()
                marks_txt = m_marks.group(2).strip()
            else:
                heading_txt = combined
                marks_txt = ""
            blocks.append({
                "kind": "instruction",
                "text": heading_txt,
                "marks": marks_txt,
                "is_main": is_main,
            })
            i += 1
            continue

        if in_match_question:
            m_mp = re.match(r"^(\(?[அஆஇஈa-dA-D]\)|(?:\(?[ivxIVX]+\)?[.)]))\s+(.+?)\s+(\d+[.)]\s+.+)$", s)
            if m_mp:
                flush_opts()
                blocks.append({
                    "kind": "match_subpair",
                    "label": m_mp.group(1),
                    "left": m_mp.group(2).strip(),
                    "right": m_mp.group(3).strip(),
                })
                i += 1
                continue
            m_sp_pair = re.match(r"^([^\t]+?)(?:\t|\s{2,})([^\t]+?)$", s)
            if m_sp_pair and not QUESTION_NUM_RE.match(s) and not SUB_QUESTION_RE.match(s) and not CHOICE_OR_RE.match(s):
                flush_opts()
                blocks.append({
                    "kind": "match_subpair",
                    "label": "",
                    "left": m_sp_pair.group(1).strip(),
                    "right": m_sp_pair.group(2).strip(),
                })
                i += 1
                continue

        inline_opts = _split_mcq_options(s)
        if inline_opts and all(len(o) <= 34 and not re.search(r"\(\d+\)\s*$", o) for o in inline_opts):
            flush_opts()
            for j in range(0, len(inline_opts), 2):
                blocks.append({"kind": "mcq_row", "options": inline_opts[j : j + 2]})
            i += 1
            continue

        # Collect consecutive single-line MCQ options so long+short options in the same MCQ render uniformly
        m_any_opt = re.match(r"^(\(?[அஆஇஈ]\)|\(?[a-dA-D]\))\s+(.+)$", s)
        if m_any_opt and not re.search(r"\(\d+\)\s*$", m_any_opt.group(2)) and (
            len(pending_opts) > 0 or (
                i + 1 < len(body_lines) and re.match(r"^(\(?[அஆஇஈ]\)|\(?[a-dA-D]\))\s+", body_lines[i + 1].strip())
            )
        ):
            opt_group = [s]
            j_opt = i + 1
            while j_opt < len(body_lines) and len(opt_group) < 4:
                ns = body_lines[j_opt].strip()
                if re.match(r"^(\(?[அஆஇஈ]\)|\(?[a-dA-D]\))\s+(.+)$", ns) and not re.search(r"\(\d+\)\s*$", ns):
                    opt_group.append(ns)
                    j_opt += 1
                else:
                    break
            if len(opt_group) >= 2:
                all_short = all(len(re.sub(r"^\(?[அஆஇஈa-dA-D]\)\s*", "", o)) <= 30 for o in opt_group)
                if all_short:
                    flush_opts()
                    for j in range(0, len(opt_group), 2):
                        blocks.append({"kind": "mcq_row", "options": opt_group[j : j + 2]})
                else:
                    flush_opts()
                    for o in opt_group:
                        m_sq = SUB_QUESTION_RE.match(o)
                        if m_sq:
                            blocks.append({"kind": "subquestion", "label": m_sq.group(1), "text": m_sq.group(2).strip(), "marks": ""})
                        else:
                            blocks.append({"kind": "body", "text": o, "indented": True})
                i = j_opt
                continue

        single_opt = _is_single_mcq_option(s)
        if single_opt and not (
            KV_LINE_COLON_RE.match(re.sub(r"^\(?[அஆஇஈa-dA-D]\)\s*", "", s))
            and i + 1 < len(body_lines)
            and KV_LINE_COLON_RE.match(body_lines[i + 1].strip())
        ):
            pending_opts.append(single_opt)
            if len(pending_opts) == 2:
                flush_opts()
            i += 1
            continue

        if re.match(r"^\(?[அஆஇஈa-dA-D]\)$", s):
            flush_opts()
            blocks.append({"kind": "mcq_row", "options": [s]})
            i += 1
            continue

        flush_opts()

        # Inside a question, allow "அ. <text>" as a subquestion when not matched as section sub-instruction
        if in_question_context and SUB_INSTR_RE.match(s):
            m_sq_dot = re.match(r"^([அஆஇஈஉஊ]\.)\s+(.+)$", s)
            if m_sq_dot:
                blocks.append({"kind": "subquestion", "label": m_sq_dot.group(1), "text": m_sq_dot.group(2).strip(), "marks": ""})
                i += 1
                continue

        m_q = QUESTION_NUM_RE.match(s)
        if m_q:
            in_poem = False
            just_closed_poem = False
            in_question_context = True
            qnum = m_q.group(1)
            qbody = m_q.group(2).strip()
            qnum_int = int(qnum)
            # Treat nested 1..4 questions inside a passage-based question (e.g. Q11) as subquestions
            if last_main_qnum >= 5 and qnum_int <= last_main_qnum and qnum_int <= 6:
                m_sqm = re.match(r"^(.*?)\s+(\(\d+\))$", qbody)
                if m_sqm:
                    blocks.append({
                        "kind": "subquestion",
                        "label": f"{qnum}.",
                        "text": m_sqm.group(1).strip(),
                        "marks": m_sqm.group(2),
                    })
                else:
                    blocks.append({"kind": "subquestion", "label": f"{qnum}.", "text": qbody, "marks": ""})
                i += 1
                continue
            last_main_qnum = qnum_int
            in_match_question = any(k in qbody.lower() for k in ("பொருத்துக", "match"))
            in_kv_context = any(k in qbody.lower() for k in KV_BOX_KEYWORDS)
            in_bio_prose_context = _is_bio_prose_stem(qbody)
            in_wordsun_context = any(k in qbody.lower() for k in WORDSUN_KEYWORDS)
            m_pair = re.match(r"^(.+?)\s+[-–×]\s*(.*)$", qbody)
            if m_pair and (in_match_section or "_" in m_pair.group(2) or m_pair.group(2).strip() == ""):
                left_part = m_pair.group(1).strip()
                right_part = m_pair.group(2).strip()
                sep = "×" if " × " in qbody else "-"
                if right_part == "":
                    right_part = "_" * blank_underscores
                blocks.append({
                    "kind": "match_question" if in_match_section else "blank_question",
                    "num": qnum,
                    "left": left_part,
                    "sep": sep,
                    "right": right_part,
                })
            else:
                m_qm = re.match(r"^(.*?)\s+(\(\d+\))$", qbody)
                if m_qm:
                    blocks.append({
                        "kind": "question",
                        "num": qnum,
                        "text": m_qm.group(1).strip(),
                        "marks": m_qm.group(2),
                    })
                else:
                    blocks.append({"kind": "question", "num": qnum, "text": qbody, "marks": ""})
            i += 1
            continue

        m_sq = SUB_QUESTION_RE.match(s)
        if m_sq:
            in_poem = False
            just_closed_poem = False
            in_question_context = True
            sq_label = m_sq.group(1)
            sq_body = m_sq.group(2).strip()
            # If subquestion starts directly with a KV row (e.g., "அ) பெயர்: திரு.வேங்கடம்"), keep it inside kv_box
            if (
                KV_LINE_COLON_RE.match(sq_body)
                and not re.match(r"^(?:கூற்று|காரணம்|குறிப்பு)\b", sq_body)
                and i + 1 < len(body_lines)
                and KV_LINE_COLON_RE.match(body_lines[i + 1].strip())
            ):
                blocks.append({"kind": "subquestion", "label": sq_label, "text": "தன்விவரப் பட்டியல் :", "marks": ""})
                in_kv_context = True
                # Re-process body_lines[i] stripped of sq_label as a KV line
                body_lines[i] = sq_body
                continue
            if any(k in sq_body.lower() for k in KV_BOX_KEYWORDS):
                in_kv_context = True
            if _is_bio_prose_stem(sq_body):
                in_bio_prose_context = True
            if any(k in sq_body.lower() for k in WORDSUN_KEYWORDS):
                in_wordsun_context = True
            m_sqm = re.match(r"^(.*?)\s+(\(\d+\))$", sq_body)
            if m_sqm:
                blocks.append({
                    "kind": "subquestion",
                    "label": sq_label,
                    "text": m_sqm.group(1).strip(),
                    "marks": m_sqm.group(2),
                })
            else:
                blocks.append({"kind": "subquestion", "label": sq_label, "text": sq_body, "marks": ""})
            i += 1
            continue

        # Natural Word Sun lines right after a சொற்சூரியன் question
        if in_wordsun_context:
            m_cen = re.match(r"^(?:மையம்|தலைப்பு|center|topic)\s*[:=]\s*(.+)$", s, re.IGNORECASE)
            lookahead: List[str] = []
            for k_la in range(i + 1, min(len(body_lines), i + 8)):
                la_s = body_lines[k_la].strip()
                if not la_s:
                    break
                if SECTION_MAIN_RE.match(la_s) or QUESTION_NUM_RE.match(la_s) or SUB_QUESTION_RE.match(la_s) or CHOICE_OR_RE.match(la_s):
                    break
                lookahead.append(la_s)
            looks_like_natural_ws = (
                len(s) <= 60
                and 1 <= len(lookahead) <= 6
                and not SECTION_MAIN_RE.match(s)
                and not QUESTION_NUM_RE.match(s)
                and not SUB_QUESTION_RE.match(s)
                and not CHOICE_OR_RE.match(s)
                and any(
                    bool(BULLET_RE.match(x)) or ("_" in x) or ("," in x and len(x) <= 80) or ("|" in x)
                    for x in lookahead
                )
            )
            if m_cen or ("|" in s and not s.startswith("|")) or looks_like_natural_ws:
                flush_opts()
                if m_cen or looks_like_natural_ws:
                    ws_center = m_cen.group(1).strip() if m_cen else s
                    ws_branches = []
                    i += 1
                    while i < len(body_lines):
                        ns = body_lines[i].strip()
                        if not ns:
                            i += 1
                            break
                        if SECTION_MAIN_RE.match(ns) or QUESTION_NUM_RE.match(ns) or SUB_QUESTION_RE.match(ns) or CHOICE_OR_RE.match(ns):
                            break
                        mbr = re.match(r"^(?:கிளைகள்|சொற்கள்|branches|words)\s*[:=]\s*(.+)$", ns, re.IGNORECASE)
                        bm = BULLET_RE.match(ns)
                        if mbr:
                            ws_branches.extend([x.strip() for x in re.split(r"[|,;]", mbr.group(1))])
                        elif bm:
                            ws_branches.append(bm.group(1).strip())
                        elif "|" in ns or "," in ns:
                            ws_branches.extend([x.strip() for x in re.split(r"[|,]", ns)])
                        else:
                            ws_branches.append(ns)
                        i += 1
                    blocks.append(_build_wordsun_block(ws_center, ws_branches))
                else:
                    ws = _parse_inline_wordsun(s)
                    if ws:
                        blocks.append(ws)
                    i += 1
                in_wordsun_context = False
                continue

        # Natural 2-column Key-Value block (தன்விவரப்பட்டியல், நூலடைவு, நிகழ்ச்சி நிரல்)
        if not in_match_section and not in_match_question and not in_poem:
            first_kv = _match_kv_line(s)
            if first_kv and (not first_kv[0].startswith("__META_HDR__") or in_kv_context):
                kv_rows = [{
                    "label": first_kv[0].replace("__META_HDR__", ""),
                    "sep": first_kv[1],
                    "value": first_kv[2] or ("_" * min(20, blank_underscores)),
                }]
                j = i + 1
                while j < len(body_lines):
                    nxt_s = body_lines[j].strip()
                    if not nxt_s:
                        break
                    mk = _match_kv_line(nxt_s)
                    if mk and (not mk[0].startswith("__META_HDR__") or in_kv_context):
                        kv_rows.append({
                            "label": mk[0].replace("__META_HDR__", ""),
                            "sep": mk[1],
                            "value": mk[2] or ("_" * min(20, blank_underscores)),
                        })
                        j += 1
                        continue
                    # Support missing ':' inside KV box ("விருது    தங்கத்தாமரை...")
                    m_sp_kv = re.match(r"^([^\t\s:：\-–]{2,24})\s{3,}(.+)$", nxt_s)
                    if m_sp_kv and not QUESTION_NUM_RE.match(nxt_s) and not SUB_QUESTION_RE.match(nxt_s) and not CHOICE_OR_RE.match(nxt_s):
                        kv_rows.append({
                            "label": m_sp_kv.group(1).strip(),
                            "sep": ":",
                            "value": m_sp_kv.group(2).strip(),
                        })
                        j += 1
                        continue
                    # Support wrapped value continuation line inside KV box if followed by another KV row
                    if (
                        j + 1 < len(body_lines)
                        and _match_kv_line(body_lines[j + 1].strip())
                        and not SECTION_MAIN_RE.match(nxt_s)
                        and not QUESTION_NUM_RE.match(nxt_s)
                        and not SUB_QUESTION_RE.match(nxt_s)
                        and not CHOICE_OR_RE.match(nxt_s)
                        and not BULLET_RE.match(nxt_s)
                    ):
                        kv_rows[-1]["value"] = f"{kv_rows[-1]['value']} {nxt_s}".strip()
                        j += 1
                        continue
                    break
                if len(kv_rows) >= 3 or (in_kv_context and len(kv_rows) >= 2):
                    flush_opts()
                    in_bio_prose_context = False
                    blocks.append({"kind": "kv_box", "title": "", "rows": kv_rows})
                    i = j
                    continue

        # வாழ்க்கைக் குறிப்பு prose box (increased left/right margins + centered bold 'வாழ்க்கைக் குறிப்பு' title inside box)
        if in_bio_prose_context and not in_match_section and not in_match_question:
            flush_opts()
            bp_paras: List[str] = []
            while i < len(body_lines):
                bs = body_lines[i].strip()
                if not bs:
                    if bp_paras:
                        i += 1
                        break
                    i += 1
                    continue
                if (
                    SECTION_MAIN_RE.match(bs)
                    or SUB_INSTR_RE.match(bs)
                    or QUESTION_NUM_RE.match(bs)
                    or SUB_QUESTION_RE.match(bs)
                    or CHOICE_OR_RE.match(bs)
                    or (re.match(r"^[─—_\-=*\s✦❖•◆]+$", bs) and any(ch in bs for ch in ("✦", "❖", "•", "◆", "─")))
                ):
                    break
                if re.match(r"^வாழ்க்கை(?:க்)?\s*குறிப்பு\s*[:：]?$", bs):
                    i += 1
                    continue
                bp_paras.append(bs)
                i += 1
            in_bio_prose_context = False
            if bp_paras:
                blocks.append({"kind": "bio_prose_box", "title": "வாழ்க்கைக் குறிப்பு", "paragraphs": bp_paras})
                continue

        bm_standalone = re.match(r"^[•*❖◆]\s+(.+)$", s)
        if bm_standalone and in_question_context:
            blocks.append({"kind": "q_note_bullet", "text": f"•\t{bm_standalone.group(1).strip()}"})
            i += 1
            continue

        is_poem_line = raw.startswith(("  ", "\t"))
        if s.startswith(('"', '“')) and not s.endswith(('"', '”')) and len(s) <= 75 and '"' not in s[1:] and '”' not in s[1:]:
            in_poem = True
            is_poem_line = True
        elif in_poem:
            is_poem_line = True
            if s.endswith(('"', '”')):
                in_poem = False
                just_closed_poem = True
        elif just_closed_poem and s.startswith(("—", "-", "–")):
            is_poem_line = True
            just_closed_poem = False
        else:
            just_closed_poem = False

        blocks.append({"kind": "body", "text": s, "indented": is_poem_line})
        i += 1

    flush_opts()
    flush_notes()
    _mark_unquoted_poems(blocks)
    return blocks


def _detect_teacher_header_line(
    lines: List[str],
    start_idx: int,
    assignments: List[Dict[str, Any]],
) -> Tuple[Optional[Dict[str, Any]], int]:
    """Detect a leading teacher-name / PEN line (when user supplies only teacher name) and advance past it."""
    if not assignments:
        return None, start_idx
    pos = start_idx
    scanned = 0
    while pos < len(lines) and scanned < 4:
        s = lines[pos].strip()
        if not s:
            pos += 1
            continue
        if SECTION_MAIN_RE.match(s) or QUESTION_NUM_RE.match(s) or SUB_INSTR_RE.match(s):
            break
        if re.match(r"^(?:குறிப்புகள்|instructions|notes)\s*[:：]?$", s, re.IGNORECASE):
            break
        scanned += 1
        m_pen = re.search(r"\bPEN\s*[:：]\s*(\d+)\b", s, re.IGNORECASE)
        pen_hint = m_pen.group(1) if m_pen else ""
        cleaned = re.sub(r"^\d+\.\s*", "", s)
        cleaned = re.sub(r"\(\s*PEN\s*[:：][^)]+\)", "", cleaned, flags=re.IGNORECASE).strip()
        cleaned = re.sub(r"^(?:teacher|ஆசிரியர்|name)\s*[:：]\s*", "", cleaned, flags=re.IGNORECASE).strip()
        matched = match_assignment(assignments, teacher_hint=cleaned, pen_hint=pen_hint)
        if matched:
            nxt = pos + 1
            while nxt < len(lines) and not lines[nxt].strip():
                nxt += 1
            return matched, nxt
        pos += 1
    return None, start_idx


def _looks_like_natural_header_start(lines: List[str], start_idx: int) -> bool:
    for ln in lines[start_idx : start_idx + 8]:
        s = ln.strip()
        if not s:
            continue
        if re.match(r"^[A-G]$", s) or re.match(r"^[A-Z]-?\d{3,4}$", s):
            continue
        if any(
            w in s.lower()
            for w in (
                "பள்ளி", "school", "சமக்ர", "samagra", "தேர்வு", "exam", "assessment",
                "மதிப்பீடு", "மதிப்பெண்", "marks", "வகுப்பு", "class", "std", "நேரம்", "time",
                "தமிழ்", "tamil",
            )
        ):
            return True
        return False
    return False


def _resolve_exam_titles(exam_str: str, cfg: Dict[str, Any]) -> Tuple[str, str, str]:
    """Resolve (exam_ta, exam_en, year) dynamically from an assignment exam string."""
    base, yr = _extract_exam_base_and_year(exam_str)
    low = base.lower()
    aliases = cfg.get("exam_type_aliases", {})
    for key in sorted(aliases.keys(), key=len, reverse=True):
        if key == low or re.search(rf"(?:^|\b){re.escape(key)}(?:$|\b)", low):
            return aliases[key]["ta"], aliases[key]["en"], yr
    return base, base, yr


def parse_qp_file(txt_path: str | Path, config_path: Optional[str] = None) -> Dict[str, Any]:
    path = Path(txt_path).resolve()
    raw_text = html.unescape(path.read_text(encoding="utf-8-sig"))
    lines = raw_text.splitlines()

    cfg = load_config(config_path=config_path, target_dir=str(path.parent))
    meta = infer_metadata_from_path(path, cfg)
    kv, body_start = _split_kv_frontmatter(lines)

    exam_data = load_exam_assignments(config_dir=cfg.get("config_dir"))
    assignments = exam_data.get("assignments", [])

    key_map = {
        "school": "school_name", "பள்ளி": "school_name", "board": "school_name",
        "exam": "exam_type_override", "type": "exam_type_override", "தேர்வு": "exam_type_override",
        "subject": "subject_override", "பாடம்": "subject_override",
        "subtitle": "subject_en", "subject_en": "subject_en",
        "class": "class_override", "std": "class_override", "வகுப்பு": "class_override",
        "set": "set_label", "தொகுப்பு": "set_label",
        "marks": "marks", "மதிப்பெண்": "marks",
        "time": "time", "நேரம்": "time",
        "cooloff": "cool_off_time", "cool_off": "cool_off_time", "சிந்தனை நேரம்": "cool_off_time",
        "papersize": "paper_size", "paper_size": "paper_size", "size": "paper_size",
        "template": "header_template", "layout": "header_template",
        "footer": "footer_style",
        "fontsize": "font_size", "font_size": "font_size",
        "font": "font_family",
        "code": "paper_code", "paper_code": "paper_code",
        "year": "academic_year",
        "logo": "logo_path",
        "teacher": "teacher_name", "ஆசிரியர்": "teacher_name", "teacher_name": "teacher_name", "name": "teacher_name",
        "pen": "teacher_pen",
    }
    for k, v in kv.items():
        mapped = key_map.get(k)
        if not mapped:
            continue
        if mapped == "class_override":
            mc = re.search(r"(\d{1,2})", v)
            if mc:
                meta["class_num"] = int(mc.group(1))
                meta["class_band"] = class_to_band(meta["class_num"])
        elif mapped == "exam_type_override":
            meta["exam_type_ta"] = v
            meta["exam_type_en"] = v
        elif mapped == "subject_override":
            meta["subject_ta"] = v
            if not meta.get("subject_en"):
                meta["subject_en"] = v
            # Infer AT / BT short name if present
            if "AT" in v or "முதல் தாள்" in v:
                meta["subject_short"] = "தமிழ் AT"
                meta["subject_en"] = "Tamil Language Paper I (AT)"
            elif "BT" in v or "இரண்டாம் தாள்" in v:
                meta["subject_short"] = "தமிழ் BT"
                meta["subject_en"] = "Tamil Language Paper II (BT)"
            else:
                meta["subject_short"] = v
        elif mapped == "set_label":
            meta["set_label"] = v.upper().replace("SET", "").strip()
        else:
            meta[mapped] = v

    matched_assign = match_assignment(
        assignments,
        teacher_hint=meta.get("teacher_name") or path.stem,
        pen_hint=meta.get("teacher_pen", ""),
    )
    if not matched_assign and not kv:
        matched_assign, body_start = _detect_teacher_header_line(lines, body_start, assignments)

    if not kv and (not matched_assign or _looks_like_natural_header_start(lines, body_start)):
        body_start = _parse_natural_header(lines, body_start, meta)

    # Fallback match by (class, subject, set) when teacher name wasn't specified in the .txt
    if not matched_assign and assignments and meta.get("class_num") and meta.get("set_label"):
        subj_hint = meta.get("subject_short") or meta.get("subject_en") or meta.get("subject_ta") or ""
        matched_assign = match_assignment(
            assignments,
            class_num=meta.get("class_num"),
            subject=subj_hint,
            set_label=meta.get("set_label", ""),
        )

    if matched_assign:
        meta["assignment_index"] = matched_assign.get("index")
        meta["teacher_name"] = matched_assign.get("teacher_name", "")
        meta["teacher_pen"] = matched_assign.get("pen", "")
        meta["paper_type"] = matched_assign.get("paper_type", "")
        meta["assignment_exam_name"] = matched_assign.get("exam_name", "")

        if not meta.get("class_num") and matched_assign.get("class_num"):
            meta["class_num"] = matched_assign["class_num"]
            meta["class_band"] = class_to_band(meta["class_num"])

        if not meta.get("subject_ta") and matched_assign.get("subject"):
            s_key = matched_assign["subject"].lower()
            alias = cfg["subject_aliases"].get(s_key)
            if alias:
                meta["subject_key"] = s_key
                meta["subject_ta"] = alias["ta"]
                meta["subject_en"] = alias["en"]
                meta["subject_short"] = alias.get("short_ta", alias["ta"])
            else:
                meta["subject_ta"] = matched_assign["subject"]
                meta["subject_en"] = matched_assign["subject"]
                meta["subject_short"] = matched_assign["subject"]

        if not meta.get("set_label") and matched_assign.get("set_label"):
            meta["set_label"] = matched_assign["set_label"]

        if not meta.get("marks") and matched_assign.get("total_marks"):
            meta["marks"] = matched_assign["total_marks"]

        if not meta.get("exam_type_ta") and matched_assign.get("exam_name"):
            ex_ta, ex_en, ex_yr = _resolve_exam_titles(matched_assign["exam_name"], cfg)
            meta["exam_type_ta"] = ex_ta
            meta["exam_type_en"] = ex_en
            if ex_yr:
                meta["academic_year"] = ex_yr

    notes_lines, body_start = _extract_leading_notes(lines, body_start)
    meta["notes_lines"] = notes_lines

    meta["is_tamil"] = detect_tamil_ratio(raw_text) >= 0.15

    band = meta["class_band"] or "LP"
    preset = cfg["class_presets"].get(band, cfg["class_presets"]["LP"])

    if not meta["paper_size"]:
        meta["paper_size"] = preset["paper"]

    if meta["header_template"] == "auto":
        if (
            meta["paper_code"]
            or meta["notes_lines"]
            or "சமக்ர" in meta.get("school_name", "")
            or "samagra" in meta.get("school_name", "").lower()
            or preset.get("header_template") == "samagra_exam"
        ):
            meta["header_template"] = "samagra_exam"
        else:
            meta["header_template"] = preset["header_template"]

    if meta["footer_style"] == "auto":
        meta["footer_style"] = "samagra_master" if meta["header_template"] == "samagra_exam" else "dash_page"

    # Auto-infer Samagra paper code if samagra_exam and missing
    if meta["header_template"] == "samagra_exam" and not meta["paper_code"] and meta.get("class_num"):
        cnum = meta["class_num"]
        if "bt" in meta.get("subject_key", "") or "BT" in meta.get("subject_short", "") or "இரண்டாம்" in meta.get("subject_ta", ""):
            meta["paper_code"] = f"T-{cnum}12"
        elif "at" in meta.get("subject_key", "") or "AT" in meta.get("subject_short", "") or "முதல்" in meta.get("subject_ta", ""):
            meta["paper_code"] = f"T-{cnum}02"
        else:
            meta["paper_code"] = f"T-{cnum}01"

    if not meta["school_name"]:
        if meta["header_template"] == "samagra_exam":
            meta["school_name"] = cfg["defaults"]["samagra_name_ta"] if meta["is_tamil"] else cfg["defaults"]["samagra_name_en"]
        else:
            meta["school_name"] = cfg["defaults"]["school_name_ta"] if meta["is_tamil"] else cfg["defaults"]["school_name_en"]

    if not meta["exam_type_ta"]:
        if exam_data.get("exam_name"):
            ex_ta, ex_en, ex_yr = _resolve_exam_titles(exam_data["exam_name"], cfg)
            meta["exam_type_ta"] = ex_ta
            meta["exam_type_en"] = ex_en
            if ex_yr:
                meta["academic_year"] = ex_yr
        else:
            meta["exam_type_ta"] = "இரண்டாம் பருவத் தொகுத்தறி மதிப்பீடு" if meta["header_template"] == "samagra_exam" else "இடைத்தேர்வு"
            meta["exam_type_en"] = "Second Term Summative Assessment" if meta["header_template"] == "samagra_exam" else "Mid-Term Examination"

    if not meta["subject_ta"]:
        meta["subject_ta"] = "தமிழ்" if meta["is_tamil"] else "English"
        meta["subject_en"] = "Tamil" if meta["is_tamil"] else "English"
    if not meta["subject_short"]:
        meta["subject_short"] = meta["subject_ta"]

    if not meta["marks"]:
        meta["marks"] = preset["default_marks"]
    if not meta["time"]:
        meta["time"] = preset.get("default_time", "")
    if not meta["cool_off_time"] and preset.get("cool_off_time"):
        meta["cool_off_time"] = preset["cool_off_time"]

    meta["show_name_line"] = preset.get("show_name_line", True)
    meta["margins"] = preset["margins"]
    meta["body_font"] = meta.get("font_family") or (
        preset["body_font_ta"] if meta["is_tamil"] else cfg["english_fonts"]["body_family"]
    )
    forced_sz = cfg["defaults"].get("force_tamil_font_size") if meta["is_tamil"] else None
    meta["body_size"] = float(meta.get("font_size") or forced_sz or preset["body_size"])
    meta["body_leading"] = max(meta["body_size"] + 4.0, float(preset["body_leading"]))
    meta["instr_font"] = preset["instr_font_ta"] if meta["is_tamil"] else cfg["english_fonts"]["instr_family"]
    meta["instr_size"] = float(preset["instr_size"])
    meta["instr_leading"] = float(preset["instr_leading"])
    meta["title_font"] = preset["title_font_ta"] if meta["is_tamil"] else cfg["english_fonts"]["title_family"]
    meta["title_size"] = float(preset["title_size"])
    meta["space_after_question"] = float(preset.get("space_after_question", 5.0))

    blocks = _parse_body_blocks(lines[body_start:], int(preset.get("blank_underscores", 26)))
    return {
        "meta": meta,
        "blocks": blocks,
        "config": cfg,
    }


if __name__ == "__main__":
    import sys
    if len(sys.argv) < 2:
        print("Usage: python qp_parser.py <file.txt>")
        sys.exit(1)
    res = parse_qp_file(sys.argv[1])
    print(json.dumps({"meta": res["meta"], "block_count": len(res["blocks"]), "blocks_preview": res["blocks"][:10]}, ensure_ascii=False, indent=2))
