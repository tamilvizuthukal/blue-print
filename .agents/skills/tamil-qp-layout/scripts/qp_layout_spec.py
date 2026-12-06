"""
Samagra Shiksha Tamil Question Paper Layout & Indentation Specification.
Provides canonical geometry, font pairing, hanging-indent metrics, and CSS
tokens for Python-based QP generators and validators.
"""

from __future__ import annotations

import argparse
import json
from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class TamilQPLayoutSpec:
    page_width_mm: float = 210.0
    page_height_mm: float = 297.0
    margin_top_mm: float = 15.0
    margin_right_mm: float = 15.0
    margin_bottom_mm: float = 15.0
    margin_left_mm: float = 15.0

    # Font families
    heading_font: str = "TAU-Urai"
    body_font: str = "TAU-Paalai"
    english_font: str = "Times New Roman"
    body_font_size_pt: float = 14.0
    line_height: float = 1.55

    # Indentation & gutter metrics (mm)
    question_number_gutter_mm: float = 7.5
    choice_label_gutter_mm: float = 7.0
    mcq_label_gutter_mm: float = 6.0
    mcq_indent_mm: float = 10.0
    sub_block_indent_mm: float = 10.0
    notes_bullet_indent_mm: float = 5.0
    section_roman_gutter_mm: float = 6.0

    # Footer
    footer_rule_mm: float = 0.25
    footer_show_set_label: bool = False

    def content_width_mm(self) -> float:
        return self.page_width_mm - self.margin_left_mm - self.margin_right_mm

    def to_css_vars(self) -> str:
        return "\n".join(
            [
                f"--qp-tamil: '{self.body_font}', 'Noto Serif Tamil', serif;",
                f"--qp-heading: '{self.heading_font}', '{self.english_font}', serif;",
                f"--qp-english: '{self.english_font}', serif;",
                f"--qp-body-size: {self.body_font_size_pt}pt;",
                f"--qp-line-height: {self.line_height};",
                f"--qp-q-gutter: {self.question_number_gutter_mm}mm;",
                f"--qp-choice-gutter: {self.choice_label_gutter_mm}mm;",
                f"--qp-sub-indent: {self.sub_block_indent_mm}mm;",
            ]
        )


def main() -> None:
    parser = argparse.ArgumentParser(description="Tamil Question Paper Layout Spec")
    parser.add_argument("--json", action="store_true", help="Output spec as JSON")
    parser.add_argument("--css", action="store_true", help="Output CSS custom properties")
    args = parser.parse_args()

    spec = TamilQPLayoutSpec()
    if args.css:
        print(spec.to_css_vars())
    else:
        data = asdict(spec)
        data["content_width_mm"] = spec.content_width_mm()
        print(json.dumps(data, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
