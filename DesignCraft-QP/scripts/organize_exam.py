#!/usr/bin/env python3
"""
Exam Batch Organizer & Builder for DesignCraft Question Papers.

Workflow:
1. Reads active exam assignment config from D:\\DesignCraft-QP\\config\\*.txt.
2. Reads source .txt files from `question txt` (supporting teacher-only .txt files).
3. Uses the dynamic exam name from the assignment config for the exam folder
   and question paper header.
4. Ensures `<Exam Name>/<Set>/<Class>/<Subject>/` hierarchy exists.
5. Skips already-completed papers (unless --force) and builds pending papers
   into `.designcraft` + `.pdf` (no `.png`).
6. Updates completion status in the config file AND writes `<Exam Name>/status.txt`
   outside the A, B, C folders.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

sys.path.insert(0, str(Path(__file__).resolve().parent))
from qp_parser import parse_qp_file, load_config
from build_qp import build_single_qp
from qp_dialogs import (
    build_preview_item,
    show_confirmation_dialog,
    show_completion_alert,
    show_merge_prompt_dialog,
    show_merge_result_dialog,
)
from merge_qp_answers import discover_exam_pairs, merge_exam_qp_and_answers
from exam_config import (
    load_exam_assignments,
    match_assignment,
    sync_assignments_with_exam_dir,
    update_assignment_config_file,
    write_exam_status_file,
)


def _sanitize_folder_name(name: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|]+', "-", (name or "").strip())
    return re.sub(r"\s+", " ", cleaned).strip()


def _resolve_subject_folder(meta: Dict[str, Any]) -> str:
    short = (meta.get("subject_short") or "").upper()
    skey = (meta.get("subject_key") or "").lower()
    sta = meta.get("subject_ta") or ""
    sen = meta.get("subject_en") or ""

    if "AT" in short or "tamil at" in skey or "முதல்" in sta or "(AT)" in sen:
        return "Tamil AT"
    if "BT" in short or "tamil bt" in skey or "இரண்டாம்" in sta or "(BT)" in sen:
        return "Tamil BT"
    return sen or short or "General"


def _resolve_exam_folder(
    exam_name: Optional[str],
    parsed_metas: List[Dict[str, Any]],
    cfg: Dict[str, Any],
    exam_data: Optional[Dict[str, Any]] = None,
) -> str:
    if exam_name:
        return _sanitize_folder_name(exam_name)
    if exam_data and exam_data.get("exam_name"):
        return _sanitize_folder_name(exam_data["exam_name"])
    for m in parsed_metas:
        if m.get("assignment_exam_name"):
            return _sanitize_folder_name(m["assignment_exam_name"])
    for m in parsed_metas:
        ex_en = (m.get("exam_type_en") or "").strip()
        ex_ta = (m.get("exam_type_ta") or "").strip()
        yr = (m.get("academic_year") or cfg["defaults"]["academic_year"]).strip()
        if "இறுதி" in ex_ta or "மூன்றாம்" in ex_ta or "third" in ex_en.lower():
            return f"Third Summative Exam {yr}".strip()
        if ex_en and not any("\u0B80" <= c <= "\u0BFF" for c in ex_en):
            return _sanitize_folder_name(f"{ex_en} {yr}".strip())
    return cfg.get("exam_folder_structure", {}).get("default_exam_name", "Exam")


def create_exam_skeleton(
    exam_dir: Path,
    sets: List[str],
    classes: List[str],
    subjects: List[str],
) -> List[str]:
    created: List[str] = []
    for s in sets:
        for c in classes:
            for subj in subjects:
                p = exam_dir / s / str(c) / subj
                p.mkdir(parents=True, exist_ok=True)
                created.append(str(p))
    return created


def remove_pngs(root_dir: Path) -> List[str]:
    removed: List[str] = []
    for png in root_dir.rglob("*.png"):
        if png.is_file():
            png.unlink()
            removed.append(str(png))
    return removed


def organize_and_build(
    source_dir: str | Path,
    out_root: str | Path,
    exam_name: Optional[str] = None,
    recursive: bool = False,
    config_path: Optional[str] = None,
    assignment_file: Optional[str] = None,
    force: bool = False,
    show_ui: bool = False,
    merge_with_answers: Optional[bool] = None,
    ask_merge: Optional[bool] = None,
) -> Dict[str, Any]:
    cfg = load_config(config_path=config_path)
    exam_data = load_exam_assignments(
        config_dir=cfg.get("config_dir"),
        assignment_file=assignment_file,
    )
    assignments = exam_data.get("assignments", [])

    struct = cfg.get("exam_folder_structure", {})
    sets = [str(x) for x in struct.get("sets", ["A", "B", "C"])]
    classes = [str(x) for x in struct.get("classes", [8, 9, 10])]
    subjects = [str(x) for x in struct.get("subjects", ["Tamil AT", "Tamil BT"])]

    for a in assignments:
        if a.get("set_label") and a["set_label"] not in sets:
            sets.append(a["set_label"])
        if a.get("class_num") and str(a["class_num"]) not in classes:
            classes.append(str(a["class_num"]))
        if a.get("subject") and a["subject"] not in subjects:
            subjects.append(a["subject"])

    src_path = Path(source_dir).resolve()
    src_path.mkdir(parents=True, exist_ok=True)

    pattern = "**/*.txt" if recursive else "*.txt"
    txt_files = sorted(
        p for p in src_path.glob(pattern)
        if p.is_file() and p.name.lower() not in ("readme.txt", "notes.txt", "status.txt")
    )

    parsed_list = [(tf, parse_qp_file(tf, config_path=config_path)) for tf in txt_files]
    resolved_exam = _resolve_exam_folder(exam_name, [p["meta"] for _, p in parsed_list], cfg, exam_data=exam_data)
    exam_dir = Path(out_root).resolve() / resolved_exam

    folders_ensured = create_exam_skeleton(exam_dir, sets, classes, subjects)
    sync_assignments_with_exam_dir(exam_data, exam_dir)

    to_build: List[Dict[str, Any]] = []
    skipped_completed: List[Dict[str, Any]] = []
    skipped_alerts: List[Dict[str, Any]] = []

    for tf, parsed in parsed_list:
        meta = parsed["meta"]
        set_lbl = (meta.get("set_label") or "A").upper()
        cls_str = str(meta.get("class_num") or "9")
        subj_dir = _resolve_subject_folder(meta)

        target_dir = exam_dir / set_lbl / cls_str / subj_dir
        target_dir.mkdir(parents=True, exist_ok=True)
        out_dc = target_dir / f"{tf.stem}.designcraft"

        assign = None
        if meta.get("assignment_index") is not None:
            for a in assignments:
                if a.get("index") == meta["assignment_index"]:
                    assign = a
                    break
        if assign is None and assignments:
            assign = match_assignment(
                assignments,
                teacher_hint=meta.get("teacher_name", ""),
                pen_hint=meta.get("teacher_pen", ""),
                class_num=meta.get("class_num"),
                subject=subj_dir,
                set_label=set_lbl,
            )

        prev = build_preview_item(parsed, tf, out_dc=out_dc)
        already_done = bool(assign and assign.get("completed") and out_dc.exists())
        if already_done and not force:
            skipped_completed.append({
                "source_txt": str(tf),
                "output_designcraft": str(out_dc),
                "teacher": assign.get("teacher_name", "") if assign else "",
                "reason": "Already completed in config and output exists",
            })
            skipped_alerts.append({**prev, "reason": "Already completed"})
            continue

        to_build.append({
            "tf": tf,
            "parsed": parsed,
            "out_dc": out_dc,
            "assign": assign,
            "preview": prev,
        })

    if show_ui and to_build:
        if not show_confirmation_dialog([x["preview"] for x in to_build], skipped_items=skipped_alerts):
            return {
                "cancelled": True,
                "source_txt_dir": str(src_path),
                "exam_dir": str(exam_dir),
                "processed_files": 0,
                "skipped_completed": skipped_completed,
            }

    results: List[Dict[str, Any]] = []
    completed_alerts: List[Dict[str, Any]] = []
    failed_alerts: List[Dict[str, Any]] = []
    built_now = 0

    for item in to_build:
        tf = item["tf"]
        out_dc = item["out_dc"]
        assign = item["assign"]
        prev = item["preview"]
        try:
            res = build_single_qp(
                tf,
                out_path=out_dc,
                config_path=config_path,
                export_pdf=True,
                export_preview=False,
            )
            results.append(res)
            completed_alerts.append({**prev, "pages": res.get("pages", "-"), "output_dc": str(out_dc)})
            built_now += 1
            if assign is not None:
                assign["completed"] = True
                assign["output_file"] = str(out_dc.relative_to(exam_dir))
        except Exception as exc:
            results.append({"status": "error", "source_txt": str(tf), "error": str(exc)})
            failed_alerts.append({**prev, "error": str(exc)})

    removed_pngs = remove_pngs(exam_dir) if struct.get("remove_png", True) else []
    updated_cfg_path = update_assignment_config_file(exam_data)
    status_file_path = write_exam_status_file(exam_dir, exam_data)

    completed_count = sum(1 for a in assignments if a.get("completed"))
    pending_count = len(assignments) - completed_count

    if show_ui:
        show_completion_alert(
            completed_alerts,
            failed_items=failed_alerts,
            skipped_items=skipped_alerts,
            extra_info={
                "Exam Folder": str(exam_dir),
                "Config Updated": str(updated_cfg_path or "-"),
                "Status File": str(status_file_path),
                "Assignments": f"Total {len(assignments)} | Completed {completed_count} | Pending {pending_count}",
            },
        )

    merge_result = None
    should_ask_merge = bool(cfg.get("defaults", {}).get("ask_merge_after_build", True)) if ask_merge is None else bool(ask_merge)
    do_merge = merge_with_answers is True
    if not do_merge and merge_with_answers is None and show_ui and should_ask_merge:
        discovery = discover_exam_pairs(exam_dir)
        do_merge = show_merge_prompt_dialog(
            discovery["pairs"],
            exam_dir,
            unpaired_qps=discovery["unpaired_qps"],
            unpaired_aks=discovery["unpaired_answer_keys"],
        )

    if do_merge:
        merge_result = merge_exam_qp_and_answers(
            exam_dir,
            pad_designcraft=True,
            pad_all_pdfs=True,
            config_path=config_path,
        )
        if show_ui:
            show_merge_result_dialog(merge_result)

    return {
        "source_txt_dir": str(src_path),
        "exam_dir": str(exam_dir),
        "assignment_config_file": updated_cfg_path,
        "status_file": status_file_path,
        "assignments_total": len(assignments),
        "completed_count": completed_count,
        "pending_count": pending_count,
        "folders_ensured": len(folders_ensured),
        "processed_files": built_now,
        "skipped_completed": skipped_completed,
        "results": results,
        "removed_pngs": removed_pngs,
        "merge_result": merge_result,
    }


def main() -> None:
    cfg = load_config()
    default_src = cfg.get("question_txt_dir", r"D:\DesignCraft-QP\question txt")
    default_root = cfg.get("storage_root", r"D:\DesignCraft-QP")

    parser = argparse.ArgumentParser(
        description="Process question txt files into organized Exam/<Set>/<Class>/<Subject> folders using config assignments."
    )
    parser.add_argument("--source-dir", default=default_src, help="Folder containing source .txt files (default: question txt)")
    parser.add_argument("--out-root", default=default_root, help="Parent folder where <Exam Name> folder is created")
    parser.add_argument("--exam", default=None, help="Optional exam folder override (defaults to active config exam name)")
    parser.add_argument("--assignment-file", default=None, help="Optional path to assignment .txt in config/")
    parser.add_argument("--recursive", "-r", action="store_true", help="Scan subfolders of source-dir")
    parser.add_argument("--force", action="store_true", help="Rebuild even if already marked completed")
    parser.add_argument("--merge", action="store_true", help="Merge QPs and AnswerKeys into a single Master PDF after build")
    parser.add_argument("--no-merge-prompt", action="store_true", help="Do not ask post-build merge prompt")
    parser.add_argument("--yes", "-y", "--no-ui", dest="no_ui", action="store_true", help="Skip confirmation and alert GUI windows")
    parser.add_argument("--config", default=None, help="Optional custom qp_config.json path")
    args = parser.parse_args()

    summary = organize_and_build(
        source_dir=args.source_dir,
        out_root=args.out_root,
        exam_name=args.exam,
        recursive=args.recursive,
        config_path=args.config,
        assignment_file=args.assignment_file,
        force=args.force,
        show_ui=not args.no_ui,
        merge_with_answers=True if args.merge else None,
        ask_merge=False if args.no_merge_prompt else None,
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
