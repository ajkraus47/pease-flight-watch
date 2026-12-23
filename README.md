# Pease Flight Watch (KPSM)

Interactive route atlas, aircraft & airframe hangar, Runway 16/34 field-length & KPSM ASOS wind visualizer, callsign decoder, temporal pattern studio, and SQLite-backed flight log for **Portsmouth International Airport at Pease (`KPSM` / `PSM`)**, New Hampshire.

## Live Site & Offline Atlas

- **GitHub Pages:** `https://ajkraus47.github.io/pease-flight-watch/` (served from root `index.html`)
- **100% Offline Bundle:** `dist/Pease-Atlas-Standalone.html` (zero external network dependencies; Light & Dark themes; local browser logging & JSON/CSV export)

## What's Inside the Atlas

1. **Route Atlas** — Great-circle flight corridors on offline Natural Earth 110m coastlines + US state borders, with Atlantic/Global/North America/New England presets, collision-avoiding labels, animated live-playback mode, and transparent disputed-airfield badges.
2. **Hangar & Tails**
   - **Aircraft Types (26)** — Normalized top-down vector silhouettes, verified wingspan/length/MTOW/range/ceiling specs, takeoff/landing roll requirements, and Pease visit histories.
   - **Tail Registry (50 Airframes)** — Individual airframe dossiers across all 49 identified tails (plus the unregistered Hawker 4000 `NCC1701`), serial/procurements, markings, prior Pease sightings, callsign history, and one-click Airframe History modals.
3. **Runway & Callsigns**
   - **KPSM Runway 16/34 Schematic (11,321 × 150 ft, True 164° / 344°)** — Interactive ramp reference (157th ARW KC-46A, Port City Air FBO, PlaneSense HQ, Civilian Terminal), aircraft takeoff/landing roll scale overlay, and live headwind/crosswind vector diagram matched to real KPSM ASOS/METAR observations.
   - **KPSM Weather Correlation** — Wind-favored runway distribution (computed from ASOS vs. True 164°/344°; active ATC runway stays marked unconfirmed unless documented), temperature/wind scatter plot, and matched weather badges across visits (unmatched visits remain intentionally blank).
   - **Callsign Decoder (26 Prefixes)** — Radio telephony, assigning authority, meaning, and strict provenance limits for military (`RCH`, `CMB`, `CNV`, `BRK`, `RRR`, `VENUS`, `PAT`, `WING`, `JEDI`, `WLDCT`, etc.) and civil/charter prefixes, with one-click Flight Log filtering.
4. **Patterns Over Time** — Daily traffic cadence + cumulative unique airframes, hour-of-day arrival rhythm (ET), ground-stay overlap Gantt chart, and repeat-visitor tracker.
5. **Flight Log & Ongoing Logger** — Full searchable, filterable log with matched KPSM weather, source/photo links, personal notes (`localStorage`), and a `+ Log New Visit` modal that exports SQLite-compatible JSON backups or 14-column CSVs.

## Local Workflow & Automation

Everything builds from the single source of truth (`data/Pease-visits.sqlite`) and real KPSM hourly ASOS/METAR records (`data/kpsm_weather.csv`) using Python 3.10+ stdlib only (no `pip` packages required).

```bash
# Single-command full sync: build Standalone + Artifact + GitHub Pages index.html,
# export Markdown log & 14-column CSV index, generate weekly recap, and verify integrity
python3 scripts/sync_all.py

# Import browser-logged draft visits + refresh KPSM ASOS observations from Iowa Environmental Mesonet
python3 scripts/sync_all.py --from-json path/to/pease-flight-watch-backup.json --fetch-iem

# Log a single new visit via CLI (automatically backs up SQLite first)
python3 scripts/log_visit.py \
  --arrival-et "2026-12-26 14:30" \
  --tail "08-8195" --type-code C17 --aircraft "Boeing C-17A Globemaster III" \
  --operator "U.S. Air Force" --inbound "RCH401" \
  --origin "Ramstein Air Base, Germany (RMS / ETAR)" \
  --priority notable --source-url "https://www.flightradar24.com/..." \
  --significance "Transatlantic C-17A arrival at Pease."

# Generate a custom-window weekly recap Markdown report
python3 scripts/generate_recap.py --days 7
python3 scripts/generate_recap.py --since "2026-12-20 19:00"

# Run automated integrity, catalog coverage, weather tolerance, and privacy checks
python3 tests/verify_atlas.py
```

## Project Layout

```text
pease-flight-watch/
├── index.html                  # GitHub Pages entry point (exact copy of Standalone Atlas)
├── .nojekyll                   # Bypass Jekyll processing on GitHub Pages
├── data/
│   ├── Pease-visits.sqlite     # Primary flight log database (visits, context, views)
│   ├── kpsm_weather.csv        # Real KPSM hourly ASOS/METAR observations (ET/UTC)
│   ├── aircraft_catalog.json   # 26 ICAO aircraft types + Runway 16/34 roll specs
│   ├── airframes_catalog.json  # 50 airframe dossiers (49 tails + 1 unregistered)
│   ├── airports_catalog.json   # Origin/onward airport coords & disputed-airfield flags
│   ├── callsigns_catalog.json  # 26 military/civil callsign decoders & provenance notes
│   └── map_geometry.json       # Compressed Natural Earth 110m coastlines & US borders
├── src/
│   ├── template.html           # Atlas HTML shell
│   ├── styles.css              # Semantic token styling (Light & Dark)
│   ├── silhouettes.js          # Normalized top-down SVG aircraft silhouettes
│   └── app.js                  # Interactive maps, charts, runway & logger UI
├── scripts/
│   ├── sync_all.py             # Single-command import + weather + build + recap + verify
│   ├── build_atlas.py          # Compiles Standalone, Artifact, index.html, MD & CSV
│   ├── generate_recap.py       # Data-driven weekly Markdown recap generator
│   └── log_visit.py            # Safe SQLite append with automatic timestamped backups
├── tests/
│   └── verify_atlas.py         # End-to-end data, HTML, weather & privacy checks
└── dist/
    ├── Pease-flight-log.md     # Generated Markdown flight journal
    ├── Pease-visit-index.csv   # Generated 14-column CSV index
    └── Pease-recap-*.md        # Generated dated weekly recaps
```

## Provenance & Editorial Standards

- **Strict separation of confirmed logs vs. background context:** External baseline figures (`context` table) are never mixed into confirmed Pease visit totals.
- **No fabricated mission claims:** Unless stated in a verified primary source, visit purpose, cargo/passenger loads, and active ATC runway assignments remain marked unconfirmed.
- **Disputed airfields preserved:** Conflicting tracking endpoints (e.g., `Germany (airport disputed)`, `Ohio (departure airfield disputed)`) are explicitly flagged rather than guessed.
- **Weather join discipline:** Visits are matched to KPSM ASOS/METAR observations only within ±35 minutes; visits outside that window stay blank.
