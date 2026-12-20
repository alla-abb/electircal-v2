"""Comprehensive unit and HTTP API tests for the standalone Python port."""

from __future__ import annotations

import copy
import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

from python_app.engineering import (
    PRESETS,
    build_comparison_csv,
    build_csv_export,
    compute_bolt_clamping_and_slip,
    compute_iso_shaft_hub_fit,
    compute_recommended_geometry,
    compute_torsional_spectrum,
    compute_trial_stats,
    create_empty_metrology_state,
    create_initial_state,
    eval_induction_torque_mul,
    evaluate_half_mass_match,
    export_coupling_pdf_bytes,
    format_bolt_clock_label,
    generate_star_order,
    get_rated_slip,
    lookup_din_key,
    nearest_iso_bolt,
    render_cross_section_svg,
    render_end_view_svg,
    render_iso_fit_diagram_svg,
    solve_coupling,
    summarize_run,
)
from python_app.server import create_server


class TestEngineeringCore(unittest.TestCase):
    def test_din_key_and_iso_bolt_lookup(self) -> None:
        self.assertEqual(lookup_din_key(6)["b"], 2)
        self.assertEqual(lookup_din_key(35)["b"], 10)
        self.assertEqual(lookup_din_key(35)["h"], 8)
        self.assertEqual(lookup_din_key(150)["b"], 36)
        self.assertEqual(nearest_iso_bolt(11.3), 12)
        self.assertEqual(nearest_iso_bolt(19.5), 20)

    def test_all_presets_expected_verdicts(self) -> None:
        for preset in PRESETS:
            res = solve_coupling(preset["motor"], preset["geometry"], preset["materials"])
            self.assertEqual(
                res["overallStatus"],
                preset["expectedTag"],
                f"Preset {preset['id']} mismatch: got {res['overallStatus']}",
            )
            self.assertEqual(len(res["stresses"]), 7)
            self.assertEqual(len(res["geometryChecks"]), 7)
            self.assertEqual(len(res["equations"]), 7)
            self.assertEqual(len(res["bom"]), 3)
            self.assertGreater(res["torqueDesignNm"], 0)
            self.assertGreater(res["twistDeg"], 0)
            self.assertGreater(res["totalMassKg"], 0)
            self.assertGreater(res["totalCostUsd"], 0)

    def test_recommended_geometry_produces_safe_design(self) -> None:
        p = PRESETS[3]  # overload-fault
        initial = solve_coupling(p["motor"], p["geometry"], p["materials"])
        rec = compute_recommended_geometry(
            initial["torqueDesignNm"],
            p["motor"],
            p["materials"],
            p["geometry"]["shaftSpanMm"],
        )
        upgraded = solve_coupling(p["motor"], rec, p["materials"])
        self.assertEqual(upgraded["overallStatus"], "SAFE")

    def test_torsional_spectrum_and_kloss_curve(self) -> None:
        st = create_initial_state()
        res = solve_coupling(st["motor"], st["geometry"], st["materials"])
        spec = compute_torsional_spectrum(st["motor"], st["geometry"], res)
        self.assertGreater(spec["fnHz"], 0)
        self.assertEqual(len(spec["harmonics"]), 5)
        sn = get_rated_slip(st["motor"])
        self.assertAlmostEqual(eval_induction_torque_mul(1.0, sn), 0.0, places=6)
        self.assertGreater(eval_induction_torque_mul(0.0, sn), 1.0)
        self.assertGreater(eval_induction_torque_mul(1.0 - sn, sn), 0.8)

    def test_reverse_engineering_helpers(self) -> None:
        stats = compute_trial_stats({"t1": "35.00", "t2": "35.02", "t3": "35.04", "instrument": "micrometer"})
        self.assertEqual(stats["status"], "SAFE")
        self.assertAlmostEqual(stats["mean"], 35.02, places=4)

        fit = compute_iso_shaft_hub_fit(35, "H7/k6")
        self.assertEqual(fit["classification"], "Transition")
        self.assertEqual(fit["bandLabel"], "Ø30–50 mm")

        st = create_initial_state()
        res = solve_coupling(st["motor"], st["geometry"], st["materials"])
        slip = compute_bolt_clamping_and_slip(st["geometry"], st["materials"], res["torqueDesignNm"], 0.2, 0.15)
        self.assertGreater(slip["preloadKn"], 0)
        self.assertGreater(slip["frictionTorqueNm"], 0)

        half_kg = res["bom"][0]["unitMassKg"]
        me = evaluate_half_mass_match(half_kg, half_kg, st["materials"]["hubId"], "ferromagnetic")
        self.assertEqual(me["status"], "MATCH")

        self.assertEqual(generate_star_order(4), [0, 2, 1, 3])
        self.assertEqual(generate_star_order(6), [0, 3, 1, 4, 2, 5])
        self.assertEqual(format_bolt_clock_label(0, 4), "12:00")

    def test_svg_schematics_parse_as_valid_xml(self) -> None:
        st = create_initial_state()
        res = solve_coupling(st["motor"], st["geometry"], st["materials"])
        fit = compute_iso_shaft_hub_fit(st["geometry"]["d"], "H7/k6")
        for svg in (
            render_cross_section_svg(st["geometry"], res, powered=True, print_mode=False),
            render_cross_section_svg(st["geometry"], res, powered=True, print_mode=True),
            render_end_view_svg(st["geometry"], res, powered=True, print_mode=False),
            render_end_view_svg(st["geometry"], res, powered=False, print_mode=False),
            render_iso_fit_diagram_svg(fit, st["geometry"]["d"]),
        ):
            root = ET.fromstring(svg)
            self.assertTrue(root.tag.endswith("svg"))

    def test_csv_and_pure_python_pdf_exports(self) -> None:
        st = create_initial_state()
        res = solve_coupling(st["motor"], st["geometry"], st["materials"])
        csv_txt = build_csv_export(st, res)
        self.assertIn("Overall Verdict", csv_txt)

        run = {
            "id": "r1",
            "label": "Baseline",
            "timestamp": "12:00:00",
            "motor": copy.deepcopy(st["motor"]),
            "geometry": copy.deepcopy(st["geometry"]),
            "materials": copy.deepcopy(st["materials"]),
            "summary": summarize_run(res),
        }
        cmp_csv = build_comparison_csv([run])
        self.assertIn("Baseline", cmp_csv)

        pdf = export_coupling_pdf_bytes(st, res, [run], create_empty_metrology_state(st["geometry"]))
        self.assertTrue(pdf.startswith(b"%PDF-1.4"))
        self.assertTrue(pdf.strip().endswith(b"%%EOF"))
        for heading in (
            b"1. Stress & Safety Factor Analysis",
            b"2. Reverse-Sizing Comparison",
            b"3. Geometry & Clearance Validation Checks",
            b"4. Worked Equations",
            b"5. Bill of Materials & Mass Estimate",
            b"6. Saved Lab Run Comparison",
            b"7. Metrology Log, ISO 286-1 Fits & Physical Verification",
        ):
            self.assertIn(heading, pdf)


class TestHttpServerApi(unittest.TestCase):
    def setUp(self) -> None:
        os.environ["QUIET_HTTP_LOGS"] = "1"
        self.tmpdir = tempfile.TemporaryDirectory()
        self.store_path = Path(self.tmpdir.name) / "test_store.json"
        self.server = create_server("127.0.0.1", 0, store_path=self.store_path)
        self.port = self.server.server_address[1]
        self.base = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)
        self.tmpdir.cleanup()

    def _req(self, method: str, path: str, payload: dict | None = None):
        data = None if payload is None else json.dumps(payload).encode("utf-8")
        headers = {"Content-Type": "application/json"} if data is not None else {}
        req = urllib.request.Request(self.base + path, data=data, headers=headers, method=method)
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status, dict(resp.headers), resp.read()

    def test_static_and_traversal_guard(self) -> None:
        for path in ("/", "/static/styles.css", "/static/sfx.js", "/static/app.js"):
            status, _, body = self._req("GET", path)
            self.assertEqual(status, 200)
            self.assertGreater(len(body), 100)

        with self.assertRaises(urllib.error.HTTPError) as ctx:
            self._req("GET", "/static/../server.py")
        self.assertIn(ctx.exception.code, (403, 404))

    def test_api_lifecycle_and_exports(self) -> None:
        status, _, body = self._req("GET", "/api/health")
        self.assertEqual(status, 200)
        self.assertTrue(json.loads(body)["ok"])

        status, _, body = self._req("GET", "/api/bootstrap")
        self.assertEqual(status, 200)
        boot = json.loads(body)
        self.assertIn("catalog", boot)
        self.assertIn("solved", boot)
        self.assertEqual(boot["solved"]["res"]["overallStatus"], "SAFE")

        # Save modified state
        st = copy.deepcopy(boot["state"])
        st["geometry"]["d"] = 40
        status, _, body = self._req("POST", "/api/state", {"state": st})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["state"]["geometry"]["d"], 40)

        # Recommend
        status, _, body = self._req("POST", "/api/recommend", {"state": st})
        self.assertEqual(status, 200)
        self.assertIn("recommended", json.loads(body))

        # Metrology / Torque / Audio persistence
        met = boot["metrology"]
        met["frictionMu"] = 0.25
        status, _, _ = self._req("POST", "/api/metrology", {"metrology": met})
        self.assertEqual(status, 200)

        tq = boot["torque"]
        tq["activePass"] = 1
        status, _, _ = self._req("POST", "/api/torque", {"torque": tq})
        self.assertEqual(status, 200)

        status, _, body = self._req("POST", "/api/audio", {"audio": {"masterVolume": 0.75}})
        self.assertEqual(status, 200)
        self.assertAlmostEqual(json.loads(body)["audio"]["masterVolume"], 0.75)

        # Run snapshot create & delete
        status, _, body = self._req("POST", "/api/runs", {"state": st, "label": "Test Snapshot"})
        self.assertEqual(status, 201)
        run_id = json.loads(body)["run"]["id"]

        status, _, body = self._req("POST", "/api/export/csv", {"state": st})
        self.assertEqual(status, 200)
        self.assertIn(b"Overall Verdict", body)

        status, _, body = self._req("POST", "/api/export/comparison-csv")
        self.assertEqual(status, 200)
        self.assertIn(b"Test Snapshot", body)

        status, hdrs, body = self._req("POST", "/api/export/pdf", {"state": st})
        self.assertEqual(status, 200)
        self.assertTrue(body.startswith(b"%PDF-1.4"))
        self.assertIn("application/pdf", hdrs.get("Content-Type", ""))

        status, _, body = self._req("DELETE", f"/api/runs/{run_id}")
        self.assertEqual(status, 200)
        self.assertEqual(len(json.loads(body)["savedRuns"]), 0)


if __name__ == "__main__":
    unittest.main()
