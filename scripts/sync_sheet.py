#!/usr/bin/env python3
"""Two-way reconciliation between Aaron's 14-column 'Pease visit index' Google Sheet CSV
and data/Pease-visits.sqlite (+ local gitignored data/personal_notes.json).

Examples:
  # Import personal notes and check for any new rows added in Google Sheets
  python3 scripts/sync_sheet.py --import-csv ~/Downloads/Pease-visit-index.csv

  # Also append new sheet-only rows into Pease-visits.sqlite (with automatic backup)
  python3 scripts/sync_sheet.py --import-csv ~/Downloads/Pease-visit-index.csv --apply

  # Export an updated 14-column CSV ready to re-import into Google Sheets (preserving notes)
  python3 scripts/sync_sheet.py --export-csv dist/Pease-visit-index.csv
"""

import argparse
import csv
import json
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_atlas import ROOT, load_db
from log_visit import backup_db, insert_visits

SHEET_HEADERS = [
    "Arrival (ET)", "Departure (ET)", "Tail", "Aircraft", "Type code",
    "Operator", "Inbound flight", "Origin", "Next landing",
    "Flight source", "Photo", "Supporting source", "Visit ID", "Personal notes",
]


def load_notes(notes_path: Path) -> dict[str, str]:
    if not notes_path.exists():
        return {}
    return json.loads(notes_path.read_text(encoding="utf-8"))


def save_notes(notes_path: Path, notes: dict[str, str]) -> None:
    notes_path.parent.mkdir(parents=True, exist_ok=True)
    notes_path.write_text(json.dumps(dict(sorted(notes.items())), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def import_sheet_csv(csv_path: Path, db_path: Path, notes_path: Path, apply_new_rows: bool = False) -> dict:
    visits, _ = load_db(db_path)
    existing_ids = {v["visit_id"] for v in visits}
    notes = load_notes(notes_path)

    sheet_rows = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            sheet_rows.append(row)

    matched = 0
    notes_updated = 0
    sheet_only = []
    sheet_ids = set()

    for r in sheet_rows:
        vid = (r.get("Visit ID") or "").strip()
        if not vid:
            continue
        sheet_ids.add(vid)
        note = (r.get("Personal notes") or "").strip()
        if note and notes.get(vid) != note:
            notes[vid] = note
            notes_updated += 1
        if vid in existing_ids:
            matched += 1
        else:
            src = (r.get("Flight source") or "").strip()
            tcode = (r.get("Type code") or "").strip().upper()
            ac = (r.get("Aircraft") or "").strip()
            op = (r.get("Operator") or "").strip()
            arr = (r.get("Arrival (ET)") or "").strip() or None
            dep = (r.get("Departure (ET)") or "").strip() or None
            if src.startswith("https://") and tcode and ac and op and (arr or dep):
                sheet_only.append({
                    "visit_id": vid,
                    "tail": (r.get("Tail") or "").strip() or None,
                    "aircraft": ac,
                    "type_code": tcode,
                    "operator": op,
                    "inbound": (r.get("Inbound flight") or "").strip() or None,
                    "arrival_et": arr,
                    "departure_et": dep,
                    "origin": (r.get("Origin") or "").strip() or None,
                    "onward_landing": (r.get("Next landing") or "").strip() or None,
                    "significance": f"Imported from Pease visit index sheet ({op} {ac}).",
                    "purpose": "The purpose of this visit is unconfirmed.",
                    "priority": "recap",
                    "source_url": src,
                    "photo_url": (r.get("Photo") or "").strip() or None,
                    "supporting_url": (r.get("Supporting source") or "").strip() or None,
                    "update_state": "logged",
                })

    db_only = sorted(existing_ids - sheet_ids)
    if notes_updated:
        save_notes(notes_path, notes)

    inserted = 0
    if apply_new_rows and sheet_only:
        bak = backup_db(db_path)
        print(f"[sheet] Backup created -> {bak}")
        inserted, _ = insert_visits(db_path, sheet_only)

    summary = {
        "sheet_rows": len(sheet_rows),
        "matched": matched,
        "notes_updated": notes_updated,
        "sheet_only_valid": len(sheet_only),
        "inserted": inserted,
        "db_only": len(db_only),
    }
    print(
        f"[sheet] Reconciled {csv_path.name}: {matched} matched, {notes_updated} notes saved -> {notes_path.name}, "
        f"{len(sheet_only)} sheet-only new row(s) ({inserted} applied), {len(db_only)} DB-only row(s)."
    )
    return summary


def export_sheet_csv(db_path: Path, notes_path: Path, out_csv: Path) -> Path:
    notes = load_notes(notes_path)
    conn = sqlite3.connect(str(db_path))
    rows = conn.execute(
        "SELECT arrival_et, departure_et, tail, aircraft, type_code, operator, inbound, origin, onward_landing, source_url, photo_url, supporting_url, visit_id "
        "FROM visits ORDER BY coalesce(arrival_et, departure_et) DESC, visit_id"
    ).fetchall()
    conn.close()

    out_csv.parent.mkdir(parents=True, exist_ok=True)
    with out_csv.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(SHEET_HEADERS)
        for r in rows:
            vid = r[12]
            w.writerow([r[i] or "" for i in range(13)] + [notes.get(vid, "")])
    print(f"[sheet] Exported {len(rows)} rows (with {sum(1 for r in rows if notes.get(r[12]))} personal notes) -> {out_csv}")
    return out_csv


def main():
    p = argparse.ArgumentParser(description="Reconcile Pease visit index Google Sheet CSV with Pease-visits.sqlite.")
    p.add_argument("--db", type=Path, default=ROOT / "data" / "Pease-visits.sqlite")
    p.add_argument("--notes", type=Path, default=ROOT / "data" / "personal_notes.json")
    p.add_argument("--import-csv", type=Path, default=None, help="CSV exported from Google Sheets.")
    p.add_argument("--apply", action="store_true", help="Insert valid sheet-only visits into Pease-visits.sqlite.")
    p.add_argument("--export-csv", type=Path, default=None, help="Write merged 14-column CSV for Google Sheets.")
    args = p.parse_args()

    if not args.import_csv and not args.export_csv:
        p.error("Provide --import-csv and/or --export-csv.")
    if args.import_csv:
        import_sheet_csv(args.import_csv, args.db, args.notes, apply_new_rows=args.apply)
    if args.export_csv:
        export_sheet_csv(args.db, args.notes, args.export_csv)


if __name__ == "__main__":
    main()
