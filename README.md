# Pease Flight Watch (KPSM)

Interactive route atlas, 1:1 multi-aircraft scale studio, 50-airframe tail registry & verified photo directory, Runway 16/34 field-length & geo-accurate Great Bay approach map, callsign decoder, **Deeper Pattern Intelligence** studio, interactive weekly editions reader, and automated GitHub Actions / SQLite pipeline for **Portsmouth International Airport at Pease (`KPSM` / `PSM`)**, New Hampshire.

## Live Site & Offline Atlas

- **GitHub Pages:** `https://ajkraus47.github.io/pease-flight-watch/` (auto-published from root `index.html`)
- **100% Offline Bundle:** `dist/Pease-Atlas-Standalone.html` (zero external network dependencies; Light & Dark themes; local browser logging & JSON/CSV export)

## What's Inside the Atlas

1. **Route Atlas** — Great-circle flight corridors on offline Natural Earth 110m coastlines + US state borders, with Atlantic/Global/North America/New England presets, collision-avoiding labels, animated playback, and transparent disputed-airfield badges.
2. **Hangar & Tails**
   - **1:1 Scale Studio + Aircraft Types (26)** — Compare **2 to 4 Pease visitors simultaneously** at exact physical scale on a calibrated feet-per-pixel grid alongside wingspan, length, MTOW, range, and KPSM Runway 16/34 takeoff roll bars.
   - **Tail Registry (50 Airframes)** — Individual dossiers across all 49 identified tails (plus unregistered Hawker 4000 `NCC1701`), procurement serials, livery/markings, prior Pease sightings, callsign history, and clickable Airframe History modals.
   - **Verified Photo Directory (44 Tails)** — Curated offline-safe links to verified external airframe photography (JetPhotos, AirHistory, Airport-Data / Pease spotters, Planespotters) without hotlinking.
3. **Runway & Callsigns**
   - **KPSM Runway 16/34 Operations & Geo Approach Map** — Toggle between the **Field-Length Schematic** (11,321 × 150 ft takeoff/landing rolls) and the **Geo Approach Map** (Great Bay, Piscataqua River, Portsmouth Harbor, exact True 164°/344° runway, 1.5/3 nm range rings, ramps, public spotting areas, and dynamic wind-favored final glidepath).
   - **KPSM Weather Correlation** — Matched within ±35 minutes to real hourly KPSM ASOS/METAR observations (unmatched stays blank), wind-vs-temperature scatter plot, and raw METAR readout.
   - **Callsign Decoder (26 Prefixes)** — Radio telephony, command authority, provenance limits, and one-click Flight Log filtering.
4. **Patterns & Intel (Deeper Longitudinal Intelligence)**
   - **Origin → Pease → Onward Corridor Bridge (Interactive Sankey)** — 3-stage interactive flow diagram (`By Region` and `Transatlantic Bases` modes) linking origins through Pease mission roles to onward destinations, plus Corridor Turnaround & Distance cards.
   - **Fleet & Program Milestone Tracker** — Dynamic longitudinal tracking across NATO SAC Pápa C-17As (`1/3`), USAF C-17A procurement pipeline, Atlas Air widebody bridge & automatic callsign-switch radar, Navy/USMC maritime & airlift, Allied/foreign & Swiss deliveries, and NetJets/Army PAT fleets.
   - **Activity Calendar Heatmap & New-vs-Returning Tail Discovery** — Multi-month clickable calendar density grid paired with daily first-time airframe discoveries vs. repeat sightings.
   - **Crosswind Exposure by Class & FAA Flight Category / Seasonal Runway Axis** — Calibrated crosswind dot-strip chart across all 6 aircraft classes, strict FAA VFR/MVFR/IFR classification (leaving temp/wind-only rows transparently labeled), and monthly Runway 34 vs. Runway 16 trend bars.
   - Plus **Tarmac Occupancy Overlap Gantt**, **24h Arrival Clock**, **Turnaround Profile**, **Daily Cadence**, **Repeat Visitors**, and **External Context Baseline**.
5. **Editions (Interactive Weekly Dispatches)** — Built-in reader for weekly recaps with inline great-circle mini route maps, KPSM weather strips, clickable tail badges that open Airframe History modals right inside the article, and clean Print / Save PDF styling.
6. **Flight Log & Ongoing Logger** — Full searchable, filterable log with matched KPSM weather, source/photo links, personal notes (`localStorage`), and a `+ Log Visit` modal.

## Zero-Friction Automation & Local Workflows

### Auto-Publish via GitHub Actions (No Laptop Required)
Drop any browser-exported `pease-flight-watch-backup-*.json` file into `inbox/` via the GitHub web or mobile UI and commit to `main`. `.github/workflows/sync-atlas.yml` automatically:
1. Merges new visits into `data/Pease-visits.sqlite` (and archives processed drops to `inbox/processed/`).
2. Fetches fresh KPSM routine ASOS/METAR hourly observations (including sky ceilings & visibility) from Iowa Environmental Mesonet.
3. Generates the latest weekly recap, rebuilds `index.html`, runs `tests/verify_atlas.py`, and pushes so GitHub Pages redeploys automatically.
4. Also runs automatically every **Sunday evening (23:00 UTC)** for weekly KPSM weather & recap refreshes.

### Local CLI Tools (Python 3.10+ stdlib only — zero `pip` installs)

```bash
# Single-command full sync (recap -> Atlas + GitHub Pages index.html + logs + verification)
python3 scripts/sync_all.py

# Import browser JSON drafts + fetch/backfill KPSM ASOS hourly observations from IEM
python3 scripts/sync_all.py --from-json path/to/backup.json --fetch-iem

# Smart quick-ingest research helper (auto-resolves ICAO codes like RMS/DOV/ADW,
# detects repeat tails & callsign switches, previews KPSM weather)
python3 scripts/ingest_draft.py \
  --source-url "https://www.flightradar24.com/data/playback/..." \
  --tail "08-0001" --type-code C17 --operator "NATO Heavy Airlift Wing" \
  --inbound "BRK99" --arrival-et "2026-12-28 15:10" \
  --origin RMS --onward-landing DOV --priority highlight
# Add --write-inbox to queue for GitHub Actions, or --commit to append & rebuild locally

# Two-way reconciliation with your 'Pease visit index' Google Sheet CSV (keeps personal notes local & gitignored)
python3 scripts/sync_sheet.py --import-csv ~/Downloads/Pease-visit-index.csv --apply
python3 scripts/sync_sheet.py --export-csv dist/Pease-visit-index.csv

# Run full automated integrity, catalog coverage, weather tolerance, and privacy checks
python3 tests/verify_atlas.py
```

## Provenance & Editorial Standards

- **Strict separation of confirmed logs vs. background context:** External baseline figures (`context` table) are never mixed into confirmed Pease visit totals.
- **No fabricated mission claims:** Unless stated in a verified primary source, visit purpose, cargo/passenger loads, and active ATC runway assignments remain marked unconfirmed.
- **Disputed airfields preserved:** Conflicting tracking endpoints (e.g., `Germany (airport disputed)`, `Ohio (departure airfield disputed)`) are explicitly flagged rather than guessed.
- **Weather & flight-category discipline:** Visits are matched to KPSM ASOS/METAR observations only within ±35 minutes; unmatched visits stay blank, and observations without ceiling/visibility remain transparently labeled `Temp & Wind Obs Only`.
