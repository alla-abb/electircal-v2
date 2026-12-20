"""
Pure-Python SVG schematic generators matching src/components/CouplingSchematics.tsx
and ISO 286-1 tolerance band diagram from src/components/MetrologyFitsPanel.tsx.
"""

from __future__ import annotations

import html
import math
from typing import Any, Dict


def _esc(val: Any) -> str:
    return html.escape(str(val), quote=True)


def _zone_fill(status: str, powered: bool, normal_color: str) -> str:
    if not powered:
        return "#262b2e"
    if status == "FAULT":
        return "#7f1d1d"
    if status == "WARN":
        return "#78350f"
    return normal_color


def _zone_stroke(status: str, powered: bool, normal_stroke: str) -> str:
    if not powered:
        return "#565f64"
    if status == "FAULT":
        return "#f87171"
    if status == "WARN":
        return "#fbbf24"
    return normal_stroke


def _fmt_num(val: float) -> str:
    return f"{int(val)}" if float(val).is_integer() else f"{val:g}"


def render_cross_section_svg(
    geometry: Dict[str, Any],
    res: Dict[str, Any],
    powered: bool = True,
    print_mode: bool = False,
) -> str:
    """Longitudinal Cross-Section (Section A-A) SVG (480x272)."""
    d = float(geometry["d"])
    dh = float(geometry["dh"])
    lh = float(geometry["lh"])
    dbc = float(geometry["Dbc"])
    do = float(geometry["Do"])
    tf = float(geometry["tf"])
    ts = float(geometry["ts"])
    db = float(geometry["db"])
    lk = float(geometry["Lk"])

    active_key = res["activeKey"]
    shroud_ext_mm = float(res["shroudExtMm"])
    spigot_dia_mm = float(res["spigotDiaMm"])
    spigot_depth_mm = float(res["spigotDepthMm"])
    bolt_spec = res["boltSpec"]

    max_half_axial = max(lh + 22.0, tf + shroud_ext_mm + 22.0)
    total_axial = max_half_axial * 2.0 + 8.0
    max_dia = max(do, dh + 16.0, dbc + 2.0 * db + 10.0)

    scale_x = 360.0 / total_axial
    scale_y = 172.0 / max_dia
    s = min(scale_x, scale_y)

    cx = 240.0
    cy = 136.0

    r_shaft = (d / 2.0) * s
    r_hub = (dh / 2.0) * s
    r_bolt = (dbc / 2.0) * s
    r_out = (do / 2.0) * s
    r_inner_shroud = max(r_bolt + (db / 2.0) * s + 1.5, ((do - 2.0 * ts) / 2.0) * s)
    r_spigot = max(r_shaft + 1.0, min(max(r_shaft + 3.0, (spigot_dia_mm / 2.0) * s), r_hub - 2.0))

    w_tf = max(6.0, tf * s)
    w_lh = max(w_tf + 10.0, lh * s)
    w_shaft_ext = max(22.0, 26.0 * s)
    w_shroud = max(8.0, shroud_ext_mm * s)
    w_spigot = max(3.0, min(w_tf * 0.45, spigot_depth_mm * s))
    h_bolt = max(4.0, db * s)
    h_key = max(3.0, float(active_key["h"]) * s)
    t1_px = min(h_key * 0.72, max(1.5, float(active_key["t1"]) * s))
    w_lk = min(w_lh - 4.0, max(8.0, lk * s))
    head_px = max(4.0, float(bolt_spec["headH"]) * s)
    nut_px = max(5.0, float(bolt_spec["nutH"]) * s)
    washer_px = max(1.8, min(3.2, db * 0.16 * s))

    bg = "#ffffff" if print_mode else "#081410"
    grid_color = "#e2e8f0" if print_mode else "#102920"
    dim_color = "#334155" if print_mode else "#6ee7b7"
    txt_color = "#0f172a" if print_mode else "#d9d4c2"
    center_line_color = "#64748b" if print_mode else "#586962"
    border_style = "1px solid #94a3b8" if print_mode else "2px solid #2b3833"
    mono = "Consolas, 'Courier New', monospace" if print_mode else "var(--font-mono)"

    shaft_col = "#cbd5e1" if print_mode else _zone_fill(res["shaftStress"]["status"], powered, "#293b35")
    shaft_str = "#1e293b" if print_mode else _zone_stroke(res["shaftStress"]["status"], powered, "#6ee7b7")

    hub_statuses = (
        res["hubStress"]["status"],
        res["flangeStress"]["status"],
        res["boltCrushStress"]["status"],
    )
    hub_status = "FAULT" if "FAULT" in hub_statuses else ("WARN" if "WARN" in hub_statuses else "SAFE")
    hub_col_l = "#e2e8f0" if print_mode else _zone_fill(hub_status, powered, "#222d29")
    hub_col_r = "#dde5ee" if print_mode else _zone_fill(hub_status, powered, "#1c2623")
    hub_str = "#0f172a" if print_mode else _zone_stroke(hub_status, powered, "#a8b5af")

    key_statuses = (res["keyShearStress"]["status"], res["keyCrushStress"]["status"])
    key_status = "FAULT" if "FAULT" in key_statuses else ("WARN" if "WARN" in key_statuses else "SAFE")
    key_col = "#fef3c7" if print_mode else _zone_fill(key_status, powered, "#5c4616")
    key_str = "#92400e" if print_mode else _zone_stroke(key_status, powered, "#f3dc97")

    bolt_col = "#94a3b8" if print_mode else _zone_fill(res["boltShearStress"]["status"], powered, "#485450")
    bolt_str = "#0f172a" if print_mode else _zone_stroke(res["boltShearStress"]["status"], powered, "#e5e7eb")

    hatch_l = "hatch-print-l" if print_mode else "hatch-scada-l"
    hatch_r = "hatch-print-r" if print_mode else "hatch-scada-r"
    marker_id = "dim-arr-cs-p" if print_mode else "dim-arr-cs"

    left_upper = " ".join([
        f"M {cx - w_lh:.2f} {cy - r_shaft:.2f}",
        f"L {cx - w_lh:.2f} {cy - r_hub:.2f}",
        f"L {cx - w_tf:.2f} {cy - r_hub:.2f}",
        f"L {cx - w_tf:.2f} {cy - r_inner_shroud:.2f}",
        f"L {cx - w_tf - w_shroud:.2f} {cy - r_inner_shroud:.2f}",
        f"L {cx - w_tf - w_shroud:.2f} {cy - r_out:.2f}",
        f"L {cx:.2f} {cy - r_out:.2f}",
        f"L {cx:.2f} {cy - r_spigot:.2f}",
        f"L {cx - w_spigot:.2f} {cy - r_spigot:.2f}",
        f"L {cx - w_spigot:.2f} {cy - r_shaft:.2f}",
        "Z",
    ])
    left_lower = " ".join([
        f"M {cx - w_lh:.2f} {cy + r_shaft:.2f}",
        f"L {cx - w_lh:.2f} {cy + r_hub:.2f}",
        f"L {cx - w_tf:.2f} {cy + r_hub:.2f}",
        f"L {cx - w_tf:.2f} {cy + r_inner_shroud:.2f}",
        f"L {cx - w_tf - w_shroud:.2f} {cy + r_inner_shroud:.2f}",
        f"L {cx - w_tf - w_shroud:.2f} {cy + r_out:.2f}",
        f"L {cx:.2f} {cy + r_out:.2f}",
        f"L {cx:.2f} {cy + r_spigot:.2f}",
        f"L {cx - w_spigot:.2f} {cy + r_spigot:.2f}",
        f"L {cx - w_spigot:.2f} {cy + r_shaft:.2f}",
        "Z",
    ])
    right_upper = " ".join([
        f"M {cx + w_lh:.2f} {cy - r_shaft:.2f}",
        f"L {cx + w_lh:.2f} {cy - r_hub:.2f}",
        f"L {cx + w_tf:.2f} {cy - r_hub:.2f}",
        f"L {cx + w_tf:.2f} {cy - r_inner_shroud:.2f}",
        f"L {cx + w_tf + w_shroud:.2f} {cy - r_inner_shroud:.2f}",
        f"L {cx + w_tf + w_shroud:.2f} {cy - r_out:.2f}",
        f"L {cx:.2f} {cy - r_out:.2f}",
        f"L {cx:.2f} {cy - r_spigot:.2f}",
        f"L {cx - w_spigot + 0.8:.2f} {cy - r_spigot:.2f}",
        f"L {cx - w_spigot + 0.8:.2f} {cy - r_shaft:.2f}",
        "Z",
    ])
    right_lower = " ".join([
        f"M {cx + w_lh:.2f} {cy + r_shaft:.2f}",
        f"L {cx + w_lh:.2f} {cy + r_hub:.2f}",
        f"L {cx + w_tf:.2f} {cy + r_hub:.2f}",
        f"L {cx + w_tf:.2f} {cy + r_inner_shroud:.2f}",
        f"L {cx + w_tf + w_shroud:.2f} {cy + r_inner_shroud:.2f}",
        f"L {cx + w_tf + w_shroud:.2f} {cy + r_out:.2f}",
        f"L {cx:.2f} {cy + r_out:.2f}",
        f"L {cx:.2f} {cy + r_spigot:.2f}",
        f"L {cx - w_spigot + 0.8:.2f} {cy + r_spigot:.2f}",
        f"L {cx - w_spigot + 0.8:.2f} {cy + r_shaft:.2f}",
        "Z",
    ])

    shaft_gap_half = 1.6
    shaft_left_end = cx - w_spigot - shaft_gap_half
    shaft_right_start = cx - w_spigot + 2.2

    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 272" class="schematic-svg" '
        f'style="background-color:{bg};border:{border_style};width:100%;height:auto;display:block;border-radius:2px" '
        f'aria-label="Longitudinal cross-section schematic of protected rigid flanged shaft coupling">',
        "<defs>",
        f'<pattern id="{hatch_l}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
        f'<line x1="0" y1="0" x2="0" y2="7" stroke="{"#475569" if print_mode else "#64748b"}" '
        f'stroke-width="0.9" stroke-opacity="{0.38 if print_mode else 0.48}"/></pattern>',
        f'<pattern id="{hatch_r}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">'
        f'<line x1="0" y1="0" x2="0" y2="7" stroke="{"#334155" if print_mode else "#94a3b8"}" '
        f'stroke-width="0.9" stroke-opacity="{0.35 if print_mode else 0.42}"/></pattern>',
        f'<marker id="{marker_id}" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse">'
        f'<path d="M 1 2 L 6 4 L 1 6 z" fill="{dim_color}"/></marker>',
        "</defs>",
    ]

    for i in range(16):
        parts.append(f'<line x1="{i * 32}" y1="0" x2="{i * 32}" y2="272" stroke="{grid_color}" stroke-width="0.6"/>')
    for i in range(9):
        parts.append(f'<line x1="0" y1="{i * 32}" x2="480" y2="{i * 32}" stroke="{grid_color}" stroke-width="0.6"/>')

    parts.append(
        f'<text x="12" y="18" fill="{txt_color}" font-size="10" font-family="{mono}" font-weight="700">'
        f'SECTION A-A · PROTECTED RIGID FLANGE</text>'
    )
    parts.append(
        f'<text x="468" y="18" text-anchor="end" fill="{dim_color}" font-size="9" font-family="{mono}">'
        f'Scale 1:{1.0 / max(0.2, s):.1f} · ISO Spigot</text>'
    )
    parts.append(
        f'<line x1="14" y1="{cy}" x2="466" y2="{cy}" stroke="{center_line_color}" '
        f'stroke-width="1" stroke-dasharray="10,4,2,4"/>'
    )

    # Flanges
    for path_d, fill in (
        (left_upper, hub_col_l), (left_lower, hub_col_l),
        (right_upper, hub_col_r), (right_lower, hub_col_r),
    ):
        hatch = hatch_l if fill == hub_col_l else hatch_r
        parts.append(f'<path d="{path_d}" fill="{fill}" stroke="{hub_str}" stroke-width="1.4"/>')
        parts.append(f'<path d="{path_d}" fill="url(#{hatch})"/>')

    parts.append(
        f'<line x1="{cx}" y1="{cy - r_out:.2f}" x2="{cx}" y2="{cy + r_out:.2f}" '
        f'stroke="{"#0f172a" if print_mode else "#e2e8f0"}" stroke-width="0.8" opacity="0.55"/>'
    )

    # Shafts
    lx = cx - w_lh - w_shaft_ext
    lw = max(12.0, shaft_left_end - lx)
    rw = max(12.0, cx + w_lh + w_shaft_ext - shaft_right_start)
    parts.append(
        f'<rect x="{lx:.2f}" y="{cy - r_shaft:.2f}" width="{lw:.2f}" height="{r_shaft * 2:.2f}" '
        f'fill="{shaft_col}" stroke="{shaft_str}" stroke-width="1.4"/>'
    )
    parts.append(
        f'<rect x="{shaft_right_start:.2f}" y="{cy - r_shaft:.2f}" width="{rw:.2f}" height="{r_shaft * 2:.2f}" '
        f'fill="{shaft_col}" stroke="{shaft_str}" stroke-width="1.4"/>'
    )

    if powered:
        dur = max(0.32, min(1.4, 900.0 / max(150.0, float(res["speedRpm"]))))
        cls_attr = ' class="shaft-spin-arrow"' if not print_mode else ""
        sty_attr = f' style="animation-duration:{dur:.2f}s"' if not print_mode else ""
        parts.append(f'<g opacity="0.88" stroke="{dim_color}" stroke-width="1.25" fill="none">')
        parts.append(
            f'<path{cls_attr}{sty_attr} d="M {lx + 8:.2f} {cy - r_shaft - 9:.2f} '
            f'Q {lx + 14:.2f} {cy - r_shaft - 16:.2f} {lx + 20:.2f} {cy - r_shaft - 9:.2f}"/>'
        )
        rx_end = cx + w_lh + w_shaft_ext
        parts.append(
            f'<path{cls_attr}{sty_attr} d="M {rx_end - 20:.2f} {cy - r_shaft - 9:.2f} '
            f'Q {rx_end - 14:.2f} {cy - r_shaft - 16:.2f} {rx_end - 8:.2f} {cy - r_shaft - 9:.2f}"/>'
        )
        parts.append("</g>")

    parts.append(
        f'<text x="{lx + 5:.2f}" y="{cy + 3.5:.2f}" fill="{txt_color}" font-size="8" font-family="{mono}">MOTOR</text>'
    )
    parts.append(
        f'<text x="{cx + w_lh + w_shaft_ext - 4:.2f}" y="{cy + 3.5:.2f}" text-anchor="end" '
        f'fill="{txt_color}" font-size="8" font-family="{mono}">LOAD</text>'
    )

    # Keys
    ky = cy - r_shaft - (h_key - t1_px)
    parts.append(
        f'<rect x="{max(cx - w_lh + 2, shaft_left_end - 2 - w_lk):.2f}" y="{ky:.2f}" '
        f'width="{min(w_lk, max(6, shaft_left_end - (cx - w_lh) - 2)):.2f}" height="{h_key:.2f}" '
        f'fill="{key_col}" stroke="{key_str}" stroke-width="1.2"/>'
    )
    parts.append(
        f'<rect x="{shaft_right_start + 2:.2f}" y="{ky:.2f}" '
        f'width="{min(w_lk, max(6, cx + w_lh - shaft_right_start - 4)):.2f}" height="{h_key:.2f}" '
        f'fill="{key_col}" stroke="{key_str}" stroke-width="1.2"/>'
    )

    # Top & Bottom bolts
    for side in (-1, 1):
        by = cy + side * r_bolt
        parts.append(
            f'<g>'
            f'<line x1="{cx - w_tf - head_px - washer_px - 6:.2f}" y1="{by:.2f}" '
            f'x2="{cx + w_tf + nut_px + washer_px + 6:.2f}" y2="{by:.2f}" '
            f'stroke="{dim_color}" stroke-width="0.6" stroke-dasharray="4,2" opacity="0.7"/>'
            f'<rect x="{cx - w_tf:.2f}" y="{by - h_bolt / 2:.2f}" width="{w_tf * 2:.2f}" height="{h_bolt:.2f}" '
            f'fill="{bolt_col}" stroke="{bolt_str}" stroke-width="1.1"/>'
            f'<rect x="{cx - w_tf - washer_px:.2f}" y="{by - h_bolt * 1.05:.2f}" width="{washer_px:.2f}" '
            f'height="{h_bolt * 2.1:.2f}" fill="#cbd5e1" stroke="#0f172a" stroke-width="0.5"/>'
            f'<rect x="{cx + w_tf:.2f}" y="{by - h_bolt * 1.05:.2f}" width="{washer_px:.2f}" '
            f'height="{h_bolt * 2.1:.2f}" fill="#cbd5e1" stroke="#0f172a" stroke-width="0.5"/>'
            f'<rect x="{cx - w_tf - washer_px - head_px:.2f}" y="{by - h_bolt * 0.85:.2f}" width="{head_px:.2f}" '
            f'height="{h_bolt * 1.7:.2f}" rx="1" fill="{bolt_col}" stroke="{bolt_str}" stroke-width="1.1"/>'
            f'<rect x="{cx + w_tf + washer_px:.2f}" y="{by - h_bolt * 0.85:.2f}" width="{nut_px:.2f}" '
            f'height="{h_bolt * 1.7:.2f}" rx="1" fill="{bolt_col}" stroke="{bolt_str}" stroke-width="1.1"/>'
            f'</g>'
        )

    # Dimensions
    dim_rx = cx + w_lh + w_shaft_ext + 16
    parts.append(
        f'<line x1="{dim_rx:.2f}" y1="{cy - r_out:.2f}" x2="{dim_rx:.2f}" y2="{cy + r_out:.2f}" '
        f'stroke="{dim_color}" stroke-width="0.9" marker-start="url(#{marker_id})" marker-end="url(#{marker_id})"/>'
    )
    parts.append(
        f'<line x1="{cx + w_tf + w_shroud:.2f}" y1="{cy - r_out:.2f}" x2="{dim_rx + 4:.2f}" y2="{cy - r_out:.2f}" '
        f'stroke="{dim_color}" stroke-width="0.5" stroke-dasharray="2,2"/>'
    )
    parts.append(
        f'<line x1="{cx + w_tf + w_shroud:.2f}" y1="{cy + r_out:.2f}" x2="{dim_rx + 4:.2f}" y2="{cy + r_out:.2f}" '
        f'stroke="{dim_color}" stroke-width="0.5" stroke-dasharray="2,2"/>'
    )
    parts.append(
        f'<text x="{dim_rx + 6:.2f}" y="{cy + 3:.2f}" fill="{dim_color}" font-size="8.5" '
        f'font-family="{mono}" font-weight="600">Ø{_fmt_num(do)}</text>'
    )

    dim_lx = cx - w_lh - w_shaft_ext - 14
    parts.append(
        f'<line x1="{dim_lx:.2f}" y1="{cy - r_shaft:.2f}" x2="{dim_lx:.2f}" y2="{cy + r_shaft:.2f}" '
        f'stroke="{dim_color}" stroke-width="0.9" marker-start="url(#{marker_id})" marker-end="url(#{marker_id})"/>'
    )
    parts.append(
        f'<text x="{dim_lx - 4:.2f}" y="{cy + 3:.2f}" text-anchor="end" fill="{dim_color}" font-size="8.5" '
        f'font-family="{mono}" font-weight="600">Ø{_fmt_num(d)}</text>'
    )

    parts.append(
        f'<line x1="{cx - w_lh:.2f}" y1="240" x2="{cx:.2f}" y2="240" stroke="{dim_color}" stroke-width="0.9" '
        f'marker-start="url(#{marker_id})" marker-end="url(#{marker_id})"/>'
    )
    parts.append(
        f'<line x1="{cx - w_lh:.2f}" y1="{cy + r_hub:.2f}" x2="{cx - w_lh:.2f}" y2="244" '
        f'stroke="{dim_color}" stroke-width="0.4" stroke-dasharray="2,2"/>'
    )
    parts.append(
        f'<text x="{cx - w_lh / 2:.2f}" y="251" text-anchor="middle" fill="{dim_color}" '
        f'font-size="8.5" font-family="{mono}">lh={_fmt_num(lh)}</text>'
    )
    parts.append(
        f'<line x1="{cx:.2f}" y1="240" x2="{cx + w_tf:.2f}" y2="240" stroke="{dim_color}" stroke-width="0.9"/>'
    )
    parts.append(
        f'<text x="{cx + w_tf + 18:.2f}" y="251" text-anchor="middle" fill="{dim_color}" '
        f'font-size="8.5" font-family="{mono}">tf={_fmt_num(tf)}</text>'
    )

    parts.append(
        f'<text x="12" y="264" fill="{txt_color}" font-size="8" font-family="{mono}">'
        f'dh={_fmt_num(dh)} · Dbc={_fmt_num(dbc)} · ts={_fmt_num(ts)} · '
        f'd−t₁={d - float(active_key["t1"]):.1f} · d+t₂={d + float(active_key["t2"]):.1f} mm</text>'
    )
    if res["overallStatus"] == "FAULT" and powered:
        parts.append(
            f'<text x="468" y="264" text-anchor="end" fill="#f87171" font-size="8.5" '
            f'font-family="{mono}" font-weight="700">! OVERLOAD / CHECK RED ZONES</text>'
        )
    parts.append("</svg>")
    return "".join(parts)


def render_end_view_svg(
    geometry: Dict[str, Any],
    res: Dict[str, Any],
    powered: bool = True,
    print_mode: bool = False,
) -> str:
    """End View SVG (296x272) showing bolt circle, shroud rim, keyway & wrench clearance rings."""
    d = float(geometry["d"])
    dh = float(geometry["dh"])
    dbc = float(geometry["Dbc"])
    do = float(geometry["Do"])
    ts = float(geometry["ts"])
    n = max(2, int(round(float(geometry["n"]))))
    db = float(geometry["db"])
    active_key = res["activeKey"]
    bolt_spec = res["boltSpec"]

    s = 176.0 / max(do, dbc + 2.6 * db, dh + 16.0)
    cx = 148.0
    cy = 138.0

    r_out = (do / 2.0) * s
    r_shroud_in = max((dh / 2.0) * s + 6.0, ((do - 2.0 * ts) / 2.0) * s)
    r_bolt = (dbc / 2.0) * s
    r_hub = (dh / 2.0) * s
    r_shaft = (d / 2.0) * s
    r_bolt_hole = max(3.5, (db / 2.0) * s)
    r_wrench = max(6.0, float(bolt_spec["acrossFlats"]) * 0.72 * s)

    bg = "#ffffff" if print_mode else "#081410"
    grid_color = "#e2e8f0" if print_mode else "#102920"
    txt_color = "#0f172a" if print_mode else "#d9d4c2"
    dim_color = "#334155" if print_mode else "#6ee7b7"
    border_style = "1px solid #94a3b8" if print_mode else "2px solid #2b3833"
    mono = "Consolas, 'Courier New', monospace" if print_mode else "var(--font-mono)"

    geo_map = {g["id"]: g["status"] for g in res["geometryChecks"]}
    has_hub_col = geo_map.get("bolt-hub") == "FAULT"
    has_pitch_col = geo_map.get("bolt-pitch") == "FAULT"
    has_shroud_col = geo_map.get("bolt-shroud") == "FAULT"
    has_any_col = has_hub_col or has_pitch_col or has_shroud_col

    hub_statuses = (res["hubStress"]["status"], res["flangeStress"]["status"])
    hub_status = "FAULT" if "FAULT" in hub_statuses else ("WARN" if "WARN" in hub_statuses else "SAFE")

    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 296 272" class="schematic-svg" '
        f'style="background-color:{bg};border:{border_style};width:100%;height:auto;display:block;border-radius:2px" '
        f'aria-label="Bolt-circle end view schematic with clearance circles and keyway">',
    ]
    for i in range(10):
        parts.append(f'<line x1="{i * 32}" y1="0" x2="{i * 32}" y2="272" stroke="{grid_color}" stroke-width="0.6"/>')
    for i in range(9):
        parts.append(f'<line x1="0" y1="{i * 32}" x2="296" y2="{i * 32}" stroke="{grid_color}" stroke-width="0.6"/>')

    parts.append(
        f'<text x="10" y="18" fill="{txt_color}" font-size="10" font-family="{mono}" font-weight="700">'
        f'END VIEW · BOLT CIRCLE</text>'
    )
    parts.append(
        f'<text x="286" y="18" text-anchor="end" fill="{dim_color}" font-size="9" font-family="{mono}">'
        f'{n}×M{_fmt_num(db)}</text>'
    )

    cl_stroke = "#94a3b8" if print_mode else "#4a5a54"
    parts.append(
        f'<line x1="{cx - r_out - 14:.2f}" y1="{cy:.2f}" x2="{cx + r_out + 14:.2f}" y2="{cy:.2f}" '
        f'stroke="{cl_stroke}" stroke-width="0.8" stroke-dasharray="8,3,2,3"/>'
    )
    parts.append(
        f'<line x1="{cx:.2f}" y1="{cy - r_out - 14:.2f}" x2="{cx:.2f}" y2="{cy + r_out + 14:.2f}" '
        f'stroke="{cl_stroke}" stroke-width="0.8" stroke-dasharray="8,3,2,3"/>'
    )

    # Outer flange & shroud
    parts.append(
        f'<circle cx="{cx}" cy="{cy}" r="{r_out:.2f}" '
        f'fill="{"#e2e8f0" if print_mode else _zone_fill(hub_status, powered, "#1f2a26")}" '
        f'stroke="{"#0f172a" if print_mode else ("#f87171" if has_shroud_col else _zone_stroke(hub_status, powered, "#8fa39a"))}" '
        f'stroke-width="{2.4 if has_shroud_col else 1.6}"/>'
    )
    shroud_dash = ' stroke-dasharray="4,2"' if has_shroud_col else ""
    parts.append(
        f'<circle cx="{cx}" cy="{cy}" r="{r_shroud_in:.2f}" '
        f'fill="{"#f8fafc" if print_mode else "#101815"}" '
        f'stroke="{"#475569" if print_mode else ("#f87171" if has_shroud_col else "#52635c")}" '
        f'stroke-width="1.2"{shroud_dash}/>'
    )
    # Bolt pitch circle
    parts.append(
        f'<circle cx="{cx}" cy="{cy}" r="{r_bolt:.2f}" fill="none" '
        f'stroke="{"#f87171" if has_any_col else dim_color}" stroke-width="1" stroke-dasharray="6,3"/>'
    )
    # Hub cylinder
    parts.append(
        f'<circle cx="{cx}" cy="{cy}" r="{r_hub:.2f}" '
        f'fill="{"#cbd5e1" if print_mode else _zone_fill(hub_status, powered, "#273631")}" '
        f'stroke="{"#0f172a" if print_mode else ("#f87171" if has_hub_col else _zone_stroke(hub_status, powered, "#a8b5af"))}" '
        f'stroke-width="{2.2 if has_hub_col else 1.4}"/>'
    )
    # Shaft bore
    parts.append(
        f'<circle cx="{cx}" cy="{cy}" r="{r_shaft:.2f}" '
        f'fill="{"#ffffff" if print_mode else _zone_fill(res["shaftStress"]["status"], powered, "#0c1613")}" '
        f'stroke="{"#0f172a" if print_mode else _zone_stroke(res["shaftStress"]["status"], powered, "#6ee7b7")}" '
        f'stroke-width="1.5"/>'
    )
    # 12 o'clock keyway
    parts.append(
        f'<rect x="{cx - (float(active_key["b"]) * s) / 2.0:.2f}" '
        f'y="{cy - r_shaft - max(2.0, float(active_key["t2"]) * s):.2f}" '
        f'width="{max(4.0, float(active_key["b"]) * s):.2f}" '
        f'height="{max(4.0, float(active_key["h"]) * s):.2f}" '
        f'fill="{"#fef3c7" if print_mode else _zone_fill(res["keyShearStress"]["status"], powered, "#5c4616")}" '
        f'stroke="{"#b45309" if print_mode else _zone_stroke(res["keyShearStress"]["status"], powered, "#f3dc97")}" '
        f'stroke-width="1.2"/>'
    )

    for i in range(n):
        ang = (i * 2.0 * math.pi) / n - math.pi / 2.0 + math.pi / n
        bx = cx + r_bolt * math.cos(ang)
        by = cy + r_bolt * math.sin(ang)
        hex_pts = " ".join(
            f"{bx + r_bolt_hole * 1.25 * math.cos((k * math.pi) / 3.0 + ang):.1f},"
            f"{by + r_bolt_hole * 1.25 * math.sin((k * math.pi) / 3.0 + ang):.1f}"
            for k in range(6)
        )
        parts.append(
            f'<g>'
            f'<circle cx="{bx:.2f}" cy="{by:.2f}" r="{r_wrench:.2f}" '
            f'fill="{"rgba(239,68,68,0.18)" if has_any_col else "rgba(110,231,183,0.06)"}" '
            f'stroke="{"#f87171" if has_any_col else dim_color}" stroke-width="0.9" stroke-dasharray="2.5,2"/>'
            f'<polygon points="{hex_pts}" '
            f'fill="{"#64748b" if print_mode else _zone_fill(res["boltShearStress"]["status"], powered, "#4a5752")}" '
            f'stroke="{"#0f172a" if print_mode else _zone_stroke(res["boltShearStress"]["status"], powered, "#e5e7eb")}" '
            f'stroke-width="1.1"/>'
            f'<circle cx="{bx:.2f}" cy="{by:.2f}" r="{r_bolt_hole * 0.55:.2f}" '
            f'fill="{"#e2e8f0" if print_mode else "#0f1714"}" opacity="0.55"/>'
            f'</g>'
        )

    pitch = dbc * math.sin(math.pi / n)
    parts.append(
        f'<text x="10" y="252" fill="{dim_color}" font-size="8.2" font-family="{mono}">'
        f'Dbc={_fmt_num(dbc)} · Do={_fmt_num(do)} · Pitch={pitch:.1f} mm</text>'
    )
    msg_color = "#f87171" if has_any_col else ("#047857" if print_mode else "#5cf2b9")
    msg = "! CLEARANCE COLLISION DETECTED" if has_any_col else "✓ Dashed rings: wrench clearance"
    parts.append(
        f'<text x="10" y="264" fill="{msg_color}" font-size="8.2" font-family="{mono}" font-weight="700">'
        f'{_esc(msg)}</text>'
    )
    parts.append("</svg>")
    return "".join(parts)


def render_iso_fit_diagram_svg(fit: Dict[str, Any], d_mm: float) -> str:
    """ISO 286-1 shaft-hub tolerance band diagram (360x82)."""
    hole_ei = float(fit["holeEI"])
    hole_es = float(fit["holeES"])
    shaft_ei = float(fit["shaftei"])
    shaft_es = float(fit["shaftes"])
    classification = fit["classification"]

    min_val = min(0.0, hole_ei, shaft_ei) - 10.0
    max_val = max(0.0, hole_es, shaft_es) + 10.0
    span = max(20.0, max_val - min_val)
    svg_w = 360.0
    pad_x = 28.0
    inner_w = svg_w - pad_x * 2.0

    def to_x(um: float) -> float:
        return pad_x + ((um - min_val) / span) * inner_w

    zero_x = to_x(0.0)
    hole_x1, hole_x2 = to_x(hole_ei), to_x(hole_es)
    shaft_x1, shaft_x2 = to_x(shaft_ei), to_x(shaft_es)

    badge_col = (
        "#34d399" if classification == "Clearance"
        else ("#fbbf24" if classification == "Transition" else "#f87171")
    )
    shaft_fill = (
        "rgba(248,113,113,0.32)" if classification == "Interference"
        else ("rgba(251,191,36,0.32)" if classification == "Transition" else "rgba(96,165,250,0.32)")
    )
    shaft_grade = _esc(str(fit["fitId"]).split("/")[-1])
    s_es_txt = f"+{fit['shaftes']}" if shaft_es >= 0 else f"{fit['shaftes']}"
    s_ei_txt = f"+{fit['shaftei']}" if shaft_ei >= 0 else f"{fit['shaftei']}"
    h_ei_txt = f"+{fit['holeEI']}" if hole_ei >= 0 else f"{fit['holeEI']}"

    sx_max = max(shaft_x1, shaft_x2)
    sx_min = min(shaft_x1, shaft_x2)
    s_lbl_right = sx_max > svg_w - 88
    s_lbl_x = (sx_min - 4.0) if s_lbl_right else (sx_max + 4.0)
    s_lbl_anchor = "end" if s_lbl_right else "start"

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 82" '
        f'style="width:100%;height:auto;display:block" role="img" '
        f'aria-label="ISO 286-1 tolerance band diagram for Ø{_fmt_num(d_mm)} mm">'
        f'<line x1="{zero_x:.2f}" y1="8" x2="{zero_x:.2f}" y2="66" '
        f'stroke="rgba(233,228,211,0.45)" stroke-dasharray="3 3" stroke-width="1"/>'
        f'<text x="{zero_x:.2f}" y="76" text-anchor="middle" fill="#b7c2ba" font-family="monospace" font-size="9">0 µm</text>'
        f'<rect x="{min(hole_x1, hole_x2):.2f}" y="14" width="{max(4.0, abs(hole_x2 - hole_x1)):.2f}" height="16" '
        f'fill="rgba(52,211,153,0.28)" stroke="#34d399" stroke-width="1.4" rx="1"/>'
        f'<text x="{(hole_x1 + hole_x2) / 2.0:.2f}" y="25" text-anchor="middle" fill="#a7f3d0" '
        f'font-family="monospace" font-size="8.5" font-weight="700">H7</text>'
        f'<text x="{hole_x2 + 4:.2f}" y="25" fill="#6ee7b7" font-family="monospace" font-size="8">'
        f'+{fit["holeES"]} / {h_ei_txt} µm</text>'
        f'<rect x="{sx_min:.2f}" y="38" width="{max(4.0, abs(shaft_x2 - shaft_x1)):.2f}" height="16" '
        f'fill="{shaft_fill}" stroke="{badge_col}" stroke-width="1.4" rx="1"/>'
        f'<text x="{(shaft_x1 + shaft_x2) / 2.0:.2f}" y="49" text-anchor="middle" fill="#fef3c7" '
        f'font-family="monospace" font-size="8.5" font-weight="700">{shaft_grade}</text>'
        f'<text x="{s_lbl_x:.2f}" y="49" text-anchor="{s_lbl_anchor}" fill="#e7d79f" '
        f'font-family="monospace" font-size="8">{s_es_txt} / {s_ei_txt} µm</text>'
        f'</svg>'
    )
