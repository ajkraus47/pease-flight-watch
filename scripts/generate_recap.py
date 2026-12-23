#!/usr/bin/env python3
"""Generate a data-driven Pease Flight Watch (KPSM) weekly recap in Markdown.

Matches the editorial rigor of Pease Flight Watch:
  - First recorded event (arrival_et or departure_et) determines the window.
  - Strict provenance: never fabricates mission purposes, unit assignments,
    or ATC runway assignments; surfaces disputed airfields transparently.
  - Correlates visits with real KPSM ASOS/METAR observations within +/-35 min
    and leaves unmatched visits blank.
"""

import argparse
import datetime
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_atlas import (
    ROOT,
    _parse_et_dt,
    join_weather_to_visits,
    load_db,
    load_weather_observations,
)


def fmt_et_human(stamp: str | None) -> str:
    if not stamp:
        return "—"
    dt = _parse_et_dt(stamp)
    if not dt:
        return stamp
    hour = dt.hour % 12 or 12
    ampm = "a.m." if dt.hour < 12 else "p.m."
    return f"{dt.strftime('%b')} {dt.day}, {hour}:{dt.minute:02d} {ampm}"


def fmt_dur(minutes: int | None) -> str:
    if minutes is None or minutes < 0:
        return "—"
    h, m = divmod(minutes, 60)
    if h >= 48:
        return f"{h / 24:.1f} days ({h}h {m}m)"
    if h > 0:
        return f"{h}h {m}m"
    return f"{m}m"


def compute_overlaps(visits: list[dict], min_overlap_min: int = 30) -> list[dict]:
    intervals = []
    for v in visits:
        a = _parse_et_dt(v.get("arrival_et"))
        d = _parse_et_dt(v.get("departure_et"))
        if a and d and d > a:
            intervals.append((a, d, v))
    intervals.sort(key=lambda x: x[0])
    overlaps = []
    for i in range(len(intervals)):
        a1, d1, v1 = intervals[i]
        for j in range(i + 1, len(intervals)):
            a2, d2, v2 = intervals[j]
            if a2 >= d1:
                break
            start = max(a1, a2)
            end = min(d1, d2)
            mins = int((end - start).total_seconds() // 60)
            if mins >= min_overlap_min and (v1["tail"] or v1["visit_id"]) != (v2["tail"] or v2["visit_id"]):
                overlaps.append({
                    "minutes": mins,
                    "start": start,
                    "end": end,
                    "v1": v1,
                    "v2": v2,
                })
    overlaps.sort(key=lambda x: (-x["minutes"], x["start"]))
    return overlaps


def is_transatlantic(v: dict, airports: dict) -> bool:
    for ap_name in (v.get("origin"), v.get("onward_landing")):
        if not ap_name:
            continue
        info = airports.get(ap_name)
        if info and info.get("region") in {"Europe", "Middle East", "North Atlantic"}:
            return True
    return False


def is_military_or_gov(v: dict, aircraft: dict) -> bool:
    op = (v.get("operator") or "").lower()
    cat = (aircraft.get(v.get("type_code"), {}).get("category") or "").lower()
    if any(k in cat for k in ("military", "airlift", "maritime", "vip", "helicopter")):
        return True
    return any(k in op for k in ("air force", "navy", "army", "raf", "royal air force", "nato", "heavy airlift", "coast guard", "military"))


def generate_recap(
    db_path: Path,
    weather_csv: Path,
    out_path: Path | None = None,
    days: int = 7,
    start_str: str | None = None,
    end_str: str | None = None,
    since_str: str | None = None,
) -> Path:
    visits, _context = load_db(db_path)
    aircraft = json.loads((ROOT / "data" / "aircraft_catalog.json").read_text(encoding="utf-8"))
    airports = json.loads((ROOT / "data" / "airports_catalog.json").read_text(encoding="utf-8"))
    airframes = json.loads((ROOT / "data" / "airframes_catalog.json").read_text(encoding="utf-8"))

    observations = load_weather_observations(weather_csv)
    wx_by_visit = join_weather_to_visits(visits, observations, max_delta_min=35)

    # Sort all visits chronologically by first recorded event
    enriched = []
    for v in visits:
        stamp = v.get("arrival_et") or v.get("departure_et")
        dt = _parse_et_dt(stamp)
        if dt is None:
            continue
        a_dt = _parse_et_dt(v.get("arrival_et"))
        d_dt = _parse_et_dt(v.get("departure_et"))
        dur_min = int((d_dt - a_dt).total_seconds() // 60) if (a_dt and d_dt and d_dt >= a_dt) else None
        enriched.append({
            **v,
            "_stamp": stamp,
            "_dt": dt,
            "_dur_min": dur_min,
            "_wx": wx_by_visit.get(v["visit_id"]),
            "_transatlantic": is_transatlantic(v, airports),
            "_military": is_military_or_gov(v, aircraft),
        })
    enriched.sort(key=lambda x: x["_dt"])

    if not enriched:
        raise ValueError("No visits with valid timestamps found in database.")

    latest_dt = enriched[-1]["_dt"]
    earliest_dt = enriched[0]["_dt"]

    if since_str:
        since_dt = _parse_et_dt(since_str)
        if not since_dt:
            raise ValueError(f"Invalid --since timestamp: {since_str}")
        window_end = _parse_et_dt(end_str) if end_str else latest_dt
        window_visits = [v for v in enriched if since_dt < v["_dt"] <= window_end]
        window_start = since_dt
        window_label = f"After {fmt_et_human(since_str)} through {window_end.strftime('%B')} {window_end.day}, {window_end.year} (Eastern)"
    else:
        if end_str:
            end_dt_parsed = _parse_et_dt(end_str) or datetime.datetime.strptime(end_str, "%Y-%m-%d").replace(hour=23, minute=59)
        else:
            end_dt_parsed = latest_dt
        if start_str:
            start_dt_parsed = _parse_et_dt(start_str) or datetime.datetime.strptime(start_str, "%Y-%m-%d")
        else:
            start_day = (end_dt_parsed.date() - datetime.timedelta(days=days - 1))
            start_dt_parsed = datetime.datetime.combine(start_day, datetime.time(0, 0))
        window_start, window_end = start_dt_parsed, end_dt_parsed
        window_visits = [v for v in enriched if window_start <= v["_dt"] <= window_end]
        if window_start.month == window_end.month:
            window_label = f"{window_start.strftime('%B')} {window_start.day}–{window_end.day}, {window_end.year} (Eastern)"
        else:
            window_label = f"{window_start.strftime('%B')} {window_start.day} – {window_end.strftime('%B')} {window_end.day}, {window_end.year} (Eastern)"

    # Earlier arrivals that departed during the window (for strict counting note)
    carried_over = [
        v for v in enriched
        if v["_dt"] < window_start
        and v.get("departure_et")
        and _parse_et_dt(v["departure_et"])
        and window_start <= _parse_et_dt(v["departure_et"]) <= window_end
    ]

    # Core window stats
    distinct_tails = sorted({v["tail"] for v in window_visits if v.get("tail")})
    unreg_visits = [v for v in window_visits if not v.get("tail")]
    distinct_types = sorted({v["type_code"] for v in window_visits})
    trans_visits = [v for v in window_visits if v["_transatlantic"]]
    mil_visits = [v for v in window_visits if v["_military"]]

    # Repeat tails in window & across full log
    win_tail_counts = Counter(v["tail"] for v in window_visits if v.get("tail"))
    all_tail_counts = Counter(v["tail"] for v in enriched if v.get("tail"))
    win_repeats = [(t, c) for t, c in win_tail_counts.most_common() if c > 1]
    all_repeats = [(t, c) for t, c in all_tail_counts.most_common() if c > 1]

    # Weather stats for window
    wx_matched = [v for v in window_visits if v["_wx"]]
    wx_unmatched = [v for v in window_visits if not v["_wx"]]
    r34 = sum(1 for v in wx_matched if v["_wx"]["favored_runway"] == "34")
    r16 = sum(1 for v in wx_matched if v["_wx"]["favored_runway"] == "16")
    r_calm = sum(1 for v in wx_matched if v["_wx"]["favored_runway"] == "Calm")

    coldest = min((v for v in wx_matched if v["_wx"]["temperature_f"] is not None), key=lambda x: x["_wx"]["temperature_f"], default=None)
    warmest = max((v for v in wx_matched if v["_wx"]["temperature_f"] is not None), key=lambda x: x["_wx"]["temperature_f"], default=None)
    windiest = max((v for v in wx_matched if v["_wx"]["wind_knots"] is not None), key=lambda x: x["_wx"]["wind_knots"], default=None)

    # Disputed airfields in window
    disputed_visits = [
        v for v in window_visits
        for ap in (v.get("origin"), v.get("onward_landing"))
        if ap and airports.get(ap, {}).get("disputed")
    ]

    # Top types & operators
    type_counts = Counter(v["type_code"] for v in window_visits)
    op_counts = Counter(v["operator"] for v in window_visits)
    overlaps = compute_overlaps(window_visits, min_overlap_min=30)

    # Highlights (prioritize priority == highlight, then notable transatlantic / rare types)
    prio_rank = {"highlight": 0, "notable": 1, "recap": 2}
    standouts = sorted(
        window_visits,
        key=lambda v: (prio_rank.get(v.get("priority", "recap"), 2), -v["_dt"].timestamp()),
    )
    # Deduplicate by tail for the narrative showcase so one multi-leg tail doesn't repeat 3 times
    seen_standout_tails = set()
    featured = []
    for v in standouts:
        tk = v.get("tail") or v["visit_id"]
        if tk in seen_standout_tails:
            continue
        if v.get("priority") in {"highlight", "notable"} or len(featured) < 6:
            seen_standout_tails.add(tk)
            featured.append(v)
        if len(featured) >= 8:
            break

    # New visits since Dec 20 19:00 ET (handy bridge if the Dec 20 recap is in the window)
    dec20_cutoff = datetime.datetime(2026, 12, 20, 19, 0)
    since_dec20 = [v for v in enriched if v["_dt"] > dec20_cutoff] if window_end > dec20_cutoff else []

    title_date = f"{window_end.strftime('%B')} {window_end.day}, {window_end.year}"
    lines = [
        f"# Pease flight recap | {title_date}",
        "",
        f"## Portsmouth, NH (KPSM) / {window_label}",
        "",
    ]

    unreg_clause = ""
    if unreg_visits:
        unreg_desc = ", ".join(f"{v['aircraft']} (`{v['inbound'] or v['type_code']}`)" for v in unreg_visits)
        unreg_clause = f" and {len(unreg_visits)} visit with unavailable registration ({unreg_desc})"

    lines.append(
        f"The Pease Flight Watch log records **{len(window_visits)} selected visits** during this window across "
        f"**{len(distinct_tails)} identified airframes**{unreg_clause} and **{len(distinct_types)} aircraft types**. "
        f"Military and government movements account for **{len(mil_visits)} visits**, while **{len(trans_visits)} visits** "
        f"involved transatlantic or Middle East corridors. Across the full log ({earliest_dt.strftime('%b %d')}–{latest_dt.strftime('%b %d, %Y')}), "
        f"**{len(enriched)} visits** and **{len({v['tail'] for v in enriched if v.get('tail')})} distinct identified airframes** are archived."
    )
    if since_dec20 and window_start <= dec20_cutoff:
        sd_tails = len({v["tail"] for v in since_dec20 if v.get("tail")})
        sd_types = Counter(v["type_code"] for v in since_dec20).most_common(3)
        sd_top = ", ".join(f"{cnt}× `{tc}`" for tc, cnt in sd_types)
        lines.append("")
        lines.append(
            f"> **Since the Dec 20, 7 p.m. ET recap:** **{len(since_dec20)} new visits** across "
            f"**{sd_tails} identified airframes** were logged between "
            f"{fmt_et_human(since_dec20[0]['_stamp'])} and {fmt_et_human(since_dec20[-1]['_stamp'])} ET "
            f"(led by {sd_top})."
        )

    lines.extend(["", "## Standout visits & airframes", ""])
    for v in featured:
        tail_disp = v["tail"] or f"{v['inbound'] or v['type_code']} (reg. unavail.)"
        af = airframes.get(v["tail"] or f"UNK-{v.get('inbound') or v['type_code']}", {})
        route_bits = []
        if v.get("origin"):
            route_bits.append(f"from {v['origin']}")
        if v.get("onward_landing"):
            route_bits.append(f"onward to {v['onward_landing']}")
        route_str = "; ".join(route_bits) if route_bits else "local Pease movement"
        wx_str = ""
        if v["_wx"]:
            w = v["_wx"]
            if w["wind_knots"] is not None:
                deg_str = f"{round(w['wind_deg_resolved'])}°" if w["wind_deg_resolved"] is not None else ""
                wdir_str = w["wind_cardinal"] or deg_str
                wind_desc = f"{wdir_str} {w['wind_knots']:.1f} kt".strip()
            else:
                wind_desc = "calm"
            t_desc = f"{w['temperature_f']:.1f}°F" if w["temperature_f"] is not None else "temp n/a"
            wx_str = f" KPSM ASOS ({w['obs_et']} ET): {t_desc}, wind {wind_desc}."
        links = [f"[flight record]({v['source_url']})"]
        if v.get("photo_url"):
            links.append(f"[photo]({v['photo_url']})")
        if v.get("supporting_url"):
            links.append(f"[supporting reference]({v['supporting_url']})")
        dur_note = f" Ground stay: {fmt_dur(v['_dur_min'])}." if v["_dur_min"] is not None else ""
        prior_raw = (af.get("prior_pease_sighting") or "").strip().rstrip(".")
        skip_prior = any(
            kw in prior_raw.lower()
            for kw in ("not yet", "first logged", "logged visit in", "current window", "no prior", "first falcon")
        )
        prior_note = f" {prior_raw}." if prior_raw and not skip_prior else ""
        purpose_note = f" *{v['purpose']}*" if (v.get("purpose") or "").strip() else ""
        inb_part = f", {v['inbound']}" if v.get("inbound") else ""
        lines.append(
            f"- **{v['aircraft']} `{tail_disp}` ({v['operator']}{inb_part}) — {fmt_et_human(v['_stamp'])} ET:** "
            f"{v['significance']} Route: {route_str}.{dur_note}{wx_str}{prior_note}{purpose_note} "
            f"({' · '.join(links)})"
        )

    lines.extend(["", "## Traffic mix & repeat airframes", ""])
    top_types_str = ", ".join(f"`{tc}` ({cnt})" for tc, cnt in type_counts.most_common(6))
    top_ops_str = ", ".join(f"{op} ({cnt})" for op, cnt in op_counts.most_common(5))
    lines.append(f"- **Most frequent aircraft types:** {top_types_str}.")
    lines.append(f"- **Top operators in window:** {top_ops_str}.")

    if win_repeats:
        rep_items = []
        for tail, cnt in win_repeats:
            vs = [v for v in window_visits if v.get("tail") == tail]
            cs = sorted({v["inbound"] for v in vs if v.get("inbound")})
            cs_note = f" via {' / '.join(f'`{c}`' for c in cs)}" if cs else ""
            rep_items.append(f"`{tail}` ({vs[0]['type_code']}, {cnt}×{cs_note})")
        lines.append(f"- **Repeat visitors in this window:** {', '.join(rep_items)}.")
    else:
        lines.append("- **Repeat visitors in this window:** None.")

    if len(all_repeats) > len(win_repeats):
        lines.append(
            f"- **Cumulative multi-visit airframes ({earliest_dt.strftime('%b %d')}–{latest_dt.strftime('%b %d')}):** "
            + ", ".join(f"`{t}` ({c}×)" for t, c in all_repeats)
            + "."
        )

    if overlaps:
        lines.extend(["", "## Ramp overlaps (confirmed simultaneous ground stays)", ""])
        for ov in overlaps[:6]:
            v1, v2 = ov["v1"], ov["v2"]
            t1 = v1["tail"] or v1["inbound"] or v1["type_code"]
            t2 = v2["tail"] or v2["inbound"] or v2["type_code"]
            lines.append(
                f"- **{fmt_dur(ov['minutes'])} overlap** ({ov['start'].strftime('%b %d %H:%M')}–{ov['end'].strftime('%b %d %H:%M')} ET): "
                f"`{t1}` ({v1['aircraft']}, {v1['operator']}) and `{t2}` ({v2['aircraft']}, {v2['operator']})."
            )

    lines.extend(["", "## KPSM weather & Runway 16/34 wind correlation", ""])
    lines.append(
        f"Matched **{len(wx_matched)} of {len(window_visits)} visits** to real Portsmouth International at Pease (KPSM) ASOS/METAR "
        f"observations within ±35 minutes (**{len(wx_unmatched)} left blank** where no observation fell inside the tolerance window)."
    )
    lines.append("")
    lines.append(
        f"- **Wind-favored runway axis (computed from KPSM ASOS vs. True 164°/344°, calm < 3 kt):** "
        f"Runway 34 favored **{r34}**, Runway 16 favored **{r16}**, Calm/Light **{r_calm}**. "
        f"*(Computed wind preference only; actual ATC runway assignment is unconfirmed unless documented in source records.)*"
    )
    if coldest:
        cw = coldest["_wx"]
        tied_c = [v for v in wx_matched if v["_wx"]["temperature_f"] == cw["temperature_f"]]
        who_c = "; ".join(f"`{v['tail'] or v['type_code']}` ({v['aircraft']}) at {fmt_et_human(v['_stamp'])} ET" for v in tied_c)
        lines.append(
            f"- **Coldest arrival/event:** **{cw['temperature_f']:.1f}°F** — {who_c} "
            f"(KPSM obs {cw['obs_et']} ET, ±{cw['delta_min']} min)."
        )
    if warmest:
        ww = warmest["_wx"]
        tied_w = [v for v in wx_matched if v["_wx"]["temperature_f"] == ww["temperature_f"]]
        who_w = "; ".join(f"`{v['tail'] or v['type_code']}` ({v['aircraft']}) at {fmt_et_human(v['_stamp'])} ET" for v in tied_w)
        lines.append(
            f"- **Warmest arrival/event:** **{ww['temperature_f']:.1f}°F** — {who_w} "
            f"(KPSM obs {ww['obs_et']} ET, ±{ww['delta_min']} min)."
        )
    if windiest:
        mw = windiest["_wx"]
        tied_m = [v for v in wx_matched if v["_wx"]["wind_knots"] == mw["wind_knots"]]
        who_m = "; ".join(f"`{v['tail'] or v['type_code']}` ({v['aircraft']}) at {fmt_et_human(v['_stamp'])} ET" for v in tied_m)
        wdir = mw["wind_cardinal"] or (f"{round(mw['wind_deg_resolved'])}°" if mw["wind_deg_resolved"] is not None else "var.")
        xw_note = f", crosswind {mw['crosswind_kt']:.1f} kt" if mw["crosswind_kt"] is not None else ""
        lines.append(
            f"- **Windiest arrival/event:** **{mw['wind_knots']:.1f} kt from {wdir}**{xw_note} — {who_m} "
            f"(KPSM obs {mw['obs_et']} ET)."
        )
    if wx_unmatched:
        unm_list = ", ".join(f"`{v['tail'] or v['type_code']}` ({v['_stamp']} ET)" for v in wx_unmatched)
        lines.append(f"- **Unmatched weather (intentionally blank):** {unm_list}.")

    lines.extend(["", "## Research & provenance notes", ""])
    lines.append(
        f"- **Counting rule:** The first recorded event (`arrival_et`, or `departure_et` when no arrival is logged) determines the window. "
        f"{len(carried_over)} earlier arrival{'s' if len(carried_over) != 1 else ''} departed during this window and {'is' if len(carried_over) == 1 else 'are'} excluded from the window count."
    )
    if disputed_visits:
        disp_str = "; ".join(
            f"`{v['tail'] or v['type_code']}` on {v['_stamp']} ET ({v.get('origin') or v.get('onward_landing')})"
            for v in disputed_visits
        )
        lines.append(
            f"- **Disputed airfields preserved verbatim:** {disp_str}. Conflicting Flightradar24 / FlightAware / AirNav Radar endpoints are flagged rather than resolved by guesswork."
        )
    lines.append(
        "- **Mission & passenger limits:** Unless explicitly stated in a verified primary source, mission purpose, cargo/passenger load, and active ATC runway usage remain unconfirmed."
    )

    lines.extend([
        "",
        "## Window visit log",
        "",
        "| First Event (ET) | Tail | Type | Operator | Callsign | Route (Origin → Next) | KPSM Weather (±35m) |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ])
    for v in reversed(window_visits):
        tail_disp = v["tail"] or "*(unavail.)*"
        route = f"{v.get('origin') or '—'} → {v.get('onward_landing') or '—'}"
        if v["_wx"]:
            w = v["_wx"]
            t_part = f"{w['temperature_f']:.1f}°F" if w["temperature_f"] is not None else "—"
            w_part = f"{w['wind_knots']:.1f}kt" if w["wind_knots"] is not None else "—"
            rwy_part = "Calm" if w["favored_runway"] == "Calm" else f"Rwy {w['favored_runway']}"
            wx_cell = f"{t_part}, {w_part} ({rwy_part})"
        else:
            wx_cell = "—"
        cs_cell = f"`{v['inbound']}`" if v.get("inbound") else "—"
        lines.append(
            f"| {v['_stamp']} | `{tail_disp}` | `{v['type_code']}` | {v['operator']} | "
            f"{cs_cell} | {route} | {wx_cell} |"
        )

    content = "\n".join(lines) + "\n"
    if out_path is None:
        out_path = ROOT / "dist" / f"Pease-recap-{window_end.strftime('%Y-%m-%d')}.md"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(content, encoding="utf-8")
    print(f"Generated weekly recap -> {out_path} ({len(window_visits)} window visits, {len(wx_matched)}/{len(window_visits)} wx)")
    return out_path


def main():
    p = argparse.ArgumentParser(description="Generate a Pease Flight Watch weekly Markdown recap.")
    p.add_argument("--db", type=Path, default=ROOT / "data" / "Pease-visits.sqlite")
    p.add_argument("--weather-csv", type=Path, default=ROOT / "data" / "kpsm_weather.csv")
    p.add_argument("--out", type=Path, default=None)
    p.add_argument("--days", type=int, default=7, help="Rolling window size in days (default: 7).")
    p.add_argument("--start", type=str, default=None, help="Explicit start date/time ET (YYYY-MM-DD or YYYY-MM-DD HH:MM).")
    p.add_argument("--end", type=str, default=None, help="Explicit end date/time ET (YYYY-MM-DD or YYYY-MM-DD HH:MM).")
    p.add_argument("--since", type=str, default=None, help="Exclusive start timestamp ET (e.g. '2026-12-20 19:00').")
    args = p.parse_args()
    generate_recap(
        args.db,
        args.weather_csv,
        out_path=args.out,
        days=args.days,
        start_str=args.start,
        end_str=args.end,
        since_str=args.since,
    )


if __name__ == "__main__":
    main()
