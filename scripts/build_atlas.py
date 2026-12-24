#!/usr/bin/env python3
"""Build self-contained Pease Flight Watch (KPSM) interactive Atlas HTML files
directly from Pease-visits.sqlite + aircraft/airport/airframe/callsign/map catalogs
and real KPSM ASOS/METAR observations.

Outputs:
  - dist/Pease-Atlas-Standalone.html : 100% offline desktop/iPad file with Light/Dark theme
  - dist/Pease-Atlas-Artifact.html   : Antigravity generative_ui artifact using live host tokens
  - index.html + .nojekyll (optional via --pages-root) for GitHub Pages
"""

import argparse
import csv
import datetime
import json
import math
import re
import shutil
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# KPSM Runway 16/34 true heading axis (magnetic 16/34 with ~14°W variation -> True 164° / 344°)
KPSM_RWY16_TRUE_DEG = 164.0
CALM_THRESHOLD_KT = 3.0

CARDINAL_TO_DEG = {
    "N": 0.0,
    "NNE": 22.5,
    "NE": 45.0,
    "ENE": 67.5,
    "E": 90.0,
    "ESE": 112.5,
    "SE": 135.0,
    "SSE": 157.5,
    "S": 180.0,
    "SSW": 202.5,
    "SW": 225.0,
    "WSW": 247.5,
    "W": 270.0,
    "WNW": 292.5,
    "NW": 315.0,
    "NNW": 337.5,
}

STANDALONE_THEME_HEAD = """
  <style id="standalone-theme">
    [data-theme="light"] {
      --background: #f6f7f9;
      --content: #f6f7f9;
      --card: #ffffff;
      --border: #dde2ea;
      --card-border: #dde2ea;
      --foreground: #141923;
      --muted-foreground: #5a6578;
      --primary: #1d5fa7;
      --primary-foreground: #ffffff;
      --secondary: #e8eef6;
      --secondary-foreground: #141923;
      --link: #1d5fa7;
      --success: #16794c;
      --warning: #b86b00;
      --error: #c23333;
      --chart-1: #1d5fa7;
      --chart-2: #0f7b8a;
      --chart-3: #c4760e;
      --chart-4: #b84233;
      --chart-5: #4f5d95;
      --chart-6: #248257;
    }
    [data-theme="dark"] {
      --background: #10151d;
      --content: #10151d;
      --card: #171e29;
      --border: #2a3444;
      --card-border: #2a3444;
      --foreground: #edf2f8;
      --muted-foreground: #96a3b7;
      --primary: #5aa3f5;
      --primary-foreground: #0c121a;
      --secondary: #1e2837;
      --secondary-foreground: #edf2f8;
      --link: #6cb0ff;
      --success: #3fb97c;
      --warning: #e6a23c;
      --error: #e86161;
      --chart-1: #5aa3f5;
      --chart-2: #38c0cf;
      --chart-3: #e6a23c;
      --chart-4: #e06d5b;
      --chart-5: #8c9eff;
      --chart-6: #4bc286;
    }
  </style>
""".strip()

ARTIFACT_THEME_HEAD = """
  <script src="https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js"></script>
""".strip()


def _parse_float(val):
    if val is None:
        return None
    s = str(val).strip()
    if not s or s.upper() in {"M", "NA", "N/A", "NULL", "NONE"}:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _parse_et_dt(stamp: str):
    if not stamp:
        return None
    s = stamp.strip()
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M"):
        try:
            return datetime.datetime.strptime(s, fmt)
        except ValueError:
            continue
    return None


def _extract_ceiling_ft(sky: str | None, metar: str | None):
    txt = f"{sky or ''} {metar or ''}"
    layers = [int(m.group(2)) * 100 for m in re.finditer(r"\b(BKN|OVC|VV)(\d{3})\b", txt)]
    return min(layers) if layers else None


def _classify_flight_cat(visibility_mi, ceiling_ft):
    """FAA flight category derived strictly from observed ceiling and/or visibility.
    Observations lacking both sky ceiling and visibility stay labeled TEMP_WIND_ONLY."""
    if visibility_mi is None and ceiling_ft is None:
        return "TEMP_WIND_ONLY"
    if (ceiling_ft is not None and ceiling_ft < 500) or (visibility_mi is not None and visibility_mi < 1.0):
        return "LIFR"
    if (ceiling_ft is not None and ceiling_ft < 1000) or (visibility_mi is not None and visibility_mi < 3.0):
        return "IFR"
    if (ceiling_ft is not None and ceiling_ft <= 3000) or (visibility_mi is not None and visibility_mi <= 5.0):
        return "MVFR"
    return "VFR"


def load_weather_observations(weather_csv: Path) -> list[dict]:
    if not weather_csv or not weather_csv.exists():
        return []
    obs = []
    with weather_csv.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            dt = _parse_et_dt(row.get("local_et", ""))
            if dt is None:
                continue
            wind_deg = _parse_float(row.get("wind_from_deg"))
            wind_card = (row.get("wind_cardinal") or "").strip().upper()
            wind_deg_resolved = None
            if wind_deg is not None:
                wind_deg_resolved = round(wind_deg % 360.0, 1)
            elif wind_card in CARDINAL_TO_DEG:
                wind_deg_resolved = CARDINAL_TO_DEG[wind_card]

            wind_kt = _parse_float(row.get("wind_knots"))
            gust_kt = _parse_float(row.get("gust_knots"))
            temp_f = _parse_float(row.get("temperature_f"))
            dewp_f = _parse_float(row.get("dewpoint_f"))
            vis_mi = _parse_float(row.get("visibility_mi"))
            precip = _parse_float(row.get("precip_in_last_hour"))
            sky_str = (row.get("sky") or "").strip() or None
            metar_str = (row.get("metar") or "").strip() or None
            ceil_ft = _extract_ceiling_ft(sky_str, metar_str)
            flight_cat = _classify_flight_cat(vis_mi, ceil_ft)

            obs.append({
                "dt": dt,
                "obs_et": dt.strftime("%Y-%m-%d %H:%M"),
                "temperature_f": round(temp_f, 1) if temp_f is not None else None,
                "dewpoint_f": round(dewp_f, 1) if dewp_f is not None else None,
                "wind_from_deg": round(wind_deg, 1) if wind_deg is not None else None,
                "wind_cardinal": wind_card or None,
                "wind_deg_resolved": wind_deg_resolved,
                "wind_knots": round(wind_kt, 1) if wind_kt is not None else None,
                "gust_knots": round(gust_kt, 1) if gust_kt is not None else None,
                "visibility_mi": round(vis_mi, 2) if vis_mi is not None else None,
                "ceiling_ft": ceil_ft,
                "flight_cat": flight_cat,
                "sky": sky_str,
                "weather": (row.get("weather") or "").strip() or None,
                "weather_codes": (row.get("weather_codes") or "").strip() or None,
                "precip_in_last_hour": round(precip, 2) if precip is not None else None,
                "metar": metar_str,
                "source": (row.get("source") or "KPSM_ASOS").strip(),
            })
    obs.sort(key=lambda o: o["dt"])
    return obs


def load_editions(out_dir: Path) -> list[dict]:
    """Load curated editions from data/editions_catalog.json plus any generated
    dist/Pease-recap-YYYY-MM-DD.md files, ordered newest first."""
    by_id: dict[str, dict] = {}
    ed_path = ROOT / "data" / "editions_catalog.json"
    if ed_path.exists():
        for ed in json.loads(ed_path.read_text(encoding="utf-8")):
            by_id[ed["id"]] = ed

    recap_dirs = [out_dir, ROOT / "dist"]
    seen_files = set()
    for rdir in recap_dirs:
        if not rdir.exists():
            continue
        for md_file in sorted(rdir.glob("Pease-recap-*.md")):
            resolved = md_file.resolve()
            if resolved in seen_files:
                continue
            seen_files.add(resolved)
            m_date = re.search(r"Pease-recap-(\d{4}-\d{2}-\d{2})\.md$", md_file.name)
            if not m_date:
                continue
            end_date = m_date.group(1)
            ed_id = f"edition-{end_date}"
            if ed_id in by_id:
                continue
            raw_lines = md_file.read_text(encoding="utf-8").splitlines()
            title = f"Pease flight recap | {end_date}"
            subtitle = f"Portsmouth, NH (KPSM) / Rolling 7-day window ending {end_date}"
            body_lines = []
            for ln in raw_lines:
                if ln.startswith("# ") and title.endswith(end_date):
                    title = ln[2:].strip()
                    continue
                if ln.startswith("## Portsmouth, NH"):
                    subtitle = ln[3:].strip()
                    continue
                if ln.strip() == "## Window visit log":
                    break
                body_lines.append(ln)
            end_dt = datetime.datetime.strptime(end_date, "%Y-%m-%d")
            start_dt = end_dt - datetime.timedelta(days=6)
            by_id[ed_id] = {
                "id": ed_id,
                "date": end_date,
                "title": title,
                "subtitle": subtitle,
                "start_et": start_dt.strftime("%Y-%m-%d 00:00"),
                "end_et": end_dt.strftime("%Y-%m-%d 23:59"),
                "kind": "Auto-Generated Recap",
                "markdown": "\n".join(body_lines).strip(),
            }

    return sorted(by_id.values(), key=lambda x: x["date"], reverse=True)


def compute_runway_wind(wind_knots, wind_deg_resolved):
    """Compute wind-favored runway (16 vs 34 vs Calm) and headwind/crosswind components
    against KPSM Runway 16/34 true heading (164° / 344°)."""
    if wind_knots is None:
        return "Calm", None, None
    if wind_knots < CALM_THRESHOLD_KT or wind_deg_resolved is None:
        if wind_deg_resolved is not None:
            diff_rad = math.radians(wind_deg_resolved - KPSM_RWY16_TRUE_DEG)
            hw = round(abs(wind_knots * math.cos(diff_rad)), 1)
            xw = round(abs(wind_knots * math.sin(diff_rad)), 1)
            return "Calm", hw, xw
        return "Calm", 0.0 if wind_knots == 0 else None, 0.0 if wind_knots == 0 else None

    diff_rad = math.radians(wind_deg_resolved - KPSM_RWY16_TRUE_DEG)
    hw16 = wind_knots * math.cos(diff_rad)
    xw = abs(wind_knots * math.sin(diff_rad))
    favored = "16" if hw16 >= 0 else "34"
    return favored, round(abs(hw16), 1), round(xw, 1)


def join_weather_to_visits(visits: list[dict], observations: list[dict], max_delta_min: int = 35) -> dict:
    if not observations:
        return {}
    matched = {}
    for v in visits:
        stamp = v.get("arrival_et") or v.get("departure_et")
        vdt = _parse_et_dt(stamp)
        if vdt is None:
            continue
        best = None
        best_sec = None
        for o in observations:
            diff_sec = abs((o["dt"] - vdt).total_seconds())
            if best_sec is None or diff_sec < best_sec:
                best_sec = diff_sec
                best = o
        if best is None:
            continue
        delta_min = int(round(best_sec / 60.0))
        if delta_min > max_delta_min:
            continue
        favored, hw, xw = compute_runway_wind(best["wind_knots"], best["wind_deg_resolved"])
        rec = {k: val for k, val in best.items() if k != "dt"}
        rec["delta_min"] = delta_min
        rec["favored_runway"] = favored
        rec["headwind_kt"] = hw
        rec["crosswind_kt"] = xw
        matched[v["visit_id"]] = rec
    return matched


def load_db(db_path: Path):
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    visits = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM visits ORDER BY coalesce(arrival_et, departure_et) DESC, visit_id"
        )
    ]
    context = [dict(r) for r in conn.execute("SELECT * FROM context")]
    conn.close()
    return visits, context


def export_markdown_and_csv(db_path: Path, out_dir: Path):
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    views = {
        r[0]
        for r in conn.execute("SELECT name FROM sqlite_master WHERE type='view'")
    }
    if "digest" in views:
        parts = [r[0] for r in conn.execute("SELECT entry FROM digest ORDER BY part")]
        md_path = out_dir / "Pease-flight-log.md"
        md_path.write_text("\n\n".join(parts) + "\n", encoding="utf-8")
        print(f"Exported Markdown log -> {md_path}")

    csv_path = out_dir / "Pease-visit-index.csv"
    rows = conn.execute(
        "SELECT arrival_et, departure_et, tail, aircraft, type_code, operator, inbound, origin, onward_landing, source_url, photo_url, supporting_url, visit_id FROM visits ORDER BY coalesce(arrival_et, departure_et) DESC, visit_id"
    ).fetchall()
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow([
            "Arrival (ET)", "Departure (ET)", "Tail", "Aircraft", "Type code",
            "Operator", "Inbound flight", "Origin", "Next landing",
            "Flight source", "Photo", "Supporting source", "Visit ID", "Personal notes"
        ])
        for r in rows:
            w.writerow([r[i] or "" for i in range(13)] + [""])
    conn.close()
    print(f"Exported CSV index    -> {csv_path}")


def build(
    db_path: Path,
    out_dir: Path,
    also_export_logs: bool = False,
    weather_csv: Path | None = None,
    pages_root: Path | None = None,
    max_weather_delta_min: int = 35,
):
    visits, context = load_db(db_path)
    aircraft = json.loads((ROOT / "data" / "aircraft_catalog.json").read_text(encoding="utf-8"))
    airports = json.loads((ROOT / "data" / "airports_catalog.json").read_text(encoding="utf-8"))
    map_geom = json.loads((ROOT / "data" / "map_geometry.json").read_text(encoding="utf-8"))

    airframes_path = ROOT / "data" / "airframes_catalog.json"
    callsigns_path = ROOT / "data" / "callsigns_catalog.json"
    airframes = json.loads(airframes_path.read_text(encoding="utf-8")) if airframes_path.exists() else {}
    callsigns = json.loads(callsigns_path.read_text(encoding="utf-8")) if callsigns_path.exists() else {}

    wx_path = weather_csv if weather_csv is not None else (ROOT / "data" / "kpsm_weather.csv")
    observations = load_weather_observations(wx_path)
    weather_by_visit = join_weather_to_visits(visits, observations, max_delta_min=max_weather_delta_min)
    editions = load_editions(out_dir)

    # Soft validation warnings for future entries
    missing_types = sorted({v["type_code"] for v in visits if v["type_code"] not in aircraft})
    missing_aps = sorted({
        x for v in visits for x in (v["origin"], v["onward_landing"])
        if x and x not in airports
    })
    missing_tails = sorted({
        (v["tail"] or f"UNK-{v['inbound'] or v['type_code']}")
        for v in visits
        if (v["tail"] or f"UNK-{v['inbound'] or v['type_code']}") not in airframes
    })
    if missing_types:
        print(f"[warn] Type codes not yet in aircraft_catalog.json: {missing_types}")
    if missing_aps:
        print(f"[warn] Airports not yet in airports_catalog.json: {missing_aps}")
    if missing_tails:
        print(f"[warn] Airframes not yet in airframes_catalog.json: {missing_tails}")

    bundle = {
        "generated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "source_db": db_path.name,
        "visits": visits,
        "context": context,
        "aircraft": aircraft,
        "airports": airports,
        "airframes": airframes,
        "callsigns": callsigns,
        "weather_by_visit": weather_by_visit,
        "editions": editions,
        "map_geometry": map_geom,
    }
    # Escape </script> defensively before inline injection
    bundle_json = json.dumps(bundle, separators=(",", ":"), ensure_ascii=False).replace("</", "<\\/")

    template = (ROOT / "src" / "template.html").read_text(encoding="utf-8")
    styles = (ROOT / "src" / "styles.css").read_text(encoding="utf-8")
    silhouettes = (ROOT / "src" / "silhouettes.js").read_text(encoding="utf-8")
    app_js = (ROOT / "src" / "app.js").read_text(encoding="utf-8")

    out_dir.mkdir(parents=True, exist_ok=True)
    standalone_target = None

    for mode, filename, head_inject, standalone_flag in [
        ("standalone", "Pease-Atlas-Standalone.html", STANDALONE_THEME_HEAD, "true"),
        ("artifact", "Pease-Atlas-Artifact.html", ARTIFACT_THEME_HEAD, "false"),
    ]:
        html = (
            template
            .replace("<!--__HEAD_INJECT__-->", head_inject)
            .replace("/*__STYLES_INJECT__*/", styles)
            .replace("/*__STANDALONE_FLAG__*/", standalone_flag)
            .replace("/*__DATA_BUNDLE__*/", bundle_json)
            .replace("/*__SILHOUETTES_INJECT__*/", silhouettes)
            .replace("/*__APP_INJECT__*/", app_js)
        )
        target = out_dir / filename
        target.write_text(html, encoding="utf-8")
        if mode == "standalone":
            standalone_target = target
        print(
            f"Built {mode:10s} -> {target} ({len(html):,} bytes, "
            f"{len(visits)} visits, {len(airframes)} airframes, "
            f"{len(weather_by_visit)}/{len(visits)} KPSM wx)"
        )

    if pages_root is not None and standalone_target is not None:
        pages_root.mkdir(parents=True, exist_ok=True)
        index_target = pages_root / "index.html"
        shutil.copy2(standalone_target, index_target)
        nojekyll = pages_root / ".nojekyll"
        if not nojekyll.exists():
            nojekyll.write_text("", encoding="utf-8")
        print(f"Synced Pages root     -> {index_target} (+ .nojekyll)")

    if also_export_logs:
        export_markdown_and_csv(db_path, out_dir)

    return {
        "visits": len(visits),
        "airframes": len(airframes),
        "callsigns": len(callsigns),
        "weather_matched": len(weather_by_visit),
        "weather_observations": len(observations),
    }


def main():
    p = argparse.ArgumentParser(description="Build Pease Flight Watch Atlas HTML from SQLite.")
    p.add_argument("--db", type=Path, default=ROOT / "data" / "Pease-visits.sqlite")
    p.add_argument("--out", type=Path, default=ROOT / "dist")
    p.add_argument("--weather-csv", type=Path, default=ROOT / "data" / "kpsm_weather.csv")
    p.add_argument("--max-weather-delta-min", type=int, default=35)
    p.add_argument("--export-logs", action="store_true", help="Also regenerate Markdown log and CSV index.")
    p.add_argument("--pages-root", type=Path, default=None, help="Copy standalone build to <dir>/index.html + .nojekyll.")
    args = p.parse_args()
    build(
        args.db,
        args.out,
        also_export_logs=args.export_logs,
        weather_csv=args.weather_csv,
        pages_root=args.pages_root,
        max_weather_delta_min=args.max_weather_delta_min,
    )


if __name__ == "__main__":
    main()
