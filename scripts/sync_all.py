#!/usr/bin/env python3
"""Single-command Pease Flight Watch (KPSM) sync, inbox merge, weather join,
weekly recap, Atlas build & verification pipeline.

Typical local workflows:
  # Full rebuild (recap -> Standalone + Artifact + GitHub Pages index.html + logs + verification)
  python3 scripts/sync_all.py

  # Import browser draft JSON visits, pull latest KPSM ASOS from Iowa Environmental Mesonet, and rebuild
  python3 scripts/sync_all.py --from-json ~/Downloads/pease-flight-watch-backup.json --fetch-iem

  # Process all JSON drops in inbox/ (used by GitHub Actions auto-publish)
  python3 scripts/sync_all.py --inbox-dir inbox --archive-inbox --fetch-iem
"""

import argparse
import csv
import datetime
import io
import json
import shutil
import subprocess
import sys
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_atlas import ROOT, _parse_et_dt, build, load_db
from generate_recap import generate_recap
from log_visit import backup_db, insert_visits

UTC = ZoneInfo("UTC")
ET = ZoneInfo("America/New_York")
IEM_BASE = "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py"
WEATHER_FIELDS = [
    "station", "utc", "local_et", "temperature_f", "dewpoint_f",
    "wind_from_deg", "wind_cardinal", "wind_knots", "gust_knots",
    "visibility_mi", "altimeter_inhg", "sky", "weather",
    "weather_codes", "precip_in_last_hour", "metar", "source",
]


def _clean_val(val: str | None) -> str:
    s = (val or "").strip()
    return "" if s.upper() in {"M", "NULL", "NA", "NAN"} else s


def fetch_and_merge_iem_weather(db_path: Path, weather_csv: Path) -> int:
    """Fetch routine KPSM ASOS hourly reports from Iowa Environmental Mesonet for the
    database date span (+/- 1 day) and merge non-destructively into kpsm_weather.csv."""
    visits, _ = load_db(db_path)
    dates = sorted(
        _parse_et_dt(v.get("arrival_et") or v.get("departure_et")).date()
        for v in visits
        if _parse_et_dt(v.get("arrival_et") or v.get("departure_et")) is not None
    )
    if not dates:
        print("[weather] No visit dates found; skipping IEM fetch.")
        return 0

    start_d = dates[0] - datetime.timedelta(days=1)
    end_d = dates[-1] + datetime.timedelta(days=2)
    cols = [
        "tmpf", "dwpf", "drct", "sknt", "gust", "vsby", "alti",
        "p01i", "wxcodes", "metar", "skyc1", "skyc2", "skyc3", "skyl1", "skyl2", "skyl3",
    ]
    url = IEM_BASE + "?" + urlencode(
        {
            "station": "PSM",
            "data": cols,
            "sts": f"{start_d}T00:00:00Z",
            "ets": f"{end_d}T00:00:00Z",
            "tz": "Etc/UTC",
            "format": "onlycomma",
            "latlon": "no",
            "missing": "M",
            "trace": "0.0001",
            "direct": "no",
            "report_type": 3,
        },
        doseq=True,
    )

    print(f"[weather] Fetching KPSM routine ASOS ({start_d} to {end_d} UTC) from IEM...")
    try:
        req = Request(url, headers={"User-Agent": "pease-flight-watch/3.0"})
        with urlopen(req, timeout=20) as resp:
            raw_text = resp.read().decode("utf-8", errors="replace")
    except (URLError, OSError, TimeoutError) as exc:
        print(f"[weather] Offline or unreachable ({exc}); keeping existing {weather_csv.name}.")
        return 0

    existing_by_et = {}
    if weather_csv.exists():
        with weather_csv.open("r", encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                key = (row.get("local_et") or "").strip()
                if key:
                    existing_by_et[key] = {k: row.get(k, "") for k in WEATHER_FIELDS}

    added = 0
    upgraded = 0
    reader = csv.DictReader(io.StringIO(raw_text))
    for r in reader:
        valid = _clean_val(r.get("valid"))
        if not valid:
            continue
        try:
            dt_utc = datetime.datetime.strptime(valid[:16], "%Y-%m-%d %H:%M").replace(tzinfo=UTC)
        except ValueError:
            continue
        dt_et = dt_utc.astimezone(ET)
        utc_str = dt_utc.strftime("%Y-%m-%d %H:%M:00")
        et_str = dt_et.strftime("%Y-%m-%d %H:%M:00")

        sky_parts = []
        for idx in ("1", "2", "3"):
            sc = _clean_val(r.get(f"skyc{idx}"))
            sl = _clean_val(r.get(f"skyl{idx}"))
            if sc:
                if sl:
                    try:
                        sky_parts.append(f"{sc}{int(float(sl) / 100):03d}")
                    except ValueError:
                        sky_parts.append(sc)
                else:
                    sky_parts.append(sc)

        new_row = {
            "station": "PSM",
            "utc": utc_str,
            "local_et": et_str,
            "temperature_f": _clean_val(r.get("tmpf")),
            "dewpoint_f": _clean_val(r.get("dwpf")),
            "wind_from_deg": _clean_val(r.get("drct")),
            "wind_cardinal": "",
            "wind_knots": _clean_val(r.get("sknt")),
            "gust_knots": _clean_val(r.get("gust")),
            "visibility_mi": _clean_val(r.get("vsby")),
            "altimeter_inhg": _clean_val(r.get("alti")),
            "sky": " ".join(sky_parts),
            "weather": "",
            "weather_codes": _clean_val(r.get("wxcodes")),
            "precip_in_last_hour": _clean_val(r.get("p01i")),
            "metar": _clean_val(r.get("metar")),
            "source": "IEM_ROUTINE_ARCHIVE",
        }
        if et_str not in existing_by_et:
            existing_by_et[et_str] = new_row
            added += 1
        else:
            # Backfill sky/visibility/metar into older temp+wind-only rows without overwriting existing values
            cur = existing_by_et[et_str]
            changed = False
            for fld in ("visibility_mi", "sky", "metar", "altimeter_inhg", "gust_knots", "weather_codes"):
                if not cur.get(fld) and new_row.get(fld):
                    cur[fld] = new_row[fld]
                    changed = True
            if changed:
                upgraded += 1

    sorted_rows = [existing_by_et[k] for k in sorted(existing_by_et.keys())]
    weather_csv.parent.mkdir(parents=True, exist_ok=True)
    with weather_csv.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=WEATHER_FIELDS)
        writer.writeheader()
        writer.writerows(sorted_rows)

    print(f"[weather] Merged {added} new + backfilled sky/vis on {upgraded} KPSM rows (total: {len(sorted_rows)}) -> {weather_csv}")
    return added + upgraded


def import_json_files(db_path: Path, json_files: list[Path], archive_dir: Path | None = None) -> int:
    total_inserted = 0
    backed_up = False
    for jf in json_files:
        payload = json.loads(jf.read_text(encoding="utf-8"))
        records = payload.get("localVisits", payload if isinstance(payload, list) else [])
        if not records:
            print(f"[db] No visits found in {jf.name}.")
            continue
        if not backed_up:
            bak = backup_db(db_path)
            print(f"[db] Backup created -> {bak}")
            backed_up = True
        ins, skp = insert_visits(db_path, records)
        total_inserted += ins
        print(f"[db] Imported {jf.name}: {ins} inserted, {skp} duplicates skipped.")
        if archive_dir is not None:
            archive_dir.mkdir(parents=True, exist_ok=True)
            shutil.move(str(jf), str(archive_dir / jf.name))
            print(f"[inbox] Archived {jf.name} -> {archive_dir / jf.name}")
    return total_inserted


def main():
    p = argparse.ArgumentParser(description="End-to-end Pease Flight Watch sync, build, recap & verification.")
    p.add_argument("--db", type=Path, default=ROOT / "data" / "Pease-visits.sqlite")
    p.add_argument("--weather-csv", type=Path, default=ROOT / "data" / "kpsm_weather.csv")
    p.add_argument("--out", type=Path, default=ROOT / "dist")
    p.add_argument("--from-json", type=Path, default=None, help="Optional browser draft JSON to import into SQLite.")
    p.add_argument("--inbox-dir", type=Path, default=None, help="Optional directory of JSON drafts to merge into SQLite.")
    p.add_argument("--archive-inbox", action="store_true", help="Move processed inbox/*.json files to inbox/processed/.")
    p.add_argument("--fetch-iem", action="store_true", help="Fetch latest KPSM ASOS hourly data from Iowa Environmental Mesonet.")
    p.add_argument("--no-pages", action="store_true", help="Do not copy standalone build to root index.html.")
    p.add_argument("--recap-days", type=int, default=7, help="Rolling days for weekly recap (default: 7).")
    p.add_argument("--recap-out", type=Path, default=None, help="Custom path for weekly recap Markdown.")
    p.add_argument("--skip-verify", action="store_true", help="Skip tests/verify_atlas.py integrity check.")
    args = p.parse_args()

    # 1. Optional visit imports (from explicit --from-json and/or --inbox-dir)
    if args.from_json:
        import_json_files(args.db, [args.from_json])
    if args.inbox_dir and args.inbox_dir.exists():
        inbox_files = sorted(args.inbox_dir.glob("*.json"))
        if inbox_files:
            arch = (args.inbox_dir / "processed") if args.archive_inbox else None
            import_json_files(args.db, inbox_files, archive_dir=arch)

    # 2. Optional IEM ASOS fetch (also backfills ceiling/visibility on existing rows!)
    if args.fetch_iem:
        fetch_and_merge_iem_weather(args.db, args.weather_csv)

    # 3. Generate weekly recap FIRST so build_atlas.py immediately bundles it into the Editions tab!
    recap_path = generate_recap(
        args.db,
        args.weather_csv,
        out_path=args.recap_out,
        days=args.recap_days,
    )

    # 4. Build standalone + artifact + Pages index.html + Markdown log + CSV index
    pages_root = None if args.no_pages else ROOT
    build(
        args.db,
        args.out,
        also_export_logs=True,
        weather_csv=args.weather_csv,
        pages_root=pages_root,
    )

    # 5. Run verification suite
    if not args.skip_verify:
        verifier = ROOT / "tests" / "verify_atlas.py"
        if verifier.exists():
            print("[verify] Running automated integrity & privacy checks...")
            res = subprocess.run([sys.executable, str(verifier)], cwd=str(ROOT))
            if res.returncode != 0:
                sys.exit(res.returncode)

    print(f"\nAll Pease Flight Watch outputs synced cleanly (recap: {recap_path.name}).")


if __name__ == "__main__":
    main()
