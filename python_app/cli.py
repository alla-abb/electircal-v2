#!/usr/bin/env python3
"""
Command-line runner for the Rigid Flanged Shaft Coupling Analyzer (Python port).

Examples:
    python3 python_app/cli.py --preset lab-rig
    python3 python_app/cli.py --preset overloaded-fault --equations
    python3 python_app/cli.py --preset lab-rig --csv report.csv --pdf report.pdf
    python3 python_app/cli.py --input my_backup.json --json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Dict

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR.parent) not in sys.path:
    sys.path.insert(0, str(BASE_DIR.parent))

from python_app.engineering import (  # noqa: E402
    PRESETS,
    build_csv_export,
    create_empty_metrology_state,
    create_initial_state,
    export_coupling_pdf_bytes,
    solve_coupling,
)


def _load_state(preset_id: str, input_path: str | None) -> Dict[str, Any]:
    if input_path:
        raw = json.loads(Path(input_path).read_text(encoding="utf-8"))
        if "state" in raw and isinstance(raw["state"], dict):
            return raw["state"]
        return raw
    state = create_initial_state()
    if preset_id:
        match = next((p for p in PRESETS if p["id"] == preset_id), None)
        if not match:
            valid = ", ".join(p["id"] for p in PRESETS)
            raise SystemExit(f"Unknown preset '{preset_id}'. Valid presets: {valid}")
        state["presetId"] = match["id"]
        state["motor"] = dict(match["motor"])
        state["geometry"] = dict(match["geometry"])
        state["materials"] = dict(match["materials"])
    return state


def main() -> None:
    parser = argparse.ArgumentParser(description="Rigid Flanged Shaft Coupling Analyzer CLI")
    parser.add_argument("--preset", default="lab-rig", help="Preset ID (lab-rig, heavy-industrial, brittle-warn, overloaded-fault)")
    parser.add_argument("--input", help="Optional path to exported JSON backup or state file")
    parser.add_argument("--equations", action="store_true", help="Print worked step-by-step equations")
    parser.add_argument("--json", action="store_true", dest="as_json", help="Output full solver result as JSON")
    parser.add_argument("--csv", help="Write CSV engineering report to path")
    parser.add_argument("--pdf", help="Write A4 PDF engineering report to path")
    args = parser.parse_args()

    state = _load_state(args.preset, args.input)
    res = solve_coupling(state["motor"], state["geometry"], state["materials"])

    if args.csv:
        Path(args.csv).write_text(build_csv_export(state, res), encoding="utf-8")
        print(f"Wrote CSV report -> {args.csv}")

    if args.pdf:
        metrology = create_empty_metrology_state(state["geometry"])
        Path(args.pdf).write_bytes(export_coupling_pdf_bytes(state, res, [], metrology))
        print(f"Wrote PDF report -> {args.pdf}")

    if args.as_json:
        print(json.dumps(res, indent=2))
        return

    g = state["geometry"]
    print(f"=== Rigid Flanged Shaft Coupling Analyzer ({state['presetId']}) ===")
    print(f"Verdict     : {res['overallStatus']}  (Min SF = {res['minSF']:.2f}, Faults={res['faultCount']}, Warns={res['warnCount']})")
    print(f"Power/Speed : {res['powerOutKw']:.2f} kW @ {res['speedRpm']:.0f} rpm  (ω = {res['omegaRadS']:.2f} rad/s)")
    print(f"Torque      : T_nom = {res['torqueNomNm']:.2f} N·m | T_d = {res['torqueDesignNm']:.2f} N·m | Max Allow = {res['maxAllowableTorqueNm']:.1f} N·m")
    print(f"Twist Angle : {res['twistDeg']:.3f}° ({res['twistDegPerM']:.3f} °/m)")
    print(f"Geometry    : d={g['d']} dh={g['dh']} lh={g['lh']} Dbc={g['Dbc']} Do={g['Do']} tf={g['tf']} ts={g['ts']} | {g['n']}×M{g['db']}")
    print(f"DIN Key     : {res['activeKey']['b']}×{res['activeKey']['h']}×{g['Lk']} mm | Mass = {res['totalMassKg']:.3f} kg | Est Cost = ${res['totalCostUsd']:.2f}")
    print("\nComponent Stresses:")
    for s in res["stresses"]:
        print(
            f"  - {s['component']:<12} {s['mode']:<22} {s['stressMpa']:7.2f} MPa  "
            f"SF_T={s['sfTresca']:5.2f}  SF_vM={s['sfVonMises']:5.2f}  [{s['status']}]"
        )
    print("\nGeometry & Clearance Checks:")
    for chk in res["geometryChecks"]:
        print(f"  - {chk['name']:<32} {chk['measuredLabel']:>10}  (req {chk['requirementLabel']})  [{chk['status']}]")

    if args.equations:
        print("\nWorked Equations:")
        for eq in res["equations"]:
            print(f"\n[{eq['section']}] {eq['title']}")
            print(f"  {eq['symbolic']}")
            print(f"  {eq['substituted']}")
            print(f"  => {eq['result']}")


if __name__ == "__main__":
    main()
