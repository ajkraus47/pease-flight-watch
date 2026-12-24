# Pease Flight Watch — Drop-In Draft Inbox

Drop any browser-exported `pease-flight-watch-backup-*.json` file (or draft created by `scripts/ingest_draft.py --write-inbox`) into this folder and commit it to `main` (you can upload directly via the GitHub mobile/web UI!).

GitHub Actions (`.github/workflows/sync-atlas.yml`) will automatically:
1. Back up and merge new visits into `data/Pease-visits.sqlite` (duplicates are safely ignored).
2. Refresh KPSM hourly ASOS/METAR observations (including ceilings & visibility) from Iowa Environmental Mesonet.
3. Generate the latest rolling weekly recap and rebuild the live GitHub Pages site (`index.html`).
4. Run `tests/verify_atlas.py` to enforce catalog integrity, weather tolerances, and privacy checks.
5. Archive processed JSON drops into `inbox/processed/`.
