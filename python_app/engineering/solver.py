"""
Reverse-engineering coupling solver, sizing recommendations, worked equations,
BOM/mass/inertia estimates, torsional spectrum, Kloss induction motor curve,
and CSV exporters.
Direct Python port of src/engineering/solver.ts.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List

from .data import (
    BOLT_MATERIALS,
    HUB_MATERIALS,
    ISO_BOLT_SPECS,
    ISO_METRIC_BOLTS,
    SHAFT_MATERIALS,
    lookup_din_key,
    nearest_iso_bolt,
)

SQRT3 = math.sqrt(3.0)


def get_shaft_mat(mat_id: str) -> Dict[str, Any]:
    for m in SHAFT_MATERIALS:
        if m["id"] == mat_id:
            return m
    return SHAFT_MATERIALS[0]


def get_hub_mat(mat_id: str) -> Dict[str, Any]:
    for m in HUB_MATERIALS:
        if m["id"] == mat_id:
            return m
    return HUB_MATERIALS[1]


def get_bolt_mat(mat_id: str) -> Dict[str, Any]:
    for m in BOLT_MATERIALS:
        if m["id"] == mat_id:
            return m
    return BOLT_MATERIALS[2]


def _ductile_status(sf: float, target_sf: float) -> str:
    if sf < 1.2 or not math.isfinite(sf):
        return "FAULT"
    if sf < target_sf:
        return "WARN"
    return "SAFE"


def _brittle_status(sf: float, target_sf: float) -> str:
    if sf < 2.0 or not math.isfinite(sf):
        return "FAULT"
    if sf < target_sf:
        return "WARN"
    return "SAFE"


def _js_round(val: float) -> int:
    """Match JavaScript Math.round (half toward +infinity)."""
    return int(math.floor(val + 0.5))


def _round_to(val: float, step: float) -> float:
    return _js_round(val / step) * step


def _cbrt(x: float) -> float:
    return math.copysign(abs(x) ** (1.0 / 3.0), x)


def compute_recommended_geometry(
    torque_design_nm: float,
    motor: Dict[str, Any],
    materials: Dict[str, Any],
    current_shaft_span_mm: float,
) -> Dict[str, Any]:
    """Calculates recommended protected rigid flanged coupling dimensions (DIN 6885-1 / ISO metric)."""
    shaft_mat = get_shaft_mat(materials["shaftId"])
    key_mat = get_shaft_mat(materials["keyId"])
    hub_mat = get_hub_mat(materials["hubId"])
    bolt_mat = get_bolt_mat(materials["boltId"])

    td_nmm = max(100.0, float(torque_design_nm) * 1000.0)
    crit_factor = (1.0 / SQRT3) if motor["criterion"] == "vonMises" else 0.5

    tau_allow_shaft = (shaft_mat["sy"] * crit_factor) / max(1.2, float(motor["targetSF"]))
    d_min_shaft = _cbrt((16.0 * td_nmm) / (math.pi * tau_allow_shaft))
    # Snap up to nearest sensible metric shaft diameter >= 12 mm
    d = max(12, math.ceil(d_min_shaft))
    if d > 20 and d % 2 != 0:
        d += 1
    if d > 60 and d % 5 != 0:
        d = math.ceil(d / 5.0) * 5

    std_key = lookup_din_key(d)
    dh = _round_to(2.0 * d, 2)
    lh = _round_to(1.5 * d, 2)
    dbc = _round_to(3.0 * d, 2)
    do = _round_to(4.0 * d, 2)
    tf = max(8, math.ceil(0.5 * d))
    ts = max(6, math.ceil(0.25 * d))

    hub_target_sf = (
        max(float(hub_mat["targetSF"]), float(motor["targetSF"]))
        if hub_mat["brittle"]
        else float(motor["targetSF"])
    )
    tau_allow_hub = (
        (0.9 * hub_mat["sut"]) / hub_target_sf
        if hub_mat["brittle"]
        else (hub_mat["sy"] * crit_factor) / hub_target_sf
    )

    for _ in range(10):
        tau_hub = (16.0 * td_nmm * dh) / (math.pi * (dh ** 4 - d ** 4))
        if tau_hub <= tau_allow_hub and (dh - d) / 2.0 >= std_key["t2"] + 0.25 * d:
            break
        dh += 4

    tf_min_shear = (2.0 * td_nmm) / (math.pi * dh * dh * tau_allow_hub)
    tf = max(tf, math.ceil(tf_min_shear))

    n = 3
    if d > 180:
        n = 8
    elif d > 100:
        n = 6
    elif d > 40:
        n = 4

    tau_allow_bolt = (bolt_mat["sy"] * crit_factor) / max(1.2, float(motor["targetSF"]))
    sig_crush_allow_bolt = (
        hub_mat["sut"] / hub_target_sf
        if hub_mat["brittle"]
        else hub_mat["sy"] / hub_target_sf
    )

    dbc = max(dbc, _round_to(dh + 2.6 * max(10.0, d * 0.28), 2))

    db = ISO_METRIC_BOLTS[0]
    for candidate in ISO_METRIC_BOLTS:
        tau_b = (8.0 * td_nmm) / (n * dbc * math.pi * candidate * candidate)
        sig_cb = (2.0 * td_nmm) / (n * dbc * candidate * tf)
        chord = dbc * math.sin(math.pi / n)
        if tau_b <= tau_allow_bolt and sig_cb <= sig_crush_allow_bolt and chord >= 2.2 * candidate:
            db = candidate
            break
        db = candidate

    min_dbc_for_hub = dh + 2.5 * db
    min_dbc_for_chord = (2.25 * db) / math.sin(math.pi / n)
    dbc = max(dbc, math.ceil(max(min_dbc_for_hub, min_dbc_for_chord) / 2.0) * 2)

    req_tf_crush = (2.0 * td_nmm) / (n * dbc * db * sig_crush_allow_bolt)
    tf = max(tf, math.ceil(req_tf_crush))

    min_do_for_shroud = dbc + 2.0 * (1.25 * db + ts)
    min_do_for_edge = dbc + 3.0 * db
    do = max(do, math.ceil(max(min_do_for_shroud, min_do_for_edge) / 2.0) * 2)

    tau_allow_key = (key_mat["sy"] * crit_factor) / max(1.2, float(motor["targetSF"]))
    sig_crush_allow_key = key_mat["sy"] / max(1.2, float(motor["targetSF"]))
    lk_shear = (2.0 * td_nmm) / (d * std_key["b"] * tau_allow_key)
    lk_crush = (4.0 * td_nmm) / (d * std_key["h"] * sig_crush_allow_key)
    lk_needed = max(lk_shear, lk_crush, 0.7 * lh)
    lk = math.ceil(min(max(lk_needed, 12.0), max(lh - 2.0, lk_needed)))
    if lk > lh - 2:
        lh = lk + 6
    lh = max(lh, _round_to(1.5 * d, 2))

    return {
        "d": d,
        "dh": int(dh) if float(dh).is_integer() else dh,
        "lh": int(lh) if float(lh).is_integer() else lh,
        "Dbc": int(dbc) if float(dbc).is_integer() else dbc,
        "Do": int(do) if float(do).is_integer() else do,
        "tf": tf,
        "ts": ts,
        "n": n,
        "db": nearest_iso_bolt(db),
        "Lk": min(lk, lh - 2),
        "shaftSpanMm": current_shaft_span_mm,
        "autoKey": True,
        "keyB": std_key["b"],
        "keyH": std_key["h"],
        "keyT1": std_key["t1"],
        "keyT2": std_key["t2"],
    }


def _fmt_exp_js(val: float, digits: int = 3) -> str:
    """Format scientific notation matching JS toExponential(digits)."""
    if val == 0:
        return f"0.{'0' * digits}e+0"
    s = f"{val:.{digits}e}"
    mantissa, exp = s.split("e")
    return f"{mantissa}e{exp[0]}{int(exp[1:])}"


def solve_coupling(
    motor: Dict[str, Any],
    geometry: Dict[str, Any],
    materials: Dict[str, Any],
) -> Dict[str, Any]:
    shaft_mat = get_shaft_mat(materials["shaftId"])
    key_mat = get_shaft_mat(materials["keyId"])
    hub_mat = get_hub_mat(materials["hubId"])
    bolt_mat = get_bolt_mat(materials["boltId"])

    eta = max(0.05, min(1.0, float(motor["efficiencyPct"]) / 100.0))
    pf = max(0.1, min(1.0, float(motor["powerFactor"])))

    if motor["mode"] == "ac3":
        power_in_kw = (SQRT3 * float(motor["voltageV"]) * float(motor["currentA"]) * pf) / 1000.0
        power_out_kw = power_in_kw * eta
        sync_speed_rpm = (120.0 * float(motor["frequencyHz"])) / max(2.0, float(motor["poles"]))
        speed_rpm = sync_speed_rpm * max(0.05, 1.0 - float(motor["slipPct"]) / 100.0)
    else:
        p_kw = (
            float(motor["powerValue"]) * 0.74569987
            if motor["powerUnit"] == "HP"
            else float(motor["powerValue"])
        )
        if motor.get("powerIsInput"):
            power_in_kw = p_kw
            power_out_kw = p_kw * eta
        else:
            power_out_kw = p_kw
            power_in_kw = p_kw / eta
        sync_speed_rpm = float(motor["speedRpm"])
        speed_rpm = max(1.0, float(motor["speedRpm"]))

    omega_rad_s = (2.0 * math.pi * speed_rpm) / 60.0
    torque_nom_nm = (power_out_kw * 1000.0) / max(1e-6, omega_rad_s)
    torque_design_nm = torque_nom_nm * max(1.0, float(motor["serviceFactor"]))
    td_nmm = torque_design_nm * 1000.0

    d = max(6.0, float(geometry["d"]))
    dh = max(d + 2.0, float(geometry["dh"]))
    lh = max(8.0, float(geometry["lh"]))
    dbc = max(12.0, float(geometry["Dbc"]))
    do = max(dbc + 4.0, float(geometry["Do"]))
    tf = max(3.0, float(geometry["tf"]))
    ts = max(2.0, float(geometry["ts"]))
    n = max(2, _js_round(float(geometry["n"])))
    db = max(4.0, float(geometry["db"]))
    lk = max(4.0, float(geometry["Lk"]))

    std_key = lookup_din_key(d)
    if geometry.get("autoKey", True):
        active_key = {
            "b": std_key["b"],
            "h": std_key["h"],
            "t1": std_key["t1"],
            "t2": std_key["t2"],
        }
    else:
        active_key = {
            "b": max(1.0, float(geometry["keyB"])),
            "h": max(1.0, float(geometry["keyH"])),
            "t1": max(0.5, float(geometry["keyT1"])),
            "t2": max(0.5, float(geometry["keyT2"])),
        }

    bolt_spec = ISO_BOLT_SPECS.get(
        int(db) if float(db).is_integer() else -1,
        {
            "pitch": 2.0,
            "headH": db * 0.65,
            "acrossFlats": db * 1.5,
            "nutH": db * 0.85,
            "stressArea": math.pi * (db * 0.88) ** 2 / 4.0,
        },
    )
    shroud_ext_mm = max(bolt_spec["headH"], bolt_spec["nutH"]) + 3.0
    spigot_dia_mm = _round_to(1.35 * d, 1)
    spigot_depth_mm = max(2.5, _js_round(0.1 * d * 2.0) / 2.0)

    # Torsion & twist angle
    d_m = d / 1000.0
    l_m = max(0.01, float(geometry["shaftSpanMm"]) / 1000.0)
    polar_inertia_m4 = (math.pi * (d_m ** 4)) / 32.0
    g_pa = shaft_mat["G"] * 1e9
    twist_rad = (torque_design_nm * l_m) / (g_pa * polar_inertia_m4)
    twist_deg = (twist_rad * 180.0) / math.pi
    twist_deg_per_m = twist_deg / l_m

    is_vm = motor["criterion"] == "vonMises"
    ductile_target = max(1.0, float(motor["targetSF"]))
    hub_target = (
        max(float(hub_mat["targetSF"]), ductile_target)
        if hub_mat["brittle"]
        else ductile_target
    )

    def make_shear_check(
        cid: str,
        component: str,
        mode: str,
        formula_label: str,
        stress_mpa: float,
        mat_sy: float,
        mat_sut: float,
        brittle: bool,
        target_sf: float,
        note: str,
    ) -> Dict[str, Any]:
        lim_t = 0.9 * mat_sut if brittle else 0.5 * mat_sy
        lim_vm = 0.9 * mat_sut if brittle else mat_sy / SQRT3
        lim_gov = lim_vm if is_vm else lim_t
        safe_stress = max(1e-6, stress_mpa)
        sf_t = lim_t / safe_stress
        sf_vm = lim_vm / safe_stress
        sf_gov = sf_vm if is_vm else sf_t
        status = _brittle_status(sf_gov, target_sf) if brittle else _ductile_status(sf_gov, target_sf)
        return {
            "id": cid,
            "component": component,
            "mode": mode,
            "formulaLabel": formula_label,
            "stressMpa": stress_mpa,
            "limitTrescaMpa": lim_t,
            "limitVonMisesMpa": lim_vm,
            "limitGoverningMpa": lim_gov,
            "sfTresca": sf_t,
            "sfVonMises": sf_vm,
            "sfGoverning": sf_gov,
            "targetSF": target_sf,
            "utilizationPct": (stress_mpa / (lim_gov / target_sf)) * 100.0,
            "rawUtilizationPct": (stress_mpa / lim_gov) * 100.0,
            "status": status,
            "note": note,
        }

    def make_bearing_check(
        cid: str,
        component: str,
        mode: str,
        formula_label: str,
        stress_mpa: float,
        mat_sy: float,
        mat_sut: float,
        brittle: bool,
        target_sf: float,
        note: str,
    ) -> Dict[str, Any]:
        lim = mat_sut if brittle else mat_sy
        safe_stress = max(1e-6, stress_mpa)
        sf = lim / safe_stress
        status = _brittle_status(sf, target_sf) if brittle else _ductile_status(sf, target_sf)
        return {
            "id": cid,
            "component": component,
            "mode": mode,
            "formulaLabel": formula_label,
            "stressMpa": stress_mpa,
            "limitTrescaMpa": lim,
            "limitVonMisesMpa": lim,
            "limitGoverningMpa": lim,
            "sfTresca": sf,
            "sfVonMises": sf,
            "sfGoverning": sf,
            "targetSF": target_sf,
            "utilizationPct": (stress_mpa / (lim / target_sf)) * 100.0,
            "rawUtilizationPct": (stress_mpa / lim) * 100.0,
            "status": status,
            "note": note,
        }

    # 1. Shaft Torsional Shear
    tau_shaft = (16.0 * td_nmm) / (math.pi * (d ** 3))
    shaft_stress = make_shear_check(
        "shaft-shear",
        "Shaft",
        "Torsional Shear",
        "16 Td / (π d³)",
        tau_shaft,
        shaft_mat["sy"],
        shaft_mat["sut"],
        False,
        ductile_target,
        f"With keyway Kts ≈ 1.3 peak τ ≈ {tau_shaft * 1.3:.1f} MPa",
    )

    # 2. Key Shear
    tau_key = (2.0 * td_nmm) / (d * active_key["b"] * lk)
    key_shear_stress = make_shear_check(
        "key-shear",
        "Key",
        "Direct Shear",
        "2 Td / (d b Lk)",
        tau_key,
        key_mat["sy"],
        key_mat["sut"],
        False,
        ductile_target,
        f"DIN 6885-1 key {active_key['b']:g}×{active_key['h']:g} mm, Lk = {lk:g} mm",
    )

    # 3. Key Crushing (Bearing)
    sig_crush_key = (4.0 * td_nmm) / (d * active_key["h"] * lk)
    key_crush_stress = make_bearing_check(
        "key-crush",
        "Key",
        "Flank Crushing",
        "4 Td / (d h Lk)",
        sig_crush_key,
        key_mat["sy"],
        key_mat["sut"],
        False,
        ductile_target,
        f"Effective contact h/2 = {active_key['h'] / 2.0:.1f} mm (shaft t₁ = {active_key['t1']:g} mm)",
    )

    # 4. Hub Torsional Shear (hollow cylinder)
    tau_hub = (16.0 * td_nmm * dh) / (math.pi * (dh ** 4 - d ** 4))
    hub_stress = make_shear_check(
        "hub-shear",
        "Hub",
        "Torsional Shear",
        "16 Td dh / [π(dh⁴ − d⁴)]",
        tau_hub,
        hub_mat["sy"],
        hub_mat["sut"],
        hub_mat["brittle"],
        hub_target,
        "Brittle cast iron uses 0.9·Sut shear limit"
        if hub_mat["brittle"]
        else "Hollow cylinder outer-fiber shear",
    )

    # 5. Flange Web Shear at hub root
    tau_flange = (2.0 * td_nmm) / (math.pi * dh * dh * tf)
    flange_stress = make_shear_check(
        "flange-shear",
        "Flange",
        "Web Shear (Root)",
        "2 Td / (π dh² tf)",
        tau_flange,
        hub_mat["sy"],
        hub_mat["sut"],
        hub_mat["brittle"],
        hub_target,
        "Circumferential shear plane at r = dh/2",
    )

    # 6. Bolt Shear (nominal shank)
    tau_bolt = (8.0 * td_nmm) / (n * dbc * math.pi * db * db)
    bolt_shear_stress = make_shear_check(
        "bolt-shear",
        "Bolts",
        "Single Shear (Shank)",
        "8 Td / (n Dbc π db²)",
        tau_bolt,
        bolt_mat["sy"],
        bolt_mat["sut"],
        False,
        ductile_target,
        f"Conservative zero-friction sharing across n = {n} × M{db:g}",
    )

    # 7. Flange Bolt-Hole Crushing
    sig_crush_bolt = (2.0 * td_nmm) / (n * dbc * db * tf)
    bolt_crush_stress = make_bearing_check(
        "bolt-crush",
        "Flange Hole",
        "Bolt Bearing",
        "2 Td / (n Dbc db tf)",
        sig_crush_bolt,
        hub_mat["sy"],
        hub_mat["sut"],
        hub_mat["brittle"],
        hub_target,
        "Bearing pressure along flange web thickness tf",
    )

    stresses = [
        shaft_stress,
        key_shear_stress,
        key_crush_stress,
        hub_stress,
        flange_stress,
        bolt_shear_stress,
        bolt_crush_stress,
    ]

    min_ratio = min(s["sfGoverning"] / s["targetSF"] for s in stresses)
    max_allowable_torque_nm = torque_design_nm * max(0.01, min_ratio)

    # Geometry & Collision Validation Checks
    hub_wall = (dh - d) / 2.0
    hub_wall_req = active_key["t2"] + 0.25 * d
    bolt_to_hub_clear = (dbc - dh) / 2.0
    bolt_to_hub_req = 1.2 * db
    chord_pitch = dbc * math.sin(math.pi / n)
    chord_pitch_req = 2.2 * db
    bolt_to_shroud_clear = (do - 2.0 * ts - dbc) / 2.0
    bolt_to_shroud_req = 1.15 * db
    flange_edge_margin = (do - dbc) / 2.0
    flange_edge_req = 1.5 * db
    key_match = active_key["b"] == std_key["b"] and active_key["h"] == std_key["h"]
    key_len_min = 0.5 * lh

    geometry_checks = [
        {
            "id": "hub-wall",
            "name": "Hub Wall Above Keyway",
            "measuredLabel": f"{hub_wall:.1f} mm",
            "requirementLabel": f"≥ {hub_wall_req:.1f} mm (t₂ + 0.25d)",
            "marginMm": hub_wall - hub_wall_req,
            "status": "FAULT" if hub_wall < active_key["t2"] + 2 else ("WARN" if hub_wall < hub_wall_req else "SAFE"),
            "critical": hub_wall < active_key["t2"] + 2,
            "detail": "Prevents radial splitting directly above the hub keyway groove.",
        },
        {
            "id": "bolt-hub",
            "name": "Bolt-to-Hub Wrench Clearance",
            "measuredLabel": f"{bolt_to_hub_clear:.1f} mm",
            "requirementLabel": f"≥ {bolt_to_hub_req:.1f} mm (1.2 db)",
            "marginMm": bolt_to_hub_clear - bolt_to_hub_req,
            "status": "FAULT" if bolt_to_hub_clear < 0.75 * db else ("WARN" if bolt_to_hub_clear < bolt_to_hub_req else "SAFE"),
            "critical": bolt_to_hub_clear < 0.75 * db,
            "detail": "Ensures hex socket and nut washer clear the outer hub fillet.",
        },
        {
            "id": "bolt-pitch",
            "name": "Bolt-to-Bolt Chordal Spacing",
            "measuredLabel": f"{chord_pitch:.1f} mm",
            "requirementLabel": f"≥ {chord_pitch_req:.1f} mm (2.2 db)",
            "marginMm": chord_pitch - chord_pitch_req,
            "status": "FAULT" if chord_pitch < 1.75 * db else ("WARN" if chord_pitch < chord_pitch_req else "SAFE"),
            "critical": chord_pitch < 1.75 * db,
            "detail": "Prevents adjacent bolt heads/sockets from interfering around Dbc.",
        },
        {
            "id": "bolt-shroud",
            "name": "Bolt-to-Protective-Rim Clearance",
            "measuredLabel": f"{bolt_to_shroud_clear:.1f} mm",
            "requirementLabel": f"≥ {bolt_to_shroud_req:.1f} mm (1.15 db)",
            "marginMm": bolt_to_shroud_clear - bolt_to_shroud_req,
            "status": "FAULT" if bolt_to_shroud_clear < 0.7 * db else ("WARN" if bolt_to_shroud_clear < bolt_to_shroud_req else "SAFE"),
            "critical": bolt_to_shroud_clear < 0.7 * db,
            "detail": "Maintains socket access inside the protected flanged outer rim shroud.",
        },
        {
            "id": "edge-margin",
            "name": "Flange Outer Edge Margin",
            "measuredLabel": f"{flange_edge_margin:.1f} mm",
            "requirementLabel": f"≥ {flange_edge_req:.1f} mm (1.5 db)",
            "marginMm": flange_edge_margin - flange_edge_req,
            "status": "FAULT" if flange_edge_margin < db else ("WARN" if flange_edge_margin < flange_edge_req else "SAFE"),
            "critical": flange_edge_margin < db,
            "detail": "Prevents tear-out of the outer flange perimeter under bolt bearing.",
        },
        {
            "id": "key-length",
            "name": "Key Engagement Length",
            "measuredLabel": f"{lk:.1f} mm",
            "requirementLabel": f"{key_len_min:.1f} – {lh:.1f} mm",
            "marginMm": min(lk - key_len_min, lh - lk),
            "status": "FAULT" if lk > lh + 0.1 else ("WARN" if lk < key_len_min else "SAFE"),
            "critical": lk > lh + 0.1,
            "detail": "Key must engage at least half the hub length without protruding into the mating flange.",
        },
        {
            "id": "din-key-match",
            "name": "DIN 6885-1 Key Standard Match",
            "measuredLabel": f"{active_key['b']:g} × {active_key['h']:g} mm",
            "requirementLabel": f"{std_key['b']:g} × {std_key['h']:g} mm (for Ø{d:g})",
            "marginMm": 0 if key_match else -abs(active_key["b"] - std_key["b"]) - abs(active_key["h"] - std_key["h"]),
            "status": "SAFE" if key_match else "WARN",
            "critical": False,
            "detail": (
                "Matches DIN 6885-1 Form A/B nominal key cross-section."
                if key_match
                else "Manual key override deviates from DIN 6885-1 standard table."
            ),
        },
    ]

    governing_check = stresses[0]
    peak_util = -1.0
    for s in stresses:
        if s["utilizationPct"] > peak_util:
            peak_util = s["utilizationPct"]
            governing_check = s

    min_sf = min(s["sfGoverning"] for s in stresses)
    geo_faults = sum(1 for g in geometry_checks if g["status"] == "FAULT")
    geo_warns = sum(1 for g in geometry_checks if g["status"] == "WARN")
    stress_faults = sum(1 for s in stresses if s["status"] == "FAULT")
    stress_warns = sum(1 for s in stresses if s["status"] == "WARN")
    fault_count = geo_faults + stress_faults
    warn_count = geo_warns + stress_warns
    overall_status = "FAULT" if fault_count > 0 else ("WARN" if warn_count > 0 else "SAFE")

    recommended = compute_recommended_geometry(
        torque_design_nm, motor, materials, float(geometry["shaftSpanMm"])
    )

    def _clean_num(v: float):
        return int(v) if float(v).is_integer() else v

    def rec_row(param: str, symbol: str, measured: float, rec: float, unit: str, note: str) -> Dict[str, Any]:
        delta_pct = 0.0 if rec == 0 else ((measured - rec) / rec) * 100.0
        verdict = "OK"
        if abs(delta_pct) > 8:
            verdict = "UNDERSIZED" if measured < rec else "OVERSIZED"
        return {
            "param": param,
            "symbol": symbol,
            "measured": _clean_num(measured),
            "recommended": _clean_num(rec),
            "unit": unit,
            "deltaPct": delta_pct,
            "verdict": verdict,
            "note": note,
        }

    reverse_rows = [
        rec_row("Shaft Diameter", "d", d, recommended["d"], "mm", "Governs torque capacity & DIN key"),
        rec_row("Hub Outer Dia.", "dh", dh, recommended["dh"], "mm", "Rule ≈ 2.0·d (checked vs shear)"),
        rec_row("Hub Length (half)", "lh", lh, recommended["lh"], "mm", "Rule ≈ 1.5·d (covers key Lk)"),
        rec_row("Bolt Circle Dia.", "Dbc", dbc, recommended["Dbc"], "mm", "Rule ≈ 3.0·d + wrench clearance"),
        rec_row("Flange Outer Dia.", "Do", do, recommended["Do"], "mm", "Rule ≈ 4.0·d + protective rim"),
        rec_row("Flange Web Thick.", "tf", tf, recommended["tf"], "mm", "Rule ≈ 0.5·d (web shear & bearing)"),
        rec_row("Shroud Thickness", "ts", ts, recommended["ts"], "mm", "Rule ≈ 0.25·d (protective skirt)"),
        rec_row("Bolt Count", "n", n, recommended["n"], "pcs", "Stepped by shaft size (3/4/6/8)"),
        rec_row("Bolt Nominal Dia.", "db", db, recommended["db"], "mm", f"ISO metric M{recommended['db']}"),
        rec_row("Key Length", "Lk", lk, recommended["Lk"], "mm", "Checked for shear & flank crush"),
        {
            "param": "Key Width",
            "symbol": "b",
            "measured": _clean_num(active_key["b"]),
            "recommended": _clean_num(std_key["b"]),
            "unit": "mm",
            "deltaPct": ((active_key["b"] - std_key["b"]) / std_key["b"]) * 100.0 if std_key["b"] else 0.0,
            "verdict": "OK" if active_key["b"] == std_key["b"] else "MISMATCH",
            "note": "DIN 6885-1 nominal width for measured d",
        },
        {
            "param": "Key Height",
            "symbol": "h",
            "measured": _clean_num(active_key["h"]),
            "recommended": _clean_num(std_key["h"]),
            "unit": "mm",
            "deltaPct": ((active_key["h"] - std_key["h"]) / std_key["h"]) * 100.0 if std_key["h"] else 0.0,
            "verdict": "OK" if active_key["h"] == std_key["h"] else "MISMATCH",
            "note": "DIN 6885-1 nominal height for measured d",
        },
    ]

    # BOM & Mass Breakdown (exact geometric volumes in m^3)
    mm3_to_m3 = 1e-9
    vol_hub_per_half = (math.pi / 4.0) * (dh * dh - d * d) * max(0.0, lh - tf)
    vol_web_per_half = (math.pi / 4.0) * (do * do - d * d) * tf
    vol_shroud_per_half = (math.pi / 4.0) * (do * do - max(dbc, do - 2.0 * ts) ** 2) * shroud_ext_mm
    vol_bolt_holes = n * (math.pi / 4.0) * db * db * tf
    vol_keyway_cut = active_key["b"] * active_key["t2"] * lk
    vol_half_net = max(1000.0, vol_hub_per_half + vol_web_per_half + vol_shroud_per_half - vol_bolt_holes - vol_keyway_cut)
    mass_half_kg = vol_half_net * mm3_to_m3 * hub_mat["density"]

    vol_key_per_pc = active_key["b"] * active_key["h"] * lk
    mass_key_kg = vol_key_per_pc * mm3_to_m3 * key_mat["density"]

    bolt_total_len_mm = 2.0 * tf + bolt_spec["nutH"] + 6.0
    vol_bolt_shank = (math.pi / 4.0) * db * db * bolt_total_len_mm
    vol_bolt_head_nut = (
        (bolt_spec["headH"] + bolt_spec["nutH"])
        * (math.pi / 4.0)
        * ((bolt_spec["acrossFlats"] * 1.05) ** 2)
        * 0.72
    )
    mass_bolt_kg = (vol_bolt_shank + vol_bolt_head_nut) * mm3_to_m3 * 7850.0
    cost_per_bolt = bolt_mat["unitCostBase"] * ((db / 10.0) ** 1.65)

    bom = [
        {
            "item": "Flanged Coupling Half (Protected)",
            "spec": f"{hub_mat['name']}, Ø{do:g}×{lh + shroud_ext_mm:.0f} mm",
            "qty": 2,
            "unitMassKg": mass_half_kg,
            "totalMassKg": mass_half_kg * 2.0,
            "estCostUsd": mass_half_kg * 2.0 * hub_mat["costPerKg"] + 24.0,
        },
        {
            "item": "DIN 6885-1 Parallel Key",
            "spec": f"{key_mat['name']}, {active_key['b']:g}×{active_key['h']:g}×{lk:g} mm",
            "qty": 2,
            "unitMassKg": mass_key_kg,
            "totalMassKg": mass_key_kg * 2.0,
            "estCostUsd": max(2.5, mass_key_kg * 2.0 * key_mat["costPerKg"] + 3.2),
        },
        {
            "item": f"Hex Bolt + Nut + Washers (M{db:g})",
            "spec": f"{bolt_mat['name']}, L ≈ {math.ceil(bolt_total_len_mm / 5.0) * 5} mm",
            "qty": n,
            "unitMassKg": mass_bolt_kg,
            "totalMassKg": mass_bolt_kg * n,
            "estCostUsd": cost_per_bolt * n,
        },
    ]

    total_mass_kg = sum(b["totalMassKg"] for b in bom)
    total_cost_usd = sum(b["estCostUsd"] for b in bom)

    # Approx rotational inertia of full coupling assembly (kg·m²)
    r_do_m = do / 2000.0
    r_dh_m = dh / 2000.0
    r_d_m = d / 2000.0
    j_hubs = 2.0 * ((vol_hub_per_half * mm3_to_m3 * hub_mat["density"]) * 0.5 * (r_dh_m * r_dh_m + r_d_m * r_d_m))
    j_webs = 2.0 * ((vol_web_per_half * mm3_to_m3 * hub_mat["density"]) * 0.5 * (r_do_m * r_do_m + r_d_m * r_d_m))
    j_bolts = n * mass_bolt_kg * ((dbc / 2000.0) ** 2)
    coupling_inertia_kg_m2 = j_hubs + j_webs + j_bolts

    # Live Worked Equations
    if motor["mode"] == "ac3":
        eq_drive = {
            "section": "1. Electromechanical Drive",
            "title": "3-Phase AC Electrical Input & Shaft Output",
            "symbolic": "P_in = √3 · V_L · I_L · cosφ,  P_out = η · P_in",
            "substituted": (
                f"P_in = √3 · {motor['voltageV']} · {motor['currentA']} · {pf:.2f} = {power_in_kw:.2f} kW;  "
                f"P_out = {eta:.2f} · {power_in_kw:.2f}"
            ),
            "result": f"{power_out_kw:.2f} kW",
            "latex": (
                f"P_{{in}} = \\sqrt{{3}}\\cdot {motor['voltageV']}\\cdot {motor['currentA']}"
                f"\\cdot {pf:.2f} = {power_in_kw:.2f}\\,\\text{{kW}},\\quad P_{{out}} = {power_out_kw:.2f}\\,\\text{{kW}}"
            ),
        }
    else:
        eq_drive = {
            "section": "1. Electromechanical Drive",
            "title": "Mechanical Shaft Power & Motor Efficiency",
            "symbolic": "P_out = η · P_in" if motor.get("powerIsInput") else "P_in = P_out / η",
            "substituted": (
                f"P_out = {eta:.2f} · {power_in_kw:.2f} kW"
                if motor.get("powerIsInput")
                else f"P_in = {power_out_kw:.2f} / {eta:.2f} = {power_in_kw:.2f} kW"
            ),
            "result": f"{power_out_kw:.2f} kW (out)",
            "latex": f"P_{{out}} = {power_out_kw:.2f}\\,\\text{{kW}},\\quad \\eta = {float(motor['efficiencyPct']):.1f}\\%",
        }

    ks_val = float(motor["serviceFactor"])
    j_exp = _fmt_exp_js(polar_inertia_m4, 3)
    equations = [
        eq_drive,
        {
            "section": "1. Electromechanical Drive",
            "title": "Nominal & Service-Factored Design Torque",
            "symbolic": "ω = 2πN/60,  T_nom = P_out/ω,  T_d = K_s · T_nom",
            "substituted": (
                f"ω = {omega_rad_s:.2f} rad/s;  T_nom = {power_out_kw * 1000:.0f} / {omega_rad_s:.2f};  "
                f"T_d = {ks_val:.2f} · {torque_nom_nm:.2f}"
            ),
            "result": f"{torque_design_nm:.2f} N·m (T_nom = {torque_nom_nm:.2f} N·m)",
            "latex": (
                f"T_{{nom}} = \\frac{{{power_out_kw * 1000:.0f}}}{{{omega_rad_s:.2f}}} = "
                f"{torque_nom_nm:.2f}\\,\\text{{N}}\\!\\cdot\\!\\text{{m}},\\quad "
                f"T_d = {ks_val:.2f}\\,T_{{nom}} = {torque_design_nm:.2f}\\,\\text{{N}}\\!\\cdot\\!\\text{{m}}"
            ),
        },
        {
            "section": "2. Shaft & Twist Analysis",
            "title": "Shaft Torsional Shear Stress",
            "symbolic": "τ_s = 16 T_d / (π d³)",
            "substituted": f"τ_s = 16 · {td_nmm:.0f} / (π · {d:g}³)",
            "result": (
                f"{tau_shaft:.2f} MPa  |  SF_T = {shaft_stress['sfTresca']:.2f}, "
                f"SF_vM = {shaft_stress['sfVonMises']:.2f}"
            ),
            "latex": f"\\tau_s = \\frac{{16({td_nmm:.0f})}}{{\\pi({d:g})^3}} = {tau_shaft:.2f}\\,\\text{{MPa}}",
        },
        {
            "section": "2. Shaft & Twist Analysis",
            "title": "Polar Moment of Inertia & Angle of Twist",
            "symbolic": "J = π d⁴ / 32,  θ = T_d L / (G J)",
            "substituted": (
                f"J = {j_exp} m⁴;  θ = ({torque_design_nm:.2f} · {l_m:.2f}) / ({shaft_mat['G']}e9 · J)"
            ),
            "result": f"{twist_deg:.3f}° ({twist_deg_per_m:.3f} °/m)",
            "latex": (
                f"\\theta = \\frac{{{torque_design_nm:.2f} \\cdot {l_m:.2f}}}"
                f"{{({shaft_mat['G']}\\times 10^9)({j_exp})}} = {twist_deg:.3f}^{{\\circ}}"
            ),
        },
        {
            "section": "3. DIN 6885-1 Parallel Key",
            "title": "Key Shear, Crushing & Caliper Groove Depths",
            "symbolic": "τ_k = 2 T_d / (d b L_k),  σ_ck = 4 T_d / (d h L_k),  d−t₁ / d+t₂",
            "substituted": (
                f"τ_k = 2·{td_nmm:.0f} / ({d:g}·{active_key['b']:g}·{lk:g});  "
                f"σ_ck = 4·{td_nmm:.0f} / ({d:g}·{active_key['h']:g}·{lk:g});  "
                f"caliper: {d - active_key['t1']:.1f} / {d + active_key['t2']:.1f} mm"
            ),
            "result": f"τ_k = {tau_key:.2f} MPa,  σ_ck = {sig_crush_key:.2f} MPa",
            "latex": (
                f"\\tau_k = {tau_key:.2f}\\,\\text{{MPa}},\\quad \\sigma_{{ck}} = {sig_crush_key:.2f}\\,\\text{{MPa}},\\quad "
                f"d-t_1={d - active_key['t1']:.1f}\\,\\text{{mm}},\\quad d+t_2={d + active_key['t2']:.1f}\\,\\text{{mm}}"
            ),
        },
        {
            "section": "4. Hub & Flange Web",
            "title": "Hollow Hub Torsion & Flange Root Shear",
            "symbolic": "τ_h = 16 T_d d_h / [π(d_h⁴ − d⁴)],  τ_f = 2 T_d / (π d_h² t_f)",
            "substituted": (
                f"τ_h = 16·{td_nmm:.0f}·{dh:g} / [π({dh:g}⁴ − {d:g}⁴)];  "
                f"τ_f = 2·{td_nmm:.0f} / (π·{dh:g}²·{tf:g})"
            ),
            "result": f"τ_h = {tau_hub:.2f} MPa,  τ_f = {tau_flange:.2f} MPa",
            "latex": f"\\tau_h = {tau_hub:.2f}\\,\\text{{MPa}},\\quad \\tau_f = {tau_flange:.2f}\\,\\text{{MPa}}",
        },
        {
            "section": "5. Coupling Bolts (ISO Metric)",
            "title": "Bolt Shear & Flange Hole Bearing Stress",
            "symbolic": "τ_b = 8 T_d / (n D_bc π d_b²),  σ_cb = 2 T_d / (n D_bc d_b t_f)",
            "substituted": (
                f"τ_b = 8·{td_nmm:.0f} / ({n}·{dbc:g}·π·{db:g}²);  "
                f"σ_cb = 2·{td_nmm:.0f} / ({n}·{dbc:g}·{db:g}·{tf:g})"
            ),
            "result": f"τ_b = {tau_bolt:.2f} MPa,  σ_cb = {sig_crush_bolt:.2f} MPa",
            "latex": f"\\tau_b = {tau_bolt:.2f}\\,\\text{{MPa}},\\quad \\sigma_{{cb}} = {sig_crush_bolt:.2f}\\,\\text{{MPa}}",
        },
    ]

    return {
        "powerInKw": power_in_kw,
        "powerOutKw": power_out_kw,
        "syncSpeedRpm": sync_speed_rpm,
        "speedRpm": speed_rpm,
        "omegaRadS": omega_rad_s,
        "torqueNomNm": torque_nom_nm,
        "torqueDesignNm": torque_design_nm,
        "shaftMat": shaft_mat,
        "keyMat": key_mat,
        "hubMat": hub_mat,
        "boltMat": bolt_mat,
        "stdKey": std_key,
        "activeKey": active_key,
        "boltSpec": bolt_spec,
        "shroudExtMm": shroud_ext_mm,
        "spigotDiaMm": spigot_dia_mm,
        "spigotDepthMm": spigot_depth_mm,
        "polarInertiaM4": polar_inertia_m4,
        "twistRad": twist_rad,
        "twistDeg": twist_deg,
        "twistDegPerM": twist_deg_per_m,
        "stresses": stresses,
        "shaftStress": shaft_stress,
        "keyShearStress": key_shear_stress,
        "keyCrushStress": key_crush_stress,
        "hubStress": hub_stress,
        "flangeStress": flange_stress,
        "boltShearStress": bolt_shear_stress,
        "boltCrushStress": bolt_crush_stress,
        "maxAllowableTorqueNm": max_allowable_torque_nm,
        "minSF": min_sf,
        "peakUtilizationPct": max(0.0, peak_util),
        "governingCheck": governing_check,
        "overallStatus": overall_status,
        "geometryChecks": geometry_checks,
        "collisionCount": geo_faults,
        "warnCount": warn_count,
        "faultCount": fault_count,
        "recommended": recommended,
        "reverseRows": reverse_rows,
        "bom": bom,
        "totalMassKg": total_mass_kg,
        "couplingInertiaKgM2": coupling_inertia_kg_m2,
        "totalCostUsd": total_cost_usd,
        "equations": equations,
    }


def summarize_run(res: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "powerOutKw": res["powerOutKw"],
        "speedRpm": res["speedRpm"],
        "torqueNomNm": res["torqueNomNm"],
        "torqueDesignNm": res["torqueDesignNm"],
        "minSF": res["minSF"],
        "governingComponent": f"{res['governingCheck']['component']} ({res['governingCheck']['mode']})",
        "status": res["overallStatus"],
        "totalMassKg": res["totalMassKg"],
        "estCostUsd": res["totalCostUsd"],
        "twistDegPerM": res["twistDegPerM"],
        "collisionCount": res["collisionCount"],
        "shaftTauMpa": res["shaftStress"]["stressMpa"],
        "keyTauMpa": res["keyShearStress"]["stressMpa"],
        "boltTauMpa": res["boltShearStress"]["stressMpa"],
        "hubTauMpa": res["hubStress"]["stressMpa"],
        "flangeTauMpa": res["flangeStress"]["stressMpa"],
    }


def _csv_esc(v: Any) -> str:
    s = str(v)
    if "," in s or '"' in s or "\n" in s:
        return '"' + s.replace('"', '""') + '"'
    return s


def build_csv_export(state: Dict[str, Any], res: Dict[str, Any]) -> str:
    md = state["metadata"]
    motor = state["motor"]
    geo = state["geometry"]
    rows: List[List[Any]] = [
        ["Section", "Parameter", "Value", "Unit / Notes"],
        ["Metadata", "University", md["university"], ""],
        ["Metadata", "Course", md["course"], ""],
        ["Metadata", "Group", md["groupNumber"], md["students"]],
        ["Metadata", "Sample ID", md["sampleId"], md["labDate"]],
        ["Drive", "Input Mode", "3-Phase AC Electrical" if motor["mode"] == "ac3" else "Mechanical", ""],
        ["Drive", "Failure Criterion", "von Mises (Distortion Energy)" if motor["criterion"] == "vonMises" else "Tresca (Max Shear)", ""],
        ["Drive", "Power Input", f"{res['powerInKw']:.3f}", "kW"],
        ["Drive", "Power Output", f"{res['powerOutKw']:.3f}", "kW"],
        ["Drive", "Speed", f"{res['speedRpm']:.1f}", "rpm"],
        ["Drive", "Service Factor Ks", f"{float(motor['serviceFactor']):.2f}", ""],
        ["Drive", "Nominal Torque", f"{res['torqueNomNm']:.2f}", "N·m"],
        ["Drive", "Design Torque Td", f"{res['torqueDesignNm']:.2f}", "N·m"],
        ["Drive", "Shaft Twist Angle", f"{res['twistDeg']:.4f}", f"deg ({res['twistDegPerM']:.4f} deg/m)"],
        ["Status", "Overall Verdict", res["overallStatus"], f"Min SF = {res['minSF']:.2f}"],
        ["Status", "Governing Check", f"{res['governingCheck']['component']} - {res['governingCheck']['mode']}", f"{res['governingCheck']['stressMpa']:.2f} MPa"],
        ["Materials", "Shaft / Key", f"{res['shaftMat']['name']} / {res['keyMat']['name']}", ""],
        ["Materials", "Hub / Flange", res["hubMat"]["name"], ""],
        ["Materials", "Bolts", f"{res['boltMat']['name']} (M{geo['db']} x {geo['n']})", ""],
    ]
    for r in res["reverseRows"]:
        rows.append(["Reverse Sizing", f"{r['param']} ({r['symbol']})", r["measured"], f"Recommended: {r['recommended']} {r['unit']} ({r['verdict']})"])
    for s in res["stresses"]:
        rows.append(["Stress", f"{s['component']} - {s['mode']}", f"{s['stressMpa']:.2f}", f"MPa | SF_T={s['sfTresca']:.2f} | SF_vM={s['sfVonMises']:.2f} | {s['status']}"])
    for g in res["geometryChecks"]:
        rows.append(["Geometry Check", g["name"], g["measuredLabel"], f"Req: {g['requirementLabel']} | {g['status']}"])
    for b in res["bom"]:
        rows.append(["BOM", f"{b['item']} ({b['spec']})", b["qty"], f"Total Mass: {b['totalMassKg']:.3f} kg | Est: ${b['estCostUsd']:.2f}"])
    rows.append(["Totals", "Assembly Mass / Cost", f"{res['totalMassKg']:.3f}", f"kg | Est: ${res['totalCostUsd']:.2f}"])
    return "\n".join(",".join(_csv_esc(cell) for cell in row) for row in rows)


def build_comparison_csv(runs: List[Dict[str, Any]]) -> str:
    header = [
        "Run Label", "Timestamp", "Status", "Pout (kW)", "Speed (rpm)", "Tnom (N·m)", "Td (N·m)",
        "d (mm)", "dh (mm)", "Dbc (mm)", "Do (mm)", "tf (mm)", "Bolts",
        "Min SF", "Governing Mode", "Shaft τ (MPa)", "Key τ (MPa)", "Bolt τ (MPa)",
        "Hub τ (MPa)", "Flange τ (MPa)", "Collisions", "Mass (kg)", "Est Cost (USD)",
    ]
    lines = [",".join(_csv_esc(h) for h in header)]
    for r in runs:
        s = r["summary"]
        g = r["geometry"]
        line = [
            r["label"], r["timestamp"], s["status"],
            f"{s['powerOutKw']:.2f}", f"{s['speedRpm']:.0f}",
            f"{s['torqueNomNm']:.2f}", f"{s['torqueDesignNm']:.2f}",
            g["d"], g["dh"], g["Dbc"], g["Do"], g["tf"],
            f"{g['n']}xM{g['db']}",
            f"{s['minSF']:.2f}", s["governingComponent"],
            f"{s['shaftTauMpa']:.2f}", f"{s['keyTauMpa']:.2f}", f"{s['boltTauMpa']:.2f}",
            f"{s['hubTauMpa']:.2f}", f"{s['flangeTauMpa']:.2f}",
            s["collisionCount"], f"{s['totalMassKg']:.2f}", f"{s['estCostUsd']:.2f}",
        ]
        lines.append(",".join(_csv_esc(v) for v in line))
    return "\n".join(lines)


def compute_torsional_spectrum(
    motor: Dict[str, Any],
    geometry: Dict[str, Any],
    res: Dict[str, Any],
) -> Dict[str, Any]:
    l_m = max(0.01, float(geometry["shaftSpanMm"]) / 1000.0)
    g_pa = res["shaftMat"]["G"] * 1e9
    kt_nm_per_rad = (g_pa * res["polarInertiaM4"]) / l_m
    j_shaft_kg_m2 = res["shaftMat"]["density"] * l_m * res["polarInertiaM4"]
    j_eq_kg_m2 = max(1e-6, res["couplingInertiaKgM2"] + j_shaft_kg_m2 / 3.0)
    fn_hz = math.sqrt(kt_nm_per_rad / j_eq_kg_m2) / (2.0 * math.pi)
    damping_ratio = 0.04

    def mag(f_hz: float) -> float:
        r = f_hz / max(1e-3, fn_hz)
        return 1.0 / math.sqrt((1.0 - r * r) ** 2 + (2.0 * damping_ratio * r) ** 2)

    fr = res["speedRpm"] / 60.0
    n_bolts = max(2, _js_round(float(geometry["n"])))
    fe2 = 2.0 * max(1.0, float(motor["frequencyHz"]))

    raw_list = [
        {"id": "1x",     "label": "1× Running Speed",   "shortLabel": "1×fr",        "freqHz": fr,          "baseAmp": 1.0},
        {"id": "2x",     "label": "2× Misalignment",    "shortLabel": "2×fr",        "freqHz": 2.0 * fr,    "baseAmp": 0.65},
        {"id": "3x",     "label": "3× Looseness",       "shortLabel": "3×fr",        "freqHz": 3.0 * fr,    "baseAmp": 0.35},
        {"id": "bolt",   "label": f"{n_bolts}× Bolt-Pass", "shortLabel": f"{n_bolts}×fr", "freqHz": n_bolts * fr, "baseAmp": 0.45},
        {"id": "line2x", "label": "2× AC Line Ripple",  "shortLabel": "2×fe",        "freqHz": fe2,         "baseAmp": 0.85 if motor["mode"] == "ac3" else 0.45},
    ]

    harmonics = []
    for h in raw_list:
        amp = mag(h["freqHz"])
        sep_pct = (abs(h["freqHz"] - fn_hz) / max(1e-3, fn_hz)) * 100.0
        status = "FAULT" if sep_pct <= 10.0 else ("WARN" if sep_pct <= 20.0 else "SAFE")
        harmonics.append({
            **h,
            "amplification": amp,
            "responseAmp": h["baseAmp"] * amp,
            "sepPct": sep_pct,
            "status": status,
        })

    harmonics.sort(key=lambda item: item["freqHz"])
    closest = min(harmonics, key=lambda item: item["sepPct"])
    max_harmonic_hz = max(h["freqHz"] for h in harmonics)
    f_max_hz = max(150, math.ceil(max(fn_hz * 1.45, max_harmonic_hz * 1.18) / 50.0) * 50)

    return {
        "ktNmPerRad": kt_nm_per_rad,
        "jEqKgM2": j_eq_kg_m2,
        "jShaftKgM2": j_shaft_kg_m2,
        "dampingRatio": damping_ratio,
        "fnHz": fn_hz,
        "shaftFreqHz": fr,
        "fMaxHz": f_max_hz,
        "harmonics": harmonics,
        "closest": closest,
        "status": closest["status"],
    }


def get_rated_slip(motor: Dict[str, Any]) -> float:
    if motor["mode"] == "ac3":
        return max(0.015, min(0.12, float(motor["slipPct"]) / 100.0))
    return 0.035


def eval_induction_torque_mul(
    speed_frac_of_sync: float,
    rated_slip: float,
    breakdown_mul: float = 2.55,
) -> float:
    """NEMA B / IEC cage induction motor torque multiplier T(n)/T_nom via Kloss + deep-bar boost."""
    s = max(0.0, min(1.0, 1.0 - speed_frac_of_sync))
    if s <= 1e-4:
        return 0.0
    sn = max(0.015, min(0.12, rated_slip))
    kb = max(1.5, breakdown_mul)
    sm = sn * (kb + math.sqrt(kb * kb - 1.0))
    base_kloss = (2.0 * kb) / (s / sm + sm / s)
    deep_bar_progress = max(0.0, (s - sn) / max(0.01, 1.0 - sn))
    locked_rotor_boost = 1.0 + 0.85 * (deep_bar_progress ** 2.2)
    return min(kb * 1.02, base_kloss * locked_rotor_boost)
