"""
Pure-Python zero-dependency A4 PDF 1.4 report generator matching src/utils/pdfReport.ts.
Produces a crisp multi-page engineering lab report with WinAnsi-safe text, KPI cards,
bordered tables, status colors, all 7 academic sections, and consistent Page X of Y footers.
"""

from __future__ import annotations

import math
import re
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .reverse_eng import (
    METROLOGY_DIMS,
    compute_bolt_clamping_and_slip,
    compute_iso_shaft_hub_fit,
    compute_trial_stats,
    evaluate_half_mass_match,
)

# A4 portrait dimensions in mm and points
_MM_TO_PT = 72.0 / 25.4
_PAGE_W_MM = 210.0
_PAGE_H_MM = 297.0
_MARGIN_MM = 12.0
_CONTENT_W_MM = _PAGE_W_MM - _MARGIN_MM * 2.0


def pdf_text(raw: Any) -> str:
    """Convert Unicode math/Greek symbols into clean WinAnsi-safe text for standard PDF fonts."""
    s = str(raw)
    replacements = [
        ("Φ", "ph"),
        ("τ", "tau"),
        ("σ", "sigma"),
        ("θ", "theta"),
        ("ω", "omega"),
        ("η", "eta"),
        ("π", "pi"),
        ("φ", "phi"),
        ("μ", "u"),
        ("µ", "u"),
        ("√", "sqrt"),
        ("⇒", "=>"),
        ("≥", ">="),
        ("≤", "<="),
        ("≈", "~="),
        ("−", "-"),
        ("–", "-"),
        ("—", "-"),
        ("₁", "1"),
        ("₂", "2"),
        ("³", "^3"),
        ("²", "^2"),
        ("⁴", "^4"),
        ("₄", "^4"),
        ("×", "x"),
        ("·", "*"),
        ("Ø", "D"),
        ("°", " deg"),
        ("●", ""),
        ("▲", ""),
        ("✖", ""),
        ("✓", ""),
        ("±", "+/-"),
        ("Δ", "Delta"),
    ]
    for src, dst in replacements:
        s = s.replace(src, dst)
    # Replace remaining non-printable/non-ASCII safely
    out = []
    for ch in s:
        code = ord(ch)
        if 32 <= code <= 126:
            out.append(ch)
        elif ch in ("\n", "\r", "\t"):
            out.append(" ")
        else:
            out.append("?")
    return re.sub(r"\s+", " ", "".join(out)).strip()


def _pdf_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _char_width_pt(font_name: str, font_size_pt: float) -> float:
    # Helvetica averages ~0.52em; Courier is fixed 0.60em
    if font_name.startswith("F3") or font_name.startswith("F4"):
        return font_size_pt * 0.60
    return font_size_pt * 0.51


def _wrap_text(text: str, max_width_mm: float, font_name: str, font_size_pt: float) -> List[str]:
    clean = pdf_text(text)
    if not clean:
        return [""]
    cw_mm = _char_width_pt(font_name, font_size_pt) / _MM_TO_PT
    max_chars = max(6, int(max_width_mm / max(0.2, cw_mm)))
    words = clean.split(" ")
    lines: List[str] = []
    current = ""
    for w in words:
        if len(w) > max_chars:
            if current:
                lines.append(current)
                current = ""
            while len(w) > max_chars:
                lines.append(w[:max_chars])
                w = w[max_chars:]
            current = w
        elif not current:
            current = w
        elif len(current) + 1 + len(w) <= max_chars:
            current = f"{current} {w}"
        else:
            lines.append(current)
            current = w
    if current:
        lines.append(current)
    return lines or [""]


def _rgb(r: int, g: int, b: int) -> Tuple[float, float, float]:
    return (r / 255.0, g / 255.0, b / 255.0)


class _PdfDoc:
    """Minimal multi-page PDF 1.4 writer with standard Helvetica & Courier fonts."""

    # Font keys: F1=Helvetica, F2=Helvetica-Bold, F3=Courier, F4=Courier-Bold
    def __init__(self) -> None:
        self.pages: List[List[str]] = []
        self.cur: List[str] = []
        self.add_page()

    def add_page(self) -> None:
        if self.cur:
            self.pages.append(self.cur)
        self.cur = []

    def _y_pt(self, y_mm: float) -> float:
        return (_PAGE_H_MM - y_mm) * _MM_TO_PT

    def set_fill_rgb(self, r: int, g: int, b: int) -> None:
        rr, gg, bb = _rgb(r, g, b)
        self.cur.append(f"{rr:.3f} {gg:.3f} {bb:.3f} rg")

    def set_stroke_rgb(self, r: int, g: int, b: int) -> None:
        rr, gg, bb = _rgb(r, g, b)
        self.cur.append(f"{rr:.3f} {gg:.3f} {bb:.3f} RG")

    def set_line_width(self, w_mm: float) -> None:
        self.cur.append(f"{w_mm * _MM_TO_PT:.3f} w")

    def line(self, x1_mm: float, y1_mm: float, x2_mm: float, y2_mm: float) -> None:
        self.cur.append(
            f"{x1_mm * _MM_TO_PT:.2f} {self._y_pt(y1_mm):.2f} m "
            f"{x2_mm * _MM_TO_PT:.2f} {self._y_pt(y2_mm):.2f} l S"
        )

    def rect(
        self,
        x_mm: float,
        y_mm: float,
        w_mm: float,
        h_mm: float,
        mode: str = "S",
    ) -> None:
        op = {"S": "S", "F": "f", "FD": "B", "DF": "B"}.get(mode, "S")
        self.cur.append(
            f"{x_mm * _MM_TO_PT:.2f} {self._y_pt(y_mm + h_mm):.2f} "
            f"{w_mm * _MM_TO_PT:.2f} {h_mm * _MM_TO_PT:.2f} re {op}"
        )

    def text(
        self,
        txt: str,
        x_mm: float,
        y_mm: float,
        font: str = "F1",
        size_pt: float = 8.0,
        color: Tuple[int, int, int] = (15, 23, 42),
        align: str = "left",
    ) -> None:
        clean = pdf_text(txt)
        est_w_pt = len(clean) * _char_width_pt(font, size_pt)
        x_pt = x_mm * _MM_TO_PT
        if align == "right":
            x_pt -= est_w_pt
        elif align == "center":
            x_pt -= est_w_pt / 2.0
        y_pt = self._y_pt(y_mm)
        rr, gg, bb = _rgb(*color)
        self.cur.append(
            f"BT {rr:.3f} {gg:.3f} {bb:.3f} rg /{font} {size_pt:.2f} Tf "
            f"1 0 0 1 {x_pt:.2f} {y_pt:.2f} Tm ({_pdf_escape(clean)}) Tj ET"
        )

    def text_on_page(
        self,
        page_idx: int,
        txt: str,
        x_mm: float,
        y_mm: float,
        font: str = "F3",
        size_pt: float = 7.0,
        color: Tuple[int, int, int] = (100, 116, 139),
        align: str = "left",
    ) -> None:
        clean = pdf_text(txt)
        est_w_pt = len(clean) * _char_width_pt(font, size_pt)
        x_pt = x_mm * _MM_TO_PT
        if align == "right":
            x_pt -= est_w_pt
        elif align == "center":
            x_pt -= est_w_pt / 2.0
        y_pt = self._y_pt(y_mm)
        rr, gg, bb = _rgb(*color)
        self.pages[page_idx].append(
            f"BT {rr:.3f} {gg:.3f} {bb:.3f} rg /{font} {size_pt:.2f} Tf "
            f"1 0 0 1 {x_pt:.2f} {y_pt:.2f} Tm ({_pdf_escape(clean)}) Tj ET"
        )

    def finalize_pages(self) -> None:
        if self.cur:
            self.pages.append(self.cur)
            self.cur = []

    def to_bytes(self) -> bytes:
        self.finalize_pages()
        objects: List[bytes] = []

        def add_obj(body: bytes) -> int:
            objects.append(body)
            return len(objects)

        # Reserve placeholders for catalog (1) and pages (2)
        f1 = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
        f2 = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")
        f3 = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>")
        f4 = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>")

        # We'll append page objects after content objects, then pages tree, then catalog
        page_obj_ids: List[int] = []
        pages_tree_placeholder = add_obj(b"")  # will overwrite
        page_w_pt = _PAGE_W_MM * _MM_TO_PT
        page_h_pt = _PAGE_H_MM * _MM_TO_PT

        font_dict = f"<< /F1 {f1} 0 R /F2 {f2} 0 R /F3 {f3} 0 R /F4 {f4} 0 R >>".encode("ascii")

        for cmds in self.pages:
            stream_data = ("\n".join(cmds) + "\n").encode("latin-1", errors="replace")
            content_id = add_obj(
                f"<< /Length {len(stream_data)} >>\nstream\n".encode("ascii")
                + stream_data
                + b"endstream"
            )
            page_id = add_obj(
                f"<< /Type /Page /Parent {pages_tree_placeholder} 0 R "
                f"/MediaBox [0 0 {page_w_pt:.2f} {page_h_pt:.2f}] "
                f"/Resources << /Font {font_dict.decode('ascii')} >> "
                f"/Contents {content_id} 0 R >>".encode("ascii")
            )
            page_obj_ids.append(page_id)

        kids_str = " ".join(f"{pid} 0 R" for pid in page_obj_ids)
        objects[pages_tree_placeholder - 1] = (
            f"<< /Type /Pages /Kids [{kids_str}] /Count {len(page_obj_ids)} >>".encode("ascii")
        )
        catalog_id = add_obj(
            f"<< /Type /Catalog /Pages {pages_tree_placeholder} 0 R >>".encode("ascii")
        )

        # Serialize PDF with exact xref byte offsets
        buf = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets: List[int] = [0]
        for idx, body in enumerate(objects, start=1):
            offsets.append(len(buf))
            buf.extend(f"{idx} 0 obj\n".encode("ascii"))
            buf.extend(body)
            buf.extend(b"\nendobj\n")

        xref_pos = len(buf)
        buf.extend(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
        buf.extend(b"0000000000 65535 f \n")
        for off in offsets[1:]:
            buf.extend(f"{off:010d} 00000 n \n".encode("ascii"))

        buf.extend(
            f"trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\n"
            f"startxref\n{xref_pos}\n%%EOF\n".encode("ascii")
        )
        return bytes(buf)


def _status_color(status: str) -> Tuple[int, int, int]:
    if status in ("SAFE", "OK", "MATCH"):
        return (4, 120, 87)
    if status in ("WARN", "OVERSIZED"):
        return (180, 83, 9)
    return (185, 28, 28)


def _draw_table(
    pdf: _PdfDoc,
    y_mm: float,
    headers: Sequence[str],
    rows: Sequence[Sequence[str]],
    col_fracs: Sequence[float],
    aligns: Optional[Sequence[str]] = None,
    font_size_pt: float = 7.0,
    row_pad_mm: float = 1.4,
    status_col: Optional[int] = None,
    footer: Optional[Sequence[str]] = None,
) -> float:
    col_widths = [f * _CONTENT_W_MM for f in col_fracs]
    align_list = list(aligns) if aligns else ["left"] * len(headers)
    line_h_mm = (font_size_pt * 1.25) / _MM_TO_PT
    bottom_limit = _PAGE_H_MM - 15.0

    def draw_row(cells: Sequence[str], is_header: bool = False, is_footer: bool = False) -> None:
        nonlocal y_mm
        wrapped_cols = [
            _wrap_text(
                cells[i] if i < len(cells) else "",
                max(6.0, col_widths[i] - 2.4),
                "F4" if (is_header or is_footer) else "F3",
                font_size_pt,
            )
            for i in range(len(headers))
        ]
        max_lines = max(len(c) for c in wrapped_cols)
        row_h = max(4.6, max_lines * line_h_mm + row_pad_mm * 2.0)

        if y_mm + row_h > bottom_limit:
            pdf.add_page()
            y_mm = _MARGIN_MM
            if not is_header:
                draw_row(headers, is_header=True)

        x = _MARGIN_MM
        for i in range(len(headers)):
            w = col_widths[i]
            if is_header or is_footer:
                pdf.set_fill_rgb(241, 245, 249)
            else:
                pdf.set_fill_rgb(255, 255, 255)
            pdf.set_stroke_rgb(203, 213, 225)
            pdf.set_line_width(0.18)
            pdf.rect(x, y_mm, w, row_h, "FD")

            col_color = (15, 23, 42)
            font = "F4" if (is_header or is_footer) else "F3"
            if not is_header and not is_footer and status_col is not None and i == status_col:
                col_color = _status_color(str(cells[i]).strip())
                font = "F4"

            al = align_list[i]
            text_x = x + 1.2 if al == "left" else (x + w - 1.2 if al == "right" else x + w / 2.0)
            for li, line_txt in enumerate(wrapped_cols[i]):
                ty = y_mm + row_pad_mm + (li + 0.78) * line_h_mm
                pdf.text(line_txt, text_x, ty, font=font, size_pt=font_size_pt, color=col_color, align=al)
            x += w
        y_mm += row_h

    draw_row(headers, is_header=True)
    for r in rows:
        draw_row(r)
    if footer:
        draw_row(footer, is_footer=True)
    return y_mm


def export_coupling_pdf_bytes(
    state: Dict[str, Any],
    res: Dict[str, Any],
    saved_runs: Optional[List[Dict[str, Any]]] = None,
    metrology: Optional[Dict[str, Any]] = None,
) -> bytes:
    """Generate a complete A4 academic PDF engineering report as bytes."""
    metadata = state["metadata"]
    motor = state["motor"]
    geometry = state["geometry"]
    runs = saved_runs or []

    pdf = _PdfDoc()
    y = _MARGIN_MM

    def ensure_space(needed_mm: float) -> None:
        nonlocal y
        if y + needed_mm > _PAGE_H_MM - 16.0:
            pdf.add_page()
            y = _MARGIN_MM

    def draw_heading(title: str) -> None:
        nonlocal y
        ensure_space(26.0)
        pdf.text(title, _MARGIN_MM, y + 3.2, font="F2", size_pt=10.5, color=(15, 23, 42))
        pdf.set_stroke_rgb(100, 116, 139)
        pdf.set_line_width(0.35)
        pdf.line(_MARGIN_MM, y + 4.8, _MARGIN_MM + _CONTENT_W_MM, y + 4.8)
        y += 7.2

    # --- Title Block ---
    badge_w = 50.0
    title_w = _CONTENT_W_MM - badge_w - 4.0
    pdf.text(str(metadata.get("university", "")).upper(), _MARGIN_MM, y + 3.2, font="F2", size_pt=8.2, color=(71, 85, 105))
    title_lines = _wrap_text(str(metadata.get("assignmentTitle", "")), title_w, "F2", 14.0)
    ty = y + 9.0
    for tl in title_lines:
        pdf.text(tl, _MARGIN_MM, ty, font="F2", size_pt=14.0, color=(15, 23, 42))
        ty += 5.4
    pdf.text(str(metadata.get("course", "")), _MARGIN_MM, ty + 0.5, font="F1", size_pt=8.8, color=(51, 65, 85))

    box_x = _MARGIN_MM + _CONTENT_W_MM - badge_w
    box_h = 19.5
    pdf.set_fill_rgb(248, 250, 252)
    pdf.set_stroke_rgb(100, 116, 139)
    pdf.set_line_width(0.3)
    pdf.rect(box_x, y, badge_w, box_h, "FD")
    pdf.text(f"Group:  {metadata.get('groupNumber', '')}", box_x + 2.4, y + 4.5, font="F3", size_pt=7.2)
    pdf.text(f"Sample: {metadata.get('sampleId', '')}", box_x + 2.4, y + 8.6, font="F3", size_pt=7.2)
    pdf.text(f"Date:   {metadata.get('labDate', '')}", box_x + 2.4, y + 12.7, font="F3", size_pt=7.2)
    pdf.text(
        f"Verdict: {res['overallStatus']} (SF {res['minSF']:.2f})",
        box_x + 2.4,
        y + 16.8,
        font="F4",
        size_pt=7.3,
        color=_status_color(res["overallStatus"]),
    )

    y = max(ty + 3.2, y + box_h + 2.5)
    pdf.set_stroke_rgb(15, 23, 42)
    pdf.set_line_width(0.65)
    pdf.line(_MARGIN_MM, y, _MARGIN_MM + _CONTENT_W_MM, y)
    y += 3.5

    # --- Metadata Strip ---
    notes_lines = _wrap_text(f"Notes: {metadata.get('notes', '')}", _CONTENT_W_MM - 5.0, "F1", 7.8)
    meta_h = 9.0 + len(notes_lines) * 3.4
    pdf.set_fill_rgb(248, 250, 252)
    pdf.set_stroke_rgb(203, 213, 225)
    pdf.set_line_width(0.25)
    pdf.rect(_MARGIN_MM, y, _CONTENT_W_MM, meta_h, "FD")
    pdf.text(f"Students: {metadata.get('students', '')}", _MARGIN_MM + 2.4, y + 4.4, font="F1", size_pt=7.8, color=(30, 41, 59))
    pdf.text(f"Instructor: {metadata.get('instructor', '')}", _MARGIN_MM + _CONTENT_W_MM * 0.65, y + 4.4, font="F1", size_pt=7.8, color=(30, 41, 59))
    ny = y + 8.6
    for nl in notes_lines:
        pdf.text(nl, _MARGIN_MM + 2.4, ny, font="F1", size_pt=7.5, color=(51, 65, 85))
        ny += 3.4
    y += meta_h + 4.0

    # --- 8 Executive KPI Cards ---
    kpis = [
        ("Output Power", f"{res['powerOutKw']:.2f} kW"),
        ("Speed", f"{res['speedRpm']:.0f} rpm"),
        ("Nom / Design Torque", f"{res['torqueNomNm']:.1f} / {res['torqueDesignNm']:.1f} N*m"),
        ("Twist Angle", f"{res['twistDeg']:.3f} deg ({res['twistDegPerM']:.2f}/m)"),
        ("Criterion / Ks", f"{'von Mises' if motor['criterion'] == 'vonMises' else 'Tresca'} | Ks={float(motor['serviceFactor']):.2f}"),
        ("Governing Mode", f"{res['governingCheck']['component']} ({res['governingCheck']['mode']})"),
        ("Total Mass", f"{res['totalMassKg']:.2f} kg (${res['totalCostUsd']:.0f})"),
        ("DIN 6885-1 Key", f"{res['activeKey']['b']:g}x{res['activeKey']['h']:g}x{geometry['Lk']:g} mm"),
    ]
    gap = 2.4
    cw = (_CONTENT_W_MM - gap * 3.0) / 4.0
    ch = 12.2
    for idx, (k, v) in enumerate(kpis):
        col = idx % 4
        row = idx // 4
        kx = _MARGIN_MM + col * (cw + gap)
        ky = y + row * (ch + gap)
        pdf.set_fill_rgb(255, 255, 255)
        pdf.set_stroke_rgb(203, 213, 225)
        pdf.set_line_width(0.22)
        pdf.rect(kx, ky, cw, ch, "FD")
        pdf.text(k, kx + 2.0, ky + 4.0, font="F1", size_pt=6.4, color=(100, 116, 139))
        v_short = _wrap_text(v, cw - 3.6, "F4", 7.1)[0]
        pdf.text(v_short, kx + 2.0, ky + 9.2, font="F4", size_pt=7.1, color=(15, 23, 42))
    y += ch * 2.0 + gap + 5.5

    # --- Compact Geometry Blueprint Summary Bar ---
    pdf.set_fill_rgb(241, 245, 249)
    pdf.set_stroke_rgb(148, 163, 184)
    pdf.set_line_width(0.25)
    pdf.rect(_MARGIN_MM, y, _CONTENT_W_MM, 10.5, "FD")
    geom_line1 = (
        f"GEOMETRY (mm):  d={geometry['d']:g}  |  dh={geometry['dh']:g}  |  lh={geometry['lh']:g}  |  "
        f"Dbc={geometry['Dbc']:g}  |  Do={geometry['Do']:g}  |  tf={geometry['tf']:g}  |  ts={geometry['ts']:g}"
    )
    geom_line2 = (
        f"FASTENERS & KEY:  {geometry['n']}xM{geometry['db']:g} ({res['boltMat']['name']})  |  "
        f"Key {res['activeKey']['b']:g}x{res['activeKey']['h']:g}x{geometry['Lk']:g} mm  |  "
        f"Spigot D{res['spigotDiaMm']:.1f}x{res['spigotDepthMm']:.1f} mm  |  "
        f"Shroud {res['shroudExtMm']:.1f} mm"
    )
    pdf.text(geom_line1, _MARGIN_MM + 2.5, y + 4.1, font="F4", size_pt=6.8, color=(15, 23, 42))
    pdf.text(geom_line2, _MARGIN_MM + 2.5, y + 8.1, font="F3", size_pt=6.6, color=(51, 65, 85))
    y += 15.0

    # --- Section 1: Stress & Safety Factor Analysis ---
    draw_heading("1. Stress & Safety Factor Analysis")
    y = _draw_table(
        pdf,
        y,
        headers=["Component / Mode", "Formula", "Stress (MPa)", "SF Tresca", "SF vM", "Status"],
        rows=[
            [
                f"{s['component']} - {s['mode']}",
                s["formulaLabel"],
                f"{s['stressMpa']:.2f}",
                f"{s['sfTresca']:.2f}",
                f"{s['sfVonMises']:.2f}",
                s["status"],
            ]
            for s in res["stresses"]
        ],
        col_fracs=[0.30, 0.25, 0.13, 0.11, 0.10, 0.11],
        aligns=["left", "left", "right", "right", "right", "center"],
        font_size_pt=6.9,
        status_col=5,
    )
    y += 6.0

    # --- Section 2: Reverse-Sizing Comparison ---
    pdf.add_page()
    y = _MARGIN_MM
    draw_heading("2. Reverse-Sizing Comparison (Measured vs. Recommended)")
    y = _draw_table(
        pdf,
        y,
        headers=["Parameter", "Measured", "Recommended", "Delta %", "Verdict"],
        rows=[
            [
                f"{r['param']} ({r['symbol']})",
                f"{r['measured']} {r['unit']}",
                f"{r['recommended']} {r['unit']}",
                f"{'+' if r['deltaPct'] >= 0 else ''}{r['deltaPct']:.1f}%",
                r["verdict"],
            ]
            for r in res["reverseRows"]
        ],
        col_fracs=[0.34, 0.18, 0.18, 0.14, 0.16],
        aligns=["left", "right", "right", "right", "center"],
        font_size_pt=7.0,
        status_col=4,
    )
    y += 6.0

    # --- Section 3: Geometry & Clearance Validation Checks ---
    draw_heading("3. Geometry & Clearance Validation Checks")
    y = _draw_table(
        pdf,
        y,
        headers=["Check", "Measured", "Requirement", "Status"],
        rows=[
            [g["name"], g["measuredLabel"], g["requirementLabel"], g["status"]]
            for g in res["geometryChecks"]
        ],
        col_fracs=[0.37, 0.17, 0.34, 0.12],
        aligns=["left", "right", "left", "center"],
        font_size_pt=6.9,
        status_col=3,
    )
    y += 6.0

    # --- Section 4: Worked Equations ---
    draw_heading("4. Worked Equations (Substituted Values)")
    for eq in res["equations"]:
        sym_lines = _wrap_text(eq["symbolic"], _CONTENT_W_MM - 5.0, "F3", 6.8)
        sub_lines = _wrap_text(eq["substituted"], _CONTENT_W_MM - 5.0, "F3", 6.8)
        box_h = 9.2 + (len(sym_lines) + len(sub_lines)) * 3.15
        ensure_space(box_h + 2.0)
        pdf.set_fill_rgb(252, 252, 253)
        pdf.set_stroke_rgb(203, 213, 225)
        pdf.set_line_width(0.2)
        pdf.rect(_MARGIN_MM, y, _CONTENT_W_MM, box_h, "FD")
        pdf.text(f"{eq['section']} - {eq['title']}", _MARGIN_MM + 2.4, y + 3.6, font="F4", size_pt=7.2, color=(15, 23, 42))
        ey = y + 6.9
        for sl in sym_lines:
            pdf.text(sl, _MARGIN_MM + 2.4, ey, font="F3", size_pt=6.7, color=(71, 85, 105))
            ey += 3.15
        for sl in sub_lines:
            pdf.text(sl, _MARGIN_MM + 2.4, ey, font="F3", size_pt=6.7, color=(30, 41, 59))
            ey += 3.15
        pdf.text(f"=> {eq['result']}", _MARGIN_MM + 2.4, ey + 0.5, font="F4", size_pt=6.9, color=(4, 120, 87))
        y += box_h + 2.0
    y += 4.0

    # --- Section 5: Bill of Materials & Mass Estimate ---
    draw_heading("5. Bill of Materials & Mass Estimate")
    y = _draw_table(
        pdf,
        y,
        headers=["Item", "Specification", "Qty", "Total Mass", "Est. Cost"],
        rows=[
            [
                b["item"],
                b["spec"],
                str(b["qty"]),
                f"{b['totalMassKg']:.3f} kg",
                f"${b['estCostUsd']:.2f}",
            ]
            for b in res["bom"]
        ],
        col_fracs=[0.28, 0.36, 0.08, 0.14, 0.14],
        aligns=["left", "left", "right", "right", "right"],
        font_size_pt=6.9,
        footer=["Total Assembly Estimate", "", "", f"{res['totalMassKg']:.3f} kg", f"${res['totalCostUsd']:.2f}"],
    )
    y += 6.0

    # --- Section 6: Saved Lab Run Comparison ---
    if runs:
        draw_heading("6. Saved Lab Run Comparison")
        y = _draw_table(
            pdf,
            y,
            headers=["Run Label", "Td (N*m)", "Geometry", "Min SF", "Mass (kg)", "Verdict"],
            rows=[
                [
                    r["label"],
                    f"{r['summary']['torqueDesignNm']:.1f}",
                    f"d={r['geometry']['d']}, dh={r['geometry']['dh']}, {r['geometry']['n']}xM{r['geometry']['db']}",
                    f"{r['summary']['minSF']:.2f}",
                    f"{r['summary']['totalMassKg']:.2f}",
                    r["summary"]["status"],
                ]
                for r in runs
            ],
            col_fracs=[0.23, 0.12, 0.31, 0.10, 0.12, 0.12],
            aligns=["left", "right", "left", "right", "right", "center"],
            font_size_pt=6.8,
            status_col=5,
        )
        y += 6.0

    # --- Section 7: Metrology Log, ISO 286-1 Fits & Physical Verification ---
    if metrology:
        draw_heading("7. Metrology Log, ISO 286-1 Fits & Physical Verification")
        trial_rows: List[List[str]] = []
        trials_dict = metrology.get("trials", {})
        for meta in METROLOGY_DIMS:
            entry = trials_dict.get(meta["key"], {"t1": "", "t2": "", "t3": "", "instrument": meta["defaultInstrument"]})
            st = compute_trial_stats(entry)
            is_iso_int = bool(meta.get("isIntegerIso"))
            trial_rows.append([
                f"{meta['symbol']} ({meta['label']})",
                str(entry.get("instrument", "")),
                str(entry.get("t1", "") or "-"),
                str(entry.get("t2", "") or "-"),
                str(entry.get("t3", "") or "-"),
                f"{st['mean']:.{1 if is_iso_int else 2}f}" if st["mean"] is not None else "-",
                f"+/-{st['uncertainty']:.3f}" if st["uncertainty"] is not None else "-",
                "-" if st["status"] == "EMPTY" else st["status"],
            ])
        y = _draw_table(
            pdf,
            y,
            headers=["Dimension", "Instr.", "0 deg", "120 deg", "240 deg", "Mean (mm)", "Uncert.", "Check"],
            rows=trial_rows,
            col_fracs=[0.24, 0.12, 0.09, 0.09, 0.09, 0.13, 0.13, 0.11],
            aligns=["left", "left", "right", "right", "right", "right", "right", "center"],
            font_size_pt=6.4,
            row_pad_mm=1.1,
            status_col=7,
        )
        y += 4.0

        fit = compute_iso_shaft_hub_fit(float(geometry["d"]), str(metrology.get("shaftHubFitId", "H7/k6")))
        slip = compute_bolt_clamping_and_slip(
            geometry,
            state["materials"],
            res["torqueDesignNm"],
            0.2,
            float(metrology.get("frictionMu", 0.15)),
        )
        half_cad_kg = float(res["bom"][0]["unitMassKg"]) if res["bom"] else 0.0
        raw_mass = str(metrology.get("measuredHalfMassKg", "")).strip()
        measured_kg: Optional[float] = None
        if raw_mass:
            try:
                val = float(raw_mass)
                if math.isfinite(val):
                    measured_kg = val
            except ValueError:
                measured_kg = None
        mass_check = evaluate_half_mass_match(
            measured_kg,
            half_cad_kg,
            state["materials"]["hubId"],
            str(metrology.get("magnetResponse", "unknown")),
        )

        verif_rows = [
            [
                "ISO 286-1 Shaft-Hub Fit",
                f"{fit['fitId']} ({fit['bandLabel']}) | Key {metrology.get('keyFitId', 'JS9/h9')} | Ra {metrology.get('surfaceRaUm', 1.6)} um",
                f"{fit['classification']} Fit ({'+' if fit['minClearanceUm'] >= 0 else ''}{fit['minClearanceUm']} to {'+' if fit['maxClearanceUm'] >= 0 else ''}{fit['maxClearanceUm']} um)",
            ],
            [
                "Coupling Half Mass Check",
                f"Weighed: {f'{measured_kg:.3f} kg' if measured_kg is not None else 'N/A'} | CAD: {half_cad_kg:.3f} kg | Magnet: {metrology.get('magnetResponse', 'unknown')}",
                "Not recorded"
                if mass_check["status"] == "EMPTY"
                else f"{mass_check['status']} (delta {'+' if mass_check['deltaPct'] >= 0 else ''}{mass_check['deltaPct']:.1f}%)",
            ],
            [
                "Bolt Preload & Friction Slip",
                f"{slip['nBolts']}xM{slip['boltDiaMm']:g} Cl {slip['boltClassId']} | K=0.20, mu={float(metrology.get('frictionMu', 0.15)):.2f} | Tf={slip['targetTorqueNm']:.1f} N*m",
                f"T_fric={slip['frictionTorqueNm']:.0f} N*m vs Td={res['torqueDesignNm']:.0f} N*m | SF={slip['slipSF']:.2f}x ({slip['status']})",
            ],
        ]
        vis_notes = str(metrology.get("visualNotes", "")).strip()
        if vis_notes:
            verif_rows.append(["Inspection / Spark Notes", vis_notes, "Recorded"])

        y = _draw_table(
            pdf,
            y,
            headers=["Verification Item", "Specification / Measured", "Computed Result / Verdict"],
            rows=verif_rows,
            col_fracs=[0.24, 0.39, 0.37],
            aligns=["left", "left", "left"],
            font_size_pt=6.7,
        )

    # --- Consistent Page X of Y Footers ---
    pdf.finalize_pages()
    total_pages = len(pdf.pages)
    for i in range(total_pages):
        pdf.text_on_page(
            i,
            f"Rigid Flanged Coupling Analyzer | Sample {metadata.get('sampleId', '')} | {metadata.get('groupNumber', '')}",
            _MARGIN_MM,
            _PAGE_H_MM - 6.0,
            font="F3",
            size_pt=6.8,
            color=(100, 116, 139),
            align="left",
        )
        pdf.text_on_page(
            i,
            f"Page {i + 1} of {total_pages}",
            _MARGIN_MM + _CONTENT_W_MM,
            _PAGE_H_MM - 6.0,
            font="F3",
            size_pt=6.8,
            color=(100, 116, 139),
            align="right",
        )

    return pdf.to_bytes()
