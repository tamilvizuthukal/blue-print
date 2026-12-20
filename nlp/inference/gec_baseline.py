"""Local inference wrapper and evaluation helpers for Tamil GEC baseline.

Model: ``manavdhamecha77/GEC-mT5-Small-Tamil``

Imports cleanly even when ``transformers``, ``sentencepiece``, or ``torch`` are
not installed locally, reporting exact missing dependencies instead of crashing
at import time.
"""

from __future__ import annotations

from dataclasses import dataclass
from difflib import SequenceMatcher
import importlib.util
import re
import time
from typing import Any, Dict, List, Optional, Tuple

MODEL_ID = "manavdhamecha77/GEC-mT5-Small-Tamil"
MODEL_VERSION = f"{MODEL_ID}@baseline"

REQUIRED_INFERENCE_PACKAGES = ("torch", "transformers", "sentencepiece")
ALL_NLP_PACKAGES = (
    "fastapi",
    "uvicorn",
    "pydantic",
    "torch",
    "transformers",
    "sentencepiece",
    "datasets",
    "evaluate",
    "peft",
)

_TOKEN_RE = re.compile(r"\S+")
_VALLINAM_DOUBLING_CHARS = set("க்ச்த்ப்")
_NEGATION_MARKERS = ("வில்லை", "மாட்ட", "ஆமல்", "அல்ல", "இல்லை")


def check_dependencies(packages: Tuple[str, ...] = ALL_NLP_PACKAGES) -> Dict[str, bool]:
    """Return availability map for Python NLP dependencies without importing heavy modules."""
    return {pkg: importlib.util.find_spec(pkg) is not None for pkg in packages}


def get_missing_dependencies(packages: Tuple[str, ...] = REQUIRED_INFERENCE_PACKAGES) -> List[str]:
    """Return sorted-order list of missing packages from ``packages``."""
    status = check_dependencies(packages)
    return [pkg for pkg in packages if not status.get(pkg, False)]


def _tokenize_with_spans(text: str) -> List[Tuple[str, int, int]]:
    """Tokenize ``text`` into ``(token, start, end)`` using character offsets."""
    return [(m.group(0), m.start(), m.end()) for m in _TOKEN_RE.finditer(text)]


def _infer_change_category(original: str, suggestion: str) -> str:
    """Heuristically classify a diff span into a Blueprint category."""
    if not original or not suggestion:
        return "grammar"
    orig_stripped = original.rstrip("".join(_VALLINAM_DOUBLING_CHARS))
    sugg_stripped = suggestion.rstrip("".join(_VALLINAM_DOUBLING_CHARS))
    if orig_stripped == sugg_stripped or original.rstrip("்") == suggestion.rstrip("்"):
        return "sandhi"
    if abs(len(original) - len(suggestion)) <= 2 and original[:2] == suggestion[:2]:
        return "spelling"
    return "grammar"


def compute_word_diff_changes(
    original: str,
    corrected: str,
    include_explanations: bool = True,
) -> List[Dict[str, Any]]:
    """Compute structured ``ChangeItem``-compatible diffs with character offsets.

    Offsets (``start``, ``end``) are Unicode codepoint indices into ``original``.
    Confidence defaults to ``0.0`` (uncalibrated) per Blueprint Section 3.2.
    """
    if original == corrected:
        return []

    orig_spans = _tokenize_with_spans(original)
    corr_spans = _tokenize_with_spans(corrected)
    orig_tokens = [t for t, _, _ in orig_spans]
    corr_tokens = [t for t, _, _ in corr_spans]

    matcher = SequenceMatcher(a=orig_tokens, b=corr_tokens, autojunk=False)
    changes: List[Dict[str, Any]] = []

    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            continue

        if i1 < i2:
            start = orig_spans[i1][1]
            end = orig_spans[i2 - 1][2]
            orig_slice = original[start:end]
        else:
            # Pure insertion: anchor at previous token end or 0
            anchor = orig_spans[i1 - 1][2] if i1 > 0 else 0
            start = anchor
            end = anchor
            orig_slice = ""

        sugg_slice = " ".join(corr_tokens[j1:j2]) if j1 < j2 else ""
        category = _infer_change_category(orig_slice, sugg_slice)
        explanation = (
            f"mT5 baseline suggests '{sugg_slice}' in place of '{orig_slice}'."
            if include_explanations
            else ""
        )

        changes.append(
            {
                "start": start,
                "end": end,
                "original": orig_slice,
                "suggestion": sugg_slice,
                "category": category,
                "confidence": 0.0,
                "explanation": explanation,
                "auto_apply": False,
            }
        )

    return changes


def _token_edit_distance(a_tokens: List[str], b_tokens: List[str]) -> int:
    """Compute Levenshtein distance over token sequences."""
    n, m = len(a_tokens), len(b_tokens)
    dp = list(range(m + 1))
    for i in range(1, n + 1):
        prev = dp[0]
        dp[0] = i
        for j in range(1, m + 1):
            cur = dp[j]
            cost = 0 if a_tokens[i - 1] == b_tokens[j - 1] else 1
            dp[j] = min(dp[j] + 1, dp[j - 1] + 1, prev + cost)
            prev = cur
    return dp[m]


def detect_overcorrection(
    original: str,
    corrected: str,
    should_flag: bool,
    expected: Optional[str] = None,
) -> Dict[str, Any]:
    """Measure no-op behavior, over-correction, token churn, and meaning preservation."""
    orig_norm = original.strip()
    corr_norm = corrected.strip()
    is_noop = orig_norm == corr_norm
    is_false_positive = (not should_flag) and (not is_noop)

    orig_tokens = orig_norm.split()
    corr_tokens = corr_norm.split()
    actual_edits = _token_edit_distance(orig_tokens, corr_tokens)
    token_change_ratio = round(actual_edits / max(len(orig_tokens), 1), 4)

    is_overcorrection = is_false_positive
    if not is_overcorrection and expected is not None:
        exp_norm = expected.strip()
        if corr_norm != exp_norm:
            exp_edits = _token_edit_distance(orig_tokens, exp_norm.split())
            if actual_edits > exp_edits:
                is_overcorrection = True

    # Heuristic meaning preservation: negation markers and numeric tokens must not vanish
    orig_neg = [m for m in _NEGATION_MARKERS if m in orig_norm]
    corr_neg = [m for m in _NEGATION_MARKERS if m in corr_norm]
    orig_digits = re.findall(r"\d+", orig_norm)
    corr_digits = re.findall(r"\d+", corr_norm)
    meaning_preserved = (orig_neg == corr_neg) and (orig_digits == corr_digits)

    return {
        "is_noop": is_noop,
        "is_false_positive": is_false_positive,
        "is_overcorrection": is_overcorrection,
        "token_edits": actual_edits,
        "token_change_ratio": token_change_ratio,
        "meaning_preserved_heuristic": meaning_preserved,
    }


@dataclass
class TamilGECBaseline:
    """Lazy-loading wrapper around ``manavdhamecha77/GEC-mT5-Small-Tamil``."""

    model_id: str = MODEL_ID
    model_version: str = MODEL_VERSION
    device: Optional[str] = None
    _tokenizer: Any = None
    _model: Any = None

    @property
    def is_loaded(self) -> bool:
        return self._tokenizer is not None and self._model is not None

    def missing_packages(self) -> List[str]:
        return get_missing_dependencies(REQUIRED_INFERENCE_PACKAGES)

    def load(self) -> None:
        """Load tokenizer and Seq2Seq model, or raise a clear RuntimeError if deps are missing."""
        missing = self.missing_packages()
        if missing:
            raise RuntimeError(
                f"Cannot load {self.model_id}; missing Python packages: {', '.join(missing)}. "
                "Install with: pip install -r nlp/requirements.txt"
            )

        import torch
        from transformers import AutoModelForSeq2SeqLM, AutoTokenizer, T5Tokenizer

        target_device = self.device or ("cuda" if torch.cuda.is_available() else "cpu")
        self.device = target_device
        try:
            self._tokenizer = AutoTokenizer.from_pretrained(self.model_id, use_fast=False)
        except Exception:
            self._tokenizer = T5Tokenizer.from_pretrained(self.model_id)
        self._model = AutoModelForSeq2SeqLM.from_pretrained(self.model_id)
        self._model.to(target_device)
        self._model.eval()

    def correct_sentence(
        self,
        text: str,
        include_explanations: bool = True,
        max_new_tokens: int = 128,
    ) -> Dict[str, Any]:
        """Run GEC inference on a single Tamil string and measure latency."""
        if not text or not text.strip():
            return {
                "status": "completed",
                "original_text": text,
                "corrected_text": text,
                "changes": [],
                "model_version": self.model_version,
                "latency_ms": 0.0,
                "error": None,
            }

        if not self.is_loaded:
            self.load()

        import torch

        t0 = time.perf_counter()
        inputs = self._tokenizer(
            text,
            return_tensors="pt",
            truncation=True,
            max_length=256,
        )
        inputs = {k: v.to(self.device) for k, v in inputs.items()}
        with torch.no_grad():
            outputs = self._model.generate(
                **inputs,
                max_new_tokens=max_new_tokens,
                num_beams=4,
                early_stopping=True,
            )
        corrected = self._tokenizer.decode(outputs[0], skip_special_tokens=True).strip()
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        changes = compute_word_diff_changes(
            text, corrected, include_explanations=include_explanations
        )

        return {
            "status": "completed",
            "original_text": text,
            "corrected_text": corrected,
            "changes": changes,
            "model_version": self.model_version,
            "latency_ms": latency_ms,
            "error": None,
        }
