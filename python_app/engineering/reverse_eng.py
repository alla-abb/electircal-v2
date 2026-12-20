"""
Reverse-engineering metrology trials, ISO 286-1 shaft-hub fits, surface finish,
flange interface friction-grip & bolt preload slip check, material density / mass
matcher, and adaptive N-bolt star tightening sequence generator.
Direct Python port of src/engineering/reverseEng.ts.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional

from .data import BOLT_MATERIALS, HUB_MATERIALS, ISO_BOLT_SPECS

METROLOGY_STORAGE_KEY = "rfc_analyzer_metrology_v1"

INSTRUMENTS: List[Dict[str, Any]] = [
    {"id": "caliper",    "label": "Vernier Caliper (±0.02 mm)",        "shortLabel": "Caliper", "resolutionMm": 0.02},
    {"id": "micrometer", "label": "Digital Micrometer (±0.005 mm)",   "shortLabel": "Micro",   "resolutionMm": 0.005},
    {"id": "bore-gauge", "label": "Telescoping Bore Gauge (±0.01 mm)", "shortLabel": "Bore",   "resolutionMm": 0.01},
    {"id": "rule",       "label": "Steel Rule (±0.50 mm)",            "shortLabel": "Rule",    "resolutionMm": 0.5},
]

METROLOGY_DIMS: List[Dict[str, Any]] = [
    {"key": "d",   "label": "Shaft Diameter",      "symbol": "d",   "defaultInstrument": "micrometer"},
    {"key": "dh",  "label": "Hub Outer Dia.",      "symbol": "dh",  "defaultInstrument": "caliper"},
    {"key": "lh",  "label": "Hub Length (half)",   "symbol": "lh",  "defaultInstrument": "caliper"},
    {"key": "Dbc", "label": "Bolt Circle Dia.",    "symbol": "Dbc", "defaultInstrument": "caliper"},
    {"key": "Do",  "label": "Flange Outer Dia.",   "symbol": "Do",  "defaultInstrument": "caliper"},
    {"key": "tf",  "label": "Flange Web Thick.",   "symbol": "tf",  "defaultInstrument": "caliper"},
    {"key": "ts",  "label": "Shroud Rim Thick.",   "symbol": "ts",  "defaultInstrument": "caliper"},
    {"key": "db",  "label": "Bolt Nominal Dia.",   "symbol": "db",  "defaultInstrument": "micrometer", "isIntegerIso": True},
    {"key": "Lk",  "label": "Key Engagement Len.", "symbol": "Lk",  "defaultInstrument": "caliper"},
]

ISO_286_TABLE: List[Dict[str, Any]] = [
    {"dMin": 6,   "dMax": 10,  "H7": [0, 15], "g6": [-14, -5],  "h6": [-9, 0],  "k6": [1, 10],  "m6": [6, 15],  "p6": [15, 24]},
    {"dMin": 10,  "dMax": 18,  "H7": [0, 18], "g6": [-17, -6],  "h6": [-11, 0], "k6": [1, 12],  "m6": [7, 18],  "p6": [18, 29]},
    {"dMin": 18,  "dMax": 30,  "H7": [0, 21], "g6": [-20, -7],  "h6": [-13, 0], "k6": [2, 15],  "m6": [8, 21],  "p6": [22, 35]},
    {"dMin": 30,  "dMax": 50,  "H7": [0, 25], "g6": [-25, -9],  "h6": [-16, 0], "k6": [2, 18],  "m6": [9, 25],  "p6": [26, 42]},
    {"dMin": 50,  "dMax": 80,  "H7": [0, 30], "g6": [-29, -10], "h6": [-19, 0], "k6": [2, 21],  "m6": [11, 30], "p6": [32, 51]},
    {"dMin": 80,  "dMax": 120, "H7": [0, 35], "g6": [-34, -12], "h6": [-22, 0], "k6": [3, 25],  "m6": [13, 35], "p6": [37, 59]},
    {"dMin": 120, "dMax": 180, "H7": [0, 40], "g6": [-39, -14], "h6": [-25, 0], "k6": [3, 28],  "m6": [15, 40], "p6": [43, 68]},
]

SHAFT_HUB_FITS: List[Dict[str, str]] = [
    {"id": "H7/g6", "name": "H7/g6 · Precision Sliding",  "desc": "Removable coupling hubs with easy slip assembly",          "shaftGrade": "g6"},
    {"id": "H7/h6", "name": "H7/h6 · Close Locating",     "desc": "Snug hand-assembly clearance fit, accurate concentricity", "shaftGrade": "h6"},
    {"id": "H7/k6", "name": "H7/k6 · Transition (Std)",   "desc": "Standard keyed rigid coupling fit, minimal backlash",      "shaftGrade": "k6"},
    {"id": "H7/m6", "name": "H7/m6 · Tight Transition",   "desc": "Light press / heated hub fit for reversing loads",         "shaftGrade": "m6"},
    {"id": "H7/p6", "name": "H7/p6 · Press Interference", "desc": "Heavy-duty interference fit for high shock torque",        "shaftGrade": "p6"},
]

KEY_FITS: List[Dict[str, str]] = [
    {"id": "JS9/h9", "label": "JS9/h9 · Normal Key Fit",   "desc": "Balanced fit for general-purpose drives"},
    {"id": "N9/h9",  "label": "N9/h9 · Tight / Reversing", "desc": "Interference side-fit for shock & bidirectional torque"},
    {"id": "D10/h9", "label": "D10/h9 · Free Sliding",     "desc": "Easy disassembly, non-reversing uniform loads"},
]

SURFACE_FINISHES: List[Dict[str, Any]] = [
    {"raUm": 0.4, "label": "Ra 0.4 µm · Ground",          "process": "Fine cylindrical grinding (bearing seats)"},
    {"raUm": 0.8, "label": "Ra 0.8 µm · Precision Turn",  "process": "Finish turning / reamed bores (H7)"},
    {"raUm": 1.6, "label": "Ra 1.6 µm · Fine Machined",   "process": "Standard shaft & mating flange faces"},
    {"raUm": 3.2, "label": "Ra 3.2 µm · Medium Machined", "process": "General hub OD / keyway sides"},
    {"raUm": 6.3, "label": "Ra 6.3 µm · Rough / Cast-Face", "process": "Non-mating exterior / protective shroud"},
]

FRICTION_OPTIONS: List[Dict[str, Any]] = [
    {"id": "oiled",   "label": "Lightly Oiled (μ = 0.10)", "desc": "Machined steel/iron faces with residual oil film",  "mu": 0.10},
    {"id": "dry",     "label": "Dry Machined (μ = 0.15)",  "desc": "Clean, dry turned cast iron or steel mating faces", "mu": 0.15},
    {"id": "blasted", "label": "Grit-Blasted (μ = 0.25)",  "desc": "Prepared high-friction faying surfaces",            "mu": 0.25},
]


def _js_round(val: float) -> int:
    return int(math.floor(val + 0.5))


def compute_trial_stats(entry: Dict[str, Any]) -> Dict[str, Any]:
    inst = next((i for i in INSTRUMENTS if i["id"] == entry.get("instrument")), INSTRUMENTS[0])
    vals: List[float] = []
    for k in ("t1", "t2", "t3"):
        s = str(entry.get(k, "")).strip()
        if s == "":
            continue
        try:
            v = float(s)
        except ValueError:
            continue
        if math.isfinite(v) and v > 0:
            vals.append(v)

    if not vals:
        return {
            "count": 0,
            "mean": None,
            "spread": None,
            "uncertainty": None,
            "resMm": inst["resolutionMm"],
            "status": "EMPTY",
        }

    mean = sum(vals) / len(vals)
    spread = (max(vals) - min(vals)) if len(vals) > 1 else 0.0
    half_range = spread / 2.0
    uncertainty = math.sqrt(half_range * half_range + inst["resolutionMm"] ** 2)
    rel_spread_pct = (spread / max(0.1, mean)) * 100.0

    status = "SAFE"
    if spread > 0.5 or rel_spread_pct > 1.5:
        status = "FAULT"
    elif spread > 0.15 or rel_spread_pct > 0.5:
        status = "WARN"

    return {
        "count": len(vals),
        "mean": mean,
        "spread": spread,
        "uncertainty": uncertainty,
        "resMm": inst["resolutionMm"],
        "status": status,
    }


def compute_iso_shaft_hub_fit(d_mm: float, fit_id: str) -> Dict[str, Any]:
    clamped = max(6.0, min(180.0, float(d_mm)))
    row = ISO_286_TABLE[-1]
    for i, r in enumerate(ISO_286_TABLE):
        if i == 0:
            if r["dMin"] <= clamped <= r["dMax"]:
                row = r
                break
        else:
            if r["dMin"] < clamped <= r["dMax"]:
                row = r
                break

    opt = next((f for f in SHAFT_HUB_FITS if f["id"] == fit_id), SHAFT_HUB_FITS[2])
    hole_ei, hole_es = row["H7"]
    shaft_ei, shaft_es = row[opt["shaftGrade"]]
    min_clearance_um = hole_ei - shaft_es
    max_clearance_um = hole_es - shaft_ei

    if min_clearance_um >= 0:
        classification = "Clearance"
    elif max_clearance_um <= 0:
        classification = "Interference"
    else:
        classification = "Transition"

    return {
        "fitId": fit_id,
        "bandLabel": f"Ø{row['dMin']}–{row['dMax']} mm",
        "holeEI": hole_ei,
        "holeES": hole_es,
        "shaftei": shaft_ei,
        "shaftes": shaft_es,
        "minClearanceUm": min_clearance_um,
        "maxClearanceUm": max_clearance_um,
        "classification": classification,
    }


def compute_bolt_clamping_and_slip(
    geometry: Dict[str, Any],
    materials: Dict[str, Any],
    torque_design_nm: float,
    nut_factor_k: float = 0.2,
    friction_mu: float = 0.15,
) -> Dict[str, Any]:
    db_val = geometry["db"]
    db_int = int(db_val) if float(db_val).is_integer() else -1
    bolt_spec = ISO_BOLT_SPECS.get(db_int, ISO_BOLT_SPECS[12])
    bolt_mat = next((b for b in BOLT_MATERIALS if b["id"] == materials["boltId"]), BOLT_MATERIALS[2])
    n_bolts = max(2, _js_round(float(geometry["n"])))

    # ISO 898-1: proof stress ≈ 0.90 × Sy, reusable target preload = 70% of proof load
    proof_stress_mpa = 0.9 * bolt_mat["sy"]
    preload_force_n = 0.7 * proof_stress_mpa * bolt_spec["stressArea"]
    preload_kn = preload_force_n / 1000.0
    total_clamp_kn = preload_kn * n_bolts
    target_torque_nm = nut_factor_k * preload_force_n * (float(geometry["db"]) / 1000.0)

    # Flange-face friction-grip torque capacity: T_fric = μ · n · F_i · (D_bc / 2)
    friction_torque_nm = friction_mu * n_bolts * preload_force_n * (float(geometry["Dbc"]) / 2000.0)
    slip_sf = friction_torque_nm / max(1e-3, float(torque_design_nm))
    status = "SAFE" if slip_sf >= 1.25 else ("WARN" if slip_sf >= 0.9 else "FAULT")

    return {
        "nBolts": n_bolts,
        "boltDiaMm": geometry["db"],
        "stressAreaMm2": bolt_spec["stressArea"],
        "boltClassId": bolt_mat["id"],
        "proofStressMpa": proof_stress_mpa,
        "preloadForceN": preload_force_n,
        "preloadKn": preload_kn,
        "totalClampKn": total_clamp_kn,
        "targetTorqueNm": target_torque_nm,
        "frictionMu": friction_mu,
        "frictionTorqueNm": friction_torque_nm,
        "slipSF": slip_sf,
        "status": status,
    }


def evaluate_half_mass_match(
    measured_half_kg: Optional[float],
    theoretical_half_kg: float,
    selected_hub_id: str,
    magnet: str,
) -> Dict[str, Any]:
    selected_mat = next((m for m in HUB_MATERIALS if m["id"] == selected_hub_id), HUB_MATERIALS[1])
    base_volume_m3 = theoretical_half_kg / max(1.0, selected_mat["density"])

    ranked: List[Dict[str, Any]] = []
    for mat in HUB_MATERIALS:
        predicted_half_kg = base_volume_m3 * mat["density"]
        if measured_half_kg is not None and predicted_half_kg > 0:
            delta_pct = ((measured_half_kg - predicted_half_kg) / predicted_half_kg) * 100.0
        else:
            delta_pct = 0.0
        magnetic = mat["id"] != "al6061"
        ranked.append({
            "material": mat,
            "predictedHalfKg": predicted_half_kg,
            "deltaPct": delta_pct,
            "magnetic": magnetic,
        })

    if measured_half_kg is None or not math.isfinite(measured_half_kg) or measured_half_kg <= 0:
        return {"status": "EMPTY", "deltaPct": None, "bestMatches": ranked}

    def sort_key(row: Dict[str, Any]) -> float:
        pen = 0.0
        if magnet != "unknown":
            if (magnet == "ferromagnetic") != row["magnetic"]:
                pen = 25.0
        return abs(row["deltaPct"]) + pen

    ranked.sort(key=sort_key)

    sel_delta_pct = (
        ((measured_half_kg - theoretical_half_kg) / theoretical_half_kg) * 100.0
        if theoretical_half_kg > 0
        else 0.0
    )
    abs_delta = abs(sel_delta_pct)
    mag_conflict = magnet != "unknown" and ((magnet == "ferromagnetic") != (selected_mat["id"] != "al6061"))

    if abs_delta <= 5.0 and not mag_conflict:
        status = "MATCH"
    elif abs_delta <= 10.0 and not mag_conflict:
        status = "WARN"
    else:
        status = "MISMATCH"

    return {"status": status, "deltaPct": sel_delta_pct, "bestMatches": ranked}


def generate_star_order(n: int) -> List[int]:
    count = max(3, min(12, _js_round(float(n))))
    if count == 3:
        return [0, 1, 2]
    if count == 4:
        return [0, 2, 1, 3]
    if count == 6:
        return [0, 3, 1, 4, 2, 5]
    if count == 8:
        return [0, 4, 2, 6, 1, 5, 3, 7]
    if count == 10:
        return [0, 5, 2, 7, 4, 9, 1, 6, 3, 8]
    if count == 12:
        return [0, 6, 3, 9, 1, 7, 4, 10, 2, 8, 5, 11]

    order: List[int] = []
    used = set()
    half = count // 2
    cur = 0
    for _ in range(count):
        while cur in used:
            cur = (cur + 1) % count
        order.append(cur)
        used.add(cur)
        opp = (cur + half) % count
        if opp not in used and len(order) < count:
            order.append(opp)
            used.add(opp)
        cur = (cur + max(1, count // 4)) % count
        if len(order) >= count:
            break
    return order[:count]


def format_bolt_clock_label(index: int, count: int) -> str:
    deg = _js_round((index * 360.0) / count)
    if count == 8:
        return ["12:00", "1:30", "3:00", "4:30", "6:00", "7:30", "9:00", "10:30"][index]
    if count == 4:
        return ["12:00", "3:00", "6:00", "9:00"][index]
    if count == 6:
        return ["12:00", "2:00", "4:00", "6:00", "8:00", "10:00"][index]
    if count == 12:
        return f"{12 if index == 0 else index}:00"
    return f"{deg}°"


def create_empty_metrology_state(geometry: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    trials: Dict[str, Dict[str, str]] = {}
    for meta in METROLOGY_DIMS:
        key = meta["key"]
        seed = str(geometry[key]) if geometry and key in geometry else ""
        trials[key] = {
            "t1": seed,
            "t2": "",
            "t3": "",
            "instrument": meta["defaultInstrument"],
        }
    return {
        "trials": trials,
        "shaftHubFitId": "H7/k6",
        "keyFitId": "JS9/h9",
        "surfaceRaUm": 1.6,
        "frictionMu": 0.15,
        "measuredHalfMassKg": "",
        "magnetResponse": "ferromagnetic",
        "visualNotes": "",
    }
