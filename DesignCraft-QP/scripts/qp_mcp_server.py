#!/usr/bin/env python3
"""
Zero-dependency Stdio MCP Server for DesignCraft Question Paper Automation.
Exposes deterministic QP layout, metadata parsing, settings, and continuous learning tools.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Dict

sys.path.insert(0, str(Path(__file__).resolve().parent))
from qp_parser import parse_qp_file, load_config
from build_qp import build_single_qp, build_folder
from organize_exam import organize_and_build
from learn_from_qp import train_from_target, record_idea
from merge_qp_answers import merge_exam_qp_and_answers


SERVER_INFO = {
    "name": "designcraft-qp",
    "version": "1.0.0",
}

TOOLS = [
    {
        "name": "qp_layout_folder",
        "description": "Scan a target folder for .txt question paper files, understand each file's name/set/type/class/subject/questions, and generate matching <same_filename>.designcraft files.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "target_folder": {"type": "string", "description": "Absolute path to target folder containing .txt question files"},
                "recursive": {"type": "boolean", "description": "Scan subfolders recursively (default false)"},
                "export_pdf": {"type": "boolean", "description": "Also export .pdf alongside .designcraft (default false)"},
                "export_preview": {"type": "boolean", "description": "Also export page PNG previews (default false)"},
                "show_ui": {"type": "boolean", "description": "Show confirmation and completion alert GUI dialogs (default false)"},
                "config_path": {"type": "string", "description": "Optional custom qp_config.json path"},
            },
            "required": ["target_folder"],
        },
    },
    {
        "name": "qp_layout_file",
        "description": "Generate a .designcraft question paper layout from a single .txt file (same filename by default).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "txt_path": {"type": "string", "description": "Absolute path to source .txt question paper file"},
                "out_path": {"type": "string", "description": "Optional output .designcraft path (defaults to same name)"},
                "export_pdf": {"type": "boolean", "description": "Also export .pdf"},
                "export_preview": {"type": "boolean", "description": "Also export page PNG previews"},
                "config_path": {"type": "string", "description": "Optional custom qp_config.json path"},
            },
            "required": ["txt_path"],
        },
    },
    {
        "name": "qp_parse_preview",
        "description": "Parse a .txt question paper without building, returning detected class, set, exam type, subject, preset, and question blocks.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "txt_path": {"type": "string", "description": "Absolute path to .txt question file"},
            },
            "required": ["txt_path"],
        },
    },
    {
        "name": "qp_learn_from_folder",
        "description": "Train and learn layout patterns, fonts, styles, and design ideas from existing .designcraft or .pdf files, or record a new design idea.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "target": {"type": "string", "description": "Optional file or folder (.designcraft / .pdf) to analyze"},
                "recursive": {"type": "boolean", "description": "Scan subfolders recursively"},
                "idea": {"type": "string", "description": "Optional design improvement idea to save to the knowledge base"},
            },
        },
    },
    {
        "name": "qp_organize_exam",
        "description": "Process all .txt files from `question txt` into `<Exam Name>/<Set>/<Class>/<Subject>/` with .designcraft and .pdf files only (no PNGs).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "source_dir": {"type": "string", "description": "Source folder containing .txt files (default: D:\\DesignCraft-QP\\question txt)"},
                "out_root": {"type": "string", "description": "Root folder where <Exam Name> is created (default: D:\\DesignCraft-QP)"},
                "exam_name": {"type": "string", "description": "Optional exam folder override (defaults to active config exam name)"},
                "assignment_file": {"type": "string", "description": "Optional path to assignment .txt file in config/"},
                "force": {"type": "boolean", "description": "Rebuild even if already marked completed (default false)"},
                "show_ui": {"type": "boolean", "description": "Show confirmation and completion alert GUI dialogs (default false)"},
                "recursive": {"type": "boolean", "description": "Scan subfolders recursively (default false)"},
            },
        },
    },
    {
        "name": "qp_get_settings",
        "description": "Read the current QP automation configuration (qp_config.json), optionally merged with a target folder's local qp_config.json.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "target_dir": {"type": "string", "description": "Optional target folder path"},
            },
        },
    },
    {
        "name": "qp_merge_exam_pdfs",
        "description": "Enforce mandatory 2, 4, 6 even-page rule (adding 1 completely empty page for odd-page QPs & AnswerKeys) and merge all matched QPs and AnswerKeys into a single Master PDF.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "target_dir": {"type": "string", "description": "Absolute path to exam or QP folder"},
                "out_pdf": {"type": "string", "description": "Optional output Master PDF path"},
                "pad_designcraft": {"type": "boolean", "description": "Also add blank page to odd-page .designcraft files and re-export PDF (default true)"},
                "config_path": {"type": "string", "description": "Optional custom qp_config.json path"},
            },
            "required": ["target_dir"],
        },
    },
]


def _handle_tool(name: str, args: Dict[str, Any]) -> Dict[str, Any]:
    if name == "qp_layout_folder":
        return build_folder(
            args["target_folder"],
            recursive=bool(args.get("recursive", False)),
            config_path=args.get("config_path"),
            export_pdf=bool(args.get("export_pdf", False)),
            export_preview=bool(args.get("export_preview", False)),
            show_ui=bool(args.get("show_ui", False)),
        )
    if name == "qp_layout_file":
        return build_single_qp(
            args["txt_path"],
            out_path=args.get("out_path"),
            config_path=args.get("config_path"),
            export_pdf=bool(args.get("export_pdf", False)),
            export_preview=bool(args.get("export_preview", False)),
        )
    if name == "qp_parse_preview":
        parsed = parse_qp_file(args["txt_path"])
        return {
            "meta": parsed["meta"],
            "block_count": len(parsed["blocks"]),
            "blocks": parsed["blocks"],
        }
    if name == "qp_learn_from_folder":
        res: Dict[str, Any] = {}
        if args.get("target"):
            res["training"] = train_from_target(args["target"], recursive=bool(args.get("recursive", False)))
        if args.get("idea"):
            res["idea_recorded"] = record_idea(args["idea"])
        return res
    if name == "qp_organize_exam":
        cfg = load_config()
        return organize_and_build(
            source_dir=args.get("source_dir") or cfg.get("question_txt_dir", r"D:\DesignCraft-QP\question txt"),
            out_root=args.get("out_root") or cfg.get("storage_root", r"D:\DesignCraft-QP"),
            exam_name=args.get("exam_name"),
            assignment_file=args.get("assignment_file"),
            force=bool(args.get("force", False)),
            show_ui=bool(args.get("show_ui", False)),
            recursive=bool(args.get("recursive", False)),
        )
    if name == "qp_get_settings":
        return load_config(target_dir=args.get("target_dir"))
    if name == "qp_merge_exam_pdfs":
        return merge_exam_qp_and_answers(
            args["target_dir"],
            out_pdf=args.get("out_pdf"),
            pad_designcraft=bool(args.get("pad_designcraft", True)),
            pad_all_pdfs=True,
            config_path=args.get("config_path"),
        )
    raise ValueError(f"Unknown tool: {name}")


def main() -> None:
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8")
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError:
            continue

        req_id = req.get("id")
        method = req.get("method", "")

        if method == "initialize":
            resp = {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {"tools": {"listChanged": False}},
                    "serverInfo": SERVER_INFO,
                },
            }
            print(json.dumps(resp, ensure_ascii=False), flush=True)
        elif method == "notifications/initialized":
            continue
        elif method == "ping":
            print(json.dumps({"jsonrpc": "2.0", "id": req_id, "result": {}}, ensure_ascii=False), flush=True)
        elif method == "tools/list":
            print(json.dumps({"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS}}, ensure_ascii=False), flush=True)
        elif method == "tools/call":
            params = req.get("params", {})
            tname = params.get("name", "")
            targs = params.get("arguments", {}) or {}
            try:
                out = _handle_tool(tname, targs)
                result = {"content": [{"type": "text", "text": json.dumps(out, ensure_ascii=False, indent=2)}]}
            except Exception as exc:
                result = {"content": [{"type": "text", "text": f"Error: {exc}"}], "isError": True}
            print(json.dumps({"jsonrpc": "2.0", "id": req_id, "result": result}, ensure_ascii=False), flush=True)
        elif req_id is not None:
            print(json.dumps({"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Method not found: {method}"}}), flush=True)


if __name__ == "__main__":
    main()
