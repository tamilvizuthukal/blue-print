#!/usr/bin/env python3
"""
Even-Page Enforcement & Single Master PDF Merger for DesignCraft Question Papers.

Mandatory Rules:
1. Both Question Papers (வினாத்தாள்) and Answer Keys (விடைத்தாள்) MUST ONLY have
   an even number of pages (2, 4, 6, ...).
2. If either ends on an odd page count (1, 3, 5, ...), 1 completely empty page
   (no header/footer) is appended to convert it into an even/duplex page count.
3. After question paper creation, merges all matched Question Papers and
   Answer Keys into ONE single Master PDF ordered by Set -> Class -> Subject.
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

import pymupdf

sys.path.insert(0, str(Path(__file__).resolve().parent))
from qp_parser import load_config


SET_ORDER = {"A": 1, "B": 2, "C": 3, "D": 4}
SUBJECT_ORDER = {"Tamil AT": 1, "Tamil BT": 2}


def _run_dc_commands(
    cli_path: str,
    commands: List[Tuple[str, Dict[str, Any]]],
    in_path: str | Path,
    save_path: Optional[str | Path] = None,
    temp_dir: Optional[str] = None,
) -> Dict[str, Any]:
    lines = [f"{cmd} {json.dumps(params, ensure_ascii=False)}" for cmd, params in commands]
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
    with tempfile.NamedTemporaryFile(
        "w", encoding="utf-8", suffix=".dcscript", dir=str(tmp_root), delete=False
    ) as tf:
        tf.write(script_text)
        script_file = tf.name

    try:
        args = [cli_path, "script", script_file, "--in", str(in_path)]
        if save_path:
            args.extend(["--save", str(save_path)])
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


def ensure_even_pdf_pages(pdf_path: str | Path, in_place: bool = True) -> Dict[str, Any]:
    """Ensure a PDF has an even page count (2, 4, 6...) by appending 1 empty page if odd."""
    p = Path(pdf_path).resolve()
    if not p.exists():
        raise FileNotFoundError(f"PDF not found: {p}")

    doc = pymupdf.open(str(p))
    orig_pages = len(doc)
    if orig_pages == 0:
        doc.close()
        raise ValueError(f"PDF has 0 pages: {p}")

    blank_added = False
    if orig_pages % 2 == 1:
        last_rect = doc[-1].rect
        doc.new_page(width=last_rect.width, height=last_rect.height)
        blank_added = True
        if in_place:
            tmp_out = p.with_name(f".{p.stem}_even_tmp_{os.getpid()}.pdf")
            doc.save(str(tmp_out), deflate=True)
            doc.close()
            os.replace(str(tmp_out), str(p))
        else:
            doc.close()
    else:
        doc.close()

    return {
        "path": str(p),
        "orig_pages": orig_pages,
        "final_pages": orig_pages + (1 if blank_added else 0),
        "blank_added": blank_added,
    }


def ensure_even_designcraft_pages(
    dc_path: str | Path,
    cli_path: str,
    export_pdf: bool = True,
    temp_dir: Optional[str] = None,
) -> Dict[str, Any]:
    """Ensure a .designcraft file (and its .pdf) has an even page count with a clean empty page (no master)."""
    p = Path(dc_path).resolve()
    if not p.exists():
        raise FileNotFoundError(f"DesignCraft file not found: {p}")

    inspect_res = _run_dc_commands(cli_path, [("document.inspect", {})], in_path=p, temp_dir=temp_dir)
    info = inspect_res["results"][0]
    orig_pages = int(info.get("pageCount") or len(info.get("spreads", [])))

    blank_added = False
    pdf_p = p.with_suffix(".pdf")
    cmds: List[Tuple[str, Dict[str, Any]]] = []

    if orig_pages % 2 == 1:
        cmds.append(("layout.pages.insert", {"count": 1, "parent": None}))
        blank_added = True

    need_pdf = export_pdf and (blank_added or not pdf_p.exists())
    if not need_pdf and export_pdf and pdf_p.exists():
        with pymupdf.open(str(pdf_p)) as existing_pdf:
            if len(existing_pdf) != orig_pages:
                need_pdf = True

    if cmds or need_pdf:
        if need_pdf:
            cmds.append(("file.exportPdf", {"path": str(pdf_p)}))
        _run_dc_commands(
            cli_path,
            cmds,
            in_path=p,
            save_path=p if blank_added else None,
            temp_dir=temp_dir,
        )

    final_pages = orig_pages + (1 if blank_added else 0)
    return {
        "path": str(p),
        "pdf_path": str(pdf_p) if pdf_p.exists() else None,
        "orig_pages": orig_pages,
        "final_pages": final_pages,
        "blank_added": blank_added,
        "pdf_updated": bool(need_pdf),
    }


def _is_answer_key_pdf(p: Path) -> bool:
    stem_low = p.stem.lower()
    return stem_low.endswith("_answerkey") or stem_low.endswith("_answer_key") or stem_low.endswith("-answerkey")


def _is_merged_pdf(p: Path) -> bool:
    stem_low = p.stem.lower()
    return "_merged" in stem_low or stem_low.startswith("merged_")


def _answer_key_base_stem(p: Path) -> str:
    return re.sub(r"(?:_answerkey|_answer_key|-answerkey)$", "", p.stem, flags=re.IGNORECASE)


def _extract_sort_key(path: Path, root: Path) -> Tuple[int, str, int, str, int, str]:
    try:
        rel_parts = path.relative_to(root).parts
    except ValueError:
        rel_parts = path.parts

    set_lbl = ""
    cls_num = 999
    subj = ""
    for part in rel_parts[:-1]:
        up = part.strip().upper()
        if up in SET_ORDER:
            set_lbl = up
        elif re.fullmatch(r"\d{1,2}", part.strip()):
            cls_num = int(part.strip())
        elif part.strip() in SUBJECT_ORDER or "tamil" in part.lower():
            subj = part.strip()

    return (
        SET_ORDER.get(set_lbl, 99),
        set_lbl or "Z",
        cls_num,
        subj,
        SUBJECT_ORDER.get(subj, 99),
        path.name.lower(),
    )


def _format_bookmark_prefix(path: Path, root: Path) -> str:
    try:
        rel_parts = path.relative_to(root).parts
    except ValueError:
        rel_parts = ()

    parts_lbl: List[str] = []
    for part in rel_parts[:-1]:
        up = part.strip().upper()
        if up in SET_ORDER:
            parts_lbl.append(f"Set {up}")
        elif re.fullmatch(r"\d{1,2}", part.strip()):
            parts_lbl.append(f"Class {part.strip()}")
        else:
            parts_lbl.append(part.strip())
    return " | ".join(parts_lbl) if parts_lbl else path.stem


def discover_exam_pairs(target_dir: str | Path) -> Dict[str, Any]:
    """Scan target_dir recursively to pair Question Papers with Answer Key PDFs."""
    root = Path(target_dir).resolve()
    if not root.exists():
        raise FileNotFoundError(f"Target folder not found: {root}")

    all_pdfs = sorted(
        p for p in root.rglob("*.pdf")
        if p.is_file() and not _is_merged_pdf(p) and not p.name.startswith(".")
    )
    all_dcs = sorted(
        p for p in root.rglob("*.designcraft")
        if p.is_file() and not p.name.startswith(".")
    )

    by_dir: Dict[Path, Dict[str, List[Path]]] = {}
    for p in all_pdfs:
        bucket = by_dir.setdefault(p.parent, {"qps": [], "aks": [], "dcs": []})
        if _is_answer_key_pdf(p):
            bucket["aks"].append(p)
        else:
            bucket["qps"].append(p)
    for dc in all_dcs:
        bucket = by_dir.setdefault(dc.parent, {"qps": [], "aks": [], "dcs": []})
        bucket["dcs"].append(dc)

    pairs: List[Dict[str, Any]] = []
    unpaired_qps: List[Path] = []
    unpaired_aks: List[Path] = []
    orphan_dcs: List[Path] = []

    for folder, items in sorted(by_dir.items(), key=lambda kv: _extract_sort_key(kv[0] / "_", root)):
        qps = sorted(items["qps"], key=lambda p: p.name.lower())
        aks = sorted(items["aks"], key=lambda p: p.name.lower())
        dc_by_stem = {d.stem.lower(): d for d in items["dcs"]}

        used_qps: set[Path] = set()
        used_aks: set[Path] = set()

        # 1. Exact stem match (<stem>.pdf + <stem>_AnswerKey.pdf)
        qp_by_stem = {q.stem.lower(): q for q in qps}
        for ak in aks:
            base = _answer_key_base_stem(ak).lower()
            if base in qp_by_stem:
                qp = qp_by_stem[base]
                dc = dc_by_stem.get(qp.stem.lower())
                pairs.append({
                    "folder": str(folder),
                    "label": _format_bookmark_prefix(qp, root),
                    "stem": qp.stem,
                    "qp_pdf": str(qp),
                    "qp_dc": str(dc) if dc else None,
                    "ak_pdf": str(ak),
                })
                used_qps.add(qp)
                used_aks.add(ak)

        # 2. Fallback: if folder has 1 remaining QP and 1 remaining AK
        rem_qps = [q for q in qps if q not in used_qps]
        rem_aks = [a for a in aks if a not in used_aks]
        if len(rem_qps) == 1 and len(rem_aks) == 1:
            qp = rem_qps[0]
            ak = rem_aks[0]
            dc = dc_by_stem.get(qp.stem.lower())
            pairs.append({
                "folder": str(folder),
                "label": _format_bookmark_prefix(qp, root),
                "stem": qp.stem,
                "qp_pdf": str(qp),
                "qp_dc": str(dc) if dc else None,
                "ak_pdf": str(ak),
            })
            used_qps.add(qp)
            used_aks.add(ak)

        for q in qps:
            if q not in used_qps:
                unpaired_qps.append(q)
        for a in aks:
            if a not in used_aks:
                unpaired_aks.append(a)
        for d in items["dcs"]:
            if d.with_suffix(".pdf") not in used_qps:
                orphan_dcs.append(d)

    pairs.sort(key=lambda item: _extract_sort_key(Path(item["qp_pdf"]), root))
    return {
        "root": str(root),
        "pairs": pairs,
        "unpaired_qps": [str(p) for p in unpaired_qps],
        "unpaired_answer_keys": [str(p) for p in unpaired_aks],
        "orphan_designcrafts": [str(p) for p in orphan_dcs],
    }


def enforce_even_pages_in_folder(
    target_dir: str | Path,
    pad_designcraft: bool = True,
    config_path: Optional[str] = None,
) -> Dict[str, Any]:
    """Enforce the mandatory 2, 4, 6... even-page rule on all QPs and AnswerKeys in target_dir."""
    root = Path(target_dir).resolve()
    cfg = load_config(config_path=config_path, target_dir=str(root))
    cli_path = cfg["designcraft_cli"]
    temp_dir = cfg.get("temp_dir")

    dc_updates: List[Dict[str, Any]] = []
    pdf_updates: List[Dict[str, Any]] = []
    handled_pdfs: set[Path] = set()

    if pad_designcraft:
        for dc in sorted(root.rglob("*.designcraft")):
            if dc.is_file() and not dc.name.startswith("."):
                res = ensure_even_designcraft_pages(dc, cli_path=cli_path, export_pdf=True, temp_dir=temp_dir)
                dc_updates.append(res)
                if res.get("pdf_path"):
                    handled_pdfs.add(Path(res["pdf_path"]).resolve())

    for pdf in sorted(root.rglob("*.pdf")):
        if not pdf.is_file() or pdf.name.startswith(".") or _is_merged_pdf(pdf):
            continue
        res = ensure_even_pdf_pages(pdf, in_place=True)
        pdf_updates.append(res)

    return {
        "target_dir": str(root),
        "designcraft_checked": len(dc_updates),
        "designcraft_padded": sum(1 for x in dc_updates if x["blank_added"]),
        "pdf_checked": len(pdf_updates),
        "pdf_padded": sum(1 for x in pdf_updates if x["blank_added"]),
        "dc_updates": dc_updates,
        "pdf_updates": pdf_updates,
    }


def merge_exam_qp_and_answers(
    target_dir: str | Path,
    out_pdf: Optional[str | Path] = None,
    pad_designcraft: bool = True,
    pad_all_pdfs: bool = True,
    config_path: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Enforce even-page rule (2, 4, 6...) on all Question Papers & Answer Keys,
    then merge all matched (QP + AnswerKey) pairs into ONE single Master PDF.
    """
    root = Path(target_dir).resolve()
    cfg = load_config(config_path=config_path, target_dir=str(root))
    cli_path = cfg["designcraft_cli"]
    temp_dir = cfg.get("temp_dir")
    suffix = cfg.get("exam_folder_structure", {}).get("merge_master_suffix", "_Merged_All.pdf")

    if out_pdf:
        master_path = Path(out_pdf).resolve()
    else:
        master_path = root / f"{root.name}{suffix}"

    discovery = discover_exam_pairs(root)
    pairs = discovery["pairs"]

    # Pad any unpaired files too so every QP / AnswerKey in the folder obeys 2, 4, 6...
    padded_map: Dict[str, Dict[str, Any]] = {}
    if pad_all_pdfs:
        folder_pad = enforce_even_pages_in_folder(root, pad_designcraft=pad_designcraft, config_path=config_path)
        for item in folder_pad.get("dc_updates", []):
            padded_map[str(Path(item["path"]).resolve())] = item
        for item in folder_pad.get("pdf_updates", []):
            padded_map[str(Path(item["path"]).resolve())] = item

    merged_doc = pymupdf.open()
    toc: List[List[Any]] = []
    pair_reports: List[Dict[str, Any]] = []
    current_page_1based = 1

    for pair in pairs:
        qp_pdf = Path(pair["qp_pdf"]).resolve()
        ak_pdf = Path(pair["ak_pdf"]).resolve()
        qp_dc = Path(pair["qp_dc"]).resolve() if pair.get("qp_dc") else None

        # Double-check & enforce even pages on both QP and AnswerKey right before merging
        if pad_designcraft and qp_dc and qp_dc.exists():
            dc_res = ensure_even_designcraft_pages(qp_dc, cli_path=cli_path, export_pdf=True, temp_dir=temp_dir)
        else:
            dc_res = None

        qp_res = ensure_even_pdf_pages(qp_pdf, in_place=True)
        ak_res = ensure_even_pdf_pages(ak_pdf, in_place=True)

        prev_dc = padded_map.get(str(qp_dc), {}) if qp_dc else {}
        prev_qp = padded_map.get(str(qp_pdf), {})
        prev_ak = padded_map.get(str(ak_pdf), {})

        if qp_res["final_pages"] % 2 != 0 or ak_res["final_pages"] % 2 != 0:
            raise RuntimeError(f"Even-page invariant failed for {pair['stem']}")

        with pymupdf.open(str(qp_pdf)) as qdoc:
            qp_pages = len(qdoc)
            toc.append([1, f"{pair['label']} — Question Paper ({qp_pages}p)", current_page_1based])
            merged_doc.insert_pdf(qdoc)
            current_page_1based += qp_pages

        with pymupdf.open(str(ak_pdf)) as adoc:
            ak_pages = len(adoc)
            toc.append([1, f"{pair['label']} — Answer Key ({ak_pages}p)", current_page_1based])
            merged_doc.insert_pdf(adoc)
            current_page_1based += ak_pages

        pair_reports.append({
            "label": pair["label"],
            "stem": pair["stem"],
            "qp_pdf": str(qp_pdf),
            "qp_dc": str(qp_dc) if qp_dc else None,
            "ak_pdf": str(ak_pdf),
            "qp_pages": qp_pages,
            "qp_blank_added": bool(
                prev_dc.get("blank_added")
                or prev_qp.get("blank_added")
                or (dc_res and dc_res["blank_added"])
                or qp_res["blank_added"]
            ),
            "ak_pages": ak_pages,
            "ak_blank_added": bool(prev_ak.get("blank_added") or ak_res["blank_added"]),
            "pair_total_pages": qp_pages + ak_pages,
        })

    total_merged_pages = len(merged_doc)
    if total_merged_pages > 0:
        if toc:
            merged_doc.set_toc(toc)
        master_path.parent.mkdir(parents=True, exist_ok=True)
        tmp_master = master_path.with_name(f".{master_path.stem}_tmp_{os.getpid()}.pdf")
        merged_doc.save(str(tmp_master), deflate=True)
        merged_doc.close()
        os.replace(str(tmp_master), str(master_path))
    else:
        merged_doc.close()

    return {
        "target_dir": str(root),
        "merged_pdf": str(master_path) if total_merged_pages > 0 else None,
        "merged_pairs_count": len(pair_reports),
        "total_merged_pages": total_merged_pages,
        "pairs": pair_reports,
        "unpaired_qps": discovery["unpaired_qps"],
        "unpaired_answer_keys": discovery["unpaired_answer_keys"],
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Enforce 2, 4, 6 even-page rule on QPs & Answer Keys and merge into a single Master PDF."
    )
    parser.add_argument("target_dir", help="Exam or QP folder containing QPs and *_AnswerKey.pdf files")
    parser.add_argument("--out", default=None, help="Output Master PDF path")
    parser.add_argument("--no-pad-dc", action="store_true", help="Do not modify .designcraft files, only PDFs")
    parser.add_argument("--config", default=None, help="Optional custom qp_config.json path")
    args = parser.parse_args()

    res = merge_exam_qp_and_answers(
        target_dir=args.target_dir,
        out_pdf=args.out,
        pad_designcraft=not args.no_pad_dc,
        config_path=args.config,
    )
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
