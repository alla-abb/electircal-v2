#!/usr/bin/env python3
"""
Zero-dependency Python 3.11+ HTTP server for the Rigid Flanged Shaft Coupling Analyzer.
Serves the complete offline SCADA cabinet UI, REST API endpoints, thread-safe JSON
persistence, SVG schematic generation, CSV exports, and pure-Python A4 PDF reports.

Run:
    python3 python_app/server.py
    python3 python_app/server.py --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

import argparse
import copy
import datetime
import json
import math
import mimetypes
import os
import re
import sys
import threading
import time
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR.parent) not in sys.path:
    sys.path.insert(0, str(BASE_DIR.parent))

from python_app.engineering import (  # noqa: E402
    BOLT_MATERIALS,
    DIN_6885_KEYS,
    FRICTION_OPTIONS,
    HUB_MATERIALS,
    INSTRUMENTS,
    ISO_BOLT_SPECS,
    ISO_METRIC_BOLTS,
    KEY_FITS,
    METROLOGY_DIMS,
    PRESETS,
    SERVICE_CLASSES,
    SHAFT_HUB_FITS,
    SHAFT_MATERIALS,
    SURFACE_FINISHES,
    build_comparison_csv,
    build_csv_export,
    compute_bolt_clamping_and_slip,
    compute_iso_shaft_hub_fit,
    compute_recommended_geometry,
    compute_torsional_spectrum,
    compute_trial_stats,
    create_empty_metrology_state,
    create_initial_state,
    evaluate_half_mass_match,
    export_coupling_pdf_bytes,
    render_cross_section_svg,
    render_end_view_svg,
    render_iso_fit_diagram_svg,
    solve_coupling,
    summarize_run,
)

STATIC_DIR = BASE_DIR / "static"
STORE_PATH = BASE_DIR / "data_store.json"
MAX_BODY_BYTES = 4 * 1024 * 1024  # 4 MB limit

DEFAULT_AUDIO_SETTINGS: Dict[str, float] = {
    "masterVolume": 1.0,
    "humVolume": 1.0,
    "relayResonance": 1.0,
    "alarmPitch": 1.0,
    "crtWarmth": 0.45,
}

_MIME_OVERRIDES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml; charset=utf-8",
    ".png": "image/png",
    ".ico": "image/x-icon",
}


def _slugify(raw: Any) -> str:
    s = re.sub(r"[^a-zA-Z0-9_-]", "_", str(raw or "coupling"))
    return s.strip("_") or "coupling"


def _clamp(v: Any, lo: float, hi: float, fallback: float) -> float:
    try:
        num = float(v)
    except (TypeError, ValueError):
        return fallback
    if not math.isfinite(num):
        return fallback
    return max(lo, min(hi, num))


def _sanitize_audio(raw: Any, base: Optional[Dict[str, float]] = None) -> Dict[str, float]:
    b = dict(DEFAULT_AUDIO_SETTINGS if base is None else base)
    if not isinstance(raw, dict):
        return b
    return {
        "masterVolume": _clamp(raw.get("masterVolume"), 0.0, 1.5, b["masterVolume"]),
        "humVolume": _clamp(raw.get("humVolume"), 0.0, 2.0, b["humVolume"]),
        "relayResonance": _clamp(raw.get("relayResonance"), 0.2, 2.0, b["relayResonance"]),
        "alarmPitch": _clamp(raw.get("alarmPitch"), 0.6, 1.8, b["alarmPitch"]),
        "crtWarmth": _clamp(raw.get("crtWarmth"), 0.0, 1.5, b["crtWarmth"]),
    }


def _valid_app_state(obj: Any) -> bool:
    return (
        isinstance(obj, dict)
        and isinstance(obj.get("motor"), dict)
        and isinstance(obj.get("geometry"), dict)
        and isinstance(obj.get("materials"), dict)
        and isinstance(obj.get("metadata"), dict)
    )


def _default_store() -> Dict[str, Any]:
    init_state = create_initial_state()
    return {
        "state": init_state,
        "savedRuns": [],
        "metrology": create_empty_metrology_state(init_state["geometry"]),
        "torque": {
            "specKey": "",
            "nutFactorId": "dry",
            "activePass": 0,
            "seqErrors": 0,
            "records": {"0": [], "1": [], "2": [], "3": []},
        },
        "audio": dict(DEFAULT_AUDIO_SETTINGS),
    }


class JsonStore:
    """Thread-safe atomic JSON file persistence."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self._lock = threading.Lock()
        self._data = self._load()

    def _load(self) -> Dict[str, Any]:
        defaults = _default_store()
        if not self.path.exists():
            return defaults
        try:
            loaded = json.loads(self.path.read_text(encoding="utf-8"))
            if not isinstance(loaded, dict):
                return defaults
            if _valid_app_state(loaded.get("state")):
                defaults["state"] = loaded["state"]
            if isinstance(loaded.get("savedRuns"), list):
                defaults["savedRuns"] = loaded["savedRuns"]
            if isinstance(loaded.get("metrology"), dict) and isinstance(loaded["metrology"].get("trials"), dict):
                defaults["metrology"] = loaded["metrology"]
            if isinstance(loaded.get("torque"), dict):
                defaults["torque"] = loaded["torque"]
            if isinstance(loaded.get("audio"), dict):
                defaults["audio"] = _sanitize_audio(loaded["audio"])
            return defaults
        except (OSError, json.JSONDecodeError):
            return defaults

    def _save_locked(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self._data, indent=2), encoding="utf-8")
        os.replace(tmp, self.path)

    def snapshot(self) -> Dict[str, Any]:
        with self._lock:
            return copy.deepcopy(self._data)

    def update_state(self, state: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            self._data["state"] = copy.deepcopy(state)
            self._save_locked()
            return copy.deepcopy(self._data["state"])

    def update_metrology(self, metrology: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            self._data["metrology"] = copy.deepcopy(metrology)
            self._save_locked()
            return copy.deepcopy(self._data["metrology"])

    def update_torque(self, torque: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            self._data["torque"] = copy.deepcopy(torque)
            self._save_locked()
            return copy.deepcopy(self._data["torque"])

    def update_audio(self, patch: Dict[str, Any]) -> Dict[str, float]:
        with self._lock:
            updated = _sanitize_audio(patch, self._data.get("audio"))
            self._data["audio"] = updated
            self._save_locked()
            return copy.deepcopy(updated)

    def add_run(self, run: Dict[str, Any]) -> List[Dict[str, Any]]:
        with self._lock:
            self._data["savedRuns"].append(copy.deepcopy(run))
            self._save_locked()
            return copy.deepcopy(self._data["savedRuns"])

    def delete_run(self, run_id: str) -> Tuple[bool, List[Dict[str, Any]]]:
        with self._lock:
            before = len(self._data["savedRuns"])
            self._data["savedRuns"] = [r for r in self._data["savedRuns"] if str(r.get("id")) != run_id]
            changed = len(self._data["savedRuns"]) != before
            if changed:
                self._save_locked()
            return changed, copy.deepcopy(self._data["savedRuns"])

    def import_backup(self, state: Dict[str, Any], saved_runs: Optional[List[Dict[str, Any]]], metrology: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        with self._lock:
            self._data["state"] = copy.deepcopy(state)
            if isinstance(saved_runs, list):
                self._data["savedRuns"] = copy.deepcopy(saved_runs)
            if isinstance(metrology, dict) and isinstance(metrology.get("trials"), dict):
                self._data["metrology"] = copy.deepcopy(metrology)
            self._save_locked()
            return copy.deepcopy(self._data)


def _compute_analysis_bundle(
    state: Dict[str, Any],
    metrology: Dict[str, Any],
    powered: bool = True,
) -> Dict[str, Any]:
    motor = state["motor"]
    geometry = state["geometry"]
    materials = state["materials"]
    res = solve_coupling(motor, geometry, materials)
    spectrum = compute_torsional_spectrum(motor, geometry, res)
    friction_mu = _clamp(metrology.get("frictionMu"), 0.01, 1.0, 0.15)
    slip = compute_bolt_clamping_and_slip(geometry, materials, res["torqueDesignNm"], 0.2, friction_mu)
    fit = compute_iso_shaft_hub_fit(float(geometry["d"]), str(metrology.get("shaftHubFitId", "H7/k6")))

    half_cad_kg = float(res["bom"][0]["unitMassKg"]) if res["bom"] else 0.0
    raw_mass = str(metrology.get("measuredHalfMassKg", "")).strip()
    measured_kg: Optional[float] = None
    if raw_mass:
        try:
            mv = float(raw_mass)
            if math.isfinite(mv):
                measured_kg = mv
        except ValueError:
            measured_kg = None
    mass_eval = evaluate_half_mass_match(
        measured_kg,
        half_cad_kg,
        materials["hubId"],
        str(metrology.get("magnetResponse", "unknown")),
    )

    trials_dict = metrology.get("trials", {}) if isinstance(metrology.get("trials"), dict) else {}
    trial_stats: Dict[str, Any] = {}
    for meta in METROLOGY_DIMS:
        key = meta["key"]
        entry = trials_dict.get(key, {"t1": "", "t2": "", "t3": "", "instrument": meta["defaultInstrument"]})
        trial_stats[key] = compute_trial_stats(entry)

    return {
        "res": res,
        "spectrum": spectrum,
        "slip": slip,
        "isoFit": fit,
        "massEval": mass_eval,
        "trialStats": trial_stats,
        "crossSectionSvg": render_cross_section_svg(geometry, res, powered=powered, print_mode=False),
        "endViewSvg": render_end_view_svg(geometry, res, powered=powered, print_mode=False),
        "crossSectionPrintSvg": render_cross_section_svg(geometry, res, powered=True, print_mode=True),
        "endViewPrintSvg": render_end_view_svg(geometry, res, powered=True, print_mode=True),
        "isoFitSvg": render_iso_fit_diagram_svg(fit, float(geometry["d"])),
    }


def _catalog_payload() -> Dict[str, Any]:
    return {
        "dinKeys": DIN_6885_KEYS,
        "isoBolts": ISO_METRIC_BOLTS,
        "isoBoltSpecs": {str(k): v for k, v in ISO_BOLT_SPECS.items()},
        "shaftMaterials": SHAFT_MATERIALS,
        "hubMaterials": HUB_MATERIALS,
        "boltMaterials": BOLT_MATERIALS,
        "serviceClasses": SERVICE_CLASSES,
        "presets": PRESETS,
        "instruments": INSTRUMENTS,
        "metrologyDims": METROLOGY_DIMS,
        "shaftHubFits": SHAFT_HUB_FITS,
        "keyFits": KEY_FITS,
        "surfaceFinishes": SURFACE_FINISHES,
        "frictionOptions": FRICTION_OPTIONS,
        "defaultAudio": DEFAULT_AUDIO_SETTINGS,
    }


def make_handler(store: JsonStore):
    class CouplingRequestHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt: str, *args: Any) -> None:
            if os.environ.get("QUIET_HTTP_LOGS") == "1":
                return
            sys.stderr.write(f"[{self.log_date_time_string()}] {fmt % args}\n")

        def _send_bytes(
            self,
            status: int,
            body: bytes,
            content_type: str,
            extra_headers: Optional[Dict[str, str]] = None,
        ) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "no-store")
            if extra_headers:
                for k, v in extra_headers.items():
                    self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def _send_json(self, status: int, payload: Any) -> None:
            data = json.dumps(payload, separators=(",", ":")).encode("utf-8")
            self._send_bytes(status, data, "application/json; charset=utf-8")

        def _read_json(self) -> Tuple[Optional[Any], Optional[str]]:
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                return None, "Invalid Content-Length header"
            if length < 0 or length > MAX_BODY_BYTES:
                return None, "Request body exceeds allowed size"
            if length == 0:
                return {}, None
            raw = self.rfile.read(length)
            try:
                return json.loads(raw.decode("utf-8")), None
            except (UnicodeDecodeError, json.JSONDecodeError):
                return None, "Malformed JSON payload"

        def _serve_static(self, rel_path: str) -> None:
            clean_rel = rel_path.lstrip("/")
            if not clean_rel:
                clean_rel = "index.html"
            target = (STATIC_DIR / clean_rel).resolve()
            static_root = STATIC_DIR.resolve()
            if not (target == static_root or static_root in target.parents):
                self._send_json(HTTPStatus.FORBIDDEN, {"error": "Forbidden path"})
                return
            if not target.is_file():
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})
                return
            ctype = _MIME_OVERRIDES.get(
                target.suffix.lower(),
                mimetypes.guess_type(str(target))[0] or "application/octet-stream",
            )
            self._send_bytes(HTTPStatus.OK, target.read_bytes(), ctype)

        def do_GET(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path

            if path == "/" or path == "/index.html":
                self._serve_static("index.html")
                return
            if path.startswith("/static/"):
                self._serve_static(path[len("/static/"):])
                return
            if path == "/favicon.ico":
                self._send_bytes(HTTPStatus.NO_CONTENT, b"", "image/x-icon")
                return
            if path == "/api/health":
                self._send_json(HTTPStatus.OK, {"ok": True, "service": "rigid-flanged-coupling-analyzer"})
                return
            if path == "/api/bootstrap":
                snap = store.snapshot()
                solved = _compute_analysis_bundle(snap["state"], snap["metrology"], powered=True)
                self._send_json(
                    HTTPStatus.OK,
                    {
                        **snap,
                        "catalog": _catalog_payload(),
                        "solved": solved,
                    },
                )
                return

            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Unknown endpoint"})

        def do_POST(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path
            body, err = self._read_json()
            if err:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": err})
                return
            if not isinstance(body, dict):
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Expected JSON object"})
                return

            try:
                if path == "/api/solve":
                    snap = store.snapshot()
                    state = body.get("state") if _valid_app_state(body.get("state")) else snap["state"]
                    metrology = body.get("metrology") if isinstance(body.get("metrology"), dict) else snap["metrology"]
                    powered = bool(body.get("powered", True))
                    bundle = _compute_analysis_bundle(state, metrology, powered=powered)
                    self._send_json(HTTPStatus.OK, bundle)
                    return

                if path == "/api/recommend":
                    snap = store.snapshot()
                    state = body.get("state") if _valid_app_state(body.get("state")) else snap["state"]
                    motor = body.get("motor") if isinstance(body.get("motor"), dict) else state["motor"]
                    materials = body.get("materials") if isinstance(body.get("materials"), dict) else state["materials"]
                    geometry = body.get("geometry") if isinstance(body.get("geometry"), dict) else state["geometry"]
                    res = solve_coupling(motor, geometry, materials)
                    span = float(body.get("currentShaftSpanMm", geometry.get("shaftSpanMm", 500)))
                    rec = compute_recommended_geometry(res["torqueDesignNm"], motor, materials, span)
                    self._send_json(HTTPStatus.OK, {"recommended": rec})
                    return

                if path == "/api/state":
                    candidate = body.get("state", body)
                    if not _valid_app_state(candidate):
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid coupling state"})
                        return
                    saved = store.update_state(candidate)
                    snap = store.snapshot()
                    powered = bool(body.get("powered", True))
                    solved = _compute_analysis_bundle(saved, snap["metrology"], powered=powered)
                    self._send_json(HTTPStatus.OK, {"state": saved, "solved": solved})
                    return

                if path == "/api/metrology":
                    metrology = body.get("metrology", body)
                    if not isinstance(metrology, dict) or not isinstance(metrology.get("trials"), dict):
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid metrology payload"})
                        return
                    saved = store.update_metrology(metrology)
                    snap = store.snapshot()
                    solved = _compute_analysis_bundle(snap["state"], saved, powered=True)
                    self._send_json(HTTPStatus.OK, {"metrology": saved, "solved": solved})
                    return

                if path == "/api/torque":
                    torque = body.get("torque", body)
                    if not isinstance(torque, dict):
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid torque payload"})
                        return
                    saved = store.update_torque(torque)
                    self._send_json(HTTPStatus.OK, {"torque": saved})
                    return

                if path == "/api/audio":
                    patch = body.get("audio", body)
                    saved = store.update_audio(patch if isinstance(patch, dict) else {})
                    self._send_json(HTTPStatus.OK, {"audio": saved})
                    return

                if path == "/api/runs":
                    snap = store.snapshot()
                    state = body.get("state") if _valid_app_state(body.get("state")) else snap["state"]
                    res = solve_coupling(state["motor"], state["geometry"], state["materials"])
                    label = str(body.get("label", "")).strip() or f"Lab Run #{len(snap['savedRuns']) + 1}"
                    run = {
                        "id": f"{int(time.time() * 1000)}-{os.urandom(2).hex()}",
                        "label": label,
                        "timestamp": datetime.datetime.now().strftime("%H:%M:%S"),
                        "motor": copy.deepcopy(state["motor"]),
                        "geometry": copy.deepcopy(state["geometry"]),
                        "materials": copy.deepcopy(state["materials"]),
                        "summary": summarize_run(res),
                    }
                    runs = store.add_run(run)
                    self._send_json(HTTPStatus.CREATED, {"run": run, "savedRuns": runs})
                    return

                if path == "/api/import":
                    imp_state = body.get("state")
                    if not _valid_app_state(imp_state):
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON backup — missing state"})
                        return
                    imp_runs = body.get("savedRuns") if isinstance(body.get("savedRuns"), list) else None
                    imp_met = body.get("metrology") if isinstance(body.get("metrology"), dict) else None
                    updated = store.import_backup(imp_state, imp_runs, imp_met)
                    solved = _compute_analysis_bundle(updated["state"], updated["metrology"], powered=True)
                    self._send_json(HTTPStatus.OK, {**updated, "solved": solved})
                    return

                if path == "/api/export/csv":
                    snap = store.snapshot()
                    state = body.get("state") if _valid_app_state(body.get("state")) else snap["state"]
                    res = solve_coupling(state["motor"], state["geometry"], state["materials"])
                    csv_txt = build_csv_export(state, res)
                    slug = _slugify(state["metadata"].get("sampleId"))
                    self._send_bytes(
                        HTTPStatus.OK,
                        csv_txt.encode("utf-8"),
                        "text/csv; charset=utf-8",
                        {"Content-Disposition": f'attachment; filename="{slug}_analysis.csv"'},
                    )
                    return

                if path == "/api/export/comparison-csv":
                    snap = store.snapshot()
                    runs = body.get("savedRuns") if isinstance(body.get("savedRuns"), list) else snap["savedRuns"]
                    csv_txt = build_comparison_csv(runs)
                    self._send_bytes(
                        HTTPStatus.OK,
                        csv_txt.encode("utf-8"),
                        "text/csv; charset=utf-8",
                        {"Content-Disposition": 'attachment; filename="coupling_run_comparison.csv"'},
                    )
                    return

                if path == "/api/export/pdf":
                    snap = store.snapshot()
                    state = body.get("state") if _valid_app_state(body.get("state")) else snap["state"]
                    runs = body.get("savedRuns") if isinstance(body.get("savedRuns"), list) else snap["savedRuns"]
                    metrology = body.get("metrology") if isinstance(body.get("metrology"), dict) else snap["metrology"]
                    res = solve_coupling(state["motor"], state["geometry"], state["materials"])
                    pdf_bytes = export_coupling_pdf_bytes(state, res, runs, metrology)
                    slug = _slugify(state["metadata"].get("sampleId"))
                    filename = f"{slug}_coupling_report.pdf"
                    self._send_bytes(
                        HTTPStatus.OK,
                        pdf_bytes,
                        "application/pdf",
                        {
                            "Content-Disposition": f'attachment; filename="{filename}"',
                            "X-Report-Filename": filename,
                        },
                    )
                    return

                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Unknown endpoint"})
            except Exception as exc:
                self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": f"Calculation error: {exc}"})

        def do_DELETE(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path.startswith("/api/runs/"):
                run_id = urllib.parse.unquote(parsed.path[len("/api/runs/"):]).strip()
                if not run_id:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Missing run id"})
                    return
                deleted, runs = store.delete_run(run_id)
                if not deleted:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "Run not found"})
                    return
                self._send_json(HTTPStatus.OK, {"deleted": run_id, "savedRuns": runs})
                return
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Unknown endpoint"})

    return CouplingRequestHandler


def create_server(host: str = "127.0.0.1", port: int = 8000, store_path: Optional[Path] = None) -> ThreadingHTTPServer:
    store = JsonStore(store_path or STORE_PATH)
    handler = make_handler(store)
    return ThreadingHTTPServer((host, port), handler)


def main() -> None:
    parser = argparse.ArgumentParser(description="Rigid Flanged Shaft Coupling Analyzer (Python Server)")
    parser.add_argument("--host", default=os.environ.get("HOST", "127.0.0.1"), help="Bind host (default 127.0.0.1)")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8000")), help="Bind port (default 8000)")
    args = parser.parse_args()

    server = create_server(args.host, args.port)
    actual_host, actual_port = server.server_address[:2]
    print(f"Rigid Flanged Shaft Coupling Analyzer (Python) listening at http://{actual_host}:{actual_port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
