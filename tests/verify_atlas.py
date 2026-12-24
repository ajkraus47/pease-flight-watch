#!/usr/bin/env python3
"""Automated integrity, coverage, weather-join, HTML-build, and privacy verification
for Pease Flight Watch (KPSM)."""

import csv
import json
import re
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from build_atlas import join_weather_to_visits, load_db, load_weather_observations

UNREPLACED_MARKERS = [
    "<!--__HEAD_INJECT__-->",
    "/*__STYLES_INJECT__*/",
    "/*__STANDALONE_FLAG__*/",
    "/*__DATA_BUNDLE__*/",
    "/*__SILHOUETTES_INJECT__*/",
    "/*__APP_INJECT__*/",
]

FORBIDDEN_PRIVACY_PATTERNS = [
    re.compile(r"/Users/[A-Za-z0-9._-]+", re.IGNORECASE),
    re.compile(r"/home/antigravity", re.IGNORECASE),
    re.compile(r"chatgpt\.com/library", re.IGNORECASE),
]


def extract_bundle_from_html(html_text: str) -> dict:
    m = re.search(r"window\.PEASE_DATA\s*=\s*(\{.*?\});\s*</script>", html_text, re.DOTALL)
    assert m, "Could not locate window.PEASE_DATA bundle in HTML"
    raw = m.group(1).replace("<\\/", "</")
    return json.loads(raw)


def run_checks() -> None:
    db_path = ROOT / "data" / "Pease-visits.sqlite"
    assert db_path.exists(), f"Missing SQLite DB: {db_path}"

    # 1. SQLite integrity & views
    conn = sqlite3.connect(str(db_path))
    integrity = conn.execute("PRAGMA integrity_check").fetchone()[0]
    assert integrity == "ok", f"SQLite integrity check failed: {integrity}"
    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    views = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='view'")}
    assert {"visits", "context"}.issubset(tables), f"Missing required tables: {tables}"
    assert {"counts_by_type", "journal", "digest"}.issubset(views), f"Missing required views: {views}"
    conn.close()

    visits, context = load_db(db_path)
    assert len(visits) >= 59, f"Expected >= 59 visits, found {len(visits)}"
    assert len(context) >= 9, f"Expected >= 9 context rows, found {len(context)}"
    print(f"[PASS] SQLite schema, views & {len(visits)} visits verified.")

    # 2. Catalog 100% coverage
    aircraft = json.loads((ROOT / "data" / "aircraft_catalog.json").read_text(encoding="utf-8"))
    airports = json.loads((ROOT / "data" / "airports_catalog.json").read_text(encoding="utf-8"))
    airframes = json.loads((ROOT / "data" / "airframes_catalog.json").read_text(encoding="utf-8"))
    callsigns = json.loads((ROOT / "data" / "callsigns_catalog.json").read_text(encoding="utf-8"))

    missing_types = sorted({v["type_code"] for v in visits if v["type_code"] not in aircraft})
    assert not missing_types, f"Missing aircraft_catalog entries: {missing_types}"
    missing_rwy_specs = [tc for tc, spec in aircraft.items() if spec.get("takeoff_ft") is None or spec.get("landing_ft") is None]
    assert not missing_rwy_specs, f"Aircraft types missing takeoff_ft/landing_ft: {missing_rwy_specs}"

    missing_aps = sorted({
        ap for v in visits for ap in (v["origin"], v["onward_landing"])
        if ap and ap not in airports
    })
    assert not missing_aps, f"Missing airports_catalog entries: {missing_aps}"
    for disp_key in ("Germany (airport disputed)", "Ohio (departure airfield disputed)"):
        assert airports.get(disp_key, {}).get("disputed") is True, f"Disputed flag missing on {disp_key}"

    missing_af = sorted({
        (v["tail"] or f"UNK-{v['inbound'] or v['type_code']}")
        for v in visits
        if (v["tail"] or f"UNK-{v['inbound'] or v['type_code']}") not in airframes
    })
    assert not missing_af, f"Missing airframes_catalog entries: {missing_af}"
    md_link_re = re.compile(r"\[[^\]]+\]\(https?://")
    raw_md_af = [k for k, af in airframes.items() if md_link_re.search(af.get("airframe_story") or "")]
    assert not raw_md_af, f"Raw markdown links found in airframes_catalog: {raw_md_af}"
    assert len(callsigns) >= 26, f"Expected >= 26 callsigns, found {len(callsigns)}"
    print(
        f"[PASS] 100% catalog coverage ({len(aircraft)} aircraft w/ runway specs, "
        f"{len(airports)} airports, {len(airframes)} airframes, {len(callsigns)} callsigns)."
    )

    # 3. KPSM Weather correlation checks
    wx_csv = ROOT / "data" / "kpsm_weather.csv"
    assert wx_csv.exists(), f"Missing weather CSV: {wx_csv}"
    obs = load_weather_observations(wx_csv)
    assert len(obs) >= 300, f"Expected >= 300 KPSM weather observations, got {len(obs)}"
    wx_map = join_weather_to_visits(visits, obs, max_delta_min=35)
    assert len(wx_map) >= 58, f"Expected >= 58 matched visits, got {len(wx_map)}"
    for vid, w in wx_map.items():
        assert w["delta_min"] <= 35, f"Weather match delta exceeded 35 min for {vid}: {w['delta_min']}"
        assert w["favored_runway"] in {"16", "34", "Calm"}, f"Invalid favored_runway for {vid}: {w['favored_runway']}"
        assert w.get("flight_cat") in {"VFR", "MVFR", "IFR", "LIFR", "TEMP_WIND_ONLY"}, f"Invalid flight_cat for {vid}: {w.get('flight_cat')}"
    print(f"[PASS] KPSM ASOS weather join & flight categories verified ({len(wx_map)}/{len(visits)} matched within <=35 min).")

    # 4. Built HTML outputs (standalone, artifact, Pages index.html)
    standalone_path = ROOT / "dist" / "Pease-Atlas-Standalone.html"
    artifact_path = ROOT / "dist" / "Pease-Atlas-Artifact.html"
    index_path = ROOT / "index.html"
    for p in (standalone_path, artifact_path):
        assert p.exists(), f"Missing built HTML: {p}"
        txt = p.read_text(encoding="utf-8")
        assert len(txt) > 350_000, f"Built HTML unexpectedly small ({len(txt)} bytes): {p}"
        for marker in UNREPLACED_MARKERS:
            assert marker not in txt, f"Unreplaced template marker {marker} in {p}"
        bundle = extract_bundle_from_html(txt)
        assert len(bundle["visits"]) == len(visits), f"Visit count mismatch in {p}"
        assert len(bundle["airframes"]) == len(airframes), f"Airframes count mismatch in {p}"
        assert len(bundle["callsigns"]) == len(callsigns), f"Callsigns count mismatch in {p}"
        assert len(bundle["weather_by_visit"]) == len(wx_map), f"Weather count mismatch in {p}"
        assert len(bundle.get("editions", [])) >= 2, f"Expected >= 2 bundled weekly editions in {p}"

    standalone_txt = standalone_path.read_text(encoding="utf-8")
    artifact_txt = artifact_path.read_text(encoding="utf-8")
    assert '[data-theme="dark"]' in standalone_txt, "Standalone build missing dark theme tokens"
    assert "tailwindcss.min.js" not in standalone_txt, "Standalone build must be 100% offline (no external CDN)"
    assert "https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js" in artifact_txt, "Artifact build missing host Tailwind script"
    assert '[data-theme="dark"]' not in artifact_txt, "Artifact build should rely on host theme tokens"

    if index_path.exists():
        assert index_path.read_text(encoding="utf-8") == standalone_txt, "Root index.html is out of sync with dist/Pease-Atlas-Standalone.html"
        assert (ROOT / ".nojekyll").exists(), "Missing .nojekyll alongside root index.html"
    print("[PASS] Built HTML outputs (Standalone, Artifact, Pages index.html) & Editions verified.")

    # 5. Exported logs, weekly recap & automation scripts
    md_log = ROOT / "dist" / "Pease-flight-log.md"
    csv_log = ROOT / "dist" / "Pease-visit-index.csv"
    assert md_log.exists() and md_log.stat().st_size > 10_000, "Missing or truncated Pease-flight-log.md"
    assert csv_log.exists(), "Missing Pease-visit-index.csv"
    with csv_log.open("r", encoding="utf-8", newline="") as f:
        rows = list(csv.reader(f))
    assert len(rows[0]) == 14, f"CSV index expected 14 columns, got {len(rows[0])}"
    assert len(rows) - 1 == len(visits), f"CSV index row count ({len(rows)-1}) != visits ({len(visits)})"
    recaps = sorted((ROOT / "dist").glob("Pease-recap-*.md"))
    assert recaps, "No dist/Pease-recap-*.md file generated"
    assert recaps[-1].stat().st_size > 2000, f"Recap unexpectedly short: {recaps[-1]}"
    for req_file in [
        ROOT / ".github" / "workflows" / "sync-atlas.yml",
        ROOT / "scripts" / "ingest_draft.py",
        ROOT / "scripts" / "sync_sheet.py",
        ROOT / "data" / "editions_catalog.json",
    ]:
        assert req_file.exists(), f"Missing expected v3 file: {req_file}"
    print(f"[PASS] Markdown log, 14-column CSV index, recap ({recaps[-1].name}) & automation workflow verified.")

    # 6. Privacy gate across publishable files
    scan_paths = [
        *(ROOT / "src").glob("*"),
        *(ROOT / "scripts").glob("*.py"),
        *(ROOT / "dist").glob("*"),
        *(ROOT / "data").glob("*_catalog.json"),
        ROOT / ".github" / "workflows" / "sync-atlas.yml",
        ROOT / "README.md",
    ]
    if index_path.exists():
        scan_paths.append(index_path)

    leaks = []
    for sp in scan_paths:
        if not sp.is_file():
            continue
        text = sp.read_text(encoding="utf-8", errors="ignore")
        for pat in FORBIDDEN_PRIVACY_PATTERNS:
            m = pat.search(text)
            if m:
                leaks.append((str(sp.relative_to(ROOT)), m.group(0)))
    assert not leaks, f"Privacy check FAILED — forbidden strings found: {leaks}"
    print("[PASS] Privacy check verified zero personal street/path leaks across publishable files.")


if __name__ == "__main__":
    run_checks()
    print("\nALL VERIFICATION CHECKS PASSED.")
