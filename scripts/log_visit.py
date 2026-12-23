#!/usr/bin/env python3
"""Safely append new Pease (KPSM) visits into Pease-visits.sqlite (from CLI flags
or a browser-exported JSON backup), preserving a timestamped backup first, and
automatically rebuild the interactive Atlas, Markdown log, and CSV index."""

import argparse
import datetime
import json
import shutil
import sqlite3
import sys
from pathlib import Path

from build_atlas import build, ROOT


def backup_db(db_path: Path) -> Path:
    ts = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    bak_dir = db_path.parent / "backups"
    bak_dir.mkdir(parents=True, exist_ok=True)
    bak_path = bak_dir / f"{db_path.stem}.{ts}.sqlite"
    shutil.copy2(db_path, bak_path)
    return bak_path


def insert_visits(db_path: Path, records: list[dict]) -> tuple[int, int]:
    conn = sqlite3.connect(str(db_path))
    inserted, skipped = 0, 0
    sql = """
        INSERT OR IGNORE INTO visits (
            visit_id, tail, aircraft, type_code, operator, inbound,
            arrival_et, departure_et, origin, onward_landing,
            significance, purpose, priority, source_url, photo_url,
            supporting_url, update_state
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """
    with conn:
        for r in records:
            cur = conn.execute(sql, (
                r["visit_id"],
                r.get("tail") or None,
                r["aircraft"],
                r["type_code"].upper(),
                r["operator"],
                r.get("inbound") or None,
                r.get("arrival_et") or None,
                r.get("departure_et") or None,
                r.get("origin") or None,
                r.get("onward_landing") or None,
                r["significance"],
                r.get("purpose") or "The purpose of this visit is unconfirmed.",
                r.get("priority", "recap"),
                r["source_url"],
                r.get("photo_url") or None,
                r.get("supporting_url") or None,
                r.get("update_state", "logged"),
            ))
            if cur.rowcount == 1:
                inserted += 1
            else:
                skipped += 1
    conn.close()
    return inserted, skipped


def main():
    p = argparse.ArgumentParser(description="Append visits to Pease-visits.sqlite and rebuild Atlas.")
    p.add_argument("--db", type=Path, default=ROOT / "data" / "Pease-visits.sqlite")
    p.add_argument("--from-json", type=Path, help="Import localVisits from a browser JSON backup.")
    p.add_argument("--tail")
    p.add_argument("--type-code")
    p.add_argument("--aircraft")
    p.add_argument("--operator")
    p.add_argument("--inbound")
    p.add_argument("--arrival-et", help="YYYY-MM-DD HH:MM (Eastern Time)")
    p.add_argument("--departure-et", help="YYYY-MM-DD HH:MM (Eastern Time)")
    p.add_argument("--origin")
    p.add_argument("--onward-landing")
    p.add_argument("--priority", choices=["highlight", "notable", "recap"], default="recap")
    p.add_argument("--source-url")
    p.add_argument("--photo-url")
    p.add_argument("--supporting-url")
    p.add_argument("--significance")
    p.add_argument("--purpose", default="The purpose of this visit is unconfirmed.")
    p.add_argument("--no-rebuild", action="store_true")
    args = p.parse_args()

    records = []
    if args.from_json:
        payload = json.loads(args.from_json.read_text(encoding="utf-8"))
        records = payload.get("localVisits", payload if isinstance(payload, list) else [])
        if not records:
            print("No localVisits found in JSON file.")
            sys.exit(0)
    else:
        required = [args.type_code, args.aircraft, args.operator, args.source_url, args.significance]
        if not all(required) or not (args.arrival_et or args.departure_et):
            p.error("Provide --from-json OR --type-code, --aircraft, --operator, --source-url, --significance, and --arrival-et/--departure-et.")
        stamp = args.arrival_et or args.departure_et
        clean_date = stamp[:10].replace("-", "")
        clean_time = stamp[11:16].replace(":", "")
        clean_tail = "".join(c for c in (args.tail or args.inbound or args.type_code) if c.isalnum())
        records.append({
            "visit_id": f"{clean_date}-{clean_time}-{clean_tail}",
            "tail": args.tail,
            "aircraft": args.aircraft,
            "type_code": args.type_code,
            "operator": args.operator,
            "inbound": args.inbound,
            "arrival_et": args.arrival_et,
            "departure_et": args.departure_et,
            "origin": args.origin,
            "onward_landing": args.onward_landing,
            "significance": args.significance,
            "purpose": args.purpose,
            "priority": args.priority,
            "source_url": args.source_url,
            "photo_url": args.photo_url,
            "supporting_url": args.supporting_url,
            "update_state": "logged",
        })

    bak = backup_db(args.db)
    print(f"Created backup -> {bak}")
    inserted, skipped = insert_visits(args.db, records)
    print(f"Database updated: {inserted} inserted, {skipped} skipped (duplicate/existing).")

    if not args.no_rebuild:
        build(args.db, ROOT / "dist", also_export_logs=True)


if __name__ == "__main__":
    main()
