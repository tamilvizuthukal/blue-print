#!/usr/bin/env python3
"""
Exam Assignment Config Parser & Status Tracker for DesignCraft Question Papers.

Reads assignment .txt files from D:\\DesignCraft-QP\\config\\, resolves teacher
assignments (class, subject, set, type, exam name, marks), updates completion
status in the same config file, and generates <Exam Folder>\\status.txt
outside the A, B, C folders.
"""

from __future__ import annotations

import datetime
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


DEFAULT_CONFIG_DIR = Path(__file__).resolve().parent.parent / "config"

TYPE_TO_SET = {
    "1": "A",
    "2": "B",
    "3": "C",
    "4": "D",
}

SET_TO_TYPE = {v: k for k, v in TYPE_TO_SET.items()}


def _norm_name(s: str) -> str:
    s = re.sub(r"[^a-z0-9\u0B80-\u0BFF]+", " ", (s or "").lower())
    return re.sub(r"\s+", " ", s).strip()


def _norm_subject(subj: str) -> str:
    low = (subj or "").lower()
    if "at" in low or "முதல்" in low:
        return "Tamil AT"
    if "bt" in low or "இரண்டாம்" in low:
        return "Tamil BT"
    return (subj or "").strip()


def _parse_marks_total(marks_str: str) -> str:
    total = 0.0
    found = False
    for m in re.finditer(r"(\d+(?:\.\d+)?)\s*Marks?\s*=\s*(\d+(?:\.\d+)?)", marks_str, re.IGNORECASE):
        found = True
        total += float(m.group(1)) * float(m.group(2))
    if not found:
        return ""
    return str(int(total)) if total.is_integer() else str(total)


def _extract_exam_base_and_year(exam_str: str) -> Tuple[str, str]:
    s = (exam_str or "").strip()
    m = re.search(r"\(?\b(20\d{2}(?:\s*[-–]\s*\d{2,4})?)\)?", s)
    yr = ""
    base = s
    if m:
        yr = re.sub(r"\s+", "", m.group(1))
        if len(yr) == 4:
            yr = f"{yr}-{str((int(yr) + 1) % 100).zfill(2)}"
        base = (s[: m.start()] + s[m.end() :]).strip(" -–|,")
    return base.strip(), yr


def find_active_assignment_file(
    config_dir: Optional[str | Path] = None,
    assignment_file: Optional[str | Path] = None,
) -> Optional[Path]:
    if assignment_file:
        p = Path(assignment_file).resolve()
        return p if p.exists() else None
    cdir = Path(config_dir) if config_dir else DEFAULT_CONFIG_DIR
    if not cdir.exists() or not cdir.is_dir():
        return None
    txt_files = sorted(
        (
            p for p in cdir.glob("*.txt")
            if p.is_file() and not p.name.startswith((".", "~"))
        ),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    return txt_files[0] if txt_files else None


def load_exam_assignments(
    config_dir: Optional[str | Path] = None,
    assignment_file: Optional[str | Path] = None,
) -> Dict[str, Any]:
    path = find_active_assignment_file(config_dir=config_dir, assignment_file=assignment_file)
    if path is None:
        return {
            "config_file": None,
            "exam_name": "",
            "exam_base": "",
            "academic_year": "",
            "assignments": [],
            "raw_lines": [],
        }

    raw_text = path.read_text(encoding="utf-8-sig")
    lines = raw_text.splitlines()

    header_exam = ""
    for ln in lines[:8]:
        s = ln.strip()
        if not s or s.startswith("="):
            continue
        low = s.lower()
        if low.startswith(("question paper assignment", "total assignments", "completed:", "pending:")):
            continue
        header_exam = s
        break

    assignments: List[Dict[str, Any]] = []
    entry_re = re.compile(r"^(\d+)\.\s+(.+?)\s*(?:\(\s*PEN\s*:\s*([^)]+)\))?\s*$", re.IGNORECASE)
    i = 0
    while i < len(lines):
        s = lines[i].strip()
        m = entry_re.match(s)
        if not m:
            i += 1
            continue

        idx = int(m.group(1))
        teacher = re.sub(r"\s+", " ", m.group(2)).strip()
        pen = (m.group(3) or "").strip()

        block_start = i
        j = i + 1
        fields: Dict[str, str] = {}
        status_line_idx: Optional[int] = None
        marks_line_idx: Optional[int] = None

        while j < len(lines):
            sub = lines[j].strip()
            if not sub or sub.startswith("---") or entry_re.match(sub):
                break
            km = re.match(r"^([A-Za-z]+)\s*:\s*(.+)$", sub)
            if km:
                key = km.group(1).strip().lower()
                val = km.group(2).strip()
                fields[key] = val
                if key == "status":
                    status_line_idx = j
                elif key == "marks":
                    marks_line_idx = j
            j += 1

        cls_raw = fields.get("class", "")
        mc = re.search(r"(\d{1,2})", cls_raw)
        class_num = int(mc.group(1)) if mc else None
        ms = re.search(r"\(([^)]+)\)", cls_raw)
        subject_raw = ms.group(1).strip() if ms else cls_raw
        subject = _norm_subject(subject_raw)

        paper_raw = fields.get("paper", "")
        parts = [p.strip() for p in paper_raw.split("|")]
        set_raw = parts[0] if len(parts) >= 1 else ""
        type_raw = parts[1] if len(parts) >= 2 else ""
        exam_raw = parts[2] if len(parts) >= 3 else header_exam

        m_set_explicit = re.search(r"\bSET\s+([A-D])\b", set_raw, re.IGNORECASE)
        m_type_num = re.search(r"\bType\s*(\d+)\b", type_raw, re.IGNORECASE)
        type_num = m_type_num.group(1) if m_type_num else ""
        if m_set_explicit:
            set_label = m_set_explicit.group(1).upper()
        elif type_num in TYPE_TO_SET:
            set_label = TYPE_TO_SET[type_num]
        else:
            set_label = ""

        marks_raw = fields.get("marks", "")
        total_marks = _parse_marks_total(marks_raw)

        status_raw = fields.get("status", "")
        is_completed = status_raw.lower().startswith("completed")
        output_rel = ""
        if "|" in status_raw:
            sparts = [p.strip() for p in status_raw.split("|")]
            if len(sparts) >= 2:
                output_rel = sparts[-1] if any(x in sparts[-1].lower() for x in (".designcraft", ".pdf")) else ""

        exam_base, exam_year = _extract_exam_base_and_year(exam_raw or header_exam)

        assignments.append({
            "index": idx,
            "teacher_name": teacher,
            "teacher_norm": _norm_name(teacher),
            "pen": pen,
            "class_num": class_num,
            "subject": subject,
            "subject_raw": subject_raw,
            "school": fields.get("school", "").strip(),
            "contact": fields.get("contact", "").strip(),
            "paper_raw": paper_raw,
            "set_raw": set_raw,
            "paper_type": type_raw or (f"Type {type_num}" if type_num else ""),
            "type_num": type_num,
            "set_label": set_label,
            "exam_name": (exam_raw or header_exam).strip(),
            "exam_base": exam_base,
            "academic_year": exam_year,
            "marks_raw": marks_raw,
            "total_marks": total_marks,
            "completed": is_completed,
            "status_raw": status_raw,
            "output_file": output_rel,
            "block_start": block_start,
            "block_end": j,
            "marks_line_idx": marks_line_idx,
            "status_line_idx": status_line_idx,
        })
        i = j

    exam_name = header_exam or (assignments[0]["exam_name"] if assignments else "")
    exam_base, exam_year = _extract_exam_base_and_year(exam_name)
    return {
        "config_file": str(path),
        "exam_name": exam_name,
        "exam_base": exam_base,
        "academic_year": exam_year,
        "assignments": assignments,
        "raw_lines": lines,
    }


def match_assignment(
    assignments: List[Dict[str, Any]],
    teacher_hint: str = "",
    pen_hint: str = "",
    class_num: Optional[int] = None,
    subject: str = "",
    set_label: str = "",
    type_hint: str = "",
) -> Optional[Dict[str, Any]]:
    if pen_hint:
        pclean = re.sub(r"\D+", "", pen_hint)
        for a in assignments:
            if pclean and a.get("pen") == pclean:
                return a

    if teacher_hint:
        tnorm = _norm_name(teacher_hint)
        if tnorm:
            for a in assignments:
                if a["teacher_norm"] == tnorm:
                    return a
            # Allow substring match when teacher_hint comes from filename or includes PEN/extra text
            for a in assignments:
                an = a["teacher_norm"]
                if an and (an in tnorm or (len(tnorm) >= 5 and tnorm in an)):
                    return a

    if class_num is not None and subject:
        snorm = _norm_subject(subject)
        slbl = (set_label or "").upper().strip()
        if not slbl and type_hint:
            mt = re.search(r"(\d+)", type_hint)
            if mt and mt.group(1) in TYPE_TO_SET:
                slbl = TYPE_TO_SET[mt.group(1)]
        if slbl:
            for a in assignments:
                if (
                    a.get("class_num") == class_num
                    and a.get("subject") == snorm
                    and a.get("set_label") == slbl
                ):
                    return a
    return None


def sync_assignments_with_exam_dir(
    exam_data: Dict[str, Any],
    exam_dir: Optional[Path] = None,
) -> Dict[str, Any]:
    """Cross-check assignments against existing .designcraft files in exam_dir."""
    assignments = exam_data.get("assignments", [])
    if exam_dir and exam_dir.exists():
        for a in assignments:
            cls_num = a.get("class_num")
            subj = a.get("subject")
            set_lbl = a.get("set_label")
            if cls_num and subj and set_lbl:
                leaf = exam_dir / set_lbl / str(cls_num) / subj
                if leaf.exists():
                    dcs = sorted(leaf.glob("*.designcraft"))
                    if dcs:
                        rel = str(dcs[0].relative_to(exam_dir))
                        a["completed"] = True
                        a["output_file"] = rel
                        continue
            # If previously marked completed in config but explicit output_file was deleted on disk, check
            if a.get("completed") and a.get("output_file"):
                candidate = exam_dir / a["output_file"]
                if not candidate.exists():
                    # Keep completed if file exists elsewhere in leaf, else keep status from config
                    pass
    return exam_data


def update_assignment_config_file(
    exam_data: Dict[str, Any],
) -> Optional[str]:
    """Update completion Status lines directly inside D:\\DesignCraft-QP\\config\\*.txt."""
    cfg_file = exam_data.get("config_file")
    if not cfg_file:
        return None
    path = Path(cfg_file)
    lines = list(exam_data.get("raw_lines") or path.read_text(encoding="utf-8-sig").splitlines())
    assignments = exam_data.get("assignments", [])

    completed_count = sum(1 for a in assignments if a.get("completed"))
    pending_count = len(assignments) - completed_count

    # Update or insert summary line right after "Total Assignments: ..."
    summary_text = f"Completed: {completed_count} | Pending: {pending_count}"
    summary_idx = None
    total_idx = None
    for idx, ln in enumerate(lines[:10]):
        low = ln.strip().lower()
        if low.startswith("completed:") and "pending:" in low:
            summary_idx = idx
        elif low.startswith("total assignments"):
            total_idx = idx

    # Apply per-entry Status updates from bottom to top so line indices remain valid
    delta_before_entries = 0
    for a in sorted(assignments, key=lambda x: x["block_start"], reverse=True):
        set_lbl = a.get("set_label") or "?"
        if a.get("completed"):
            out_info = f" | {a['output_file']}" if a.get("output_file") else ""
            status_str = f"   Status : Completed | Set {set_lbl}{out_info}"
        else:
            status_str = f"   Status : Pending | Set {set_lbl}"

        if a.get("status_line_idx") is not None:
            lines[a["status_line_idx"]] = status_str
        else:
            insert_at = (a["marks_line_idx"] + 1) if a.get("marks_line_idx") is not None else a["block_end"]
            lines.insert(insert_at, status_str)

    if summary_idx is not None:
        lines[summary_idx] = summary_text
    elif total_idx is not None:
        lines.insert(total_idx + 1, summary_text)

    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return str(path)


def write_exam_status_file(
    exam_dir: str | Path,
    exam_data: Dict[str, Any],
) -> str:
    """Create status.txt inside <Exam Folder> outside A, B, C folders."""
    edir = Path(exam_dir).resolve()
    edir.mkdir(parents=True, exist_ok=True)
    status_path = edir / "status.txt"

    assignments = exam_data.get("assignments", [])
    completed = [a for a in assignments if a.get("completed")]
    pending = [a for a in assignments if not a.get("completed")]
    now_str = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    out_lines: List[str] = [
        f"Exam Status Report : {exam_data.get('exam_name') or edir.name}",
        f"Updated            : {now_str}",
        f"Summary            : Total = {len(assignments)} | Completed = {len(completed)} | Pending = {len(pending)}",
        "=" * 72,
        "",
        f"Completed Question Papers (முடிந்த வினாத்தாள்கள்) [{len(completed)}]",
        "-" * 72,
    ]
    if completed:
        for a in completed:
            pen_str = f" (PEN: {a['pen']})" if a.get("pen") else ""
            out_file = f" -> {a['output_file']}" if a.get("output_file") else ""
            out_lines.append(
                f"{a['index']:>2}. {a['teacher_name']}{pen_str} | Class {a['class_num']} ({a['subject']}) | "
                f"{a['paper_type']} | Set {a['set_label']}{out_file}"
            )
    else:
        out_lines.append("   (None)")

    out_lines.extend([
        "",
        f"Pending Question Papers (முடியாத வினாத்தாள்கள்) [{len(pending)}]",
        "-" * 72,
    ])
    if pending:
        for a in pending:
            pen_str = f" (PEN: {a['pen']})" if a.get("pen") else ""
            out_lines.append(
                f"{a['index']:>2}. {a['teacher_name']}{pen_str} | Class {a['class_num']} ({a['subject']}) | "
                f"{a['paper_type']} | Set {a['set_label']} | {a['marks_raw']}"
            )
    else:
        out_lines.append("   (None - All question papers completed!)")

    status_path.write_text("\n".join(out_lines) + "\n", encoding="utf-8")
    return str(status_path)


if __name__ == "__main__":
    import json
    data = load_exam_assignments()
    print(json.dumps({k: v for k, v in data.items() if k != "raw_lines"}, ensure_ascii=False, indent=2))
