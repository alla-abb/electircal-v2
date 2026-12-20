# Rigid Flanged Shaft Coupling Analyzer — Standalone Python Port

A complete, offline, **zero-dependency Python 3.11+** port of the Rigid Flanged Shaft Coupling Analyzer with the exact same engineering calculations (DIN 6885-1 parallel keys, ISO metric bolts, Tresca & von Mises criteria, ISO 286-1 shaft-hub fits, friction-grip slip check, PCC-1 star tightening simulator, 4-channel P31 CRT oscilloscope, Web Audio SFX engine, CSV/JSON/A4 PDF exports) and the exact vintage industrial SCADA steel control cabinet UI.

## Quick Start (Web App)

```bash
python3 python_app/server.py
```

Open `http://127.0.0.1:8000` in your browser. State, saved runs, metrology trials, torque checklist progress, and audio console settings persist automatically in `python_app/data_store.json`.

Options:
- `--host 0.0.0.0` — listen on all interfaces
- `--port 8080` — choose a custom port (or set `PORT` env var)

## Command-Line Usage

```bash
python3 python_app/cli.py --preset lab-rig
python3 python_app/cli.py --preset overloaded-fault --equations
python3 python_app/cli.py --preset heavy-industrial --csv analysis.csv --pdf report.pdf
python3 python_app/cli.py --input backup.json --json
```

## Running Tests

```bash
python3 -m unittest discover -s python_app/tests -v
```

## Project Layout

- `engineering/data.py` — DIN 6885-1 keys, ISO metric bolt tables, material properties, presets
- `engineering/solver.py` — stress, SF, reverse sizing, BOM/inertia, torsional FFT, Kloss curve, CSV exports
- `engineering/reverse_eng.py` — caliper trial statistics, ISO 286-1 fits, mass/magnet matcher, bolt preload/slip, star order
- `engineering/schematics.py` — Section A-A, End View, and ISO 286-1 SVG generators
- `engineering/pdf_report.py` — pure-Python stdlib A4 PDF 1.4 generator (all 7 academic sections)
- `server.py` — multithreaded stdlib HTTP server + REST API + atomic JSON persistence
- `cli.py` — headless CLI analyzer & report exporter
- `static/` — offline HTML/CSS/JS SCADA control cabinet & Web Audio synthesizer
- `tests/test_engineering.py` — unit tests & ephemeral HTTP API tests
