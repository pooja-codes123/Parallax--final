#!/usr/bin/env python3
"""Generate PARALLAX_Proposal_Round2.pdf via pure PostScript + Ghostscript pdfwrite."""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import List, Tuple

ROOT = Path(__file__).resolve().parent
PS_PATH = ROOT / "PARALLAX_Proposal_Round2.ps"
PDF_PATH = ROOT / "PARALLAX_Proposal_Round2.pdf"

# Letter size: 612 x 792 pt
PAGE_W = 612
PAGE_H = 792
MARGIN_L = 54
MARGIN_R = 54
CONTENT_W = PAGE_W - MARGIN_L - MARGIN_R  # 504 pt
TOP_Y = 736
BOTTOM_Y = 62

# PARALLAX Brand Palette (RGB 0..1)
SAGE = (0.333, 0.463, 0.396)       # #557665
SAGE_LIGHT = (0.918, 0.941, 0.925) # #EAF0EC
IVORY = (0.969, 0.961, 0.937)      # #F7F5EF
CHARCOAL = (0.204, 0.231, 0.220)   # #343B38
MUTED = (0.400, 0.435, 0.420)      # #666F6B
TERRA = (0.788, 0.510, 0.420)      # #C9826B
TERRA_BG = (0.976, 0.933, 0.914)   # #F9EEE9
RULE = (0.835, 0.847, 0.824)       # #D5D8D2
WHITE = (1.0, 1.0, 1.0)


def ps_esc(text: str) -> str:
    return (
        text.replace("\\", "\\\\")
        .replace("(", "\\(")
        .replace(")", "\\)")
        .replace("—", "--")
        .replace("–", "-")
        .replace("×", "x")
        .replace("’", "'")
        .replace("“", '"')
        .replace("”", '"')
    )


def approx_char_width(font: str, size: float) -> float:
    if font == "Courier":
        return size * 0.60
    if "Bold" in font:
        return size * 0.56
    return size * 0.52


def wrap_text(text: str, font: str, size: float, max_width: float) -> List[str]:
    avg_w = approx_char_width(font, size)
    max_chars = max(12, int(max_width / avg_w))
    words = text.split()
    lines: List[str] = []
    cur = ""
    for w in words:
        candidate = f"{cur} {w}".strip()
        if len(candidate) <= max_chars:
            cur = candidate
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines or [""]


class PDFBuilder:
    def __init__(self) -> None:
        self.pages: List[List[str]] = []
        self.cmds: List[str] = []
        self.y = TOP_Y
        self.page_num = 0
        self.new_page(first=True)

    def new_page(self, first: bool = False) -> None:
        if self.cmds:
            self._draw_footer()
            self.pages.append(self.cmds)
        self.cmds = []
        self.page_num += 1
        self.y = TOP_Y
        if not first:
            self._draw_running_header()
            self.y = 714

    def ensure_space(self, needed_pt: float) -> None:
        if self.y - needed_pt < BOTTOM_Y:
            self.new_page(first=False)

    def _setrgb(self, rgb: Tuple[float, float, float]) -> None:
        self.cmds.append(f"{rgb[0]:.3f} {rgb[1]:.3f} {rgb[2]:.3f} setrgbcolor")

    def _rect(
        self,
        x: float,
        y: float,
        w: float,
        h: float,
        fill: Tuple[float, float, float],
        stroke: Tuple[float, float, float] | None = None,
        line_w: float = 0.6,
    ) -> None:
        self._setrgb(fill)
        self.cmds.append(f"newpath {x:.2f} {y:.2f} {w:.2f} {h:.2f} rectfill")
        if stroke is not None:
            self._setrgb(stroke)
            self.cmds.append(f"{line_w:.2f} setlinewidth newpath {x:.2f} {y:.2f} {w:.2f} {h:.2f} rectstroke")

    def _line(self, x1: float, y1: float, x2: float, y2: float, color: Tuple[float, float, float], width: float = 0.75) -> None:
        self._setrgb(color)
        self.cmds.append(f"{width:.2f} setlinewidth newpath {x1:.2f} {y1:.2f} moveto {x2:.2f} {y2:.2f} lineto stroke")

    def _arrow_right(self, x1: float, y: float, x2: float, color: Tuple[float, float, float]) -> None:
        self._line(x1, y, x2 - 4, y, color, 1.1)
        self._setrgb(color)
        self.cmds.append(
            f"newpath {x2:.2f} {y:.2f} moveto {x2 - 5:.2f} {y + 3:.2f} lineto {x2 - 5:.2f} {y - 3:.2f} lineto closepath fill"
        )

    def _arrow_down(self, x: float, y1: float, y2: float, color: Tuple[float, float, float]) -> None:
        self._line(x, y1, x, y2 + 4, color, 1.1)
        self._setrgb(color)
        self.cmds.append(
            f"newpath {x:.2f} {y2:.2f} moveto {x - 3:.2f} {y2 + 5:.2f} lineto {x + 3:.2f} {y2 + 5:.2f} lineto closepath fill"
        )

    def _text(self, x: float, y: float, text: str, font: str = "Helvetica", size: float = 10.0, color: Tuple[float, float, float] = CHARCOAL) -> None:
        ps_font = (
            font.replace("Helvetica-Bold", "LiberationSans-Bold")
            .replace("Helvetica-Oblique", "LiberationSans-Italic")
            .replace("Helvetica", "LiberationSans")
        )
        self._setrgb(color)
        self.cmds.append(f"/{ps_font} findfont {size:.1f} scalefont setfont")
        self.cmds.append(f"{x:.2f} {y:.2f} moveto ({ps_esc(text)}) show")

    def _draw_running_header(self) -> None:
        self._text(MARGIN_L, 754, "PARALLAX  |  ROUND 2 UPDATED TECHNICAL PROPOSAL", font="Helvetica-Bold", size=8.0, color=SAGE)
        self._text(PAGE_W - MARGIN_R - 134, 754, "Evidence-Driven Scope Intelligence", font="Helvetica", size=8.0, color=MUTED)
        self._line(MARGIN_L, 746, PAGE_W - MARGIN_R, 746, RULE, 0.6)

    def _draw_footer(self) -> None:
        self._line(MARGIN_L, 46, PAGE_W - MARGIN_R, 46, RULE, 0.6)
        self._text(MARGIN_L, 33, "PARALLAX MVP Verification & Architecture Specification (Round 2 Submission)", font="Helvetica", size=7.8, color=MUTED)
        self._text(PAGE_W - MARGIN_R - 42, 33, f"Page {self.page_num}", font="Helvetica-Bold", size=7.8, color=CHARCOAL)

    def add_cover_banner(self) -> None:
        box_h = 122
        box_y = self.y - box_h + 10
        self._rect(MARGIN_L, box_y, CONTENT_W, box_h, IVORY, stroke=SAGE, line_w=0.8)
        self._rect(MARGIN_L, box_y, 7, box_h, SAGE)
        self._text(MARGIN_L + 22, box_y + box_h - 24, "PARALLAX", font="Helvetica-Bold", size=22.0, color=CHARCOAL)
        self._text(MARGIN_L + 22, box_y + box_h - 41, "Evidence-Driven Project Scope Intelligence Platform", font="Helvetica-Bold", size=11.5, color=SAGE)
        self._text(MARGIN_L + 22, box_y + box_h - 58, "See the scope. Spot the gaps. Align expectations.", font="Helvetica-Oblique", size=9.6, color=MUTED)
        self._line(MARGIN_L + 22, box_y + 42, MARGIN_L + CONTENT_W - 18, box_y + 42, RULE, 0.6)
        self._text(MARGIN_L + 22, box_y + 26, "Team AETHER (Julsi Patel, Pooja Jangid, Anjali Yadav)  |  UPL University of Sustainable Technology", font="Helvetica", size=8.5, color=CHARCOAL)
        self._text(MARGIN_L + 22, box_y + 12, "GitHub: poojajangid43670-commits/Parallax-Team   |   Stack: React 19 + Vite + Express + FastAPI + Gemini API", font="Helvetica", size=8.2, color=MUTED)
        self.y = box_y - 16

    def add_section_heading(self, num: str, title: str, min_after: float = 48) -> None:
        self.ensure_space(min_after)
        self.y -= 5
        self._text(MARGIN_L, self.y, f"{num}  {title}", font="Helvetica-Bold", size=11.8, color=SAGE)
        self._line(MARGIN_L, self.y - 5, PAGE_W - MARGIN_R, self.y - 5, SAGE, 1.0)
        self.y -= 18

    def add_paragraph(self, text: str, size: float = 9.3, lead: float = 13.0, indent: float = 0.0, color: Tuple[float, float, float] = CHARCOAL) -> None:
        lines = wrap_text(text, "Helvetica", size, CONTENT_W - indent)
        for line in lines:
            self.ensure_space(lead + 4)
            self._text(MARGIN_L + indent, self.y, line, font="Helvetica", size=size, color=color)
            self.y -= lead
        self.y -= 3.5

    def add_bullet(self, label: str, body: str) -> None:
        full = f"{label}: {body}" if label else body
        lines = wrap_text(full, "Helvetica", 9.1, CONTENT_W - 22)
        self.ensure_space(len(lines) * 12.0 + 3)
        self._rect(MARGIN_L + 3, self.y + 2.2, 4.0, 4.0, TERRA)
        for idx, line in enumerate(lines):
            if idx == 0 and label and line.startswith(label + ":"):
                prefix = label + ":"
                rest = line[len(prefix):]
                self._setrgb(CHARCOAL)
                self.cmds.append("/LiberationSans-Bold findfont 9.1 scalefont setfont")
                self.cmds.append(f"{MARGIN_L + 14:.2f} {self.y:.2f} moveto ({ps_esc(prefix)}) show")
                self.cmds.append("/LiberationSans findfont 9.1 scalefont setfont")
                self.cmds.append(f"({ps_esc(rest)}) show")
            else:
                self._text(MARGIN_L + 14, self.y, line, font="Helvetica", size=9.1, color=CHARCOAL)
            self.y -= 12.0
        self.y -= 1.5

    def add_callout(self, title: str, body: str, bg: Tuple[float, float, float] = SAGE_LIGHT, accent: Tuple[float, float, float] = SAGE) -> None:
        lines = wrap_text(body, "Helvetica", 8.9, CONTENT_W - 28)
        box_h = 24 + len(lines) * 12.0 + 6
        self.ensure_space(box_h + 8)
        box_y = self.y - box_h + 10
        self._rect(MARGIN_L, box_y, CONTENT_W, box_h, bg, stroke=accent)
        self._rect(MARGIN_L, box_y, 4.5, box_h, accent)
        self._text(MARGIN_L + 14, box_y + box_h - 16, title, font="Helvetica-Bold", size=9.4, color=CHARCOAL)
        ty = box_y + box_h - 30
        for line in lines:
            self._text(MARGIN_L + 14, ty, line, font="Helvetica", size=8.9, color=CHARCOAL)
            ty -= 12.0
        self.y = box_y - 10

    def add_table(self, headers: List[str], rows: List[List[str]], col_widths: List[float]) -> None:
        row_h = 17.5
        self.ensure_space(row_h * (min(len(rows), 3) + 1) + 8)
        hy = self.y - row_h + 5
        self._rect(MARGIN_L, hy, CONTENT_W, row_h, SAGE)
        cx = MARGIN_L + 6
        for h, w in zip(headers, col_widths):
            self._text(cx, hy + 5.5, h, font="Helvetica-Bold", size=8.5, color=WHITE)
            cx += w
        self.y = hy - 2

        for r_idx, row in enumerate(rows):
            wrapped_cols = [wrap_text(cell, "Helvetica", 8.3, w - 12) for cell, w in zip(row, col_widths)]
            max_lines = max(len(c) for c in wrapped_cols)
            rh = max(row_h, max_lines * 10.6 + 6.2)
            if self.y - rh < BOTTOM_Y:
                self.new_page(first=False)
                hy = self.y - row_h + 5
                self._rect(MARGIN_L, hy, CONTENT_W, row_h, SAGE)
                cx = MARGIN_L + 6
                for h, w in zip(headers, col_widths):
                    self._text(cx, hy + 5.5, h, font="Helvetica-Bold", size=8.5, color=WHITE)
                    cx += w
                self.y = hy - 2
            ry = self.y - rh + 5
            bg = IVORY if r_idx % 2 == 0 else WHITE
            self._rect(MARGIN_L, ry, CONTENT_W, rh, bg, stroke=RULE)
            cx = MARGIN_L + 6
            for col_lines, w in zip(wrapped_cols, col_widths):
                cy = ry + rh - 10.5
                for line in col_lines:
                    self._text(cx, cy, line, font="Helvetica", size=8.3, color=CHARCOAL)
                    cy -= 10.6
                cx += w
            self.y = ry - 1
        self.y -= 8

    def add_architecture_diagram(self) -> None:
        """Draw crisp vector diagram of unified runtime + two-pass evidence verification pipeline."""
        diag_h = 152
        self.ensure_space(diag_h + 12)
        base_y = self.y - diag_h + 8
        self._rect(MARGIN_L, base_y, CONTENT_W, diag_h, IVORY, stroke=RULE, line_w=0.7)
        self._text(MARGIN_L + 12, base_y + diag_h - 15, "Figure 1: Unified Runtime & Two-Pass Evidence Verification Pipeline", font="Helvetica-Bold", size=8.7, color=SAGE)

        # Row 1 (Runtime Layer)
        r1_y = base_y + 92
        b_h = 38
        x1, w1 = MARGIN_L + 14, 134
        x2, w2 = x1 + w1 + 22, 152
        x3, w3 = x2 + w2 + 22, 146

        self._rect(x1, r1_y, w1, b_h, WHITE, stroke=SAGE, line_w=0.9)
        self._text(x1 + 8, r1_y + 24, "React 19 SPA (dist/)", font="Helvetica-Bold", size=8.2, color=CHARCOAL)
        self._text(x1 + 8, r1_y + 12, "8 Views + Stateless Session", font="Helvetica", size=7.4, color=MUTED)

        self._arrow_right(x1 + w1 + 2, r1_y + b_h / 2, x2 - 2, SAGE)

        self._rect(x2, r1_y, w2, b_h, SAGE_LIGHT, stroke=SAGE, line_w=0.9)
        self._text(x2 + 8, r1_y + 24, "Express Proxy (server.ts)", font="Helvetica-Bold", size=8.2, color=CHARCOAL)
        self._text(x2 + 8, r1_y + 12, "Port 3000 -> /health, /api/*", font="Helvetica", size=7.4, color=MUTED)

        self._arrow_right(x2 + w2 + 2, r1_y + b_h / 2, x3 - 2, SAGE)

        self._rect(x3, r1_y, w3, b_h, WHITE, stroke=SAGE, line_w=0.9)
        self._text(x3 + 8, r1_y + 24, "FastAPI / Stdlib API", font="Helvetica-Bold", size=8.2, color=CHARCOAL)
        self._text(x3 + 8, r1_y + 12, "127.0.0.1:8010 (No DB / No Secrets)", font="Helvetica", size=7.4, color=MUTED)

        # Down arrow into Pass 1 -> Verifier -> Pass 2 -> Output
        self._arrow_down(x3 + w3 / 2, r1_y - 2, base_y + 62, SAGE)

        # Row 2 (Verification Pipeline)
        r2_y = base_y + 16
        r2_h = 44
        p_w = 104
        gap = 16
        px1 = MARGIN_L + 14
        px2 = px1 + p_w + gap
        px3 = px2 + p_w + gap
        px4 = px3 + p_w + gap

        boxes = [
            (px1, WHITE, SAGE, "Pass 1 Extraction", "Quote + char offsets"),
            (px2, SAGE_LIGHT, SAGE, "EvidenceVerifier", "Exact substring check"),
            (px3, WHITE, SAGE, "Shuffled Pass 2", "Order-shuffled judge"),
            (px4, TERRA_BG, TERRA, "Tri-State & Brief", "Confirmed-only scope"),
        ]
        for idx, (bx, fill, stroke, title, sub) in enumerate(boxes):
            self._rect(bx, r2_y, p_w, r2_h, fill, stroke=stroke, line_w=0.9)
            self._text(bx + 7, r2_y + 27, title, font="Helvetica-Bold", size=8.0, color=CHARCOAL)
            self._text(bx + 7, r2_y + 14, sub, font="Helvetica", size=7.2, color=MUTED)
            if idx < len(boxes) - 1:
                self._arrow_right(bx + p_w + 2, r2_y + r2_h / 2, bx + p_w + gap - 2, SAGE)

        self.y = base_y - 12

    def save(self) -> None:
        if self.cmds:
            self._draw_footer()
            self.pages.append(self.cmds)

        lines = [
            "%!PS-Adobe-3.0",
            f"%%BoundingBox: 0 0 {PAGE_W} {PAGE_H}",
            f"%%Pages: {len(self.pages)}",
            "%%EndComments",
        ]
        for idx, page_cmds in enumerate(self.pages, start=1):
            lines.append(f"%%Page: {idx} {idx}")
            lines.append("gsave")
            lines.extend(page_cmds)
            lines.append("grestore")
            lines.append("showpage")
        lines.append("%%EOF")

        PS_PATH.write_text("\n".join(lines), encoding="utf-8")
        subprocess.run(
            [
                "gs",
                "-q",
                "-dNOPAUSE",
                "-dBATCH",
                "-sDEVICE=pdfwrite",
                "-sFONTPATH=/usr/share/fonts/truetype/liberation",
                f"-sOutputFile={PDF_PATH}",
                str(PS_PATH),
            ],
            check=True,
        )
        PS_PATH.unlink(missing_ok=True)


def build_pdf() -> None:
    doc = PDFBuilder()
    doc.add_cover_banner()

    # 1. Problem Statement & Solution
    doc.add_section_heading("01.", "Problem Statement & Proposed Solution")
    doc.add_paragraph(
        "Freelancers and small software teams frequently receive unstructured client inquiries packed with implicit assumptions and subjective descriptors (e.g., 'modern', 'sleek', 'fast', 'mobile-friendly'). Treating ambiguous wishes as agreed scope triggers scope creep, rework, and expectation mismatches."
    )
    doc.add_paragraph(
        "PARALLAX acts as an evidence-driven pre-commitment scope gate. Rather than fabricating deliverables, timelines, or monetary estimates, PARALLAX maps raw client text onto a 15-slot website decision catalog, verifies verbatim source quotes, surfaces vague terms, ranks unresolved gaps using A x (S + E), structures human-controlled clarification workflows, and generates a Confirmed-only Project Brief."
    )

    # 2. Project Objectives
    doc.add_section_heading("02.", "Project Objectives")
    doc.add_bullet("Zero Unverified Confirmations", "Prevent any requirement from reaching Confirmed status unless backed by verified verbatim client evidence and two-pass agreement.")
    doc.add_bullet("Explicit Ambiguity & Gap Visibility", "Flag subjective adjectives, surface silent omissions as Missing across 15 decision slots, and quarantine unverified working assumptions.")
    doc.add_bullet("Transparent Gap Prioritization", "Rank unanswered questions using Priority = A x (S + E) on a 1-3 scale without fabricating effort hours or fixed prices.")
    doc.add_bullet("Human-in-the-Loop Control", "Give freelancers full control over editing, copying, sending, status tracking (Pending / Asked / Answered / Deferred), and reply re-evaluation.")

    # 3. System Architecture & Technology Stack
    doc.add_section_heading("03.", "System Architecture & Technology Stack", min_after=195)
    doc.add_architecture_diagram()
    doc.add_table(
        ["Layer", "Technology / Module", "Verified Role in MVP"],
        [
            ["Frontend SPA", "React 19, TypeScript, Vite 8, Tailwind CSS v4", "Landing page + 7-view workspace, privacy advisory, interactive sliders, brief editor, offline demo walkthrough."],
            ["Unified Server", "Express (server.ts) on Node.js 22", "Serves built dist/ static assets with SPA fallback, spawns Python backend on 8010, proxies /health and /api/*."],
            ["Backend API", "FastAPI + Pydantic v2 & stdlib HTTP parity server", "Validates payloads (max 8000 req / 4000 reply chars), runs EvidenceVerifier, Pass 2 judge, and brief builder."],
            ["AI Integration", "Gemini API via google-genai / REST (gemini-4-hydrogen)", "Server-side only key reading; structured JSON extraction & reply judging; conservative fallback on error."],
        ],
        [92, 168, 244],
    )

    # 4. Implemented Features (Completed) vs. Round 1 Proposal Alignment
    doc.add_section_heading("04.", "Implemented MVP Features & Classification Rules")
    doc.add_bullet("Implemented — Privacy-Advised Intake & 15-Slot Catalog", "NewAnalysisPage includes a confidentiality advisory before evaluating raw text across 15 structured website slots (Website requested, Target audience, Number of pages, Design style, Branding requirements, Mobile responsiveness, Required features, Forms and user interactions, Content responsibility, Image / media responsibility, Integrations, SEO requirements, Deadline, Hosting / deployment responsibility, Maintenance / support).")
    doc.add_bullet("Implemented — Tri-State Classification & Evidence Check", "Confirmed requires explicit, non-vague support backed by exact start_char / end_char verbatim spans checked by EvidenceVerifier plus Pass 1 / Pass 2 agreement. Unclear covers vague flags, conflicts, partial claims, or pass disagreement. Missing covers zero verified evidence.")
    doc.add_bullet("Implemented — Shuffled Pass 2 & Conservative Fallback", "Pass 2 re-judges candidates in an independently seeded shuffle order (random.Random seed) while preserving slot_id alignment. When GEMINI_API_KEY is absent or errors/timeouts occur, ConservativeFallbackExtractor identifies vague terms and cues with zero items marked Confirmed.")
    doc.add_bullet("Implemented — Clarification Workflow & Confirmed Brief", "Backend uses Open, Asked, Answered, and Deferred (displayed as Pending, Asked, Answered, Deferred in UI). Pasting a client reply sets linked slot questions to Answered and re-checks evidence; working assumptions remain strictly isolated outside Confirmed Briefs.")

    # 5. Prioritization Formula
    doc.add_section_heading("05.", "Prioritization Formula: A x (S + E) on 1-3 Scale")
    doc.add_paragraph(
        "Each unresolved slot is ranked by Priority = A x (S + E), with every factor calibrated on a 1-3 scale (range 2-18). Adjusting factor dropdowns in Scope Intelligence immediately updates both requirement scores and the ranked gap order across views."
    )
    doc.add_table(
        ["Factor", "1 (Lowest)", "2 (Moderate)", "3 (Highest)"],
        [
            ["A - Ambiguity", "Explicit & verified scope", "Unclear, partial, or vague term", "Missing entirely or conflicting evidence"],
            ["S - Scope Impact", "Isolated detail or copy tweak", "Single section or feature impact", "Structural architecture / core page scope"],
            ["E - Relative Effort", "Minor configuration or styling", "Moderate multi-view component", "Major integration, CMS, or multi-system build"],
        ],
        [105, 130, 130, 139],
    )
    doc.add_callout(
        "Scope Guardrail (No Cost or Hour Prediction)",
        "Priority scores strictly order which client gaps pose the highest clarification risk. PARALLAX never estimates developer hours, budgets, or calendar delivery dates.",
        bg=TERRA_BG,
        accent=TERRA,
    )

    # 6. Round 1 Proposal Traceability Audit (28 Pages, 52 Items)
    doc.add_section_heading("06.", "Round 1 Proposal Traceability & Implemented Corrections")
    doc.add_paragraph(
        "A complete 28-page audit mapped 52 requirements across all pages: 30 Fully Implemented and Verified, 1 Implemented but Not Verified (ci.yml awaiting push), 10 Partially Implemented, 4 Not Implemented (empirical user studies & Round 3 extensions), 5 Blocked, and 2 Not Applicable (Page 8 QVscribe/Bonsai desk research & Page 28 bibliography)."
    )
    doc.add_table(
        ["Area", "Round 1 Audit Finding / Drift", "Implemented Resolution or Remaining Gap"],
        [
            ["Fallback & Pass 2", "Fallback confirmed generic words; Pass 2 lacked independent shuffling", "FIXED: Fallback guarantees 0 Confirmed; Pass 2 uses seeded shuffle keeping slot_id mapping."],
            ["Scale & Workflow", "Priority scale mixed 1-5/1-3; frontend lacked Answered status", "FIXED: Aligned A x (S + E) to 1-3 (range 2-18) and added Answered transitions."],
            ["JSON Retry & CI", "No invalid-JSON retry; missing GitHub Actions workflow", "FIXED: Added 1 strict-schema retry on bad JSON & .github/workflows/ci.yml (awaits push)."],
            ["Candidate Verdicts", "Booleans only; missing tri-state enum & Unknown/other guard", "FIXED: Added CandidateVerdict enum + unknown_other_guard_active tested in pytest."],
            ["Timeout / Split Nuance", "Timeout triggers full fallback; Golden Dataset needed 60/40 split", "SPLIT FIXED (15 tune / 10 test = 100%); full conservative fallback kept cleanly on repeat error."],
        ],
        [98, 184, 222],
    )

    # 7. Verification Suites & Standalone FastAPI Runtime Results
    doc.add_section_heading("07.", "Verified Test Suites, Uvicorn Runtime & Golden Dataset", min_after=150)
    doc.add_paragraph(
        "All software checks below were executed directly against the final codebase in this pass. Live Gemini API metrics remain blocked solely by an unconfigured GEMINI_API_KEY."
    )
    doc.add_table(
        ["Verification Suite", "Scope Covered", "Actual Measured Result"],
        [
            ["Backend Pytest Suite", "API routes, schema bounds, Unknown/other guard, single bad-JSON retry, mocked Gemini REST/SDK, shuffled Pass 2", "34 / 34 PASSED (1.42s)"],
            ["Stdlib Regression Suite", "Zero-dependency HTTP server, classification rules, verifier, Open/Asked/Answered/Deferred flow", "28 / 28 PASSED (0.545s)"],
            ["Golden Dataset (25 Samples)", "60% tune (15 samples / 225 slots) + 40% held-out test (10 samples / 150 slots); fallback & two-pass ref", "0/375 fallback false confirmed; 375/375 ref matches; 2/2 adv rejected"],
            ["Standalone FastAPI (Uvicorn)", "Live uvicorn app.main:app on port 8011 (/health, /docs, /analyze, /resolve, /brief)", "HTTP 200 on all 5 routes; guard active; 0 leaked Confirmed"],
            ["Frontend Checks", "TypeScript compiler (npx tsc --noEmit) & Vite production bundle (npm run build)", "0 TS errors; production bundle built"],
        ],
        [142, 198, 164],
    )

    # 8. Deployment, Unresolved Blockers & Planned Work
    doc.add_section_heading("08.", "Deployment Readiness, External Blockers & Open Scope")
    doc.add_bullet("Deployment Readiness", "server.ts + multi-stage Dockerfile package the built Vite frontend and FastAPI backend on port 3000. Standalone FastAPI/Uvicorn and Express proxying are locally verified, while public Cloud Run deployment remains BLOCKED (docker/gcloud absent here; ais-pre-... returns HTTP 404).")
    doc.add_bullet("External Blockers (Credentials / Repo)", "(1) GEMINI_API_KEY is unset in this sandbox, blocking live gemini-4-hydrogen inference and baseline Label Agreement / Judging Stability runs. (2) Container lacks .git / gh credentials to push ci.yml and updated artifacts to GitHub (poojajangid43670-commits/Parallax-Team).")
    doc.add_bullet("Empirical Studies & Page 22/24/25 Plan", "Crafted 25-sample Golden Dataset & 60/40 split passed. Planned qualitative work -- 5-8 interviews, short survey, 3-5 user usefulness ratings, 5-request chatbot/template comparison, and Page 22 impact measurements -- remains unstarted outside the software build.")
    doc.add_bullet("Planned Round 3 Extensions (Page 27)", "Non-website domain slot packs, optional authenticated DB session history, team collaboration reviews, multilingual requests, and richer multi-document evidence sources.")

    doc.save()
    print(f"Generated PDF: {PDF_PATH} ({PDF_PATH.stat().st_size} bytes)")


if __name__ == "__main__":
    build_pdf()
