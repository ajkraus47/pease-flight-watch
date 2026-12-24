#!/usr/bin/env python3
"""Smart Pease Flight Watch (KPSM) quick-ingest & research helper.

Given a Flightradar24 / FlightAware / AirNav URL plus basic sighting details,
this helper automatically:
  - Resolves aircraft display name & runway specs from aircraft_catalog.json
  - Resolves shorthand ICAO/IATA codes (e.g. RMS, DOV, ADW, PIK) against airports_catalog.json
  - Checks Pease-visits.sqlite for prior visits by the same tail
  - Detects callsign switches (same airframe flying under a different prefix/number!)
  - Previews the nearest real KPSM ASOS weather observation (+/- 35 min)
  - Outputs a ready-to-review draft (--dry-run), writes inbox/*.json (--write-inbox),
    or commits straight into Pease-visits.sqlite and rebuilds (--commit).
"""

import argparse
import json
import re
import sqlite3
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_atlas import ROOT, join_weather_to_visits, load_db, load_weather_observations
from log_visit import backup_db, insert_visits


def detect_source_provider(url: str) -> str:
    if "flightradar24.com" in url:
        return "Flightradar24"
    if "flightaware.com" in url:
        return "FlightAware"
    if "airnavradar.com" in url:
        return "AirNav Radar"
    return "External flight record"


def extract_prefix(callsign: str | None) -> str | None:
    if not callsign:
        return None
    s = callsign.strip().upper()
    if s == "NCC1701":
        return "NCC1701"
    if re.match(r"^5Y\d+", s):
        return "5Y"
    if re.match(r"^N\d+[A-Z0-9]*$", s):
        return "N-REG"
    if re.match(r"^\d+$", s):
        return "NUMERIC"
    m = re.match(r"^([A-Z]{2,5})\d", s)
    if m:
        return m.group(1)
    if re.match(r"^G\d{4,}$", s):
        return "G"
    return s


def resolve_airport(query: str | None, airports: dict) -> tuple[str | None, bool, str | None]:
    """Match an exact airport label or shorthand ICAO/IATA/city query against airports_catalog.json.
    Returns (resolved_label, matched_catalog, warning_note)."""
    if not query:
        return None, True, None
    q = query.strip()
    if q in airports:
        ap = airports[q]
        warn = ap.get("dispute_note") if ap.get("disputed") else None
        return q, True, warn

    ql = q.lower()
    # Exact ICAO / IATA code match
    for label, info in airports.items():
        if (info.get("code") or "").lower() == ql:
            return label, True, (info.get("dispute_note") if info.get("disputed") else None)
        # Also match codes inside parentheses e.g. "(RMS / ETAR)"
        m = re.search(r"\(([^)]+)\)", label)
        if m:
            tokens = [t.strip().lower() for t in re.split(r"[/,]", m.group(1))]
            if ql in tokens:
                return label, True, (info.get("dispute_note") if info.get("disputed") else None)

    # Substring match on short_name or city
    hits = [
        label for label, info in airports.items()
        if ql in (info.get("short_name") or "").lower() or ql in (info.get("city") or "").lower()
    ]
    if len(hits) == 1:
        info = airports[hits[0]]
        return hits[0], True, (info.get("dispute_note") if info.get("disputed") else None)
    if len(hits) > 1:
        return q, False, f"Ambiguous airport '{q}' matched multiple entries: {hits[:4]}"
    return q, False, f"New airport '{q}' not yet in data/airports_catalog.json (add coordinates to map its great-circle arc)."


def build_draft_record(args, aircraft_cat: dict, airports_cat: dict, existing_visits: list[dict], observations: list[dict]):
    type_code = args.type_code.strip().upper()
    spec = aircraft_cat.get(type_code)
    aircraft_name = args.aircraft or (spec["display_name"] if spec else type_code)

    origin_label, o_ok, o_warn = resolve_airport(args.origin, airports_cat)
    dest_label, d_ok, d_warn = resolve_airport(args.onward_landing, airports_cat)

    stamp = args.arrival_et or args.departure_et
    clean_date = stamp[:10].replace("-", "")
    clean_time = stamp[11:16].replace(":", "")
    clean_tail = "".join(c for c in (args.tail or args.inbound or type_code) if c.isalnum())
    visit_id = f"{clean_date}-{clean_time}-{clean_tail}"

    # Check prior history & callsign switches for this tail
    prior = [v for v in existing_visits if args.tail and v.get("tail") and v["tail"].upper() == args.tail.upper()]
    prior_callsigns = sorted({v["inbound"] for v in prior if v.get("inbound")})
    prior_prefixes = sorted({extract_prefix(cs) for cs in prior_callsigns if extract_prefix(cs)})
    new_prefix = extract_prefix(args.inbound)

    warnings = []
    if not spec:
        warnings.append(f"Type code '{type_code}' is not yet in data/aircraft_catalog.json.")
    if o_warn:
        warnings.append(f"Origin: {o_warn}")
    if d_warn:
        warnings.append(f"Onward: {d_warn}")
    if prior and new_prefix and prior_prefixes and new_prefix not in prior_prefixes:
        warnings.append(
            f"CALLSIGN SWITCH DETECTED: {args.tail} previously operated under {', '.join(prior_callsigns)} "
            f"(prefix {', '.join(prior_prefixes)}), now logged as {args.inbound} ({new_prefix})!"
        )
    elif prior and args.inbound and prior_callsigns and args.inbound not in prior_callsigns:
        warnings.append(
            f"Callsign number changed for repeat airframe {args.tail}: previously {', '.join(prior_callsigns)}, now {args.inbound}."
        )

    provider = detect_source_provider(args.source_url)
    default_sig = (
        f"{provider} recorded {aircraft_name} {args.tail or '(reg. unavail.)'}"
        + (f" ({args.inbound})" if args.inbound else "")
        + (f" from {origin_label}" if origin_label else "")
        + (f", onward to {dest_label}" if dest_label else "")
        + ". The purpose of this stop remains unconfirmed."
    )

    record = {
        "visit_id": visit_id,
        "tail": args.tail or None,
        "aircraft": aircraft_name,
        "type_code": type_code,
        "operator": args.operator,
        "inbound": args.inbound or None,
        "arrival_et": args.arrival_et or None,
        "departure_et": args.departure_et or None,
        "origin": origin_label,
        "onward_landing": dest_label,
        "significance": args.significance or default_sig,
        "purpose": args.purpose or "The purpose of this visit is unconfirmed.",
        "priority": args.priority,
        "source_url": args.source_url,
        "photo_url": args.photo_url or None,
        "supporting_url": args.supporting_url or None,
        "update_state": "logged",
    }

    wx_match = join_weather_to_visits([record], observations, max_delta_min=35).get(visit_id)
    return record, prior, warnings, wx_match, spec


def main():
    p = argparse.ArgumentParser(description="Research & pre-validate a new Pease (KPSM) visit before logging.")
    p.add_argument("--db", type=Path, default=ROOT / "data" / "Pease-visits.sqlite")
    p.add_argument("--weather-csv", type=Path, default=ROOT / "data" / "kpsm_weather.csv")
    p.add_argument("--source-url", required=True, help="Flightradar24 / FlightAware / AirNav URL (https://).")
    p.add_argument("--type-code", required=True, help="ICAO aircraft type code (e.g., C17, P8, A400, B744).")
    p.add_argument("--operator", required=True, help="Operator name (e.g., U.S. Air Force).")
    p.add_argument("--tail", default=None, help="Tail / registration (e.g., 08-0001).")
    p.add_argument("--aircraft", default=None, help="Override display name (auto-filled from catalog if omitted).")
    p.add_argument("--inbound", default=None, help="Inbound callsign (e.g., RCH5076).")
    p.add_argument("--arrival-et", default=None, help="Arrival timestamp ET: YYYY-MM-DD HH:MM.")
    p.add_argument("--departure-et", default=None, help="Departure timestamp ET: YYYY-MM-DD HH:MM.")
    p.add_argument("--origin", default=None, help="Origin airfield name or ICAO/IATA code (e.g., RMS, ADW, PIK).")
    p.add_argument("--onward-landing", default=None, help="Onward landing airfield name or code (e.g., DOV, WRI).")
    p.add_argument("--priority", choices=["highlight", "notable", "recap"], default="recap")
    p.add_argument("--photo-url", default=None)
    p.add_argument("--supporting-url", default=None)
    p.add_argument("--significance", default=None)
    p.add_argument("--purpose", default="The purpose of this visit is unconfirmed.")
    p.add_argument("--write-inbox", action="store_true", help="Write validated draft JSON into inbox/ for GitHub Actions.")
    p.add_argument("--commit", action="store_true", help="Backup SQLite, append visit, and run scripts/sync_all.py.")
    args = p.parse_args()

    if not (args.arrival_et or args.departure_et):
        p.error("Provide at least --arrival-et or --departure-et (YYYY-MM-DD HH:MM ET).")
    if not args.source_url.startswith("https://"):
        p.error("--source-url must start with https://")

    aircraft_cat = json.loads((ROOT / "data" / "aircraft_catalog.json").read_text(encoding="utf-8"))
    airports_cat = json.loads((ROOT / "data" / "airports_catalog.json").read_text(encoding="utf-8"))
    existing_visits, _ = load_db(args.db)
    observations = load_weather_observations(args.weather_csv)

    record, prior, warnings, wx_match, spec = build_draft_record(
        args, aircraft_cat, airports_cat, existing_visits, observations
    )

    print("=== PEASE FLIGHT WATCH — INGEST RESEARCH PREVIEW ===")
    print(f"Visit ID      : {record['visit_id']}")
    print(f"Airframe      : {record['tail'] or '(reg. unavailable)'} · {record['aircraft']} ({record['type_code']})")
    print(f"Operator      : {record['operator']}" + (f" · Callsign: {record['inbound']}" if record['inbound'] else ""))
    print(f"Timing (ET)   : Arr {record['arrival_et'] or '—'} → Dep {record['departure_et'] or '—'}")
    print(f"Corridor      : {record['origin'] or 'Local'} → KPSM → {record['onward_landing'] or '—'}")
    if spec:
        to_str = f"{spec['takeoff_ft']:,} ft" if spec.get("takeoff_ft") else "VTOL"
        print(f"Catalog Specs : {spec['wingspan_ft']} ft span · {spec['mtow_lb']:,} lb MTOW · TO roll {to_str}")
    if prior:
        print(f"Pease History : REPEAT VISITOR ({len(prior)} prior visit(s) in DB: {', '.join(v['visit_id'] for v in prior[:5])})")
    else:
        print("Pease History : NEW AIRFRAME (first sighting in Pease-visits.sqlite)")
    if wx_match:
        print(
            f"KPSM Weather  : {wx_match['temperature_f']}°F · Wind {wx_match['wind_knots']} kt "
            f"(Rwy {wx_match['favored_runway']} wind-favored, xwind {wx_match['crosswind_kt']} kt, "
            f"{wx_match['flight_cat']}, obs {wx_match['obs_et']} ET ±{wx_match['delta_min']}m)"
        )
    else:
        print("KPSM Weather  : No observation within +/-35 min in kpsm_weather.csv (run --fetch-iem to refresh).")

    if warnings:
        print("\nFlags & Discrepancies:")
        for w in warnings:
            print(f"  [!] {w}")

    if args.write_inbox:
        inbox_dir = ROOT / "inbox"
        inbox_dir.mkdir(parents=True, exist_ok=True)
        out_file = inbox_dir / f"draft-{record['visit_id']}.json"
        out_file.write_text(json.dumps({"localVisits": [record]}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"\nWrote inbox draft -> {out_file}")
    elif args.commit:
        bak = backup_db(args.db)
        print(f"\nCreated SQLite backup -> {bak}")
        ins, skp = insert_visits(args.db, [record])
        print(f"Database updated: {ins} inserted, {skp} skipped.")
        subprocess.run([sys.executable, str(ROOT / "scripts" / "sync_all.py")], cwd=str(ROOT), check=True)
    else:
        print("\nDry run complete. Pass --write-inbox to queue for GitHub Actions or --commit to append & rebuild.")


if __name__ == "__main__":
    main()
