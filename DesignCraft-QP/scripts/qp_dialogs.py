#!/usr/bin/env python3
"""
Tkinter Confirmation & Completion Alert Dialogs for DesignCraft Question Papers.

- Single paper confirmation: displays Teacher, Class, Subject, Set, Type, Exam, File.
- Bulk confirmation: displays all teachers/papers in a scrollable list/table.
- Completion alert: displays finished details, counts, output paths, and status updates.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

SET_TO_TYPE = {"A": "Type 1", "B": "Type 2", "C": "Type 3", "D": "Type 4"}


def _init_tk():
    import tkinter as tk
    from tkinter import ttk

    try:
        import ctypes
        ctypes.windll.shcore.SetProcessDpiAwareness(1)
    except Exception:
        pass

    root = tk.Tk()
    root.withdraw()
    return tk, ttk, root


def _center_window(win, width: int, height: int) -> None:
    win.update_idletasks()
    sw = win.winfo_screenwidth()
    sh = win.winfo_screenheight()
    x = max(20, (sw - width) // 2)
    y = max(20, (sh - height) // 2)
    win.geometry(f"{width}x{height}+{x}+{y}")


def build_preview_item(
    parsed: Dict[str, Any],
    source_txt: str | Path,
    out_dc: Optional[str | Path] = None,
) -> Dict[str, Any]:
    meta = parsed.get("meta", {})
    set_lbl = (meta.get("set_label") or "-").upper()
    ptype = meta.get("paper_type") or SET_TO_TYPE.get(set_lbl, "-")
    teacher = meta.get("teacher_name") or "-"
    if meta.get("teacher_pen"):
        teacher_disp = f"{teacher} ({meta['teacher_pen']})"
    else:
        teacher_disp = teacher
    exam_disp = meta.get("assignment_exam_name") or (
        f"{meta.get('exam_type_ta') or meta.get('exam_type_en') or '-'} {meta.get('academic_year') or ''}".strip()
    )
    return {
        "teacher": teacher_disp,
        "teacher_name": teacher,
        "class_num": str(meta.get("class_num") or "-"),
        "subject": meta.get("subject_short") or meta.get("subject_ta") or meta.get("subject_en") or "-",
        "set": set_lbl,
        "type": ptype,
        "exam": exam_disp,
        "marks": str(meta.get("marks") or "-"),
        "file": Path(source_txt).name,
        "source_txt": str(source_txt),
        "output_dc": str(out_dc) if out_dc else str(Path(source_txt).with_suffix(".designcraft")),
    }


def show_confirmation_dialog(
    items: List[Dict[str, Any]],
    skipped_items: Optional[List[Dict[str, Any]]] = None,
    title: str = "வினாத்தாள் உருவாக்க உறுதிப்படுத்தல் | QP Layout Confirmation",
) -> bool:
    if not items:
        return True

    try:
        tk, ttk, root = _init_tk()
    except Exception as exc:
        print(f"[Dialog skipped - GUI unavailable: {exc}]", file=sys.stderr)
        return True

    confirmed = {"value": False}
    is_bulk = len(items) > 1
    skipped_items = skipped_items or []

    win = tk.Toplevel(root)
    win.title(title)
    win.configure(bg="#F8FAFC")
    win.resizable(True, True)

    style = ttk.Style(win)
    try:
        style.theme_use("clam")
    except Exception:
        pass
    style.configure("Header.TLabel", font=("Segoe UI", 12, "bold"), background="#1E293B", foreground="#FFFFFF", padding=(14, 10))
    style.configure("Sub.TLabel", font=("Segoe UI", 10), background="#F8FAFC", foreground="#334155")
    style.configure("Key.TLabel", font=("Segoe UI", 10, "bold"), background="#FFFFFF", foreground="#1E293B")
    style.configure("Val.TLabel", font=("Segoe UI", 10), background="#FFFFFF", foreground="#0F172A")
    style.configure("Treeview", font=("Segoe UI", 9), rowheight=26)
    style.configure("Treeview.Heading", font=("Segoe UI", 9, "bold"))

    hdr_text = (
        f"பல்க் வினாத்தாள் வடிவமைப்பு உறுதிப்படுத்தல் (மொத்தம்: {len(items)})"
        if is_bulk
        else "வினாத்தாள் வடிவமைப்பு உறுதிப்படுத்தல் (Single QP Confirmation)"
    )
    ttk.Label(win, text=hdr_text, style="Header.TLabel").pack(fill="x")

    body = tk.Frame(win, bg="#F8FAFC", padx=16, pady=12)
    body.pack(fill="both", expand=True)

    if not is_bulk:
        it = items[0]
        ttk.Label(
            body,
            text="கீழ்க்கண்ட விவரங்களுடன் வினாத்தாள் ஹெட்டர் உருவாக்கி அலைன் செய்யவா?",
            style="Sub.TLabel",
        ).pack(anchor="w", pady=(0, 10))

        card = tk.Frame(body, bg="#FFFFFF", highlightbackground="#CBD5E1", highlightthickness=1, padx=14, pady=12)
        card.pack(fill="both", expand=True)

        rows = [
            ("ஆசிரியர் பெயர் (Teacher)", it.get("teacher", "-")),
            ("வகுப்பு (Class)", f"Class {it.get('class_num', '-')}"),
            ("பாடம் (Subject)", it.get("subject", "-")),
            ("செட் (Set)", it.get("set", "-")),
            ("டைப் (Type)", it.get("type", "-")),
            ("தேர்வு (Exam)", it.get("exam", "-")),
            ("மதிப்பெண் (Marks)", it.get("marks", "-")),
            ("மூலக் கோப்பு (Source)", it.get("file", "-")),
            ("வெளியீடு (Output)", it.get("output_dc", "-")),
        ]
        for r_idx, (k, v) in enumerate(rows):
            ttk.Label(card, text=f"{k}:", style="Key.TLabel", width=26, anchor="w").grid(row=r_idx, column=0, sticky="w", pady=3, padx=(0, 8))
            ttk.Label(card, text=str(v), style="Val.TLabel", wraplength=420, anchor="w", justify="left").grid(row=r_idx, column=1, sticky="w", pady=3)
    else:
        info_txt = f"பட்டியலில் உள்ள {len(items)} வினாத்தாள்களும் பல்காக வடிவமைக்கப்படும்."
        if skipped_items:
            info_txt += f" (ஏற்கனவே முடிந்தவை தவிர்க்கப்படும்: {len(skipped_items)})"
        ttk.Label(body, text=info_txt, style="Sub.TLabel").pack(anchor="w", pady=(0, 8))

        tbl_frame = tk.Frame(body, bg="#FFFFFF")
        tbl_frame.pack(fill="both", expand=True)

        cols = ("no", "teacher", "class", "subject", "set", "type", "exam", "file")
        tree = ttk.Treeview(tbl_frame, columns=cols, show="headings", height=min(14, max(5, len(items))))
        headings = {
            "no": ("#", 40, "center"),
            "teacher": ("ஆசிரியர் / Teacher", 190, "w"),
            "class": ("வகுப்பு", 65, "center"),
            "subject": ("சப்ஜக்ட் / Subject", 110, "w"),
            "set": ("செட்", 55, "center"),
            "type": ("டைப்", 70, "center"),
            "exam": ("தேர்வு / Exam", 190, "w"),
            "file": ("கோப்பு / File", 180, "w"),
        }
        for c in cols:
            htxt, w, anc = headings[c]
            tree.heading(c, text=htxt)
            tree.column(c, width=w, anchor=anc)

        ysb = ttk.Scrollbar(tbl_frame, orient="vertical", command=tree.yview)
        xsb = ttk.Scrollbar(tbl_frame, orient="horizontal", command=tree.xview)
        tree.configure(yscrollcommand=ysb.set, xscrollcommand=xsb.set)

        tree.grid(row=0, column=0, sticky="nsew")
        ysb.grid(row=0, column=1, sticky="ns")
        xsb.grid(row=1, column=0, sticky="ew")
        tbl_frame.grid_rowconfigure(0, weight=1)
        tbl_frame.grid_columnconfigure(0, weight=1)

        for idx, it in enumerate(items, 1):
            tree.insert("", "end", values=(
                idx,
                it.get("teacher", "-"),
                it.get("class_num", "-"),
                it.get("subject", "-"),
                it.get("set", "-"),
                it.get("type", "-"),
                it.get("exam", "-"),
                it.get("file", "-"),
            ))

    btn_bar = tk.Frame(win, bg="#E2E8F0", padx=16, pady=10)
    btn_bar.pack(fill="x", side="bottom")

    def on_ok(_event=None):
        confirmed["value"] = True
        win.destroy()

    def on_cancel(_event=None):
        confirmed["value"] = False
        win.destroy()

    ok_label = "சரி / OK (அனைத்தையும் உருவாக்கு)" if is_bulk else "சரி / OK (உருவாக்கு)"
    btn_ok = tk.Button(
        btn_bar,
        text=ok_label,
        command=on_ok,
        bg="#16A34A",
        fg="#FFFFFF",
        activebackground="#15803D",
        activeforeground="#FFFFFF",
        font=("Segoe UI", 10, "bold"),
        padx=18,
        pady=6,
        relief="flat",
        cursor="hand2",
    )
    btn_cancel = tk.Button(
        btn_bar,
        text="ரத்து / Cancel",
        command=on_cancel,
        bg="#64748B",
        fg="#FFFFFF",
        activebackground="#475569",
        activeforeground="#FFFFFF",
        font=("Segoe UI", 10),
        padx=16,
        pady=6,
        relief="flat",
        cursor="hand2",
    )
    btn_ok.pack(side="right", padx=(8, 0))
    btn_cancel.pack(side="right")

    win.protocol("WM_DELETE_WINDOW", on_cancel)
    win.bind("<Return>", on_ok)
    win.bind("<Escape>", on_cancel)

    _center_window(win, 940 if is_bulk else 680, 480 if is_bulk else 430)
    win.attributes("-topmost", True)
    win.after(250, lambda: win.attributes("-topmost", False))
    win.focus_force()
    btn_ok.focus_set()
    win.grab_set()
    root.wait_window(win)
    root.destroy()
    return confirmed["value"]


def show_completion_alert(
    completed_items: List[Dict[str, Any]],
    failed_items: Optional[List[Dict[str, Any]]] = None,
    skipped_items: Optional[List[Dict[str, Any]]] = None,
    extra_info: Optional[Dict[str, str]] = None,
    title: str = "பணி முடிந்தது | Question Paper Layout Completed",
) -> None:
    try:
        tk, ttk, root = _init_tk()
    except Exception as exc:
        print(f"[Alert skipped - GUI unavailable: {exc}]", file=sys.stderr)
        return

    failed_items = failed_items or []
    skipped_items = skipped_items or []
    extra_info = extra_info or {}

    win = tk.Toplevel(root)
    win.title(title)
    win.configure(bg="#F8FAFC")
    win.resizable(True, True)

    style = ttk.Style(win)
    try:
        style.theme_use("clam")
    except Exception:
        pass
    banner_bg = "#15803D" if not failed_items else "#B45309"
    style.configure("AlertHdr.TLabel", font=("Segoe UI", 12, "bold"), background=banner_bg, foreground="#FFFFFF", padding=(14, 10))
    style.configure("AlertSub.TLabel", font=("Segoe UI", 10, "bold"), background="#F8FAFC", foreground="#0F172A")
    style.configure("Treeview", font=("Segoe UI", 9), rowheight=26)
    style.configure("Treeview.Heading", font=("Segoe UI", 9, "bold"))

    hdr_msg = (
        f"வினாத்தாள் வடிவமைப்பு முடிந்தது — முடிந்தவை: {len(completed_items)} | "
        f"தோல்வி: {len(failed_items)} | தவிர்க்கப்பட்டவை: {len(skipped_items)}"
    )
    ttk.Label(win, text=hdr_msg, style="AlertHdr.TLabel").pack(fill="x")

    body = tk.Frame(win, bg="#F8FAFC", padx=16, pady=12)
    body.pack(fill="both", expand=True)

    if extra_info:
        info_box = tk.Frame(body, bg="#FFFFFF", highlightbackground="#CBD5E1", highlightthickness=1, padx=10, pady=8)
        info_box.pack(fill="x", pady=(0, 10))
        for k, v in extra_info.items():
            if v:
                tk.Label(info_box, text=f"{k}: {v}", bg="#FFFFFF", fg="#334155", font=("Segoe UI", 9), anchor="w").pack(fill="x")

    tbl_frame = tk.Frame(body, bg="#FFFFFF")
    tbl_frame.pack(fill="both", expand=True)

    cols = ("status", "teacher", "class", "subject", "set", "type", "pages", "output")
    tree = ttk.Treeview(tbl_frame, columns=cols, show="headings", height=min(12, max(4, len(completed_items) + len(failed_items) + len(skipped_items))))
    headings = {
        "status": ("நிலை", 85, "center"),
        "teacher": ("ஆசிரியர் / Teacher", 175, "w"),
        "class": ("வகுப்பு", 60, "center"),
        "subject": ("சப்ஜக்ட்", 100, "w"),
        "set": ("செட்", 50, "center"),
        "type": ("டைப்", 65, "center"),
        "pages": ("பக்கங்கள்", 70, "center"),
        "output": ("வெளியீடு / விவரம்", 300, "w"),
    }
    for c in cols:
        htxt, w, anc = headings[c]
        tree.heading(c, text=htxt)
        tree.column(c, width=w, anchor=anc)

    ysb = ttk.Scrollbar(tbl_frame, orient="vertical", command=tree.yview)
    xsb = ttk.Scrollbar(tbl_frame, orient="horizontal", command=tree.xview)
    tree.configure(yscrollcommand=ysb.set, xscrollcommand=xsb.set)
    tree.grid(row=0, column=0, sticky="nsew")
    ysb.grid(row=0, column=1, sticky="ns")
    xsb.grid(row=1, column=0, sticky="ew")
    tbl_frame.grid_rowconfigure(0, weight=1)
    tbl_frame.grid_columnconfigure(0, weight=1)

    for it in completed_items:
        tree.insert("", "end", values=(
            "முடிந்தது",
            it.get("teacher", "-"),
            it.get("class_num", "-"),
            it.get("subject", "-"),
            it.get("set", "-"),
            it.get("type", "-"),
            it.get("pages", "-"),
            it.get("output_dc", "-"),
        ))
    for it in skipped_items:
        tree.insert("", "end", values=(
            "தவிர்ப்பு",
            it.get("teacher", "-"),
            it.get("class_num", "-"),
            it.get("subject", "-"),
            it.get("set", "-"),
            it.get("type", "-"),
            "-",
            it.get("output_dc") or it.get("reason", "Already completed"),
        ))
    for it in failed_items:
        tree.insert("", "end", values=(
            "தோல்வி",
            it.get("teacher", "-"),
            it.get("class_num", "-"),
            it.get("subject", "-"),
            it.get("set", "-"),
            it.get("type", "-"),
            "-",
            it.get("error", "Error"),
        ))

    btn_bar = tk.Frame(win, bg="#E2E8F0", padx=16, pady=10)
    btn_bar.pack(fill="x", side="bottom")

    def on_close(_event=None):
        win.destroy()

    btn_ok = tk.Button(
        btn_bar,
        text="சரி / OK",
        command=on_close,
        bg="#2563EB",
        fg="#FFFFFF",
        activebackground="#1D4ED8",
        activeforeground="#FFFFFF",
        font=("Segoe UI", 10, "bold"),
        padx=22,
        pady=6,
        relief="flat",
        cursor="hand2",
    )
    btn_ok.pack(side="right")

    win.protocol("WM_DELETE_WINDOW", on_close)
    win.bind("<Return>", on_close)
    win.bind("<Escape>", on_close)

    _center_window(win, 960, 440)
    win.attributes("-topmost", True)
    win.after(250, lambda: win.attributes("-topmost", False))
    win.focus_force()
    btn_ok.focus_set()
    win.grab_set()
    root.wait_window(win)
    root.destroy()


def show_merge_prompt_dialog(
    pairs: List[Dict[str, Any]],
    target_dir: str | Path,
    unpaired_qps: Optional[List[str]] = None,
    unpaired_aks: Optional[List[str]] = None,
    title: str = "மெர்ஜ் கேள்வி | Merge Question Papers & Answer Keys?",
) -> bool:
    """Ask after QP build whether to merge Question Papers & Answer Keys into a single Master PDF."""
    try:
        tk, ttk, root = _init_tk()
    except Exception as exc:
        print(f"[Merge prompt skipped - GUI unavailable: {exc}]", file=sys.stderr)
        return False

    answer = {"value": False}
    unpaired_qps = unpaired_qps or []
    unpaired_aks = unpaired_aks or []

    win = tk.Toplevel(root)
    win.title(title)
    win.configure(bg="#F8FAFC")
    win.resizable(True, True)

    style = ttk.Style(win)
    try:
        style.theme_use("clam")
    except Exception:
        pass
    style.configure("MergeHdr.TLabel", font=("Segoe UI", 12, "bold"), background="#0F766E", foreground="#FFFFFF", padding=(14, 10))
    style.configure("MergeQ.TLabel", font=("Segoe UI", 11, "bold"), background="#F8FAFC", foreground="#0F172A")
    style.configure("MergeSub.TLabel", font=("Segoe UI", 9), background="#F8FAFC", foreground="#334155")
    style.configure("Treeview", font=("Segoe UI", 9), rowheight=26)
    style.configure("Treeview.Heading", font=("Segoe UI", 9, "bold"))

    ttk.Label(win, text="வினாத்தாள் உருவாக்கம் முடிந்தது | Merge Confirmation", style="MergeHdr.TLabel").pack(fill="x")

    body = tk.Frame(win, bg="#F8FAFC", padx=16, pady=12)
    body.pack(fill="both", expand=True)

    ttk.Label(
        body,
        text="வினாத்தாள்களையும் விடைத்தாள்களையும் மெர்ஜ் செய்து அமைக்க வேண்டுமா?",
        style="MergeQ.TLabel",
    ).pack(anchor="w", pady=(0, 4))

    ttk.Label(
        body,
        text=(
            f"கண்டிப்பான விதி: வினாத்தாள் மற்றும் விடைத்தாள் இரண்டும் 2, 4, 6... (இரட்டை) பக்கங்களாக மட்டுமே இருக்கும்; "
            f"ஒற்றைப் பக்கத்தில் முடிந்தால் 1 எம்டி (வெற்று) பக்கம் சேர்க்கப்படும். | "
            f"இணைக்கப்பட்டவை: {len(pairs)} | கோப்புறை: {target_dir}"
        ),
        style="MergeSub.TLabel",
        wraplength=880,
    ).pack(anchor="w", pady=(0, 8))

    if pairs:
        tbl_frame = tk.Frame(body, bg="#FFFFFF")
        tbl_frame.pack(fill="both", expand=True)

        cols = ("no", "label", "qp", "ak")
        tree = ttk.Treeview(tbl_frame, columns=cols, show="headings", height=min(10, max(4, len(pairs))))
        headings = {
            "no": ("#", 40, "center"),
            "label": ("வகுப்பு / செட் / பாடம்", 240, "w"),
            "qp": ("வினாத்தாள் (QP)", 280, "w"),
            "ak": ("விடைத்தாள் (Answer Key)", 280, "w"),
        }
        for c in cols:
            htxt, w, anc = headings[c]
            tree.heading(c, text=htxt)
            tree.column(c, width=w, anchor=anc)

        ysb = ttk.Scrollbar(tbl_frame, orient="vertical", command=tree.yview)
        tree.configure(yscrollcommand=ysb.set)
        tree.grid(row=0, column=0, sticky="nsew")
        ysb.grid(row=0, column=1, sticky="ns")
        tbl_frame.grid_rowconfigure(0, weight=1)
        tbl_frame.grid_columnconfigure(0, weight=1)

        for idx, p in enumerate(pairs, 1):
            tree.insert("", "end", values=(
                idx,
                p.get("label", "-"),
                Path(p["qp_pdf"]).name,
                Path(p["ak_pdf"]).name,
            ))

    if unpaired_qps or unpaired_aks:
        note_txt = f"தனியாக உள்ளவை (இணை இல்லாதவை): QP = {len(unpaired_qps)}, AnswerKey = {len(unpaired_aks)}"
        ttk.Label(body, text=note_txt, style="MergeSub.TLabel").pack(anchor="w", pady=(6, 0))

    btn_bar = tk.Frame(win, bg="#E2E8F0", padx=16, pady=10)
    btn_bar.pack(fill="x", side="bottom")

    def on_yes(_event=None):
        answer["value"] = True
        win.destroy()

    def on_no(_event=None):
        answer["value"] = False
        win.destroy()

    btn_yes = tk.Button(
        btn_bar,
        text="ஆம், மெர்ஜ் செய் / Yes, Merge",
        command=on_yes,
        bg="#0F766E",
        fg="#FFFFFF",
        activebackground="#115E59",
        activeforeground="#FFFFFF",
        font=("Segoe UI", 10, "bold"),
        padx=18,
        pady=6,
        relief="flat",
        cursor="hand2",
    )
    btn_no = tk.Button(
        btn_bar,
        text="இல்லை / No",
        command=on_no,
        bg="#64748B",
        fg="#FFFFFF",
        activebackground="#475569",
        activeforeground="#FFFFFF",
        font=("Segoe UI", 10),
        padx=16,
        pady=6,
        relief="flat",
        cursor="hand2",
    )
    btn_yes.pack(side="right", padx=(8, 0))
    btn_no.pack(side="right")

    win.protocol("WM_DELETE_WINDOW", on_no)
    win.bind("<Return>", on_yes)
    win.bind("<Escape>", on_no)

    _center_window(win, 920, 460)
    win.attributes("-topmost", True)
    win.after(250, lambda: win.attributes("-topmost", False))
    win.focus_force()
    btn_yes.focus_set()
    win.grab_set()
    root.wait_window(win)
    root.destroy()
    return answer["value"]


def show_merge_result_dialog(
    merge_result: Dict[str, Any],
    title: str = "மெர்ஜ் முடிந்தது | Master PDF Created",
) -> None:
    """Show final Master PDF merge summary and blank-page padding report."""
    try:
        tk, ttk, root = _init_tk()
    except Exception as exc:
        print(f"[Merge alert skipped - GUI unavailable: {exc}]", file=sys.stderr)
        return

    win = tk.Toplevel(root)
    win.title(title)
    win.configure(bg="#F8FAFC")
    win.resizable(True, True)

    style = ttk.Style(win)
    try:
        style.theme_use("clam")
    except Exception:
        pass
    style.configure("MResHdr.TLabel", font=("Segoe UI", 12, "bold"), background="#15803D", foreground="#FFFFFF", padding=(14, 10))
    style.configure("Treeview", font=("Segoe UI", 9), rowheight=26)
    style.configure("Treeview.Heading", font=("Segoe UI", 9, "bold"))

    pairs = merge_result.get("pairs", [])
    hdr = f"மாஸ்டர் PDF மெர்ஜ் முடிந்தது — இணைக்கப்பட்டவை: {len(pairs)} | மொத்தப் பக்கங்கள்: {merge_result.get('total_merged_pages', 0)}"
    ttk.Label(win, text=hdr, style="MResHdr.TLabel").pack(fill="x")

    body = tk.Frame(win, bg="#F8FAFC", padx=16, pady=12)
    body.pack(fill="both", expand=True)

    info_box = tk.Frame(body, bg="#FFFFFF", highlightbackground="#CBD5E1", highlightthickness=1, padx=10, pady=8)
    info_box.pack(fill="x", pady=(0, 10))
    tk.Label(
        info_box,
        text=f"Master PDF: {merge_result.get('merged_pdf') or '-'}",
        bg="#FFFFFF",
        fg="#0F172A",
        font=("Segoe UI", 9, "bold"),
        anchor="w",
    ).pack(fill="x")

    tbl_frame = tk.Frame(body, bg="#FFFFFF")
    tbl_frame.pack(fill="both", expand=True)
    cols = ("label", "qp_pages", "ak_pages", "total", "stem")
    tree = ttk.Treeview(tbl_frame, columns=cols, show="headings", height=min(12, max(4, len(pairs))))
    headings = {
        "label": ("பிரிவு (Set | Class | Subject)", 210, "w"),
        "qp_pages": ("வினாத்தாள் பக்கங்கள்", 140, "center"),
        "ak_pages": ("விடைத்தாள் பக்கங்கள்", 140, "center"),
        "total": ("மொத்தம்", 80, "center"),
        "stem": ("கோப்பு பெயர்", 300, "w"),
    }
    for c in cols:
        htxt, w, anc = headings[c]
        tree.heading(c, text=htxt)
        tree.column(c, width=w, anchor=anc)

    ysb = ttk.Scrollbar(tbl_frame, orient="vertical", command=tree.yview)
    tree.configure(yscrollcommand=ysb.set)
    tree.grid(row=0, column=0, sticky="nsew")
    ysb.grid(row=0, column=1, sticky="ns")
    tbl_frame.grid_rowconfigure(0, weight=1)
    tbl_frame.grid_columnconfigure(0, weight=1)

    for p in pairs:
        qp_txt = f"{p['qp_pages']}p (+1 Empty)" if p.get("qp_blank_added") else f"{p['qp_pages']}p"
        ak_txt = f"{p['ak_pages']}p (+1 Empty)" if p.get("ak_blank_added") else f"{p['ak_pages']}p"
        tree.insert("", "end", values=(
            p.get("label", "-"),
            qp_txt,
            ak_txt,
            p.get("pair_total_pages", "-"),
            p.get("stem", "-"),
        ))

    btn_bar = tk.Frame(win, bg="#E2E8F0", padx=16, pady=10)
    btn_bar.pack(fill="x", side="bottom")
    btn_ok = tk.Button(
        btn_bar,
        text="சரி / OK",
        command=win.destroy,
        bg="#2563EB",
        fg="#FFFFFF",
        font=("Segoe UI", 10, "bold"),
        padx=22,
        pady=6,
        relief="flat",
        cursor="hand2",
    )
    btn_ok.pack(side="right")

    win.bind("<Return>", lambda _e: win.destroy())
    win.bind("<Escape>", lambda _e: win.destroy())
    _center_window(win, 920, 440)
    win.attributes("-topmost", True)
    win.after(250, lambda: win.attributes("-topmost", False))
    win.focus_force()
    btn_ok.focus_set()
    win.grab_set()
    root.wait_window(win)
    root.destroy()
