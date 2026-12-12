#!/usr/bin/env python3
"""
Continuous Learning & Pattern Trainer for DesignCraft Question Papers.

Scans .designcraft and .pdf question papers (or records explicit design feedback)
to learn fonts, sizes, page presets, header styles, paragraph rules, and layout ideas,
updating references/design_patterns.json and references/qp_design_ideas.md.
"""

from __future__ import annotations

import argparse
import datetime
import json
import subprocess
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional


SKILL_ROOT = Path(__file__).resolve().parent.parent
PATTERNS_PATH = SKILL_ROOT / "references" / "design_patterns.json"
IDEAS_PATH = SKILL_ROOT / "references" / "qp_design_ideas.md"
CONFIG_PATH = SKILL_ROOT / "references" / "qp_config.json"


def load_patterns() -> Dict[str, Any]:
    if PATTERNS_PATH.exists():
        with open(PATTERNS_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    return {"version": 1, "learned_sources": [], "observed_styles": {}, "layout_patterns": {}, "learned_improvements": []}


def save_patterns(data: Dict[str, Any]) -> None:
    with open(PATTERNS_PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def inspect_designcraft(dc_path: Path) -> Dict[str, Any]:
    with zipfile.ZipFile(dc_path, "r") as z:
        doc = json.loads(z.read("document.json"))

    s = doc.get("settings", {})
    w = round(float(s.get("pageWidth", 0)), 1)
    h = round(float(s.get("pageHeight", 0)), 1)
    paper = "A4" if abs(w - 595.3) < 5 else ("A5" if abs(w - 419.5) < 5 else f"{w}x{h}pt")

    p_styles: List[Dict[str, Any]] = []
    for st in doc.get("styles", {}).get("paragraph", []):
        name = st.get("name", "")
        if name.startswith("["):
            continue
        chars = st.get("chars", {})
        para = st.get("para", {})
        p_styles.append({
            "name": name,
            "fontFamily": chars.get("fontFamily"),
            "size": chars.get("size"),
            "align": para.get("align"),
            "tabs": para.get("tabs"),
            "borderOn": para.get("borderOn", False),
            "shadingOn": para.get("shadingOn", False),
            "grepStyles": para.get("grepStyles", []),
        })

    fonts_used = set()
    for st in p_styles:
        if st.get("fontFamily"):
            fonts_used.add(st["fontFamily"])
    for sid, st in doc.get("stories", {}).items():
        for ch in st.get("chars", []):
            ff = ch.get("over", {}).get("fontFamily")
            if ff:
                fonts_used.add(ff)

    return {
        "file": dc_path.name,
        "paper": paper,
        "page_size_pt": [w, h],
        "paragraph_styles": p_styles,
        "fonts": sorted(fonts_used),
        "spread_count": len(doc.get("spreads", [])),
    }


def inspect_indd(indd_path: Path) -> Dict[str, Any]:
    cli = r"C:\Program Files\ArtCraft\DesignCraft\designcraft-cli.exe"
    if CONFIG_PATH.exists():
        with open(CONFIG_PATH, "r", encoding="utf-8") as cf:
            cli = json.load(cf).get("designcraft_cli", cli)
    tmp_dir = SKILL_ROOT / ".tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    tmp_dc = tmp_dir / f"_learn_{indd_path.stem}.designcraft"
    proc = subprocess.run(
        [cli, "script", "-", "--in", str(indd_path), "--save", str(tmp_dc)],
        input="document.inspect\n",
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    if proc.returncode != 0 or not tmp_dc.exists():
        return {"file": indd_path.name, "error": proc.stderr.strip() or "INDD conversion failed"}
    info = inspect_designcraft(tmp_dc)
    info["file"] = indd_path.name
    info["source_type"] = "indd"
    try:
        tmp_dc.unlink()
    except OSError:
        pass
    return info


def inspect_pdf(pdf_path: Path) -> Dict[str, Any]:
    try:
        import fitz  # PyMuPDF
    except ImportError:
        return {"file": pdf_path.name, "error": "pymupdf not installed"}

    doc = fitz.open(str(pdf_path))
    fonts = set()
    page_sizes = []
    for idx, page in enumerate(doc):
        if idx == 0:
            rect = page.rect
            page_sizes.append([round(rect.width, 1), round(rect.height, 1)])
        for f in page.get_fonts():
            if len(f) >= 4 and f[3]:
                fonts.add(f[3].split("+")[-1])
        if idx >= 2:
            break
    pages_total = len(doc)
    doc.close()
    return {
        "file": pdf_path.name,
        "pages": pages_total,
        "page_size_pt": page_sizes[0] if page_sizes else [],
        "fonts": sorted(fonts),
    }


def record_idea(idea: str, source: str = "feedback") -> Dict[str, Any]:
    patterns = load_patterns()
    imps = patterns.setdefault("learned_improvements", [])
    if idea not in imps:
        imps.append(idea)
    save_patterns(patterns)

    ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
    entry = f"\n- **[{ts}] ({source})**: {idea}\n"
    if IDEAS_PATH.exists():
        content = IDEAS_PATH.read_text(encoding="utf-8")
        if "## 4. Continuous Training Log" not in content:
            content += "\n## 4. Continuous Training Log\n"
        content += entry
        IDEAS_PATH.write_text(content, encoding="utf-8")
    return {"recorded": True, "idea": idea, "total_improvements": len(imps)}


def train_from_target(target: str | Path, recursive: bool = False) -> Dict[str, Any]:
    t = Path(target).resolve()
    if not t.exists():
        raise FileNotFoundError(f"Target not found: {t}")

    files: List[Path] = []
    if t.is_file():
        files = [t]
    else:
        pat_dc = "**/*.designcraft" if recursive else "*.designcraft"
        pat_pdf = "**/*.pdf" if recursive else "*.pdf"
        pat_indd = "**/*.indd" if recursive else "*.indd"
        files = sorted(list(t.glob(pat_dc)) + list(t.glob(pat_indd)) + list(t.glob(pat_pdf)))

    patterns = load_patterns()
    sources = set(patterns.get("learned_sources", []))
    obs_styles = patterns.setdefault("observed_styles", {})
    ta_body_fonts = set(obs_styles.get("tamil_body_fonts", []))
    learned_items: List[Dict[str, Any]] = []

    for f in files:
        ext = f.suffix.lower()
        if ext in (".designcraft", ".indd"):
            info = inspect_designcraft(f) if ext == ".designcraft" else inspect_indd(f)
            sources.add(f.name)
            for ff in info.get("fonts", []):
                if ff.startswith("TAU-"):
                    ta_body_fonts.add(ff)
            learned_styles = patterns.setdefault("learned_style_catalog", {})
            for ps in info.get("paragraph_styles", []):
                learned_styles[ps["name"]] = ps
            learned_items.append(info)
        elif ext == ".pdf":
            info = inspect_pdf(f)
            sources.add(f.name)
            learned_items.append(info)

    patterns["learned_sources"] = sorted(sources)
    obs_styles["tamil_body_fonts"] = sorted(ta_body_fonts)
    patterns["last_trained_at"] = datetime.datetime.now().isoformat(timespec="seconds")
    save_patterns(patterns)

    return {
        "files_analyzed": len(learned_items),
        "learned_sources_total": len(sources),
        "items": learned_items,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Learn and improve QP design patterns from existing files or ideas.")
    parser.add_argument("target", nargs="?", help="File or folder (.designcraft / .pdf) to learn from")
    parser.add_argument("--recursive", "-r", action="store_true", help="Scan subfolders")
    parser.add_argument("--idea", help="Record a new design improvement idea into the knowledge base")
    args = parser.parse_args()

    out: Dict[str, Any] = {}
    if args.target:
        out["training"] = train_from_target(args.target, recursive=args.recursive)
    if args.idea:
        out["idea_recorded"] = record_idea(args.idea)
    if not args.target and not args.idea:
        out = load_patterns()
    print(json.dumps(out, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
