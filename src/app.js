/* Pease Flight Watch (KPSM) — Interactive Atlas, Hangar, Patterns & Log Engine */
(function () {
  "use strict";

  const DATA = window.PEASE_DATA;
  const KPSM = { code: "KPSM", short_name: "Pease (KPSM)", city: "Portsmouth, NH", lat: 43.0779, lon: -70.8233 };

  const CATEGORIES = [
    { name: "Heavy Military Airlift", short: "Heavy Airlift", token: "--chart-1" },
    { name: "Special Mission & Patrol", short: "Special Mission", token: "--chart-2" },
    { name: "Tactical & Rotorcraft", short: "Tactical / Rotor", token: "--chart-3" },
    { name: "Heavy Charter & Freight", short: "Heavy Charter", token: "--chart-4" },
    { name: "Business Jet", short: "Business Jet", token: "--chart-5" },
    { name: "Turboprop & Classic GA", short: "Turboprop / GA", token: "--chart-6" }
  ];

  const CAT_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.name, c]));

  const STORAGE_KEYS = {
    localVisits: "pease_fw_local_visits_v1",
    notes: "pease_fw_notes_v1",
    customAirports: "pease_fw_custom_airports_v1",
    theme: "pease_fw_theme_v1"
  };

  function safeStorageGet(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function safeStorageSet(key, val) {
    try {
      window.localStorage.setItem(key, JSON.stringify(val));
    } catch {
      /* Ignore storage quota/sandbox errors */
    }
  }

  const state = {
    tab: "map",
    localVisits: safeStorageGet(STORAGE_KEYS.localVisits, []),
    notes: safeStorageGet(STORAGE_KEYS.notes, {}),
    customAirports: safeStorageGet(STORAGE_KEYS.customAirports, {}),
    // Map view state
    mapPreset: "global",
    mapDirection: "all", // all | inbound | outbound | transatlantic
    mapCategories: new Set(CATEGORIES.map((c) => c.name)),
    mapQuery: "",
    mapSelectedAirport: null,
    mapAnimate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    viewBox: { x: 140, y: 120, w: 540, h: 335 },
    // Hangar, Tail Registry & Photo Directory state
    hangarMode: "types", // types | tails | photos
    hangarCategory: "ALL",
    hangarSort: "visits",
    compareA: "B744",
    compareB: "C17",
    compareC: "PC12",
    compareD: "MM24",
    tailFilter: "all",
    tailQuery: "",
    photoFilter: "all",
    photoQuery: "",
    // Airfield, Runway 16/34 & Decoder state
    rwyView: "schematic", // schematic | geomap
    rwyAircraft: "B744",
    rwyVisitId: null,
    decoderGroup: "ALL",
    decoderQuery: "",
    // Patterns & Deeper Intelligence state
    sankeyMode: "regions", // regions | hubs
    sankeyFilter: "all", // all | military | transatlantic | civil
    sankeyFocus: null, // { col: 'origin'|'mid'|'dest'|'link', key, origKey?, midKey?, destKey? }
    calSelectedDay: null,
    ganttWindow: "all",
    ganttSpotlight: null,
    clockHoverHour: null,
    // Weekly Editions state
    editionId: null,
    // Log state
    logQuery: "",
    logCategory: "ALL",
    logPriority: "ALL",
    logCallsign: "ALL",
    logOnlyTransatlantic: false,
    logOnlyRepeat: false,
    logSort: "newest"
  };

  /* -------------------- Utilities -------------------- */
  function esc(str) {
    if (str == null) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderMarkdownLinks(text) {
    if (!text) return "";
    let out = "";
    const re = /\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g;
    let lastIdx = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      out += esc(text.slice(lastIdx, m.index));
      out += `<a href="${esc(m[2])}" target="_blank" rel="noopener noreferrer">${esc(m[1])}</a>`;
      lastIdx = re.lastIndex;
    }
    out += esc(text.slice(lastIdx));
    return out;
  }

  function parseEt(s) {
    if (!s || s.length < 16) return null;
    const [d, t] = s.split(" ");
    const [y, mo, da] = d.split("-").map(Number);
    const [h, mi] = t.split(":").map(Number);
    return Date.UTC(y, mo - 1, da, h, mi);
  }

  function formatDuration(min) {
    if (min == null || isNaN(min)) return "—";
    if (min < 60) return `${min}m`;
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (h >= 48) {
      const days = (min / 1440).toFixed(1);
      return `${h}h ${m}m (${days}d)`;
    }
    return m ? `${h}h ${m}m` : `${h}h`;
  }

  function formatShortDate(stamp) {
    if (!stamp) return "—";
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const mo = parseInt(stamp.slice(5, 7), 10) - 1;
    const da = parseInt(stamp.slice(8, 10), 10);
    const tm = stamp.slice(11, 16);
    return `${months[mo] || ""} ${da}, ${tm}`;
  }

  function haversineNm(lat1, lon1, lat2, lon2) {
    const R = 3440.065;
    const toR = Math.PI / 180;
    const p1 = lat1 * toR, p2 = lat2 * toR;
    const dp = (lat2 - lat1) * toR;
    const dl = (lon2 - lon1) * toR;
    const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return Math.round(2 * R * Math.asin(Math.sqrt(Math.min(1, a))));
  }

  function getAirportsMap() {
    return Object.assign({}, DATA.airports, state.customAirports);
  }

  function getAircraftSpec(typeCode, fallbackName) {
    if (DATA.aircraft[typeCode]) return DATA.aircraft[typeCode];
    return {
      type_code: typeCode,
      display_name: fallbackName || typeCode,
      short_name: fallbackName || typeCode,
      manufacturer: "Custom / Logged Type",
      category: "Business Jet",
      silhouette_kind: "bizjet_mid",
      wingspan_ft: 60,
      length_ft: 60,
      height_ft: 18,
      mtow_lb: 30000,
      cruise_kt: 420,
      cruise_mach: "—",
      range_nm: 2000,
      ceiling_ft: 41000,
      engines_count: 2,
      engine_type: "Turbine",
      powerplant: "Not yet entered in catalog",
      first_flight: null,
      crew: "—",
      capacity: "—",
      role_summary: "Aircraft type logged directly in the browser studio. Add it to data/aircraft_catalog.json to populate full specs.",
      spotter_cues: "—",
      pease_context: "Logged at Pease (KPSM).",
      notable_fact: "—"
    };
  }

  function getCategoryColor(catName) {
    const c = CAT_MAP[catName];
    return c ? `var(${c.token})` : "var(--primary)";
  }

  function resolveCssColor(varExpr, fallback) {
    const m = /var\((--[^)]+)\)/.exec(varExpr);
    if (!m) return varExpr || fallback;
    const val = getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim();
    return val || fallback;
  }

  function extractCallsignPrefix(cs) {
    if (!cs) return null;
    const s = String(cs).trim().toUpperCase();
    if (s.startsWith("5Y")) return "5Y";
    if (s.startsWith("NCC1701")) return "NCC1701";
    if (/^N\d/.test(s)) return "N-REG";
    if (/^\d+$/.test(s)) return "NUMERIC";
    const m = /^([A-Z]+)/.exec(s);
    return m ? m[1] : s;
  }

  function getAllVisits() {
    const airports = getAirportsMap();
    const wxMap = DATA.weather_by_visit || {};
    const merged = [
      ...DATA.visits.map((v) => ({ ...v, isLocalDraft: false })),
      ...state.localVisits.map((v) => ({ ...v, isLocalDraft: true }))
    ];
    const tailCounts = {};
    for (const v of merged) {
      if (v.tail) tailCounts[v.tail] = (tailCounts[v.tail] || 0) + 1;
    }

    return merged.map((v) => {
      const spec = getAircraftSpec(v.type_code, v.aircraft);
      const arrMs = parseEt(v.arrival_et);
      const depMs = parseEt(v.departure_et);
      const durMin = arrMs != null && depMs != null ? Math.max(0, Math.round((depMs - arrMs) / 60000)) : null;
      const oAp = v.origin ? airports[v.origin] || null : null;
      const dAp = v.onward_landing ? airports[v.onward_landing] || null : null;
      const inNm = oAp && oAp.code !== "KPSM" ? haversineNm(oAp.lat, oAp.lon, KPSM.lat, KPSM.lon) : 0;
      const outNm = dAp && dAp.code !== "KPSM" ? haversineNm(KPSM.lat, KPSM.lon, dAp.lat, dAp.lon) : 0;
      const isTransatlantic = [oAp, dAp].some((a) => a && (a.region === "Europe" || a.region === "Middle East"));
      const isInternational = [oAp, dAp].some((a) => a && a.region !== "New England" && a.region !== "US Domestic");
      const stamp = v.arrival_et || v.departure_et;
      const tailKey = v.tail || `UNK-${v.inbound || v.type_code}`;
      return {
        ...v,
        tailKey,
        callsignPrefix: extractCallsignPrefix(v.inbound),
        weather: wxMap[v.visit_id] || null,
        spec,
        category: spec.category,
        stamp,
        dateKey: stamp ? stamp.slice(0, 10) : "",
        hourEt: stamp ? parseInt(stamp.slice(11, 13), 10) : null,
        arrMs,
        depMs,
        durMin,
        oAp,
        dAp,
        inNm,
        outNm,
        maxNm: Math.max(inNm, outNm),
        isTransatlantic,
        isInternational,
        tailVisitCount: v.tail ? tailCounts[v.tail] : 1,
        personalNote: state.notes[v.visit_id] || v.personal_notes || ""
      };
    }).sort((a, b) => (b.stamp || "").localeCompare(a.stamp || ""));
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove("show"), 2600);
  }

  /* -------------------- Mercator Projection & Great Circles -------------------- */
  const MAP_W = 1000;
  const MAP_H = 620;

  function project(lat, lon) {
    const clampedLat = Math.max(-72, Math.min(78, lat));
    const rad = (clampedLat * Math.PI) / 180;
    const x = ((lon + 180) / 360) * MAP_W;
    const mercN = Math.log(Math.tan(Math.PI / 4 + rad / 2));
    const y = MAP_H / 2 - (MAP_W * mercN) / (2 * Math.PI) + 78;
    return [x, y];
  }

  function boxFromBounds(minLon, maxLat, maxLon, minLat) {
    const [x1, y1] = project(maxLat, minLon);
    const [x2, y2] = project(minLat, maxLon);
    const w = x2 - x1;
    const h = y2 - y1;
    // Match 16:10 aspect ratio cleanly
    const targetRatio = 16 / 10;
    const curRatio = w / h;
    let fw = w, fh = h, fx = x1, fy = y1;
    if (curRatio > targetRatio) {
      fh = w / targetRatio;
      fy = y1 - (fh - h) / 2;
    } else {
      fw = h * targetRatio;
      fx = x1 - (fw - w) / 2;
    }
    return { x: fx, y: fy, w: fw, h: fh };
  }

  const MAP_PRESETS = {
    global: boxFromBounds(-128, 69, 68, 10),
    atlantic: boxFromBounds(-88, 67, 33, 27),
    north_america: boxFromBounds(-126, 57, -48, 12),
    new_england: boxFromBounds(-81, 48.5, -60, 35.5)
  };
  state.viewBox = { ...MAP_PRESETS.global };

  function greatCirclePoints(lat1, lon1, lat2, lon2, steps = 36) {
    const toR = Math.PI / 180;
    const toD = 180 / Math.PI;
    const p1 = lat1 * toR, l1 = lon1 * toR;
    const p2 = lat2 * toR, l2 = lon2 * toR;
    const x1 = Math.cos(p1) * Math.cos(l1), y1 = Math.cos(p1) * Math.sin(l1), z1 = Math.sin(p1);
    const x2 = Math.cos(p2) * Math.cos(l2), y2 = Math.cos(p2) * Math.sin(l2), z2 = Math.sin(p2);
    const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
    const omega = Math.acos(dot);
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      let x, y, z;
      if (omega < 1e-4) {
        x = x1 + f * (x2 - x1);
        y = y1 + f * (y2 - y1);
        z = z1 + f * (z2 - z1);
      } else {
        const s = Math.sin(omega);
        const a = Math.sin((1 - f) * omega) / s;
        const b = Math.sin(f * omega) / s;
        x = a * x1 + b * x2;
        y = a * y1 + b * y2;
        z = a * z1 + b * z2;
      }
      const lat = Math.atan2(z, Math.sqrt(x * x + y * y)) * toD;
      const lon = Math.atan2(y, x) * toD;
      pts.push(project(lat, lon));
    }
    return pts;
  }

  function ptsToPath(pts) {
    if (!pts.length) return "";
    let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
    for (let i = 1; i < pts.length; i++) {
      d += `L${pts[i][0].toFixed(2)},${pts[i][1].toFixed(2)}`;
    }
    return d;
  }

  function buildStaticLandPaths() {
    if (buildStaticLandPaths._cache) return buildStaticLandPaths._cache;
    const landD = DATA.map_geometry.land
      .map((ring) => {
        const p = ring.map(([lon, lat]) => project(lat, lon));
        return ptsToPath(p) + "Z";
      })
      .join(" ");
    const stateD = DATA.map_geometry.states
      .map((line) => ptsToPath(line.map(([lon, lat]) => project(lat, lon))))
      .join(" ");
    // Subtle graticule (every 20 deg lon, 15 deg lat)
    const grat = [];
    for (let lat = 0; lat <= 75; lat += 15) {
      const a = project(lat, -150), b = project(lat, 80);
      grat.push(`M${a[0].toFixed(1)},${a[1].toFixed(1)}L${b[0].toFixed(1)},${b[1].toFixed(1)}`);
    }
    for (let lon = -140; lon <= 60; lon += 20) {
      const a = project(-10, lon), b = project(75, lon);
      grat.push(`M${a[0].toFixed(1)},${a[1].toFixed(1)}L${b[0].toFixed(1)},${b[1].toFixed(1)}`);
    }
    buildStaticLandPaths._cache = { landD, stateD, gratD: grat.join(" ") };
    return buildStaticLandPaths._cache;
  }

  /* -------------------- Header & KPIs -------------------- */
  function renderHeaderAndKpis(allVisits) {
    const distinctTails = new Set(allVisits.filter((v) => v.tail).map((v) => v.tail)).size;
    const distinctTypes = new Set(allVisits.map((v) => v.type_code)).size;
    const dates = allVisits.map((v) => v.dateKey).filter(Boolean).sort();
    const spanText = dates.length ? `${dates[0]} to ${dates[dates.length - 1]}` : "—";
    const localCount = state.localVisits.length;

    const distinctTailKeys = new Set(allVisits.map((v) => v.tailKey)).size;
    const photoTailsCount = new Set(allVisits.filter((v) => v.photo_url).map((v) => v.tailKey)).size;
    document.getElementById("nav-meta").textContent = `${spanText} · Eastern Time${localCount ? ` · +${localCount} local draft${localCount > 1 ? "s" : ""}` : ""}`;
    document.getElementById("tab-count-map").textContent = allVisits.length;
    document.getElementById("tab-count-hangar").textContent = distinctTypes;
    document.getElementById("tab-count-log").textContent = allVisits.length;
    const edCountEl = document.getElementById("tab-count-editions");
    if (edCountEl) edCountEl.textContent = (DATA.editions || []).length;
    const btnTypes = document.getElementById("btn-mode-types");
    const btnTails = document.getElementById("btn-mode-tails");
    const btnPhotos = document.getElementById("btn-mode-photos");
    if (btnTypes) btnTypes.textContent = `Aircraft Types (${distinctTypes})`;
    if (btnTails) btnTails.textContent = `Tail Registry (${distinctTailKeys} Airframes)`;
    if (btnPhotos) btnPhotos.textContent = `Photo Directory (${photoTailsCount})`;

    const totalNm = allVisits.reduce((s, v) => s + v.inNm + v.outNm, 0);
    const transCount = allVisits.filter((v) => v.isTransatlantic).length;
    const durs = allVisits.map((v) => v.durMin).filter((d) => d != null).sort((a, b) => a - b);
    const medianDur = durs.length ? durs[Math.floor(durs.length / 2)] : null;
    const repeatTails = new Set(allVisits.filter((v) => v.tail && v.tailVisitCount > 1).map((v) => v.tail)).size;

    document.getElementById("kpi-strip").innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Logged Visits</div>
        <div class="kpi-value tnum">${allVisits.length}</div>
        <div class="kpi-sub">${distinctTails} tails · ${distinctTypes} aircraft types</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Transatlantic Share</div>
        <div class="kpi-value tnum">${Math.round((transCount / Math.max(1, allVisits.length)) * 100)}%</div>
        <div class="kpi-sub">${transCount} Europe / Middle East legs</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Tracked Corridors</div>
        <div class="kpi-value tnum">${totalNm.toLocaleString()} <span style="font-size:13px;font-weight:500;color:var(--muted-foreground)">nm</span></div>
        <div class="kpi-sub">Max leg: 5,760 nm (Abu Dhabi)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Median Ground Stay</div>
        <div class="kpi-value tnum">${formatDuration(medianDur)}</div>
        <div class="kpi-sub">${durs.filter((d) => d < 120).length} quick turns · ${durs.filter((d) => d >= 360).length} overnight+</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Repeat Airframes</div>
        <div class="kpi-value tnum">${repeatTails}</div>
        <div class="kpi-sub">Returned 2–3× during window</div>
      </div>
    `;
  }

  /* -------------------- View 1: Route Atlas -------------------- */
  let mapAnimRaf = null;
  let mapAnimPhase = 0;

  function getFilteredMapVisits(allVisits) {
    const q = state.mapQuery.trim().toLowerCase();
    return allVisits.filter((v) => {
      if (!state.mapCategories.has(v.category)) return false;
      if (state.mapDirection === "transatlantic" && !v.isTransatlantic) return false;
      if (state.mapDirection === "inbound" && (!v.oAp || v.oAp.code === "KPSM")) return false;
      if (state.mapDirection === "outbound" && (!v.dAp || v.dAp.code === "KPSM")) return false;
      if (q) {
        const hay = `${v.tail || ""} ${v.aircraft} ${v.type_code} ${v.operator} ${v.inbound || ""} ${v.origin || ""} ${v.onward_landing || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderMapView(allVisits) {
    const filtered = getFilteredMapVisits(allVisits);
    const { landD, stateD, gratD } = buildStaticLandPaths();
    const kpsmPt = project(KPSM.lat, KPSM.lon);

    // Aggregate airports & corridors
    const apStats = new Map();
    const legs = [];

    for (const v of filtered) {
      const catColor = getCategoryColor(v.category);
      if (v.oAp && v.oAp.code !== "KPSM" && (state.mapDirection === "all" || state.mapDirection === "inbound" || state.mapDirection === "transatlantic")) {
        if (state.mapDirection !== "transatlantic" || v.oAp.region === "Europe" || v.oAp.region === "Middle East") {
          const key = v.oAp.code + "|" + v.oAp.short_name;
          if (!apStats.has(key)) apStats.set(key, { key, ap: v.oAp, visits: [], inbound: 0, outbound: 0, nm: v.inNm });
          const st = apStats.get(key);
          st.inbound++;
          if (!st.visits.some((x) => x.visit_id === v.visit_id)) st.visits.push(v);
          legs.push({ visit: v, dir: "in", ap: v.oAp, apKey: key, nm: v.inNm, color: catColor, pts: greatCirclePoints(v.oAp.lat, v.oAp.lon, KPSM.lat, KPSM.lon, 32) });
        }
      }
      if (v.dAp && v.dAp.code !== "KPSM" && (state.mapDirection === "all" || state.mapDirection === "outbound" || state.mapDirection === "transatlantic")) {
        if (state.mapDirection !== "transatlantic" || v.dAp.region === "Europe" || v.dAp.region === "Middle East") {
          const key = v.dAp.code + "|" + v.dAp.short_name;
          if (!apStats.has(key)) apStats.set(key, { key, ap: v.dAp, visits: [], inbound: 0, outbound: 0, nm: v.outNm });
          const st = apStats.get(key);
          st.outbound++;
          if (!st.visits.some((x) => x.visit_id === v.visit_id)) st.visits.push(v);
          legs.push({ visit: v, dir: "out", ap: v.dAp, apKey: key, nm: v.outNm, color: catColor, pts: greatCirclePoints(KPSM.lat, KPSM.lon, v.dAp.lat, v.dAp.lon, 32) });
        }
      }
    }

    // Scale stroke widths gently based on current zoom level
    const zoomScale = state.viewBox.w / MAP_PRESETS.global.w;
    const swBase = Math.max(0.45, Math.min(2.2, 1.35 * zoomScale));
    const dotBase = Math.max(1.4, Math.min(5.5, 3.4 * zoomScale));
    const fontBase = Math.max(3.5, Math.min(11, 8.2 * zoomScale));

    // Deduplicate visual paths by (apKey + dir + category) to keep lines ultra crisp while keeping thickness proportional to count
    const arcGroups = new Map();
    for (const l of legs) {
      const gk = `${l.apKey}|${l.dir}|${l.visit.category}`;
      if (!arcGroups.has(gk)) {
        arcGroups.set(gk, { ...l, count: 0, visits: [] });
      }
      const g = arcGroups.get(gk);
      g.count++;
      g.visits.push(l.visit);
    }

    const selectedKey = state.mapSelectedAirport;

    const arcsHtml = Array.from(arcGroups.values())
      .map((g, idx) => {
        const isSel = selectedKey && g.apKey === selectedKey;
        const dimmed = selectedKey && !isSel;
        const opacity = dimmed ? 0.14 : isSel ? 0.95 : 0.62;
        const width = (isSel ? 1.8 : 1.0 + Math.min(g.count - 1, 3) * 0.35) * swBase;
        const dash = g.ap.disputed ? `stroke-dasharray="${(3.5 * zoomScale).toFixed(2)} ${(2.5 * zoomScale).toFixed(2)}"` : "";
        return `<path class="map-arc" data-apkey="${esc(g.apKey)}" data-idx="${idx}" d="${ptsToPath(g.pts)}" fill="none" stroke="${g.color}" stroke-width="${width.toFixed(2)}" stroke-opacity="${opacity}" stroke-linecap="round" ${dash} style="cursor:pointer;transition:stroke-opacity 0.15s;" />`;
      })
      .join("");

    // Animated pulses along top/selected routes
    const pulseCandidates = Array.from(arcGroups.values())
      .filter((g) => !selectedKey || g.apKey === selectedKey)
      .slice(0, 22);

    const pulseDotsHtml = pulseCandidates
      .map((g, i) => `<circle class="arc-pulse" data-pidx="${i}" r="${(dotBase * 0.62).toFixed(2)}" fill="${g.color}" opacity="${state.mapAnimate ? 0.92 : 0}" pointer-events="none" />`)
      .join("");

    // Airport nodes with 2D label collision avoidance & viewport-edge clamping
    const vb = state.viewBox;
    const hubR = dotBase * 1.65;
    const sortedAps = Array.from(apStats.values()).sort((a, b) => {
      const aSel = selectedKey === a.key ? 1 : 0;
      const bSel = selectedKey === b.key ? 1 : 0;
      if (aSel !== bSel) return bSel - aSel;
      const aIcon = ["OMAA", "LHPA", "TFFF", "BIKF", "LERT", "EGVN", "ETAR", "EGPK"].includes(a.ap.code) ? 1 : 0;
      const bIcon = ["OMAA", "LHPA", "TFFF", "BIKF", "LERT", "EGVN", "ETAR", "EGPK"].includes(b.ap.code) ? 1 : 0;
      if (b.visits.length !== a.visits.length) return b.visits.length - a.visits.length;
      return bIcon - aIcon;
    });

    // Track placed label bounding boxes (in SVG world units)
    const placedBoxes = [];
    const padBox = 2.0 * zoomScale;
    const overlapsAny = (box) => placedBoxes.some((b) =>
      box.x1 < b.x2 + padBox && box.x2 + padBox > b.x1 && box.y1 < b.y2 + padBox && box.y2 + padBox > b.y1
    );
    const insideView = (box) => {
      // Leave margin on right/bottom-right for zoom controls overlay
      const rightPad = (box.y2 > vb.y + vb.h * 0.62) ? vb.w * 0.08 : vb.w * 0.018;
      return box.x1 >= vb.x + vb.w * 0.01 && box.x2 <= vb.x + vb.w - rightPad &&
             box.y1 >= vb.y + vb.h * 0.02 && box.y2 <= vb.y + vb.h - vb.h * 0.09;
    };

    // Reserve KPSM hub label first
    const hubFs = fontBase * 1.12;
    const hubLblW = 12 * hubFs * 0.58;
    const hubLblX = kpsmPt[0] + hubR + 3 * zoomScale;
    const hubLblY = kpsmPt[1] - hubR * 0.6;
    placedBoxes.push({ x1: hubLblX, y1: hubLblY - hubFs, x2: hubLblX + hubLblW, y2: hubLblY + hubFs * 0.25 });

    const labelThreshold = zoomScale < 0.45 ? 1 : 2;

    const nodesHtml = sortedAps
      .map((st) => {
        const [px, py] = project(st.ap.lat, st.ap.lon);
        const isSel = selectedKey === st.key;
        const r = (dotBase + Math.min(st.visits.length - 1, 5) * (0.45 * zoomScale)) * (isSel ? 1.35 : 1);
        const primaryCat = st.visits[0]?.category;
        const col = getCategoryColor(primaryCat);
        const wantLabel = isSel || st.visits.length >= labelThreshold || ["OMAA", "LHPA", "TFFF", "BIKF", "LERT", "EGVN", "ETAR", "EGPK", "KLAX"].includes(st.ap.code);
        const marker = st.ap.disputed
          ? `<rect x="${(px - r).toFixed(2)}" y="${(py - r).toFixed(2)}" width="${(r * 2).toFixed(2)}" height="${(r * 2).toFixed(2)}" transform="rotate(45 ${px.toFixed(2)} ${py.toFixed(2)})" fill="var(--card)" stroke="var(--warning)" stroke-width="${(swBase * 1.1).toFixed(2)}" />`
          : `<circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="${r.toFixed(2)}" fill="${isSel ? col : "var(--card)"}" stroke="${col}" stroke-width="${(swBase * 1.2).toFixed(2)}" />`;

        let label = "";
        if (wantLabel) {
          const text = st.ap.short_name;
          const lw = text.length * fontBase * 0.56;
          const lh = fontBase * 1.05;
          const gap = r + 3.0 * zoomScale;
          // Prefer left placement near right edge (e.g., Abu Dhabi, Sofia, Pápa), otherwise try right -> left -> top -> bottom
          const nearRight = px > vb.x + vb.w * 0.78;
          const candidates = nearRight
            ? [
                { tx: px - gap, ty: py + fontBase * 0.34, anchor: "end", box: { x1: px - gap - lw, y1: py - lh * 0.65, x2: px - gap, y2: py + lh * 0.45 } },
                { tx: px, ty: py - gap, anchor: "middle", box: { x1: px - lw / 2, y1: py - gap - lh, x2: px + lw / 2, y2: py - gap } },
                { tx: px + gap, ty: py + fontBase * 0.34, anchor: "start", box: { x1: px + gap, y1: py - lh * 0.65, x2: px + gap + lw, y2: py + lh * 0.45 } },
                { tx: px, ty: py + gap + fontBase * 0.85, anchor: "middle", box: { x1: px - lw / 2, y1: py + gap, x2: px + lw / 2, y2: py + gap + lh } }
              ]
            : [
                { tx: px + gap, ty: py + fontBase * 0.34, anchor: "start", box: { x1: px + gap, y1: py - lh * 0.65, x2: px + gap + lw, y2: py + lh * 0.45 } },
                { tx: px - gap, ty: py + fontBase * 0.34, anchor: "end", box: { x1: px - gap - lw, y1: py - lh * 0.65, x2: px - gap, y2: py + lh * 0.45 } },
                { tx: px, ty: py - gap, anchor: "middle", box: { x1: px - lw / 2, y1: py - gap - lh, x2: px + lw / 2, y2: py - gap } },
                { tx: px, ty: py + gap + fontBase * 0.85, anchor: "middle", box: { x1: px - lw / 2, y1: py + gap, x2: px + lw / 2, y2: py + gap + lh } }
              ];
          const chosen = candidates.find((c) => insideView(c.box) && !overlapsAny(c.box)) || (isSel ? candidates[0] : null);
          if (chosen) {
            placedBoxes.push(chosen.box);
            label = `<text x="${chosen.tx.toFixed(2)}" y="${chosen.ty.toFixed(2)}" text-anchor="${chosen.anchor}" font-size="${fontBase.toFixed(2)}" font-weight="${isSel ? 700 : 500}" fill="var(--foreground)" opacity="${selectedKey && !isSel ? 0.38 : 0.9}" style="pointer-events:none;paint-order:stroke;stroke:var(--background);stroke-width:${(2.5 * zoomScale).toFixed(2)}px;stroke-linejoin:round;">${esc(text)}</text>`;
          }
        }
        return `<g class="map-node" data-apkey="${esc(st.key)}" style="cursor:pointer;">${marker}${label}</g>`;
      })
      .join("");

    // KPSM Home Hub marker
    const hubHtml = `
      <g class="map-hub" style="cursor:pointer;" data-hub="KPSM">
        <circle cx="${kpsmPt[0].toFixed(2)}" cy="${kpsmPt[1].toFixed(2)}" r="${(hubR * 2.1).toFixed(2)}" fill="var(--primary)" opacity="0.16" />
        <circle cx="${kpsmPt[0].toFixed(2)}" cy="${kpsmPt[1].toFixed(2)}" r="${hubR.toFixed(2)}" fill="var(--primary)" stroke="var(--background)" stroke-width="${(swBase * 1.3).toFixed(2)}" />
        <text x="${hubLblX.toFixed(2)}" y="${hubLblY.toFixed(2)}" font-size="${hubFs.toFixed(2)}" font-weight="700" fill="var(--primary)" style="pointer-events:none;paint-order:stroke;stroke:var(--background);stroke-width:${(3 * zoomScale).toFixed(2)}px;stroke-linejoin:round;">KPSM · Pease</text>
      </g>
    `;

    // Build SVG
    const mapSvg = document.getElementById("route-map-svg");
    mapSvg.setAttribute("viewBox", `${vb.x.toFixed(2)} ${vb.y.toFixed(2)} ${vb.w.toFixed(2)} ${vb.h.toFixed(2)}`);
    mapSvg.innerHTML = `
      <g class="grat" stroke="var(--border)" stroke-opacity="0.45" stroke-width="${(0.45 * zoomScale).toFixed(2)}" fill="none"><path d="${gratD}" /></g>
      <g class="land"><path d="${landD}" fill="var(--card)" stroke="var(--border)" stroke-width="${(0.65 * zoomScale).toFixed(2)}" stroke-linejoin="round" /></g>
      <g class="states"><path d="${stateD}" fill="none" stroke="var(--border)" stroke-opacity="0.65" stroke-width="${(0.45 * zoomScale).toFixed(2)}" /></g>
      <g class="arcs">${arcsHtml}</g>
      <g class="pulses">${pulseDotsHtml}</g>
      <g class="nodes">${nodesHtml}</g>
      ${hubHtml}
    `;

    // Bind tooltip & click handlers on arcs & nodes
    const tooltip = document.getElementById("map-tooltip");
    const stage = document.getElementById("map-stage");

    function showMapTip(ev, st) {
      const rect = stage.getBoundingClientRect();
      const x = Math.min(rect.width - 240, Math.max(10, ev.clientX - rect.left + 12));
      const y = Math.min(rect.height - 110, Math.max(10, ev.clientY - rect.top - 10));
      tooltip.style.left = `${x}px`;
      tooltip.style.top = `${y}px`;
      tooltip.style.display = "block";
      tooltip.innerHTML = `
        <div style="font-weight:700;margin-bottom:2px;">${esc(st.ap.short_name)} <span class="mono" style="color:var(--muted-foreground);font-weight:500;">${esc(st.ap.code)}</span></div>
        <div style="color:var(--muted-foreground);margin-bottom:4px;">${esc(st.ap.city)} · ${esc(st.ap.kind)}</div>
        <div class="mono" style="font-size:12px;">${st.nm.toLocaleString()} nm from Pease · ${st.inbound} in / ${st.outbound} out</div>
        ${st.ap.disputed ? `<div style="margin-top:4px;color:var(--warning);">${esc(st.ap.dispute_note)}</div>` : ""}
        <div style="margin-top:4px;color:var(--muted-foreground);">Click to inspect ${st.visits.length} visit${st.visits.length === 1 ? "" : "s"}</div>
      `;
    }

    mapSvg.querySelectorAll("[data-apkey]").forEach((el) => {
      const key = el.getAttribute("data-apkey");
      const st = apStats.get(key);
      if (!st) return;
      el.addEventListener("mousemove", (ev) => showMapTip(ev, st));
      el.addEventListener("mouseleave", () => { tooltip.style.display = "none"; });
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        state.mapSelectedAirport = state.mapSelectedAirport === key ? null : key;
        renderMapView(allVisits);
      });
    });

    const hubEl = mapSvg.querySelector("[data-hub]");
    if (hubEl) {
      hubEl.addEventListener("click", (ev) => {
        ev.stopPropagation();
        state.mapSelectedAirport = null;
        renderMapView(allVisits);
      });
    }

    // Start / update lightweight pulse animation
    cancelAnimationFrame(mapAnimRaf);
    if (state.mapAnimate && pulseCandidates.length) {
      const pulseEls = mapSvg.querySelectorAll(".arc-pulse");
      const stepAnim = () => {
        mapAnimPhase = (mapAnimPhase + 0.0045) % 1;
        pulseEls.forEach((circle, idx) => {
          const g = pulseCandidates[idx];
          if (!g || !g.pts.length) return;
          const t = (mapAnimPhase + (idx * 0.137)) % 1;
          const posIdx = Math.min(g.pts.length - 1, Math.floor(t * (g.pts.length - 1)));
          const nextIdx = Math.min(g.pts.length - 1, posIdx + 1);
          const frac = t * (g.pts.length - 1) - posIdx;
          const x = g.pts[posIdx][0] + (g.pts[nextIdx][0] - g.pts[posIdx][0]) * frac;
          const y = g.pts[posIdx][1] + (g.pts[nextIdx][1] - g.pts[posIdx][1]) * frac;
          circle.setAttribute("cx", x.toFixed(2));
          circle.setAttribute("cy", y.toFixed(2));
        });
        if (state.tab === "map" && state.mapAnimate) {
          mapAnimRaf = requestAnimationFrame(stepAnim);
        }
      };
      mapAnimRaf = requestAnimationFrame(stepAnim);
    }

    // Render Right-hand Corridor Inspector
    renderCorridorInspector(filtered, apStats, sortedAps, allVisits);
  }

  function renderCorridorInspector(filtered, apStats, sortedAps, allVisits) {
    const titleEl = document.getElementById("inspector-title");
    const subEl = document.getElementById("inspector-sub");
    const clearBtn = document.getElementById("inspector-clear");
    const bodyEl = document.getElementById("inspector-body");

    if (state.mapSelectedAirport && apStats.has(state.mapSelectedAirport)) {
      const st = apStats.get(state.mapSelectedAirport);
      titleEl.textContent = st.ap.short_name;
      subEl.textContent = `${st.ap.city} · ${st.nm.toLocaleString()} nm great-circle · ${st.inbound} inbound, ${st.outbound} outbound`;
      clearBtn.classList.remove("hidden");

      bodyEl.innerHTML = `
        ${st.ap.disputed ? `<div class="panel-body" style="padding-bottom:0;"><div class="notice-bar" style="border-style:dashed;border-color:var(--warning);color:var(--warning);">${esc(st.ap.dispute_note)}</div></div>` : ""}
        ${st.visits
          .map((v) => {
            const dirLabel = v.oAp && `${v.oAp.code}|${v.oAp.short_name}` === st.key && v.dAp && `${v.dAp.code}|${v.dAp.short_name}` === st.key
              ? "Round-trip"
              : v.oAp && `${v.oAp.code}|${v.oAp.short_name}` === st.key
              ? "Arrived from here"
              : "Departed to here";
            return `
              <div class="corridor-item" data-open-visit="${esc(v.visit_id)}">
                <div style="min-width:0;">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:2px;">
                    <span class="dot" style="background:${getCategoryColor(v.category)}"></span>
                    <span class="mono" style="font-weight:700;">${esc(v.tail || "Reg. unavail.")}</span>
                    ${v.inbound ? `<span class="mono" style="font-size:12px;color:var(--muted-foreground);">${esc(v.inbound)}</span>` : ""}
                    <span class="badge">${esc(v.type_code)}</span>
                  </div>
                  <div style="font-size:13px;font-weight:500;">${esc(v.operator)} · ${esc(v.aircraft)}</div>
                  <div style="font-size:12px;color:var(--muted-foreground);margin-top:2px;">
                    ${esc(dirLabel)} · ${esc(formatShortDate(v.stamp))} ET · Stay: ${esc(formatDuration(v.durMin))}
                  </div>
                </div>
                <span style="color:var(--muted-foreground);font-size:16px;">›</span>
              </div>
            `;
          })
          .join("")}
      `;
    } else {
      clearBtn.classList.add("hidden");
      titleEl.textContent = "Active Corridors & Top Hubs";
      subEl.textContent = `${filtered.length} matching visits · ${sortedAps.length} connected airfields`;

      // Regional breakdown
      const regions = {};
      for (const st of sortedAps) {
        regions[st.ap.region] = (regions[st.ap.region] || 0) + st.inbound + st.outbound;
      }
      const totalLegs = Object.values(regions).reduce((a, b) => a + b, 0) || 1;
      const regionRows = Object.entries(regions)
        .sort((a, b) => b[1] - a[1])
        .map(([reg, cnt]) => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;margin-bottom:5px;">
            <span>${esc(reg)}</span>
            <span class="mono" style="color:var(--muted-foreground);">${cnt} leg${cnt === 1 ? "" : "s"} (${Math.round((cnt / totalLegs) * 100)}%)</span>
          </div>
          <div class="bar-track" style="margin-bottom:8px;"><div class="bar-fill" style="width:${Math.round((cnt / totalLegs) * 100)}%;background:var(--primary);"></div></div>
        `)
        .join("");

      const topHubs = sortedAps.slice(0, 14).map((st) => `
        <div class="corridor-item" data-pick-ap="${esc(st.key)}">
          <div style="min-width:0;">
            <div style="display:flex;align-items:center;gap:6px;">
              <span style="font-weight:600;">${esc(st.ap.short_name)}</span>
              ${st.ap.disputed ? `<span class="badge badge-disputed">Disputed</span>` : ""}
            </div>
            <div style="font-size:12px;color:var(--muted-foreground);">${esc(st.ap.region)} · ${st.nm.toLocaleString()} nm</div>
          </div>
          <div class="mono" style="text-align:right;font-size:12px;white-space:nowrap;">
            <div style="font-weight:700;">${st.visits.length} visit${st.visits.length === 1 ? "" : "s"}</div>
            <div style="color:var(--muted-foreground);">${st.inbound}↓ ${st.outbound}↑</div>
          </div>
        </div>
      `).join("");

      bodyEl.innerHTML = `
        <div class="panel-body" style="border-bottom:1px solid var(--border);">${regionRows}</div>
        ${topHubs || `<div class="panel-body" style="color:var(--muted-foreground);">No airports match the current filters.</div>`}
      `;
    }

    bodyEl.querySelectorAll("[data-open-visit]").forEach((el) => {
      el.addEventListener("click", () => openVisitModal(el.getAttribute("data-open-visit")));
    });
    bodyEl.querySelectorAll("[data-pick-ap]").forEach((el) => {
      el.addEventListener("click", () => {
        state.mapSelectedAirport = el.getAttribute("data-pick-ap");
        renderMapView(allVisits);
      });
    });
  }

  function setupMapInteractions() {
    const stage = document.getElementById("map-stage");
    let dragging = false;
    let startPt = null;
    let startVb = null;

    stage.addEventListener("pointerdown", (ev) => {
      if (ev.target.closest(".map-controls-overlay") || ev.target.closest("[data-apkey]") || ev.target.closest("[data-hub]")) return;
      dragging = true;
      startPt = { x: ev.clientX, y: ev.clientY };
      startVb = { ...state.viewBox };
      stage.setPointerCapture(ev.pointerId);
    });

    stage.addEventListener("pointermove", (ev) => {
      if (!dragging) return;
      const rect = stage.getBoundingClientRect();
      const dx = ((ev.clientX - startPt.x) / rect.width) * startVb.w;
      const dy = ((ev.clientY - startPt.y) / rect.height) * startVb.h;
      state.viewBox.x = Math.max(0, Math.min(MAP_W - startVb.w, startVb.x - dx));
      state.viewBox.y = Math.max(0, Math.min(MAP_H - startVb.h, startVb.y - dy));
      document.getElementById("route-map-svg").setAttribute(
        "viewBox",
        `${state.viewBox.x.toFixed(2)} ${state.viewBox.y.toFixed(2)} ${state.viewBox.w.toFixed(2)} ${state.viewBox.h.toFixed(2)}`
      );
    });

    const endDrag = () => {
      if (dragging) {
        dragging = false;
        renderMapView(getAllVisits());
      }
    };
    stage.addEventListener("pointerup", endDrag);
    stage.addEventListener("pointercancel", endDrag);

    stage.addEventListener("wheel", (ev) => {
      ev.preventDefault();
      const factor = ev.deltaY > 0 ? 1.18 : 0.84;
      zoomMap(factor);
    }, { passive: false });

    document.getElementById("btn-zoom-in").addEventListener("click", () => zoomMap(0.75));
    document.getElementById("btn-zoom-out").addEventListener("click", () => zoomMap(1.33));
    document.getElementById("btn-zoom-reset").addEventListener("click", () => {
      state.viewBox = { ...MAP_PRESETS[state.mapPreset] };
      renderMapView(getAllVisits());
    });
    document.getElementById("btn-toggle-anim").addEventListener("click", (ev) => {
      state.mapAnimate = !state.mapAnimate;
      ev.currentTarget.textContent = state.mapAnimate ? "❚❚" : "▶";
      ev.currentTarget.title = state.mapAnimate ? "Pause route flow animation" : "Play route flow animation";
      renderMapView(getAllVisits());
    });
    document.getElementById("inspector-clear").addEventListener("click", () => {
      state.mapSelectedAirport = null;
      renderMapView(getAllVisits());
    });
  }

  function zoomMap(factor) {
    const vb = state.viewBox;
    const nw = Math.max(40, Math.min(MAP_W, vb.w * factor));
    const nh = Math.max(25, Math.min(MAP_H, vb.h * factor));
    const cx = vb.x + vb.w / 2;
    const cy = vb.y + vb.h / 2;
    state.viewBox = {
      x: Math.max(0, Math.min(MAP_W - nw, cx - nw / 2)),
      y: Math.max(0, Math.min(MAP_H - nh, cy - nh / 2)),
      w: nw,
      h: nh
    };
    renderMapView(getAllVisits());
  }

  /* -------------------- View 2: Aircraft Hangar & Scale Comparator -------------------- */
  function renderHangarView(allVisits) {
    // Group visits by type_code
    const typeCounts = {};
    for (const v of allVisits) {
      if (!typeCounts[v.type_code]) typeCounts[v.type_code] = { visits: [], tails: new Set(), operators: new Set() };
      typeCounts[v.type_code].visits.push(v);
      if (v.tail) typeCounts[v.type_code].tails.add(v.tail);
      typeCounts[v.type_code].operators.add(v.operator);
    }

    const allTypes = Object.keys(typeCounts).map((code) => ({
      ...getAircraftSpec(code, typeCounts[code].visits[0].aircraft),
      visitCount: typeCounts[code].visits.length,
      tailCount: typeCounts[code].tails.size,
      operators: Array.from(typeCounts[code].operators)
    }));

    // Populate 4 comparator dropdowns (slots 3 & 4 optional)
    const selA = document.getElementById("compare-a");
    const selB = document.getElementById("compare-b");
    const selC = document.getElementById("compare-c");
    const selD = document.getElementById("compare-d");
    const optsHtml = allTypes
      .slice()
      .sort((a, b) => b.wingspan_ft - a.wingspan_ft)
      .map((t) => `<option value="${esc(t.type_code)}">${esc(t.type_code)} — ${esc(t.short_name)} (${t.wingspan_ft} ft)</option>`)
      .join("");
    const optWithNone = `<option value="">— Empty Slot —</option>` + optsHtml;
    if (selA.innerHTML !== optsHtml) {
      selA.innerHTML = optsHtml;
      selB.innerHTML = optsHtml;
      if (selC) selC.innerHTML = optWithNone;
      if (selD) selD.innerHTML = optWithNone;
    }
    selA.value = typeCounts[state.compareA] ? state.compareA : allTypes[0].type_code;
    selB.value = typeCounts[state.compareB] ? state.compareB : allTypes[1]?.type_code || allTypes[0].type_code;
    if (selC) selC.value = state.compareC && typeCounts[state.compareC] ? state.compareC : "";
    if (selD) selD.value = state.compareD && typeCounts[state.compareD] ? state.compareD : "";

    const activeSpecs = [selA.value, selB.value, selC?.value, selD?.value]
      .filter(Boolean)
      .map((code) => getAircraftSpec(code));
    renderScaleComparator(activeSpecs);

    // Filter & sort hangar cards
    let cards = allTypes.filter((t) => state.hangarCategory === "ALL" || t.category === state.hangarCategory);
    const sorters = {
      visits: (a, b) => b.visitCount - a.visitCount || b.wingspan_ft - a.wingspan_ft,
      wingspan: (a, b) => b.wingspan_ft - a.wingspan_ft,
      mtow: (a, b) => b.mtow_lb - a.mtow_lb,
      range: (a, b) => b.range_nm - a.range_nm,
      speed: (a, b) => b.cruise_kt - a.cruise_kt,
      oldest: (a, b) => (a.first_flight || 9999) - (b.first_flight || 9999)
    };
    cards.sort(sorters[state.hangarSort] || sorters.visits);

    document.getElementById("hangar-count").textContent = `Showing ${cards.length} of ${allTypes.length} aircraft types`;
    const grid = document.getElementById("hangar-grid");
    grid.innerHTML = cards
      .map((t) => {
        const col = getCategoryColor(t.category);
        return `
          <article class="aircraft-card" data-open-type="${esc(t.type_code)}">
            <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
              <div style="min-width:0;">
                <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;">
                  <span class="mono" style="font-weight:700;font-size:12px;color:${col};">${esc(t.type_code)}</span>
                  <span style="font-size:12px;color:var(--muted-foreground);">${esc(t.category)}</span>
                </div>
                <h3 style="margin:0;font-size:15px;font-weight:700;line-height:1.25;">${esc(t.display_name)}</h3>
              </div>
              <span class="badge mono">${t.visitCount}×</span>
            </div>

            <div class="silhouette-box">
              ${renderAircraftSvg(t.silhouette_kind, { width: 64, height: 64, color: col })}
            </div>

            <div style="font-size:12px;color:var(--muted-foreground);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
              ${esc(t.role_summary)}
            </div>

            <div class="spec-mini-grid">
              <div><span class="spec-mini-label">Wingspan / Rotor</span><span class="spec-mini-val mono">${t.wingspan_ft} ft</span></div>
              <div><span class="spec-mini-label">Max Takeoff Wt</span><span class="spec-mini-val mono">${t.mtow_lb.toLocaleString()} lb</span></div>
              <div><span class="spec-mini-label">Cruise</span><span class="spec-mini-val mono">${esc(t.cruise_mach)}</span></div>
              <div><span class="spec-mini-label">Max Range</span><span class="spec-mini-val mono">${t.range_nm.toLocaleString()} nm</span></div>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;font-size:12px;color:var(--muted-foreground);padding-top:4px;">
              <span>${t.tailCount ? `${t.tailCount} tail${t.tailCount === 1 ? "" : "s"}` : "Reg. unavail."} · First flight ${t.first_flight || "—"}</span>
              <span style="color:var(--primary);font-weight:600;">Full dossier ›</span>
            </div>
          </article>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-open-type]").forEach((el) => {
      el.addEventListener("click", () => openAircraftModal(el.getAttribute("data-open-type")));
    });
  }

  function renderScaleComparator(specs) {
    const list = Array.isArray(specs) ? specs.filter(Boolean) : [specs].filter(Boolean);
    if (!list.length) return;
    const slotTokens = ["--chart-1", "--chart-4", "--chart-2", "--chart-3"];
    const maxDim = Math.max(...list.map((s) => Math.max(s.wingspan_ft || 0, s.length_ft || 0)), 40);
    const maxPx = list.length >= 4 ? 142 : 158;
    const pxPerFt = maxPx / maxDim;
    const rulerFt = maxDim > 160 ? 100 : maxDim > 80 ? 50 : 25;
    const rulerPx = Math.round(rulerFt * pxPerFt);
    const gridPx = Math.max(16, Math.round((rulerFt / 2) * pxPerFt));

    document.getElementById("scale-svg-stage").innerHTML = `
      <div style="position:relative;border-radius:8px;padding:12px 8px 8px;background-image:linear-gradient(to right, var(--border) 1px, transparent 1px),linear-gradient(to bottom, var(--border) 1px, transparent 1px);background-size:${gridPx}px ${gridPx}px;background-position:center center;">
        <div style="display:grid;grid-template-columns:repeat(${list.length}, minmax(0, 1fr));gap:8px;align-items:end;min-height:${maxPx + 52}px;">
          ${list.map((s, idx) => {
            const col = `var(${slotTokens[idx % slotTokens.length]})`;
            const sz = Math.max(18, Math.round(Math.max(s.wingspan_ft, s.length_ft) * pxPerFt));
            return `
              <div style="display:flex;flex-direction:column;align-items:center;gap:6px;cursor:pointer;min-width:0;" data-open-type="${esc(s.type_code)}">
                <div style="height:${maxPx}px;display:flex;align-items:center;justify-content:center;">
                  ${renderAircraftSvg(s.silhouette_kind, { width: sz, height: sz, color: col })}
                </div>
                <div style="text-align:center;background:var(--card);border:1px solid var(--border);border-radius:7px;padding:4px 6px;width:100%;">
                  <div style="display:flex;align-items:center;justify-content:center;gap:4px;">
                    <span class="dot" style="background:${col};flex-shrink:0;"></span>
                    <span style="font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(s.short_name)}</span>
                  </div>
                  <div class="mono" style="font-size:10.5px;color:var(--muted-foreground);">${s.wingspan_ft} ft × ${s.length_ft} ft</div>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;padding-top:8px;margin-top:8px;border-top:1px solid var(--border);font-size:12px;color:var(--muted-foreground);flex-wrap:wrap;gap:6px;">
        <span>True 1:1 physical scale (${pxPerFt.toFixed(2)} px/ft · grid = ${rulerFt / 2} ft · click any silhouette)</span>
        <span style="display:inline-flex;align-items:center;gap:6px;">
          <span style="display:inline-block;width:${rulerPx}px;height:4px;border-left:1.5px solid var(--foreground);border-right:1.5px solid var(--foreground);border-bottom:1.5px solid var(--foreground);"></span>
          <span class="mono">${rulerFt} ft</span>
        </span>
      </div>
    `;

    document.getElementById("scale-svg-stage").querySelectorAll("[data-open-type]").forEach((el) => {
      el.addEventListener("click", () => openAircraftModal(el.getAttribute("data-open-type")));
    });

    const heaviest = list.slice().sort((a, b) => b.mtow_lb - a.mtow_lb)[0];
    const lightest = list.slice().sort((a, b) => a.mtow_lb - b.mtow_lb)[0];
    const ratio = heaviest.mtow_lb / Math.max(1, lightest.mtow_lb);
    const headline = ratio > 1.05
      ? `${heaviest.short_name} is ${ratio >= 10 ? Math.round(ratio).toLocaleString() : ratio.toFixed(1)}× heavier than ${lightest.short_name} at MTOW`
      : `Matched weight class (${heaviest.mtow_lb.toLocaleString()} lb MTOW)`;

    const metrics = [
      { label: "Wingspan / Rotor", val: (s) => s.wingspan_ft || 0, fmt: (x) => `${x} ft` },
      { label: "Length", val: (s) => s.length_ft || 0, fmt: (x) => `${x} ft` },
      { label: "Max Takeoff Weight", val: (s) => s.mtow_lb || 0, fmt: (x) => `${x.toLocaleString()} lb` },
      { label: "Max Range", val: (s) => s.range_nm || 0, fmt: (x) => `${x.toLocaleString()} nm` },
      { label: "KPSM Runway 16/34 Takeoff Roll", val: (s) => s.takeoff_ft || 0, fmt: (x) => x ? `${x.toLocaleString()} ft` : "VTOL" }
    ];

    document.getElementById("scale-bars-stage").innerHTML = `
      <div style="font-size:13px;font-weight:700;margin-bottom:10px;">${esc(headline)}</div>
      ${metrics.map((m) => {
        const hi = Math.max(...list.map(m.val), 1);
        return `
          <div style="margin-bottom:10px;">
            <div style="font-size:11.5px;color:var(--muted-foreground);margin-bottom:4px;font-weight:600;">${esc(m.label)}</div>
            <div style="display:flex;flex-direction:column;gap:4px;">
              ${list.map((s, idx) => {
                const v = m.val(s);
                const pct = v > 0 ? Math.max(2, Math.round((v / hi) * 100)) : 0;
                const col = `var(${slotTokens[idx % slotTokens.length]})`;
                return `
                  <div style="display:grid;grid-template-columns:56px minmax(0,1fr) 82px;gap:6px;align-items:center;">
                    <span class="mono" style="font-size:11px;font-weight:700;color:${col};">${esc(s.type_code)}</span>
                    <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${col};"></div></div>
                    <span class="mono" style="font-size:11px;text-align:right;color:var(--foreground);">${esc(m.fmt(v))}</span>
                  </div>
                `;
              }).join("")}
            </div>
          </div>
        `;
      }).join("")}
    `;
  }

  function renderPhotoDirectory(allVisits) {
    const byTail = new Map();
    for (const v of allVisits) {
      if (!v.photo_url) continue;
      if (!byTail.has(v.tailKey)) byTail.set(v.tailKey, []);
      byTail.get(v.tailKey).push(v);
    }

    const hostLabel = (url) => {
      if (/jetphotos\.com/i.test(url)) return { id: "jetphotos", label: "JetPhotos" };
      if (/airport-data\.com/i.test(url)) return { id: "airport-data", label: "Airport-Data / Pease Spotter" };
      if (/airhistory\.net/i.test(url)) return { id: "airhistory", label: "AirHistory.net" };
      if (/planespotters\.net/i.test(url)) return { id: "airhistory", label: "Planespotters.net" };
      return { id: "other", label: "External Photo" };
    };

    const q = state.photoQuery.trim().toLowerCase();
    const items = Array.from(byTail.entries()).map(([tk, vs]) => {
      const af = (DATA.airframes && DATA.airframes[tk]) || {};
      const photoUrl = vs[0].photo_url || af.photo_url;
      const host = hostLabel(photoUrl);
      const isForeign = af.registry_country ? !af.registry_country.startsWith("United States") : false;
      return {
        tailKey: tk,
        tail: vs[0].tail,
        type_code: vs[0].type_code,
        aircraft: vs[0].aircraft,
        operator: vs[0].operator,
        category: vs[0].category,
        spec: vs[0].spec,
        photoUrl,
        host,
        isForeign,
        markings: af.markings_livery || vs[0].operator,
        prior: af.prior_pease_sighting || "",
        visits: vs
      };
    }).filter((it) => {
      if (state.photoFilter === "jetphotos" && it.host.id !== "jetphotos") return false;
      if (state.photoFilter === "airport-data" && it.host.id !== "airport-data") return false;
      if (state.photoFilter === "airhistory" && it.host.id !== "airhistory") return false;
      if (state.photoFilter === "foreign" && !it.isForeign) return false;
      if (q) {
        const hay = `${it.tail || ""} ${it.type_code} ${it.aircraft} ${it.operator} ${it.markings} ${it.prior} ${it.host.label}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => b.visits.length - a.visits.length || (a.tail || "ZZZ").localeCompare(b.tail || "ZZZ"));

    document.getElementById("photo-count-label").textContent = `${items.length} of ${byTail.size} photographed airframes`;
    const grid = document.getElementById("photo-grid");
    grid.innerHTML = items.map((it) => {
      const col = getCategoryColor(it.category);
      const peasePhoto = /topgun|pease|nov 15|aug 11|oct 14|sept 23|june 2020/i.test(it.prior);
      return `
        <article class="photo-card">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="dot" style="background:${col}"></span>
                <span class="mono" style="font-weight:700;font-size:15px;">${esc(it.tail || "Reg. unavail.")}</span>
                <span class="badge mono">${esc(it.type_code)}</span>
                <span class="badge">${esc(it.host.label)}</span>
              </div>
              <div style="font-size:13px;font-weight:600;margin-top:3px;">${esc(it.operator)} · ${esc(it.aircraft)}</div>
            </div>
            ${renderAircraftSvg(it.spec.silhouette_kind, { width: 34, height: 34, color: col })}
          </div>
          <div style="font-size:12px;color:var(--muted-foreground);line-height:1.45;">
            <strong>Markings:</strong> ${esc(it.markings)}
          </div>
          ${peasePhoto ? `<div class="badge badge-highlight" style="align-self:flex-start;white-space:normal;text-align:left;">📷 ${esc(it.prior)}</div>` : ""}
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:8px;border-top:1px solid var(--border);margin-top:auto;">
            <a class="btn btn-sm btn-primary" href="${esc(it.photoUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">View Verified Photo ↗</a>
            <button class="btn btn-sm" data-open-tail="${esc(it.tailKey)}" type="button">Airframe Dossier ›</button>
          </div>
        </article>
      `;
    }).join("") || `<div class="panel-body" style="color:var(--muted-foreground);">No photographed airframes match your filter.</div>`;

    grid.querySelectorAll("[data-open-tail]").forEach((btn) => {
      btn.addEventListener("click", () => openAirframeModal(btn.getAttribute("data-open-tail")));
    });
  }

  /* -------------------- View 4: Patterns & Deeper Intelligence -------------------- */
  function renderPatternsView(allVisits) {
    renderCorridorBridge(allVisits);
    renderFleetMilestones(allVisits);
    renderCalendarHeatmap(allVisits);
    renderDiscoveryCurve(allVisits);
    renderCrosswindByClass(allVisits);
    renderWeatherFlightIntel(allVisits);
    renderGanttTimeline(allVisits);
    renderArrivalClock(allVisits);
    renderTurnaroundChart(allVisits);
    renderDailyCadenceChart(allVisits);
    renderRepeatVisitors(allVisits);
    renderContextBaseline();
  }

  function isMilVisit(v) {
    return /Air Force|Navy|Marine|Army|Royal Air Force|NATO|Heavy Airlift|Coast Guard/i.test(v.operator || "") ||
      ["Heavy Military Airlift", "Special Mission & Patrol", "Tactical & Rotorcraft"].includes(v.category);
  }

  function renderCorridorBridge(allVisits) {
    let subset = allVisits.slice();
    if (state.sankeyFilter === "military") subset = subset.filter((v) => isMilVisit(v));
    else if (state.sankeyFilter === "transatlantic") subset = subset.filter((v) => v.isTransatlantic);
    else if (state.sankeyFilter === "civil") subset = subset.filter((v) => !isMilVisit(v));

    if (state.sankeyMode === "hubs") {
      subset = subset.filter((v) => v.isTransatlantic);
    }

    const subEl = document.getElementById("sankey-sub");
    if (subEl) {
      subEl.textContent = state.sankeyMode === "hubs"
        ? `${subset.length} transatlantic / Middle East visits linking overseas & U.S. hubs through Pease — click any base or flow ribbon`
        : `${subset.length} visits mapped Origin → Pease Mission Role → Onward Region — click any node or flow ribbon to inspect`;
    }

    const wrap = document.getElementById("sankey-svg-wrap");
    const drawer = document.getElementById("corridor-drawer");
    if (!subset.length) {
      wrap.innerHTML = `<div class="notice-bar">No visits match the active corridor filter. Switch filter back to <strong>All</strong> or <strong>Transatlantic</strong>.</div>`;
      drawer.classList.add("hidden");
      renderCorridorTurnaroundCards(allVisits);
      return;
    }

    // Build Left -> Center -> Right keys
    const rawItems = subset.map((v) => {
      let oKey, dKey;
      if (state.sankeyMode === "hubs") {
        oKey = v.oAp ? v.oAp.short_name : (v.origin ? v.origin.slice(0, 22) : "Local / Start");
        dKey = v.dAp ? v.dAp.short_name : (v.onward_landing ? v.onward_landing.slice(0, 22) : "Ongoing / Unlogged");
      } else {
        oKey = v.oAp ? v.oAp.region : "Local / Start";
        dKey = v.dAp ? v.dAp.region : "Ongoing / Unlogged";
      }
      const mKey = CAT_MAP[v.category]?.short || v.category;
      return { v, oKey, mKey, dKey };
    });

    // In hubs mode, consolidate rare 1-visit endpoints beyond top 7 into "Other Origins" / "Other Destinations"
    const capKeys = (counts, maxN, otherLabel) => {
      const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      if (sorted.length <= maxN) return new Set(sorted.map((x) => x[0]));
      return new Set(sorted.slice(0, maxN - 1).map((x) => x[0]));
    };

    if (state.sankeyMode === "hubs") {
      const oc = new Map(), dc = new Map();
      for (const it of rawItems) {
        oc.set(it.oKey, (oc.get(it.oKey) || 0) + 1);
        dc.set(it.dKey, (dc.get(it.dKey) || 0) + 1);
      }
      const keepO = capKeys(oc, 8, "Other Origins");
      const keepD = capKeys(dc, 8, "Other Onward");
      for (const it of rawItems) {
        if (!keepO.has(it.oKey)) it.oKey = "Other Origins";
        if (!keepD.has(it.dKey)) it.dKey = "Other Onward";
      }
    }

    const colCounts = (field) => {
      const m = new Map();
      for (const it of rawItems) m.set(it[field], (m.get(it[field]) || 0) + 1);
      return Array.from(m.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    };

    const leftEntries = colCounts("oKey");
    const midEntries = colCounts("mKey");
    const rightEntries = colCounts("dKey");

    const W = 920;
    const maxNodes = Math.max(leftEntries.length, midEntries.length, rightEntries.length, 3);
    const H = Math.max(305, maxNodes * 34 + 62);
    const padT = 34, padB = 18;
    const availH = H - padT - padB;
    const nodeW = 14;
    const xL = 178, xM = 453, xR = 728;

    const layoutCol = (entries, x) => {
      const gap = entries.length > 1 ? Math.min(12, Math.max(6, Math.floor((availH * 0.24) / (entries.length - 1)))) : 0;
      const totalGap = gap * Math.max(0, entries.length - 1);
      const totalVal = entries.reduce((s, e) => s + e[1], 0);
      const scaleH = Math.max(40, availH - totalGap);
      let y = padT;
      const map = new Map();
      for (const [key, count] of entries) {
        const h = Math.max(12, (count / Math.max(1, totalVal)) * scaleH);
        map.set(key, { key, count, x, y, h, outCursor: y, inCursor: y });
        y += h + gap;
      }
      // Normalize slightly if min-height pushed past bottom
      const overflow = y - gap - (H - padB);
      if (overflow > 0) {
        const factor = (availH - totalGap) / Math.max(1, (y - gap - padT - totalGap));
        let ny = padT;
        for (const n of map.values()) {
          n.y = ny;
          n.h = Math.max(8, n.h * factor);
          n.outCursor = ny;
          n.inCursor = ny;
          ny += n.h + gap;
        }
      }
      return map;
    };

    const leftNodes = layoutCol(leftEntries, xL);
    const midNodes = layoutCol(midEntries, xM);
    const rightNodes = layoutCol(rightEntries, xR);

    // Aggregate LM and MR ribbons
    const lmMap = new Map();
    const mrMap = new Map();
    for (const it of rawItems) {
      const k1 = `${it.oKey}|||${it.mKey}`;
      lmMap.set(k1, (lmMap.get(k1) || 0) + 1);
      const k2 = `${it.mKey}|||${it.dKey}`;
      mrMap.set(k2, (mrMap.get(k2) || 0) + 1);
    }

    const catColorByShort = (shortName) => {
      const c = CATEGORIES.find((x) => x.short === shortName);
      return c ? `var(${c.token})` : "var(--primary)";
    };

    const regionColor = (label) => {
      if (label === "Europe" || label === "Middle East") return "var(--chart-1)";
      if (label === "US Domestic") return "var(--chart-2)";
      if (label === "New England" || label === "Local / Start") return "var(--chart-6)";
      if (label === "Canada" || label === "Caribbean & Mexico") return "var(--chart-3)";
      return "var(--muted-foreground)";
    };

    const focus = state.sankeyFocus;
    const isItemFocused = (it) => {
      if (!focus) return true;
      if (focus.col === "origin") return it.oKey === focus.key;
      if (focus.col === "mid") return it.mKey === focus.key;
      if (focus.col === "dest") return it.dKey === focus.key;
      if (focus.col === "lm") return it.oKey === focus.a && it.mKey === focus.b;
      if (focus.col === "mr") return it.mKey === focus.a && it.dKey === focus.b;
      return true;
    };

    // Build ribbon SVG paths sorted cleanly by source/target Y
    const lmLinks = Array.from(lmMap.entries())
      .map(([k, count]) => {
        const [a, b] = k.split("|||");
        return { a, b, count, src: leftNodes.get(a), dst: midNodes.get(b) };
      })
      .sort((p, q) => p.src.y - q.src.y || p.dst.y - q.dst.y);

    const mrLinks = Array.from(mrMap.entries())
      .map(([k, count]) => {
        const [a, b] = k.split("|||");
        return { a, b, count, src: midNodes.get(a), dst: rightNodes.get(b) };
      })
      .sort((p, q) => p.src.y - q.src.y || p.dst.y - q.dst.y);

    const ribbonPath = (x0, y0a, y0b, x1, y1a, y1b) => {
      const mx = (x0 + x1) / 2;
      return `M${x0.toFixed(1)},${y0a.toFixed(1)} C${mx.toFixed(1)},${y0a.toFixed(1)} ${mx.toFixed(1)},${y1a.toFixed(1)} ${x1.toFixed(1)},${y1a.toFixed(1)} L${x1.toFixed(1)},${y1b.toFixed(1)} C${mx.toFixed(1)},${y1b.toFixed(1)} ${mx.toFixed(1)},${y0b.toFixed(1)} ${x0.toFixed(1)},${y0b.toFixed(1)} Z`;
    };

    const lmSvg = lmLinks.map((lk) => {
      const sh = (lk.count / lk.src.count) * lk.src.h;
      const dh = (lk.count / lk.dst.count) * lk.dst.h;
      const y0a = lk.src.outCursor; lk.src.outCursor += sh;
      const y1a = lk.dst.inCursor; lk.dst.inCursor += dh;
      const active = !focus ||
        (focus.col === "origin" && focus.key === lk.a) ||
        (focus.col === "mid" && focus.key === lk.b) ||
        (focus.col === "lm" && focus.a === lk.a && focus.b === lk.b) ||
        (focus.col === "dest" && rawItems.some((it) => it.oKey === lk.a && it.mKey === lk.b && it.dKey === focus.key)) ||
        (focus.col === "mr" && focus.a === lk.b && rawItems.some((it) => it.oKey === lk.a && it.mKey === lk.b && it.dKey === focus.b));
      const col = catColorByShort(lk.b);
      return `<path class="sankey-link" data-sk-col="lm" data-sk-a="${esc(lk.a)}" data-sk-b="${esc(lk.b)}" d="${ribbonPath(lk.src.x + nodeW, y0a, y0a + sh, lk.dst.x, y1a, y1a + dh)}" fill="${col}" fill-opacity="${active ? (focus ? 0.65 : 0.36) : 0.08}"><title>${esc(lk.a)} → ${esc(lk.b)}: ${lk.count} visit${lk.count === 1 ? "" : "s"}</title></path>`;
    }).join("");

    const mrSvg = mrLinks.map((lk) => {
      const sh = (lk.count / lk.src.count) * lk.src.h;
      const dh = (lk.count / lk.dst.count) * lk.dst.h;
      const y0a = lk.src.outCursor; lk.src.outCursor += sh;
      const y1a = lk.dst.inCursor; lk.dst.inCursor += dh;
      const active = !focus ||
        (focus.col === "mid" && focus.key === lk.a) ||
        (focus.col === "dest" && focus.key === lk.b) ||
        (focus.col === "mr" && focus.a === lk.a && focus.b === lk.b) ||
        (focus.col === "origin" && rawItems.some((it) => it.oKey === focus.key && it.mKey === lk.a && it.dKey === lk.b)) ||
        (focus.col === "lm" && focus.b === lk.a && rawItems.some((it) => it.oKey === focus.a && it.mKey === lk.a && it.dKey === lk.b));
      const col = catColorByShort(lk.a);
      return `<path class="sankey-link" data-sk-col="mr" data-sk-a="${esc(lk.a)}" data-sk-b="${esc(lk.b)}" d="${ribbonPath(lk.src.x + nodeW, y0a, y0a + sh, lk.dst.x, y1a, y1a + dh)}" fill="${col}" fill-opacity="${active ? (focus ? 0.65 : 0.36) : 0.08}"><title>${esc(lk.a)} → ${esc(lk.b)}: ${lk.count} visit${lk.count === 1 ? "" : "s"}</title></path>`;
    }).join("");

    const drawNodes = (map, colName, labelSide) => Array.from(map.values()).map((n) => {
      const col = colName === "mid" ? catColorByShort(n.key) : regionColor(n.key);
      const isSelected = focus && focus.col === colName && focus.key === n.key;
      const labelY = n.y + n.h / 2 + 4;
      let labelSvg = "";
      if (labelSide === "left") {
        labelSvg = `<text x="${n.x - 8}" y="${labelY.toFixed(1)}" text-anchor="end" font-size="11.5" font-weight="${isSelected ? 700 : 600}" fill="var(--foreground)">${esc(n.key)} <tspan class="mono" fill="var(--muted-foreground)">(${n.count})</tspan></text>`;
      } else if (labelSide === "right") {
        labelSvg = `<text x="${n.x + nodeW + 8}" y="${labelY.toFixed(1)}" text-anchor="start" font-size="11.5" font-weight="${isSelected ? 700 : 600}" fill="var(--foreground)">${esc(n.key)} <tspan class="mono" fill="var(--muted-foreground)">(${n.count})</tspan></text>`;
      } else {
        labelSvg = `<text x="${n.x + nodeW / 2}" y="${labelY.toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--foreground)" stroke="var(--card)" stroke-width="3.2" paint-order="stroke" stroke-linejoin="round">${esc(n.key)} (${n.count})</text>`;
      }
      return `
        <g class="sankey-node" data-sk-col="${colName}" data-sk-key="${esc(n.key)}">
          <rect x="${n.x}" y="${n.y.toFixed(1)}" width="${nodeW}" height="${n.h.toFixed(1)}" rx="3" fill="${col}" stroke="${isSelected ? "var(--foreground)" : "none"}" stroke-width="${isSelected ? 2 : 0}" />
          ${labelSvg}
        </g>
      `;
    }).join("");

    wrap.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;min-width:680px;height:auto;display:block;" role="img" aria-label="Origin to Pease to Onward corridor flow Sankey diagram">
        <text x="${xL + nodeW}" y="18" text-anchor="end" font-size="11" font-weight="700" fill="var(--muted-foreground)" class="mono">ORIGIN (${state.sankeyMode === "hubs" ? "HUBS" : "REGIONS"})</text>
        <text x="${xM + nodeW / 2}" y="18" text-anchor="middle" font-size="11" font-weight="700" fill="var(--primary)" class="mono">PEASE (KPSM) · MISSION ROLE</text>
        <text x="${xR}" y="18" text-anchor="start" font-size="11" font-weight="700" fill="var(--muted-foreground)" class="mono">ONWARD DESTINATION</text>
        ${lmSvg}
        ${mrSvg}
        ${drawNodes(leftNodes, "origin", "left")}
        ${drawNodes(midNodes, "mid", "center")}
        ${drawNodes(rightNodes, "dest", "right")}
      </svg>
    `;

    // Click handlers on nodes & ribbons
    wrap.querySelectorAll(".sankey-node").forEach((el) => {
      el.addEventListener("click", () => {
        const col = el.getAttribute("data-sk-col");
        const key = el.getAttribute("data-sk-key");
        if (state.sankeyFocus && state.sankeyFocus.col === col && state.sankeyFocus.key === key) {
          state.sankeyFocus = null;
        } else {
          state.sankeyFocus = { col, key };
        }
        renderCorridorBridge(allVisits);
      });
    });
    wrap.querySelectorAll(".sankey-link").forEach((el) => {
      el.addEventListener("click", () => {
        const col = el.getAttribute("data-sk-col");
        const a = el.getAttribute("data-sk-a");
        const b = el.getAttribute("data-sk-b");
        if (state.sankeyFocus && state.sankeyFocus.col === col && state.sankeyFocus.a === a && state.sankeyFocus.b === b) {
          state.sankeyFocus = null;
        } else {
          state.sankeyFocus = { col, a, b };
        }
        renderCorridorBridge(allVisits);
      });
    });

    // Corridor detail drawer when focused
    if (focus) {
      const matched = rawItems.filter(isItemFocused).map((it) => it.v);
      const durs = matched.map((v) => v.durMin).filter((x) => x != null).sort((a, b) => a - b);
      const medDur = durs.length ? durs[Math.floor(durs.length / 2)] : null;
      const focusLabel = focus.col === "lm" || focus.col === "mr"
        ? `${focus.a} → ${focus.b}`
        : `${focus.col === "origin" ? "Origin" : focus.col === "dest" ? "Onward" : "Pease Role"}: ${focus.key}`;
      drawer.classList.remove("hidden");
      drawer.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <div>
            <strong>${esc(focusLabel)}</strong>
            <span class="mono" style="font-size:12px;color:var(--muted-foreground);margin-left:8px;">${matched.length} visit${matched.length === 1 ? "" : "s"} · Median stay: ${formatDuration(medDur)}</span>
          </div>
          <button class="btn btn-sm" id="btn-clear-sankey" type="button">Clear Selection</button>
        </div>
        <div class="tail-pill-row">
          ${matched.slice(0, 18).map((v) => {
            const o = v.oAp ? v.oAp.code : "Local";
            const d = v.dAp ? v.dAp.code : "—";
            return `<button class="tail-pill" data-open-visit="${esc(v.visit_id)}" type="button">${esc(v.tail || v.type_code)} <span style="font-weight:400;color:var(--muted-foreground);">${esc(o)}→${esc(d)}</span></button>`;
          }).join("")}
          ${matched.length > 18 ? `<span class="panel-sub">+${matched.length - 18} more</span>` : ""}
        </div>
      `;
      document.getElementById("btn-clear-sankey").addEventListener("click", () => {
        state.sankeyFocus = null;
        renderCorridorBridge(allVisits);
      });
      drawer.querySelectorAll("[data-open-visit]").forEach((b) => {
        b.addEventListener("click", () => openVisitModal(b.getAttribute("data-open-visit")));
      });
    } else {
      drawer.classList.add("hidden");
    }

    renderCorridorTurnaroundCards(allVisits);
  }

  function renderCorridorTurnaroundCards(allVisits) {
    const isIntl = (r) => r === "Europe" || r === "Middle East";
    const groups = [
      {
        title: "Westbound Transatlantic",
        sub: "Europe / ME → KPSM → US",
        items: allVisits.filter((v) => isIntl(v.oAp?.region))
      },
      {
        title: "Eastbound Transatlantic",
        sub: "US / Canada → KPSM → Europe",
        items: allVisits.filter((v) => !isIntl(v.oAp?.region) && isIntl(v.dAp?.region))
      },
      {
        title: "Domestic Cross-Country",
        sub: "US Domestic ↔ KPSM",
        items: allVisits.filter((v) => !v.isTransatlantic && (v.oAp?.region === "US Domestic" || v.dAp?.region === "US Domestic"))
      },
      {
        title: "New England & Local",
        sub: "Regional / local training",
        items: allVisits.filter((v) => !v.isTransatlantic && v.oAp?.region !== "US Domestic" && v.dAp?.region !== "US Domestic")
      }
    ];

    document.getElementById("corridor-turnaround-strip").innerHTML = groups.map((g) => {
      const durs = g.items.map((v) => v.durMin).filter((x) => x != null).sort((a, b) => a - b);
      const med = durs.length ? durs[Math.floor(durs.length / 2)] : null;
      const ovn = durs.length ? Math.round((durs.filter((d) => d >= 360).length / durs.length) * 100) : 0;
      const avgNm = g.items.length ? Math.round(g.items.reduce((s, v) => s + v.inNm + v.outNm, 0) / g.items.length) : 0;
      return `
        <div class="corridor-kpi">
          <div style="font-size:11.5px;font-weight:700;color:var(--foreground);">${esc(g.title)}</div>
          <div style="font-size:11px;color:var(--muted-foreground);margin-bottom:6px;">${esc(g.sub)}</div>
          <div class="mono" style="font-size:18px;font-weight:700;">${g.items.length} <span style="font-size:11.5px;font-weight:500;color:var(--muted-foreground);">visits</span></div>
          <div class="mono" style="font-size:11.5px;color:var(--muted-foreground);margin-top:4px;">Med. stay ${formatDuration(med)} · ${ovn}% overnight</div>
          <div class="mono" style="font-size:11px;color:var(--muted-foreground);">Avg tracked: ${avgNm.toLocaleString()} nm</div>
        </div>
      `;
    }).join("");
  }

  function renderFleetMilestones(allVisits) {
    const tailCounts = new Map();
    const tailCallsigns = new Map();
    const tailPrefixes = new Map();
    for (const v of allVisits) {
      const tk = v.tailKey;
      tailCounts.set(tk, (tailCounts.get(tk) || 0) + 1);
      if (v.inbound) {
        if (!tailCallsigns.has(tk)) tailCallsigns.set(tk, new Set());
        tailCallsigns.get(tk).add(v.inbound);
      }
      if (v.callsignPrefix && v.callsignPrefix !== "N-REG") {
        if (!tailPrefixes.has(tk)) tailPrefixes.set(tk, new Set());
        tailPrefixes.get(tk).add(v.callsignPrefix);
      }
    }

    const uniqueTails = (pred) => Array.from(new Set(allVisits.filter(pred).map((v) => v.tail).filter(Boolean))).sort();

    // 1. NATO SAC Pápa C-17As (known fixed 3-airframe fleet)
    const natoFleet = ["08-0001", "08-0002", "08-0003"];
    const natoSeen = natoFleet.filter((t) => tailCounts.has(t));

    // 2. USAF C-17A Fleet
    const usafC17s = uniqueTails((v) => v.type_code === "C17" && /U\.S\. Air Force/i.test(v.operator));
    const usafC17Visits = allVisits.filter((v) => v.type_code === "C17" && /U\.S\. Air Force/i.test(v.operator)).length;

    // 3. Atlas Air Widebodies + Callsign-Switch Radar
    const atlasTails = uniqueTails((v) => /Atlas Air/i.test(v.operator));
    const switchedTails = Array.from(tailPrefixes.entries())
      .filter(([, s]) => s.size > 1)
      .map(([tk, s]) => `${tk} (${Array.from(s).join(" ↔ ")})`);

    // 4. U.S. Navy & USMC Maritime / Logistics
    const navyTails = uniqueTails((v) => /U\.S\. Navy|U\.S\. Marine/i.test(v.operator));

    // 5. Allied, Foreign-Registered & Swiss Factory Deliveries
    const foreignTails = uniqueTails((v) => {
      const af = DATA.airframes && DATA.airframes[v.tailKey];
      return (af && !af.registry_country.startsWith("United States")) || v.tail === "N141PS";
    });

    // 6. NetJets Global & Army PAT / Guard
    const netjetsTails = uniqueTails((v) => /NetJets/i.test(v.operator));
    const armyTails = uniqueTails((v) => /U\.S\. Army/i.test(v.operator));

    const pillBtn = (tail) => {
      const cnt = tailCounts.get(tail) || 0;
      if (!cnt) return `<span class="tail-pill unseen" title="Not yet logged in this archive">${esc(tail)}</span>`;
      return `<button class="tail-pill" data-open-tail="${esc(tail)}" type="button">${esc(tail)}${cnt > 1 ? ` <span style="color:var(--primary);">${cnt}×</span>` : ""}</button>`;
    };

    const cards = [
      {
        title: "NATO SAC Heavy Airlift Wing (Pápa AB)",
        badge: `${natoSeen.length} / 3 fleet seen`,
        color: "var(--chart-1)",
        pct: Math.round((natoSeen.length / 3) * 100),
        desc: "12-nation NATO consortium sharing three Hungary-registered C-17As (SAC-01/02/03). Dashed pills show remaining unlogged airframes.",
        pills: natoFleet.map(pillBtn).join("")
      },
      {
        title: "USAF C-17A Globemaster III Pipeline",
        badge: `${usafC17s.length} tails · ${usafC17Visits} visits`,
        color: "var(--chart-1)",
        pct: Math.min(100, Math.round((usafC17s.length / 20) * 100)),
        desc: "Active-duty, Reserve, and ANG airlifters spanning FY1994–FY2010 procurement blocks feeding Ramstein, Rota, Mildenhall & Prestwick.",
        pills: usafC17s.map(pillBtn).join("")
      },
      {
        title: "Atlas Air Widebody Bridge & Callsign Switches",
        badge: `${atlasTails.length} widebodies`,
        color: "var(--chart-4)",
        pct: Math.min(100, atlasTails.length * 25),
        desc: switchedTails.length
          ? `Callsign-prefix switches observed in log: ${switchedTails.join("; ")}. (Same airframe flying under GTI, CMB & 5Y.)`
          : "747-400 and 767-300 charter/freight widebodies linking Ramstein, Nuremberg, and Abu Dhabi.",
        pills: atlasTails.map(pillBtn).join("")
      },
      {
        title: "U.S. Navy & Marine Corps Maritime / Airlift",
        badge: `${navyTails.length} BuNos`,
        color: "var(--chart-2)",
        pct: Math.min(100, navyTails.length * 25),
        desc: "P-8A Poseidon maritime patrol (Jacksonville), C-40A Clipper, C-130T Hercules & USMC KC-130J tanker/transports.",
        pills: navyTails.map(pillBtn).join("")
      },
      {
        title: "Allied, Foreign & Swiss Factory Deliveries",
        badge: `${foreignTails.length} airframes`,
        color: "var(--chart-3)",
        pct: Math.min(100, foreignTails.length * 16),
        desc: "RAF A400M (Brize Norton), NATO/Hungary C-17, Austrian Falcon 2000LX, Canadian charters, and Pilatus PC-12 PRO N141PS via Qaqortoq.",
        pills: foreignTails.map(pillBtn).join("")
      },
      {
        title: "NetJets Global & U.S. Army PAT / Guard",
        badge: `${netjetsTails.length} Globals · ${armyTails.length} Army`,
        color: "var(--chart-5)",
        pct: Math.min(100, (netjetsTails.length + armyTails.length) * 8),
        desc: "Ultra-long-range NetJets Global 5500/7500 hops alongside Army Priority Air Transport (PAT/WING) & New England UH-60M Black Hawks.",
        pills: [...netjetsTails, ...armyTails].map(pillBtn).join("")
      }
    ];

    const grid = document.getElementById("fleet-milestones-grid");
    grid.innerHTML = cards.map((c) => `
      <div class="milestone-card">
        <div class="milestone-card-head">
          <div style="font-size:13.5px;font-weight:700;line-height:1.25;">${esc(c.title)}</div>
          <span class="badge mono" style="flex-shrink:0;">${esc(c.badge)}</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${c.pct}%;background:${c.color};"></div></div>
        <div style="font-size:12px;color:var(--muted-foreground);line-height:1.48;">${esc(c.desc)}</div>
        <div class="tail-pill-row">${c.pills}</div>
      </div>
    `).join("");

    grid.querySelectorAll("[data-open-tail]").forEach((btn) => {
      btn.addEventListener("click", () => openAirframeModal(btn.getAttribute("data-open-tail")));
    });
  }

  function renderCalendarHeatmap(allVisits) {
    const byDate = new Map();
    for (const v of allVisits) {
      if (!v.dateKey) continue;
      if (!byDate.has(v.dateKey)) byDate.set(v.dateKey, []);
      byDate.get(v.dateKey).push(v);
    }
    const dates = Array.from(byDate.keys()).sort();
    if (!dates.length) return;

    const months = Array.from(new Set(dates.map((d) => d.slice(0, 7)))).sort();
    const maxCount = Math.max(...Array.from(byDate.values()).map((a) => a.length), 1);
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const dowLabels = ["S", "M", "T", "W", "T", "F", "S"];

    const monthSvgs = months.map((ym) => {
      const [yr, mo] = ym.split("-").map(Number);
      const firstDow = new Date(Date.UTC(yr, mo - 1, 1)).getUTCDay();
      const daysInMo = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
      const cellW = 30, cellH = 26, gap = 4;
      const weeks = Math.ceil((firstDow + daysInMo) / 7);
      const svgW = 7 * (cellW + gap) + 4;
      const svgH = 38 + weeks * (cellH + gap);

      const dows = dowLabels.map((l, i) => `<text x="${2 + i * (cellW + gap) + cellW / 2}" y="30" text-anchor="middle" font-size="10.5" fill="var(--muted-foreground)" class="mono">${l}</text>`).join("");
      let cells = "";
      for (let day = 1; day <= daysInMo; day++) {
        const idx = firstDow + day - 1;
        const col = idx % 7;
        const row = Math.floor(idx / 7);
        const key = `${yr}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        const list = byDate.get(key) || [];
        const cnt = list.length;
        const x = 2 + col * (cellW + gap);
        const y = 36 + row * (cellH + gap);
        const alpha = cnt === 0 ? 0 : (0.22 + 0.78 * (cnt / maxCount));
        const isSel = state.calSelectedDay === key;
        const fill = cnt > 0 ? "var(--chart-1)" : "var(--background)";
        const textFill = cnt > 0 && alpha > 0.55 ? "#ffffff" : (cnt > 0 ? "var(--foreground)" : "var(--muted-foreground)");
        cells += `
          <g class="cal-day-cell" data-cal-day="${key}">
            <rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="5" fill="${fill}" fill-opacity="${cnt > 0 ? alpha.toFixed(2) : 1}" stroke="${isSel ? "var(--warning)" : "var(--border)"}" stroke-width="${isSel ? 2.2 : 1}">
              <title>${key}: ${cnt} visit${cnt === 1 ? "" : "s"}</title>
            </rect>
            <text x="${x + cellW / 2}" y="${y + 11}" text-anchor="middle" font-size="10" font-weight="${cnt > 0 ? 700 : 400}" fill="${textFill}" class="mono">${day}</text>
            ${cnt > 0 ? `<text x="${x + cellW / 2}" y="${y + 22}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${textFill}" class="mono">${cnt}×</text>` : ""}
          </g>
        `;
      }

      return `
        <div>
          <svg viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" style="max-width:100%;height:auto;display:block;">
            <text x="2" y="14" font-size="12.5" font-weight="700" fill="var(--foreground)">${monthNames[mo - 1]} ${yr}</text>
            <text x="${svgW - 2}" y="14" text-anchor="end" font-size="11" fill="var(--muted-foreground)" class="mono">${dates.filter((d) => d.startsWith(ym)).reduce((s, d) => s + byDate.get(d).length, 0)} visits</text>
            ${dows}
            ${cells}
          </svg>
        </div>
      `;
    }).join("");

    const wrap = document.getElementById("calendar-heatmap-wrap");
    wrap.innerHTML = `
      <div class="cal-month-grid">${monthSvgs}</div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;font-size:11.5px;color:var(--muted-foreground);">
        <span>Peak day: <strong class="mono">${maxCount} visits</strong> · Active days: <strong class="mono">${dates.length}</strong></span>
        <span style="display:inline-flex;align-items:center;gap:4px;">
          Less
          <span style="width:11px;height:11px;border-radius:3px;border:1px solid var(--border);background:var(--background);display:inline-block;"></span>
          <span style="width:11px;height:11px;border-radius:3px;background:var(--chart-1);opacity:0.35;display:inline-block;"></span>
          <span style="width:11px;height:11px;border-radius:3px;background:var(--chart-1);opacity:0.65;display:inline-block;"></span>
          <span style="width:11px;height:11px;border-radius:3px;background:var(--chart-1);display:inline-block;"></span>
          More
        </span>
      </div>
    `;

    wrap.querySelectorAll("[data-cal-day]").forEach((el) => {
      el.addEventListener("click", () => {
        const day = el.getAttribute("data-cal-day");
        if (!byDate.has(day)) return;
        state.calSelectedDay = state.calSelectedDay === day ? null : day;
        renderCalendarHeatmap(allVisits);
      });
    });

    const detail = document.getElementById("calendar-day-detail");
    if (state.calSelectedDay && byDate.has(state.calSelectedDay)) {
      const list = byDate.get(state.calSelectedDay).slice().sort((a, b) => (a.stamp || "").localeCompare(b.stamp || ""));
      detail.classList.remove("hidden");
      detail.innerHTML = `
        <div class="prose-box">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <strong class="mono">${esc(state.calSelectedDay)} · ${list.length} visit${list.length === 1 ? "" : "s"}</strong>
            <button class="btn btn-sm" id="btn-close-cal-day" type="button">Close</button>
          </div>
          <div class="tail-pill-row">
            ${list.map((v) => `<button class="tail-pill" data-open-visit="${esc(v.visit_id)}" type="button">${esc((v.stamp || "").slice(11, 16))} · ${esc(v.tail || v.type_code)} <span style="font-weight:400;color:var(--muted-foreground);">(${esc(v.type_code)})</span></button>`).join("")}
          </div>
        </div>
      `;
      document.getElementById("btn-close-cal-day").addEventListener("click", () => {
        state.calSelectedDay = null;
        renderCalendarHeatmap(allVisits);
      });
      detail.querySelectorAll("[data-open-visit]").forEach((b) => {
        b.addEventListener("click", () => openVisitModal(b.getAttribute("data-open-visit")));
      });
    } else {
      detail.classList.add("hidden");
    }
  }

  function renderDiscoveryCurve(allVisits) {
    const chrono = allVisits.slice().sort((a, b) => (a.stamp || "").localeCompare(b.stamp || ""));
    const seen = new Set();
    const byDay = new Map();
    let totalNew = 0, totalReturn = 0;

    for (const v of chrono) {
      if (!v.dateKey) continue;
      if (!byDay.has(v.dateKey)) byDay.set(v.dateKey, { date: v.dateKey, newCnt: 0, retCnt: 0 });
      const entry = byDay.get(v.dateKey);
      if (seen.has(v.tailKey)) {
        entry.retCnt += 1;
        totalReturn += 1;
      } else {
        seen.add(v.tailKey);
        entry.newCnt += 1;
        totalNew += 1;
      }
    }

    const days = Array.from(byDay.values());
    const retPct = allVisits.length ? Math.round((totalReturn / allVisits.length) * 100) : 0;
    const sub = document.getElementById("discovery-sub");
    if (sub) {
      sub.textContent = `${totalNew} first-time airframe sightings · ${totalReturn} return visits (${retPct}% repeat share)`;
    }

    const W = 500, H = 240, padL = 32, padR = 16, padT = 38, padB = 34;
    const cw = W - padL - padR, ch = H - padT - padB;
    const maxV = Math.max(...days.map((d) => d.newCnt + d.retCnt), 1);
    const step = cw / Math.max(1, days.length);
    const bw = Math.min(28, step * 0.68);

    const bars = days.map((d, i) => {
      const cx = padL + i * step + step / 2;
      const newH = (d.newCnt / maxV) * ch;
      const retH = (d.retCnt / maxV) * ch;
      const newY = padT + ch - newH;
      const retY = newY - retH;
      const showLbl = days.length <= 16 || i % Math.ceil(days.length / 10) === 0;
      return `
        ${d.newCnt ? `<rect x="${(cx - bw / 2).toFixed(1)}" y="${newY.toFixed(1)}" width="${bw.toFixed(1)}" height="${newH.toFixed(1)}" rx="2" fill="var(--chart-1)" opacity="0.88"><title>${d.date}: ${d.newCnt} new airframe${d.newCnt === 1 ? "" : "s"}</title></rect>` : ""}
        ${d.retCnt ? `<rect x="${(cx - bw / 2).toFixed(1)}" y="${retY.toFixed(1)}" width="${bw.toFixed(1)}" height="${retH.toFixed(1)}" rx="2" fill="var(--chart-3)" opacity="0.92"><title>${d.date}: ${d.retCnt} returning airframe${d.retCnt === 1 ? "" : "s"}</title></rect>` : ""}
        ${d.retCnt ? `<text x="${cx.toFixed(1)}" y="${(retY - 4).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--chart-3)" class="mono">+${d.retCnt}</text>` : ""}
        ${showLbl ? `<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="10.5" fill="var(--muted-foreground)" class="mono">${d.date.slice(5)}</text>` : ""}
      `;
    }).join("");

    document.getElementById("discovery-curve-wrap").innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;min-width:360px;height:auto;display:block;">
        <line x1="${padL}" y1="${padT + ch}" x2="${W - padR}" y2="${padT + ch}" stroke="var(--border)" />
        <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="var(--border)" stroke-dasharray="2 3" />
        <text x="${padL - 6}" y="${padT + 4}" text-anchor="end" font-size="10.5" fill="var(--muted-foreground)" class="mono">${maxV}</text>
        <text x="${padL - 6}" y="${padT + ch + 4}" text-anchor="end" font-size="10.5" fill="var(--muted-foreground)" class="mono">0</text>
        ${bars}
        <rect x="${padL}" y="6" width="10" height="10" rx="2" fill="var(--chart-1)" />
        <text x="${padL + 14}" y="15" font-size="11" fill="var(--muted-foreground)">New Airframe (${totalNew})</text>
        <rect x="${padL + 135}" y="6" width="10" height="10" rx="2" fill="var(--chart-3)" />
        <text x="${padL + 149}" y="15" font-size="11" fill="var(--muted-foreground)">Returning Airframe (${totalReturn})</text>
      </svg>
    `;
  }

  function renderCrosswindByClass(allVisits) {
    const matched = allVisits.filter((v) => v.weather && v.weather.crosswind_kt != null);
    const maxXw = Math.max(16, Math.ceil(Math.max(...matched.map((v) => v.weather.crosswind_kt), 14) / 2) * 2);

    const W = 520, rowH = 34, padL = 128, padR = 26, padT = 22, padB = 34;
    const H = padT + CATEGORIES.length * rowH + padB;
    const cw = W - padL - padR;
    const xOf = (kt) => padL + (kt / maxXw) * cw;

    const gridTicks = [0, 4, 8, 12, maxXw].filter((v, idx, arr) => arr.indexOf(v) === idx);
    const gridSvg = gridTicks.map((t) => {
      const x = xOf(t);
      return `
        <line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${H - padB}" stroke="var(--border)" stroke-dasharray="${t === 0 ? "" : "2 3"}" />
        <text x="${x.toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="10.5" fill="var(--muted-foreground)" class="mono">${t} kt</text>
      `;
    }).join("");

    const rowsSvg = CATEGORIES.map((c, idx) => {
      const cy = padT + idx * rowH + rowH / 2;
      const items = matched.filter((v) => v.category === c.name).sort((a, b) => a.weather.crosswind_kt - b.weather.crosswind_kt);
      const col = `var(${c.token})`;
      if (!items.length) {
        return `<text x="${padL - 8}" y="${cy + 4}" text-anchor="end" font-size="11.5" fill="var(--muted-foreground)">${esc(c.short)}</text>`;
      }
      const xMin = xOf(items[0].weather.crosswind_kt);
      const xMax = xOf(items[items.length - 1].weather.crosswind_kt);
      const medVal = items[Math.floor(items.length / 2)].weather.crosswind_kt;
      const xMed = xOf(medVal);

      const dots = items.map((v, j) => {
        const dx = xOf(v.weather.crosswind_kt);
        const jitter = ((j % 3) - 1) * 3.5;
        return `<circle cx="${dx.toFixed(1)}" cy="${(cy + jitter).toFixed(1)}" r="4.2" fill="${col}" fill-opacity="0.82" stroke="var(--card)" stroke-width="1" style="cursor:pointer;" data-jump-rwy="${esc(v.visit_id)}"><title>${esc(v.tail || v.type_code)} (${esc(v.type_code)}) · ${v.weather.crosswind_kt.toFixed(1)} kt crosswind (${esc(v.stamp)} ET)</title></circle>`;
      }).join("");

      return `
        <text x="${padL - 8}" y="${cy + 4}" text-anchor="end" font-size="11.5" font-weight="600" fill="var(--foreground)">${esc(c.short)}</text>
        <line x1="${xMin.toFixed(1)}" y1="${cy}" x2="${xMax.toFixed(1)}" y2="${cy}" stroke="${col}" stroke-width="3" stroke-opacity="0.32" stroke-linecap="round" />
        <line x1="${xMed.toFixed(1)}" y1="${cy - 8}" x2="${xMed.toFixed(1)}" y2="${cy + 8}" stroke="var(--foreground)" stroke-width="2" />
        ${dots}
      `;
    }).join("");

    const wrap = document.getElementById("crosswind-class-wrap");
    wrap.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;min-width:360px;height:auto;display:block;">
        ${gridSvg}
        <line x1="${xOf(10).toFixed(1)}" y1="${padT}" x2="${xOf(10).toFixed(1)}" y2="${H - padB}" stroke="var(--warning)" stroke-width="1.2" stroke-dasharray="4 3" />
        <text x="${xOf(10).toFixed(1)}" y="${padT - 5}" text-anchor="middle" font-size="10" fill="var(--warning)" class="mono">10 kt xwind</text>
        ${rowsSvg}
      </svg>
      <div style="font-size:11.5px;color:var(--muted-foreground);margin-top:4px;">Vertical bar = class median crosswind · Click any dot to open that visit on Runway 16/34.</div>
    `;

    wrap.querySelectorAll("[data-jump-rwy]").forEach((el) => {
      el.addEventListener("click", () => {
        const vid = el.getAttribute("data-jump-rwy");
        const v = allVisits.find((x) => x.visit_id === vid);
        if (!v) return;
        state.rwyVisitId = v.visit_id;
        state.rwyAircraft = v.type_code;
        switchTab("airfield");
      });
    });
  }

  function renderWeatherFlightIntel(allVisits) {
    const fcats = [
      { key: "VFR", label: "VFR (Ceiling >3,000 ft & Vis >5 mi)", color: "var(--success)" },
      { key: "MVFR", label: "MVFR (1,000–3,000 ft or 3–5 mi)", color: "var(--chart-1)" },
      { key: "IFR", label: "IFR (500–999 ft or 1–3 mi)", color: "var(--warning)" },
      { key: "LIFR", label: "LIFR (<500 ft or <1 mi)", color: "var(--error)" },
      { key: "TEMP_WIND_ONLY", label: "Temp & Wind Obs Only (no ceiling/vis field)", color: "var(--muted-foreground)" }
    ];
    const counts = Object.fromEntries(fcats.map((c) => [c.key, 0]));
    let noObs = 0;
    const byMonth = new Map();

    for (const v of allVisits) {
      if (!v.weather) {
        noObs += 1;
        continue;
      }
      const fc = v.weather.flight_cat || "TEMP_WIND_ONLY";
      counts[fc] = (counts[fc] || 0) + 1;
      const ym = (v.dateKey || "").slice(0, 7);
      if (ym) {
        if (!byMonth.has(ym)) byMonth.set(ym, { ym, r34: 0, r16: 0, calm: 0, temps: [], winds: [] });
        const m = byMonth.get(ym);
        if (v.weather.favored_runway === "34") m.r34 += 1;
        else if (v.weather.favored_runway === "16") m.r16 += 1;
        else m.calm += 1;
        if (v.weather.temperature_f != null) m.temps.push(v.weather.temperature_f);
        if (v.weather.wind_knots != null) m.winds.push(v.weather.wind_knots);
      }
    }

    const totalMatched = allVisits.length - noObs;
    const months = Array.from(byMonth.values()).sort((a, b) => a.ym.localeCompare(b.ym));

    document.getElementById("wx-intel-wrap").innerHTML = `
      <div style="font-size:12px;font-weight:700;margin-bottom:8px;">FAA Flight Category at Visit Time (${totalMatched} matched · ${noObs} blank)</div>
      <div style="display:flex;flex-direction:column;gap:7px;margin-bottom:14px;">
        ${fcats.filter((c) => counts[c.key] > 0 || c.key === "VFR" || c.key === "MVFR" || c.key === "IFR").map((c) => {
          const n = counts[c.key] || 0;
          const pct = totalMatched ? Math.round((n / totalMatched) * 100) : 0;
          return `
            <div>
              <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:2px;">
                <span style="color:var(--muted-foreground);">${esc(c.label)}</span>
                <span class="mono" style="font-weight:600;">${n} (${pct}%)</span>
              </div>
              <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${c.color};"></div></div>
            </div>
          `;
        }).join("")}
      </div>

      <div style="font-size:12px;font-weight:700;margin-bottom:8px;">Monthly Runway 34 vs. Runway 16 Wind Axis Trend</div>
      <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:10px;">
        ${months.map((m) => {
          const tot = Math.max(1, m.r34 + m.r16 + m.calm);
          const p34 = Math.round((m.r34 / tot) * 100);
          const p16 = Math.round((m.r16 / tot) * 100);
          const pC = Math.max(0, 100 - p34 - p16);
          const avgT = m.temps.length ? (m.temps.reduce((a, b) => a + b, 0) / m.temps.length).toFixed(1) : "—";
          return `
            <div>
              <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:3px;">
                <strong class="mono">${esc(m.ym)}</strong>
                <span class="mono" style="color:var(--muted-foreground);">Rwy34 ${p34}% · Rwy16 ${p16}% · Calm ${pC}% · Avg ${avgT}°F</span>
              </div>
              <div style="display:flex;height:10px;border-radius:99px;overflow:hidden;background:var(--border);">
                <div style="width:${p34}%;background:var(--chart-1);" title="Runway 34 wind-favored: ${m.r34}"></div>
                <div style="width:${p16}%;background:var(--chart-2);" title="Runway 16 wind-favored: ${m.r16}"></div>
                <div style="width:${pC}%;background:var(--muted-foreground);opacity:0.45;" title="Calm (<3 kt): ${m.calm}"></div>
              </div>
            </div>
          `;
        }).join("")}
      </div>
      <div class="notice-bar">
        Early IEM hourly archive rows hold temp &amp; wind without sky layers; running <code>sync_all.py --fetch-iem</code> automatically captures full METAR ceilings &amp; visibility for every new month so seasonal Rwy 34 (winter NW) → Rwy 16 (spring/summer sea breeze) shifts appear here automatically.
      </div>
    `;
  }

  function renderGanttTimeline(allVisits) {
    const dated = allVisits.filter((v) => v.arrMs != null || v.depMs != null);
    if (!dated.length) return;

    const allMin = Math.min(...dated.map((v) => v.arrMs ?? v.depMs));
    const allMax = Math.max(...dated.map((v) => v.depMs ?? v.arrMs));

    // Windows
    const windows = {
      all: [allMin - 2 * 3600000, allMax + 4 * 3600000],
      w1: [Date.UTC(2026, 11, 12, 8, 0), Date.UTC(2026, 11, 16, 23, 59)],
      w2: [Date.UTC(2026, 11, 17, 0, 0), Date.UTC(2026, 11, 19, 23, 59)],
      w3: [Date.UTC(2026, 11, 20, 0, 0), Math.max(Date.UTC(2026, 11, 23, 23, 59), allMax + 3 * 3600000)]
    };

    const spotlights = {
      peak5: {
        label: "Peak Ramp: 5 planes on Dec 17 at 16:39 ET (ZM414 + 2 Black Hawks + Citation III + 1956 Bonanza)",
        band: [Date.UTC(2026, 11, 17, 16, 39), Date.UTC(2026, 11, 17, 16, 48)],
        win: [Date.UTC(2026, 11, 17, 6, 0), Date.UTC(2026, 11, 18, 12, 0)],
        ids: new Set(["20261217-1605-ZM414", "20261217-1612-2021178", "20261217-1639-2021107", "20261217-1336-N831VP", "20261217-1305-N4685D", "20261217-1457-N141PS"])
      },
      nato_raf: {
        label: "NATO Hungarian C-17 (08-0001) & RAF A400M (ZM414) parked together for 19h 23m",
        band: [Date.UTC(2026, 11, 14, 16, 3), Date.UTC(2026, 11, 15, 11, 26)],
        win: [Date.UTC(2026, 11, 14, 6, 0), Date.UTC(2026, 11, 16, 0, 0)],
        ids: new Set(["20261214-1546-080001", "20261214-1603-ZM414"])
      },
      four_c17s: {
        label: "Four distinct USAF C-17As in under 18 hours (Dec 22 06:43 → Dec 23 00:38 ET)",
        band: [Date.UTC(2026, 11, 22, 6, 43), Date.UTC(2026, 11, 23, 0, 38)],
        win: [Date.UTC(2026, 11, 22, 0, 0), Date.UTC(2026, 11, 23, 20, 0)],
        ids: new Set(["20261222-0643-021112", "20261222-1038-099212", "20261222-1046-044133", "20261223-0038-100218", "20261223-1419-940067"])
      },
      bonanza_watch: {
        label: "1956 V-Tail Bonanza N4685D parked 115.7 hours (Dec 17–22), overlapping 20+ military & charter visits",
        band: [Date.UTC(2026, 11, 17, 13, 5), Date.UTC(2026, 11, 22, 8, 47)],
        win: [Date.UTC(2026, 11, 17, 0, 0), Date.UTC(2026, 11, 22, 16, 0)],
        ids: new Set(["20261217-1305-N4685D"])
      }
    };

    const sp = state.ganttSpotlight ? spotlights[state.ganttSpotlight] : null;
    const [tMin, tMax] = sp ? sp.win : (windows[state.ganttWindow] || windows.all);

    // Filter visits overlapping [tMin, tMax]
    const visible = dated
      .filter((v) => {
        const s = v.arrMs ?? v.depMs;
        const e = v.depMs ?? v.arrMs;
        return e >= tMin && s <= tMax;
      })
      .sort((a, b) => (a.arrMs ?? a.depMs) - (b.arrMs ?? b.depMs));

    const noteEl = document.getElementById("gantt-spotlight-note");
    if (sp) {
      noteEl.textContent = sp.label;
      noteEl.classList.remove("hidden");
    } else {
      noteEl.classList.add("hidden");
    }

    const rowH = 23;
    const padL = 216;
    const padR = 24;
    const padT = 30;
    const padB = 16;
    const svgW = 960;
    const chartW = svgW - padL - padR;
    const svgH = padT + visible.length * rowH + padB;

    const xOf = (ms) => padL + ((ms - tMin) / Math.max(1, tMax - tMin)) * chartW;

    // Day ticks
    const firstDay = new Date(tMin);
    firstDay.setUTCHours(0, 0, 0, 0);
    const ticks = [];
    for (let t = firstDay.getTime(); t <= tMax + 86400000; t += 86400000) {
      if (t >= tMin && t <= tMax) {
        const d = new Date(t);
        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        ticks.push({ x: xOf(t), label: `${months[d.getUTCMonth()]} ${d.getUTCDate()}` });
      }
    }

    const bandHtml = sp
      ? `<rect x="${xOf(sp.band[0]).toFixed(1)}" y="${padT - 4}" width="${Math.max(4, xOf(sp.band[1]) - xOf(sp.band[0])).toFixed(1)}" height="${(visible.length * rowH + 8).toFixed(1)}" fill="var(--primary)" opacity="0.14" rx="3" />`
      : "";

    const gridHtml = ticks
      .map(
        (tk) => `
          <line x1="${tk.x.toFixed(1)}" y1="${padT - 4}" x2="${tk.x.toFixed(1)}" y2="${(svgH - padB).toFixed(1)}" stroke="var(--border)" stroke-dasharray="2 3" />
          <text x="${(tk.x + 3).toFixed(1)}" y="18" font-size="12" fill="var(--muted-foreground)" class="mono">${tk.label}</text>
        `
      )
      .join("");

    const rowsHtml = visible
      .map((v, i) => {
        const y = padT + i * rowH;
        const col = getCategoryColor(v.category);
        const isHi = sp ? sp.ids.has(v.visit_id) : false;
        const dim = sp && !isHi;
        const label = `${v.tail || "UNK"} · ${v.type_code}`;

        let geom = "";
        if (v.arrMs != null && v.depMs != null) {
          const x1 = Math.max(padL, xOf(v.arrMs));
          const x2 = Math.min(svgW - padR, xOf(v.depMs));
          const bw = Math.max(5, x2 - x1);
          geom = `<rect x="${x1.toFixed(1)}" y="${(y + 4).toFixed(1)}" width="${bw.toFixed(1)}" height="13" rx="3" fill="${col}" opacity="${dim ? 0.22 : isHi ? 1 : 0.85}" />`;
        } else {
          const cx = Math.max(padL + 4, Math.min(svgW - padR - 4, xOf(v.arrMs ?? v.depMs)));
          const cy = y + 10.5;
          geom = `<polygon points="${cx},${cy - 5.5} ${cx + 5.5},${cy} ${cx},${cy + 5.5} ${cx - 5.5},${cy}" fill="${col}" opacity="${dim ? 0.25 : 0.92}" />`;
        }

        const durCompact = v.durMin != null
          ? (v.durMin >= 2880 ? `${(v.durMin / 1440).toFixed(1)}d` : formatDuration(v.durMin))
          : (v.arrMs ? "arr only" : "dep only");
        const durFull = v.durMin != null ? formatDuration(v.durMin) : durCompact;
        return `
          <g class="gantt-row" data-open-visit="${esc(v.visit_id)}" style="cursor:pointer;">
            <rect x="0" y="${y}" width="${svgW}" height="${rowH}" fill="transparent" />
            <text x="8" y="${y + 14}" font-size="12" font-weight="${isHi ? 700 : 500}" fill="${dim ? "var(--muted-foreground)" : "var(--foreground)"}" opacity="${dim ? 0.45 : 1}" class="mono">${esc(label)}</text>
            <text x="${padL - 10}" y="${y + 14}" text-anchor="end" font-size="12" fill="var(--muted-foreground)" opacity="${dim ? 0.4 : 0.85}" class="mono">${esc(durCompact)}</text>
            ${geom}
            <title>${esc(v.tail || "UNK")} (${esc(v.aircraft)}) · ${esc(v.arrival_et || "?")} → ${esc(v.departure_et || "?")} ET (${esc(durFull)}) · ${esc(v.origin || "?")} → ${esc(v.onward_landing || "?")}</title>
          </g>
        `;
      })
      .join("");

    const wrap = document.getElementById("gantt-svg-wrap");
    wrap.innerHTML = `<svg viewBox="0 0 ${svgW} ${svgH}" style="width:100%;min-width:680px;height:auto;display:block;">${bandHtml}${gridHtml}${rowsHtml}</svg>`;
    wrap.querySelectorAll("[data-open-visit]").forEach((el) => {
      el.addEventListener("click", () => openVisitModal(el.getAttribute("data-open-visit")));
    });
  }

  function renderArrivalClock(allVisits) {
    const hours = Array.from({ length: 24 }, () => ({ mil: 0, civ: 0, visits: [] }));
    for (const v of allVisits) {
      if (v.hourEt == null) continue;
      const isMil = ["Heavy Military Airlift", "Special Mission & Patrol", "Tactical & Rotorcraft", "Heavy Charter & Freight"].includes(v.category);
      if (isMil) hours[v.hourEt].mil++;
      else hours[v.hourEt].civ++;
      hours[v.hourEt].visits.push(v);
    }
    const maxH = Math.max(...hours.map((h) => h.mil + h.civ), 1);

    const cx = 160, cy = 152, rInner = 34, rMax = 114;
    const rings = [0.33, 0.66, 1.0].map((f) => `<circle cx="${cx}" cy="${cy}" r="${(rInner + (rMax - rInner) * f).toFixed(1)}" fill="none" stroke="var(--border)" stroke-dasharray="2 3" />`).join("");

    const wedgePath = (h, r0, r1) => {
      const a0 = ((h * 15 - 90 - 6.2) * Math.PI) / 180;
      const a1 = ((h * 15 - 90 + 6.2) * Math.PI) / 180;
      const x0 = cx + r0 * Math.cos(a0), y0 = cy + r0 * Math.sin(a0);
      const x1 = cx + r1 * Math.cos(a0), y1 = cy + r1 * Math.sin(a0);
      const x2 = cx + r1 * Math.cos(a1), y2 = cy + r1 * Math.sin(a1);
      const x3 = cx + r0 * Math.cos(a1), y3 = cy + r0 * Math.sin(a1);
      return `M${x0.toFixed(1)},${y0.toFixed(1)}L${x1.toFixed(1)},${y1.toFixed(1)}A${r1.toFixed(1)},${r1.toFixed(1)} 0 0,1 ${x2.toFixed(1)},${y2.toFixed(1)}L${x3.toFixed(1)},${y3.toFixed(1)}A${r0.toFixed(1)},${r0.toFixed(1)} 0 0,0 ${x0.toFixed(1)},${y0.toFixed(1)}Z`;
    };

    const wedges = hours
      .map((b, h) => {
        const tot = b.mil + b.civ;
        if (!tot) return "";
        const rMilEnd = rInner + ((rMax - rInner) * b.mil) / maxH;
        const rAllEnd = rInner + ((rMax - rInner) * tot) / maxH;
        return `
          <g class="clock-hour" data-hour="${h}" style="cursor:pointer;">
            ${b.mil ? `<path d="${wedgePath(h, rInner, rMilEnd)}" fill="var(--chart-1)" opacity="0.88" />` : ""}
            ${b.civ ? `<path d="${wedgePath(h, rMilEnd, rAllEnd)}" fill="var(--chart-5)" opacity="0.82" />` : ""}
            <title>${String(h).padStart(2, "0")}:00–${String(h).padStart(2, "0")}:59 ET · ${tot} visit${tot === 1 ? "" : "s"} (${b.mil} military/charter, ${b.civ} business/GA)</title>
          </g>
        `;
      })
      .join("");

    const labels = [0, 3, 6, 9, 12, 15, 18, 21]
      .map((h) => {
        const a = ((h * 15 - 90) * Math.PI) / 180;
        const r = rMax + 17;
        const x = cx + r * Math.cos(a);
        const y = cy + r * Math.sin(a) + 4;
        const lbl = h === 0 ? "00h" : h === 12 ? "12h" : `${String(h).padStart(2, "0")}h`;
        return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-size="12" fill="var(--muted-foreground)" class="mono">${lbl}</text>`;
      })
      .join("");

    const container = document.getElementById("arrival-clock-wrap");
    container.innerHTML = `
      <svg viewBox="0 0 320 304" style="width:100%;max-width:320px;margin:0 auto;display:block;">
        ${rings}
        ${wedges}
        ${labels}
        <circle cx="${cx}" cy="${cy}" r="${rInner}" fill="var(--card)" stroke="var(--border)" />
        <text x="${cx}" y="${cy - 3}" text-anchor="middle" font-size="12" font-weight="700" fill="var(--foreground)" class="mono">ET</text>
        <text x="${cx}" y="${cy + 12}" text-anchor="middle" font-size="12" fill="var(--muted-foreground)">24h</text>
      </svg>
      <div style="display:flex;justify-content:center;gap:14px;font-size:12px;color:var(--muted-foreground);margin-top:4px;">
        <span style="display:inline-flex;align-items:center;gap:5px;"><span class="dot" style="background:var(--chart-1)"></span>Military & Charter</span>
        <span style="display:inline-flex;align-items:center;gap:5px;"><span class="dot" style="background:var(--chart-5)"></span>Business & GA</span>
      </div>
      <div id="clock-readout" style="margin-top:8px;font-size:12px;color:var(--muted-foreground);text-align:center;min-height:18px;">
        Hover or click an hour wedge to inspect arrivals
      </div>
    `;

    container.querySelectorAll(".clock-hour").forEach((el) => {
      const showHour = () => {
        const h = parseInt(el.getAttribute("data-hour"), 10);
        const b = hours[h];
        const sample = b.visits.slice(0, 4).map((v) => `${v.tail || v.type_code} (${v.type_code})`).join(", ");
        document.getElementById("clock-readout").innerHTML =
          `<strong class="mono">${String(h).padStart(2, "0")}:00 ET</strong> — ${b.visits.length} visits: ${esc(sample)}${b.visits.length > 4 ? ` +${b.visits.length - 4} more` : ""}`;
      };
      el.addEventListener("mouseenter", showHour);
      el.addEventListener("click", showHour);
    });
  }

  function renderTurnaroundChart(allVisits) {
    const buckets = [
      { label: "< 1h (Rapid touch / drop)", min: 0, max: 59, items: [] },
      { label: "1h – 2h (Quick gas & go)", min: 60, max: 119, items: [] },
      { label: "2h – 6h (Mid turnaround)", min: 120, max: 359, items: [] },
      { label: "6h – 18h (Overnight crew rest)", min: 360, max: 1079, items: [] },
      { label: "18h – 28h (Full-day layover)", min: 1080, max: 1680, items: [] },
      { label: "> 28h (Multi-day stay)", min: 1681, max: 999999, items: [] }
    ];
    for (const v of allVisits) {
      if (v.durMin == null) continue;
      const b = buckets.find((x) => v.durMin >= x.min && v.durMin <= x.max);
      if (b) b.items.push(v);
    }
    const maxB = Math.max(...buckets.map((b) => b.items.length), 1);

    document.getElementById("turnaround-wrap").innerHTML = buckets
      .map((b) => {
        const segs = CATEGORIES.map((c) => {
          const n = b.items.filter((v) => v.category === c.name).length;
          if (!n) return "";
          const w = (n / maxB) * 100;
          return `<div title="${esc(c.name)}: ${n}" style="width:${w.toFixed(1)}%;height:100%;background:var(${c.token});"></div>`;
        }).join("");
        return `
          <div style="margin-bottom:12px;">
            <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px;">
              <span>${esc(b.label)}</span>
              <span class="mono" style="font-weight:700;">${b.items.length}</span>
            </div>
            <div style="height:14px;border-radius:6px;background:var(--background);border:1px solid var(--border);overflow:hidden;display:flex;">
              ${segs}
            </div>
          </div>
        `;
      })
      .join("") + `
      <div class="notice-bar" style="margin-top:8px;">
        Pease shows a classic <strong>bimodal</strong> transatlantic hub signature: rapid 1–3h fuel/customs turns paired with 12–24h crew-rest layovers before or after ocean crossings.
      </div>
    `;
  }

  function renderDailyCadenceChart(allVisits) {
    const byDay = new Map();
    const chrono = allVisits.slice().sort((a, b) => (a.stamp || "").localeCompare(b.stamp || ""));
    const seenTails = new Set();

    for (const v of chrono) {
      if (!v.dateKey) continue;
      if (!byDay.has(v.dateKey)) byDay.set(v.dateKey, { date: v.dateKey, visits: [], cumTails: 0 });
      byDay.get(v.dateKey).visits.push(v);
      if (v.tail) seenTails.add(v.tail);
      byDay.get(v.dateKey).cumTails = seenTails.size;
    }

    const days = Array.from(byDay.values());
    const maxVisits = Math.max(...days.map((d) => d.visits.length), 1);
    const maxCum = Math.max(...days.map((d) => d.cumTails), 1);

    const W = 860, H = 240, padL = 38, padR = 50, padT = 26, padB = 34;
    const cw = W - padL - padR, ch = H - padT - padB;
    const barScaleH = ch * 0.84;
    const step = cw / Math.max(1, days.length);
    const barW = Math.min(44, step * 0.62);

    const linePts = days.map((d, i) => [padL + i * step + step / 2, padT + ch - (d.cumTails / maxCum) * ch]);
    const lineD = ptsToPath(linePts);

    const bars = days
      .map((d, i) => {
        const cx = padL + i * step + step / 2;
        let yCursor = padT + ch;
        const rects = CATEGORIES.map((c) => {
          const cnt = d.visits.filter((v) => v.category === c.name).length;
          if (!cnt) return "";
          const bh = (cnt / maxVisits) * barScaleH;
          yCursor -= bh;
          return `<rect x="${(cx - barW / 2).toFixed(1)}" y="${yCursor.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" fill="var(${c.token})" opacity="0.86" rx="1.5"><title>${d.date} · ${esc(c.name)}: ${cnt}</title></rect>`;
        }).join("");
        const shortDay = d.date.slice(5);
        const topY = padT + ch - (d.visits.length / maxVisits) * barScaleH;
        const lineY = linePts[i][1];
        // Pick candidate with comfortable clearance from the cumulative line dot
        const aboveY = topY - 6;
        const highAboveY = topY - 15;
        const insideY = topY + 16;
        let labelY = aboveY;
        if (Math.abs(aboveY - 4 - lineY) < 15) {
          const canInside = insideY < padT + ch - 4 && Math.abs(insideY - 4 - lineY) >= 13;
          labelY = canInside ? insideY : highAboveY;
        }
        const insideBar = labelY > topY;
        return `
          ${rects}
          <text x="${cx.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="${insideBar ? "#ffffff" : "var(--foreground)"}" class="mono" style="paint-order:stroke;stroke:${insideBar ? "rgba(0,0,0,0.45)" : "var(--card)"};stroke-width:3px;stroke-linejoin:round;">${d.visits.length}</text>
          <text x="${cx.toFixed(1)}" y="${(H - 12).toFixed(1)}" text-anchor="middle" font-size="12" fill="var(--muted-foreground)" class="mono">${shortDay}</text>
        `;
      })
      .join("");

    const dots = linePts
      .map((p, i) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.4" fill="var(--foreground)" stroke="var(--card)" stroke-width="1.5"><title>${days[i].date}: ${days[i].cumTails} cumulative unique airframes</title></circle>`)
      .join("");

    document.getElementById("daily-cadence-wrap").innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;min-width:560px;height:auto;display:block;">
        <line x1="${padL}" y1="${padT + ch}" x2="${W - padR}" y2="${padT + ch}" stroke="var(--border)" />
        <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="var(--border)" stroke-dasharray="2 3" />
        <text x="${padL - 8}" y="${(padT + ch - barScaleH + 4).toFixed(1)}" text-anchor="end" font-size="12" fill="var(--muted-foreground)" class="mono">${maxVisits}</text>
        <text x="${padL - 8}" y="${padT + ch + 4}" text-anchor="end" font-size="12" fill="var(--muted-foreground)" class="mono">0</text>
        <text x="${W - padR + 8}" y="${padT + 4}" font-size="12" fill="var(--foreground)" class="mono">${maxCum}</text>
        <text x="${W - padR + 8}" y="${padT + 18}" font-size="12" fill="var(--muted-foreground)">tails</text>
        ${bars}
        <path d="${lineD}" fill="none" stroke="var(--foreground)" stroke-width="2" stroke-dasharray="4 3" opacity="0.78" />
        ${dots}
      </svg>
    `;
  }

  function renderRepeatVisitors(allVisits) {
    const byTail = new Map();
    for (const v of allVisits) {
      if (!v.tail) continue;
      if (!byTail.has(v.tail)) byTail.set(v.tail, []);
      byTail.get(v.tail).push(v);
    }
    const repeats = Array.from(byTail.entries())
      .filter(([, arr]) => arr.length > 1)
      .map(([tail, arr]) => ({ tail, visits: arr.slice().sort((a, b) => (a.stamp || "").localeCompare(b.stamp || "")) }))
      .sort((a, b) => b.visits.length - a.visits.length || a.tail.localeCompare(b.tail));

    document.getElementById("repeat-count-label").textContent = `${repeats.length} airframes returned multiple times`;
    const grid = document.getElementById("repeat-grid");
    grid.innerHTML = repeats
      .map((r) => {
        const first = r.visits[0];
        const col = getCategoryColor(first.category);
        const callsigns = Array.from(new Set(r.visits.map((v) => v.inbound).filter(Boolean)));
        return `
          <div class="repeat-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="dot" style="background:${col}"></span>
                <span class="mono" style="font-weight:700;font-size:14px;">${esc(r.tail)}</span>
                <span class="badge">${esc(first.type_code)}</span>
              </div>
              <span class="badge badge-highlight mono">${r.visits.length} visits</span>
            </div>
            <div style="font-size:12px;font-weight:600;margin-bottom:2px;">${esc(first.operator)} · ${esc(first.aircraft)}</div>
            ${callsigns.length ? `<div class="mono" style="font-size:12px;color:var(--muted-foreground);margin-bottom:8px;">Callsigns: ${esc(callsigns.join(" → "))}</div>` : ""}
            <div style="display:flex;flex-direction:column;gap:5px;">
              ${r.visits
                .map((v) => {
                  const o = v.oAp ? v.oAp.short_name : (v.origin || "—");
                  const d = v.dAp ? v.dAp.short_name : (v.onward_landing || "—");
                  return `
                    <div data-open-visit="${esc(v.visit_id)}" style="display:flex;justify-content:space-between;gap:8px;padding:6px 8px;border-radius:6px;border:1px solid var(--border);background:var(--card);cursor:pointer;font-size:12px;">
                      <span class="mono" style="white-space:nowrap;">${esc(formatShortDate(v.stamp))}</span>
                      <span style="color:var(--muted-foreground);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(o)} → ${esc(d)}</span>
                    </div>
                  `;
                })
                .join("")}
            </div>
          </div>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-open-visit]").forEach((el) => {
      el.addEventListener("click", () => openVisitModal(el.getAttribute("data-open-visit")));
    });
  }

  function renderContextBaseline() {
    const rows = DATA.context || [];
    const el = document.getElementById("context-baseline-wrap");
    if (!rows.length) {
      el.innerHTML = `<div style="color:var(--muted-foreground);">No external baseline rows stored.</div>`;
      return;
    }
    const span = `${rows[0].first_date} to ${rows[0].last_date}`;
    const src = rows[0].source_url;
    el.innerHTML = `
      <div style="font-size:12px;color:var(--muted-foreground);margin-bottom:10px;">
        Separate external context (<a class="ext-link" href="${esc(src)}" target="_blank" rel="noopener noreferrer">Logic Encoder KPSM</a>, ${esc(span)}). Includes partial ADS-B coverage and low passes—kept strictly separate from confirmed Pease visits. Routine 157th ARW KC-46 flights and scheduled airline service generally fall outside this log.
      </div>
      <div class="spec-grid-full">
        ${rows
          .map(
            (r) => `
            <div class="spec-cell">
              <div class="spec-cell-label">${esc(r.observed)}</div>
              <div class="spec-cell-val mono" style="font-size:16px;">${r.value}</div>
            </div>
          `
          )
          .join("")}
      </div>
    `;
  }

  /* -------------------- View 2B: Tail Registry & Airframe History -------------------- */
  function renderTailRegistry(allVisits) {
    const byTail = new Map();
    for (const v of allVisits) {
      if (!byTail.has(v.tailKey)) byTail.set(v.tailKey, []);
      byTail.get(v.tailKey).push(v);
    }
    const q = state.tailQuery.trim().toLowerCase();
    const cards = Array.from(byTail.entries()).map(([tk, vs]) => {
      const af = (DATA.airframes && DATA.airframes[tk]) || {
        tail_key: tk,
        tail: vs[0].tail,
        type_code: vs[0].type_code,
        aircraft: vs[0].aircraft,
        operator: vs[0].operator,
        registry_country: "Logged airframe",
        delivery_or_year: "—",
        serial_or_cn: vs[0].tail || "Unavailable",
        markings_livery: vs[0].operator,
        prior_pease_sighting: `${vs.length} logged visit${vs.length === 1 ? "" : "s"}`,
        airframe_story: vs[0].significance,
        photo_url: vs[0].photo_url
      };
      const callsigns = Array.from(new Set(vs.map((v) => v.inbound).filter(Boolean)));
      return {
        ...af,
        visits: vs,
        category: vs[0].category,
        spec: vs[0].spec,
        callsigns,
        isRepeat: vs.length > 1,
        isForeign: !af.registry_country.startsWith("United States"),
        hasHistory: /photographed|documented|nose art|former|virgin atlantic|nippon|vp-10|dec 10|nov 15|202\d|201\d|1956|1959|1978/i.test(af.airframe_story + " " + af.prior_pease_sighting + " " + af.markings_livery),
        isMilitary: /USAF|Navy|USMC|Army|RAF|NATO/i.test(af.registry_country)
      };
    }).filter((c) => {
      if (state.tailFilter === "repeat" && !c.isRepeat) return false;
      if (state.tailFilter === "foreign" && !c.isForeign) return false;
      if (state.tailFilter === "history" && !c.hasHistory) return false;
      if (state.tailFilter === "military" && !c.isMilitary) return false;
      if (q) {
        const hay = `${c.tail || ""} ${c.type_code} ${c.aircraft} ${c.operator} ${c.registry_country} ${c.serial_or_cn} ${c.markings_livery} ${c.airframe_story} ${c.callsigns.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => b.visits.length - a.visits.length || (a.tail || "ZZZ").localeCompare(b.tail || "ZZZ"));

    const stripMd = (s) => String(s || "").replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, "$1");
    document.getElementById("tail-count-label").textContent = `${cards.length} of ${byTail.size} airframes`;
    const grid = document.getElementById("tail-grid");
    grid.innerHTML = cards.map((c) => {
      const col = getCategoryColor(c.category);
      return `
        <article class="tail-card" data-open-tail="${esc(c.tail_key)}">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="dot" style="background:${col}"></span>
                <span class="mono" style="font-weight:700;font-size:15px;">${esc(c.tail || "Reg. unavail.")}</span>
                <span class="badge mono">${esc(c.type_code)}</span>
                ${c.isRepeat ? `<span class="badge badge-highlight mono">${c.visits.length}×</span>` : ""}
              </div>
              <div style="font-size:13px;font-weight:600;margin-top:3px;">${esc(c.operator)} · ${esc(c.aircraft)}</div>
            </div>
            ${renderAircraftSvg(c.spec.silhouette_kind, { width: 34, height: 34, color: col })}
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;font-size:12px;">
            <span class="badge">${esc(c.registry_country)}</span>
            <span class="badge">${esc(c.delivery_or_year)}</span>
          </div>
          <div style="font-size:12px;color:var(--muted-foreground);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;line-height:1.5;">
            ${esc(stripMd(c.airframe_story))}
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;font-size:12px;color:var(--muted-foreground);padding-top:6px;border-top:1px solid var(--border);margin-top:auto;">
            <span class="mono">${c.callsigns.length ? esc(c.callsigns.join(" / ")) : "No callsign"}</span>
            <span style="color:var(--primary);font-weight:600;">Airframe history ›</span>
          </div>
        </article>
      `;
    }).join("") || `<div class="panel-body" style="color:var(--muted-foreground);">No airframes match your current filter.</div>`;

    grid.querySelectorAll("[data-open-tail]").forEach((el) => {
      el.addEventListener("click", () => openAirframeModal(el.getAttribute("data-open-tail")));
    });
  }

  function openAirframeModal(tailKey) {
    const allVisits = getAllVisits();
    const matched = allVisits.filter((v) => v.tailKey === tailKey);
    if (!matched.length) return;
    const v0 = matched[0];
    const af = (DATA.airframes && DATA.airframes[tailKey]) || {
      tail_key: tailKey,
      tail: v0.tail,
      type_code: v0.type_code,
      aircraft: v0.aircraft,
      operator: v0.operator,
      registry_country: "Logged airframe",
      delivery_or_year: "—",
      serial_or_cn: v0.tail || "Unavailable",
      markings_livery: v0.operator,
      prior_pease_sighting: `${matched.length} visit(s)`,
      airframe_story: v0.significance,
      photo_url: v0.photo_url
    };
    const col = getCategoryColor(v0.category);
    const callsigns = Array.from(new Set(matched.map((v) => v.inbound).filter(Boolean)));

    document.getElementById("detail-modal-title").innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="dot" style="background:${col}"></span>
        <span class="mono">${esc(af.tail || "Registration unavailable")}</span>
        <span class="badge mono">${esc(af.type_code)}</span>
        <span class="badge">${esc(af.registry_country)}</span>
      </div>
      <div style="font-size:13px;font-weight:500;color:var(--muted-foreground);margin-top:2px;">${esc(af.operator)} · ${esc(af.aircraft)}</div>
    `;

    document.getElementById("detail-modal-body").innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${af.photo_url ? `<a class="btn btn-sm" href="${esc(af.photo_url)}" target="_blank" rel="noopener noreferrer">Airframe Photo ↗</a>` : ""}
          <button class="btn btn-sm" id="btn-af-to-type">Inspect ${esc(af.type_code)} Specs →</button>
        </div>
        <span class="badge mono">${matched.length} logged Pease visit${matched.length === 1 ? "" : "s"}</span>
      </div>

      <div class="spec-grid-full" style="margin-bottom:14px;">
        <div class="spec-cell"><div class="spec-cell-label">Serial / Build</div><div class="spec-cell-val">${esc(af.serial_or_cn)}</div></div>
        <div class="spec-cell"><div class="spec-cell-label">Delivery / Era</div><div class="spec-cell-val">${esc(af.delivery_or_year)}</div></div>
        <div class="spec-cell"><div class="spec-cell-label">Callsigns Observed</div><div class="spec-cell-val mono">${callsigns.length ? esc(callsigns.join(", ")) : "—"}</div></div>
        <div class="spec-cell" style="grid-column:1 / -1;"><div class="spec-cell-label">Markings &amp; Livery Context</div><div class="spec-cell-val">${esc(af.markings_livery)}</div></div>
        <div class="spec-cell" style="grid-column:1 / -1;"><div class="spec-cell-label">Prior Pease History</div><div class="spec-cell-val">${esc(af.prior_pease_sighting)}</div></div>
      </div>

      <div style="margin-bottom:14px;">
        <div style="font-size:12px;font-weight:600;color:var(--muted-foreground);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:5px;">Verified Airframe Story</div>
        <div class="prose-box">${renderMarkdownLinks(af.airframe_story)}</div>
      </div>

      <div>
        <div style="font-size:12px;font-weight:600;color:var(--muted-foreground);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:6px;">Pease Visit History (${matched.length})</div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${matched.map((v) => {
            const wxTxt = v.weather ? `${v.weather.temperature_f != null ? Math.round(v.weather.temperature_f) + "°F" : ""} · ${v.weather.wind_cardinal || ""}${v.weather.wind_knots != null ? " " + Math.round(v.weather.wind_knots) + "kt" : ""}`.trim() : "No ASOS obs";
            return `
              <div data-jump-visit="${esc(v.visit_id)}" style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 10px;border-radius:7px;border:1px solid var(--border);background:var(--background);cursor:pointer;font-size:12px;">
                <div>
                  <span class="mono" style="font-weight:700;">${esc(formatShortDate(v.stamp))}</span>
                  <span class="mono" style="color:var(--muted-foreground);"> · ${esc(v.inbound || "—")} · ${esc(formatDuration(v.durMin))}</span>
                </div>
                <div style="text-align:right;color:var(--muted-foreground);">
                  <span>${esc(v.oAp ? v.oAp.short_name : (v.origin || "—"))} → ${esc(v.dAp ? v.dAp.short_name : (v.onward_landing || "—"))}</span>
                  <span class="mono" style="margin-left:6px;">(${esc(wxTxt)})</span>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      </div>
    `;

    document.getElementById("detail-modal-foot").innerHTML = `
      <span style="font-size:12px;color:var(--muted-foreground);">Airframe history reflects verified records; earlier unit markings do not confirm current mission assignments.</span>
      <button class="btn btn-sm" id="btn-close-af">Close</button>
    `;

    document.getElementById("btn-af-to-type").addEventListener("click", () => openAircraftModal(af.type_code));
    document.getElementById("detail-modal-body").querySelectorAll("[data-jump-visit]").forEach((el) => {
      el.addEventListener("click", () => openVisitModal(el.getAttribute("data-jump-visit")));
    });
    document.getElementById("btn-close-af").addEventListener("click", () => closeModal("detail-modal"));
    openModal("detail-modal");
  }

  /* -------------------- View 3: Runway 16/34, Weather & Callsign Decoder -------------------- */
  function renderAirfieldView(allVisits) {
    // Populate Runway aircraft selector
    const acSel = document.getElementById("rwy-aircraft-select");
    const acList = Object.values(DATA.aircraft).slice().sort((a, b) => (b.takeoff_ft || 0) - (a.takeoff_ft || 0));
    const acOpts = acList.map((a) => `<option value="${esc(a.type_code)}">${esc(a.type_code)} — ${esc(a.short_name)} (TO: ${a.takeoff_ft ? a.takeoff_ft.toLocaleString() + " ft" : "VTOL"})</option>`).join("");
    if (acSel.innerHTML !== acOpts) acSel.innerHTML = acOpts;
    acSel.value = DATA.aircraft[state.rwyAircraft] ? state.rwyAircraft : "B744";

    // Populate Runway weather visit selector
    const vSel = document.getElementById("rwy-visit-select");
    const wxVisits = allVisits.filter((v) => v.weather);
    const vOpts = wxVisits.map((v) => {
      const w = v.weather;
      const wStr = w.wind_knots != null ? `${w.wind_cardinal || (w.wind_from_deg != null ? Math.round(w.wind_from_deg) + "°" : "")} ${Math.round(w.wind_knots)}kt` : "Calm";
      return `<option value="${esc(v.visit_id)}">${esc(v.stamp)} · ${esc(v.tail || v.type_code)} (${esc(v.type_code)}) — ${w.temperature_f != null ? Math.round(w.temperature_f) + "°F" : "—"}, ${esc(wStr)}</option>`;
    }).join("");
    if (vSel.innerHTML !== vOpts) vSel.innerHTML = vOpts;
    if (!state.rwyVisitId || !wxVisits.some((x) => x.visit_id === state.rwyVisitId)) {
      const windiest = wxVisits.slice().sort((a, b) => (b.weather.wind_knots || 0) - (a.weather.wind_knots || 0))[0];
      state.rwyVisitId = windiest ? windiest.visit_id : (wxVisits[0]?.visit_id || null);
    }
    if (state.rwyVisitId) vSel.value = state.rwyVisitId;

    renderRunwayDiagram(allVisits);
    renderWeatherCorrelation(allVisits);
    renderCallsignDecoder(allVisits);
  }

  function renderGeoApproachMap(spec, visit, wx, col) {
    // Local equirectangular projection centered on KPSM (43.0779N, -70.8233W)
    const W = 680, H = 344;
    const cLat = 43.0779, cLon = -70.8233;
    const cosLat = Math.cos((cLat * Math.PI) / 180);
    // ~9.2 nm E-W by ~4.7 nm N-S window -> crisp airfield + Great Bay + Portsmouth Harbor
    const pxPerDegLat = 2900;
    const proj = (lat, lon) => [
      W * 0.5 + (lon - cLon) * cosLat * pxPerDegLat,
      H * 0.5 - (lat - cLat) * pxPerDegLat
    ];
    const polyPts = (coords) => coords.map(([la, lo]) => proj(la, lo).map((v) => v.toFixed(1)).join(",")).join(" ");

    // Simplified authentic Seacoast water geometry (Great Bay, Little Bay, Piscataqua River, Portsmouth Harbor)
    const greatBay = [
      [43.025, -70.935], [43.070, -70.935], [43.108, -70.895], [43.122, -70.870],
      [43.116, -70.858], [43.095, -70.866], [43.078, -70.858], [43.060, -70.865],
      [43.046, -70.885], [43.025, -70.900]
    ];
    const piscataqua = [
      [43.136, -70.875], [43.136, -70.840], [43.115, -70.822], [43.100, -70.790],
      [43.088, -70.758], [43.072, -70.720], [43.040, -70.715], [43.040, -70.700],
      [43.136, -70.700], [43.136, -70.745], [43.104, -70.768], [43.092, -70.808],
      [43.112, -70.846], [43.124, -70.868]
    ];
    const greatBog = [
      [43.044, -70.818], [43.050, -70.802], [43.040, -70.794], [43.030, -70.806], [43.034, -70.820]
    ];
    const i95 = [
      [43.020, -70.810], [43.058, -70.792], [43.082, -70.778], [43.102, -70.768], [43.135, -70.752]
    ];
    const spaulding = [
      [43.072, -70.785], [43.092, -70.808], [43.115, -70.838], [43.135, -70.860]
    ];

    // Exact KPSM Runway 16 (NNW) to Runway 34 (SSE) GPS thresholds (11,321 ft, True 164°/344°)
    const [r16x, r16y] = proj(43.0928, -70.8295);
    const [r34x, r34y] = proj(43.0631, -70.8170);
    const [cx, cy] = proj(cLat, cLon);
    const dx = r34x - r16x, dy = r34y - r16y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;

    // 1 nm in pixels (1 deg lat = 60 nm)
    const pxPerNm = pxPerDegLat / 60;
    const ext16x = r16x - ux * pxPerNm * 3.8, ext16y = r16y - uy * pxPerNm * 3.8;
    const ext34x = r34x + ux * pxPerNm * 3.8, ext34y = r34y + uy * pxPerNm * 3.8;

    const favored = wx?.favored_runway || "Calm";
    const fav16 = favored === "16";
    const fav34 = favored === "34";

    const ramps = [
      { name: "157th ARW (KC-46A)", lat: 43.0825, lon: -70.8355, anchor: "end", accent: false },
      { name: "Port City Air FBO", lat: 43.0748, lon: -70.8325, anchor: "end", accent: true },
      { name: "PlaneSense HQ", lat: 43.0665, lon: -70.8280, anchor: "end", accent: false },
      { name: "Civilian Terminal", lat: 43.0770, lon: -70.8135, anchor: "start", accent: false }
    ];

    const spotPoints = [
      { name: "Newington / Great Bay Side", lat: 43.0990, lon: -70.8485 },
      { name: "Pease Tradeport Perimeter", lat: 43.0705, lon: -70.8455 }
    ];

    // Wind arrow inset (top-right)
    const wcX = 616, wcY = 64, wcR = 30;
    let windArrow = `<text x="${wcX}" y="${wcY + 4}" text-anchor="middle" font-size="10" fill="var(--muted-foreground)" class="mono">CALM</text>`;
    if (wx && wx.wind_deg_resolved != null && (wx.wind_knots || 0) >= 1) {
      const fromRad = ((wx.wind_deg_resolved - 90) * Math.PI) / 180;
      const sx = wcX + (wcR - 4) * Math.cos(fromRad), sy = wcY + (wcR - 4) * Math.sin(fromRad);
      const ex = wcX - (wcR - 10) * Math.cos(fromRad), ey = wcY - (wcR - 10) * Math.sin(fromRad);
      windArrow = `
        <line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="var(--warning)" stroke-width="2.4" stroke-linecap="round" />
        <circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="3.4" fill="var(--warning)" />
      `;
    }

    const rwyAngleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    const approachLabel = fav34
      ? "Wind favors Rwy 34 arrival (SSE → NNW over Great Bog)"
      : fav16
      ? "Wind favors Rwy 16 arrival (NNW → SSE over Great Bay)"
      : "Calm winds (< 3 kt) — either Rwy 16 or Rwy 34 viable";

    return `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;border-radius:8px;background:var(--background);" role="img" aria-label="Geo-accurate KPSM Portsmouth Pease airfield and Great Bay approach map">
        <defs>
          <clipPath id="kpsm-geo-clip"><rect x="0" y="0" width="${W}" height="${H}" rx="8" /></clipPath>
        </defs>
        <g clip-path="url(#kpsm-geo-clip)">
          <!-- Seacoast water bodies -->
          <polygon points="${polyPts(greatBay)}" fill="var(--chart-1)" fill-opacity="0.16" stroke="var(--chart-1)" stroke-opacity="0.32" stroke-width="1" />
          <polygon points="${polyPts(piscataqua)}" fill="var(--chart-1)" fill-opacity="0.14" stroke="var(--chart-1)" stroke-opacity="0.28" stroke-width="1" />
          <polygon points="${polyPts(greatBog)}" fill="var(--chart-2)" fill-opacity="0.15" stroke="var(--chart-2)" stroke-opacity="0.28" stroke-dasharray="3 2" />

          <!-- Highways I-95 & Spaulding Turnpike -->
          <polyline points="${polyPts(i95)}" fill="none" stroke="var(--muted-foreground)" stroke-opacity="0.28" stroke-width="1.6" stroke-dasharray="5 4" />
          <polyline points="${polyPts(spaulding)}" fill="none" stroke="var(--muted-foreground)" stroke-opacity="0.22" stroke-width="1.3" stroke-dasharray="3 3" />

          <!-- 1 nm and 3 nm KPSM Range Rings -->
          <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(pxPerNm * 1.5).toFixed(1)}" fill="none" stroke="var(--border)" stroke-dasharray="3 4" />
          <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(pxPerNm * 3).toFixed(1)}" fill="none" stroke="var(--border)" stroke-dasharray="3 4" />
          <text x="${(cx + pxPerNm * 1.5 + 4).toFixed(1)}" y="${(cy - 3).toFixed(1)}" font-size="9.5" fill="var(--muted-foreground)" class="mono">1.5 nm</text>
          <text x="${(cx + pxPerNm * 3 + 4).toFixed(1)}" y="${(cy - 3).toFixed(1)}" font-size="9.5" fill="var(--muted-foreground)" class="mono">3 nm</text>

          <!-- Extended Approach Centerlines -->
          <line x1="${ext16x.toFixed(1)}" y1="${ext16y.toFixed(1)}" x2="${r16x.toFixed(1)}" y2="${r16y.toFixed(1)}" stroke="${fav16 ? "var(--primary)" : "var(--muted-foreground)"}" stroke-width="${fav16 ? 3 : 1.4}" stroke-dasharray="${fav16 ? "8 5" : "4 4"}" stroke-opacity="${fav16 ? 0.92 : 0.45}" />
          <line x1="${r34x.toFixed(1)}" y1="${r34y.toFixed(1)}" x2="${ext34x.toFixed(1)}" y2="${ext34y.toFixed(1)}" stroke="${fav34 ? "var(--primary)" : "var(--muted-foreground)"}" stroke-width="${fav34 ? 3 : 1.4}" stroke-dasharray="${fav34 ? "8 5" : "4 4"}" stroke-opacity="${fav34 ? 0.92 : 0.45}" />

          <!-- Runway 16/34 True 164°/344° Slab -->
          <line x1="${r16x.toFixed(1)}" y1="${r16y.toFixed(1)}" x2="${r34x.toFixed(1)}" y2="${r34y.toFixed(1)}" stroke="var(--foreground)" stroke-width="9" stroke-linecap="butt" />
          <line x1="${r16x.toFixed(1)}" y1="${r16y.toFixed(1)}" x2="${r34x.toFixed(1)}" y2="${r34y.toFixed(1)}" stroke="var(--card)" stroke-width="1.3" stroke-dasharray="5 5" />
          <text x="${(r16x - 10).toFixed(1)}" y="${(r16y - 6).toFixed(1)}" text-anchor="end" font-size="11.5" font-weight="800" fill="${fav16 ? "var(--primary)" : "var(--foreground)"}" class="mono">RWY 16</text>
          <text x="${(r34x + 12).toFixed(1)}" y="${(r34y + 12).toFixed(1)}" text-anchor="start" font-size="11.5" font-weight="800" fill="${fav34 ? "var(--primary)" : "var(--foreground)"}" class="mono">RWY 34</text>

          <!-- Aprons & Ramps -->
          ${ramps.map((rm) => {
            const [rx, ry] = proj(rm.lat, rm.lon);
            const lx = rm.anchor === "end" ? rx - 7 : rx + 7;
            return `
              <circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="3.6" fill="${rm.accent ? "var(--primary)" : col}" stroke="var(--card)" stroke-width="1.2" />
              <text x="${lx.toFixed(1)}" y="${(ry + 3.5).toFixed(1)}" text-anchor="${rm.anchor}" font-size="10.5" font-weight="${rm.accent ? 700 : 600}" fill="${rm.accent ? "var(--primary)" : "var(--foreground)"}" stroke="var(--background)" stroke-width="3" paint-order="stroke">${esc(rm.name)}</text>
            `;
          }).join("")}

          <!-- Public Spotting Reference Areas -->
          ${spotPoints.map((sp) => {
            const [sx, sy] = proj(sp.lat, sp.lon);
            return `
              <rect x="${(sx - 3.5).toFixed(1)}" y="${(sy - 3.5).toFixed(1)}" width="7" height="7" rx="1.5" fill="var(--success)" stroke="var(--card)" stroke-width="1" />
              <text x="${(sx - 7).toFixed(1)}" y="${(sy + 3.5).toFixed(1)}" text-anchor="end" font-size="9.5" font-weight="600" fill="var(--success)" stroke="var(--background)" stroke-width="3" paint-order="stroke">${esc(sp.name)}</text>
            `;
          }).join("")}

          <!-- Geographic Place Labels -->
          <text x="64" y="138" font-size="12" font-weight="700" fill="var(--chart-1)" opacity="0.85">GREAT BAY</text>
          <text x="478" y="132" font-size="11" font-weight="600" fill="var(--chart-1)" opacity="0.85">Piscataqua River</text>
          <text x="546" y="190" font-size="11" font-weight="600" fill="var(--muted-foreground)">Portsmouth</text>
          <text x="415" y="294" font-size="10.5" fill="var(--chart-2)" opacity="0.85">Great Bog</text>
          <text x="492" y="256" font-size="9.5" fill="var(--muted-foreground)" class="mono">I-95</text>

          <!-- Wind Compass Inset -->
          <rect x="572" y="14" width="94" height="98" rx="8" fill="var(--card)" fill-opacity="0.94" stroke="var(--border)" />
          <text x="${wcX}" y="28" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--muted-foreground)" class="mono">KPSM WIND</text>
          <circle cx="${wcX}" cy="${wcY}" r="${wcR - 2}" fill="var(--background)" stroke="var(--border)" />
          <line x1="${(wcX - 18 * Math.cos((rwyAngleDeg * Math.PI) / 180)).toFixed(1)}" y1="${(wcY - 18 * Math.sin((rwyAngleDeg * Math.PI) / 180)).toFixed(1)}" x2="${(wcX + 18 * Math.cos((rwyAngleDeg * Math.PI) / 180)).toFixed(1)}" y2="${(wcY + 18 * Math.sin((rwyAngleDeg * Math.PI) / 180)).toFixed(1)}" stroke="var(--foreground)" stroke-opacity="0.3" stroke-width="4" />
          ${windArrow}
          <text x="${wcX}" y="105" text-anchor="middle" font-size="9.5" fill="var(--foreground)" class="mono">${wx && wx.wind_knots != null ? `${wx.wind_cardinal || (wx.wind_deg_resolved != null ? Math.round(wx.wind_deg_resolved) + "°" : "")} ${wx.wind_knots.toFixed(1)}kt` : "Calm"}</text>

          <!-- Bottom Banner -->
          <rect x="14" y="298" width="445" height="34" rx="7" fill="var(--card)" fill-opacity="0.94" stroke="var(--border)" />
          <text x="26" y="319" font-size="11.5" font-weight="600" fill="var(--foreground)">${esc(approachLabel)}</text>
        </g>
      </svg>
    `;
  }

  function renderRunwayDiagram(allVisits) {
    const spec = getAircraftSpec(state.rwyAircraft);
    const visit = allVisits.find((v) => v.visit_id === state.rwyVisitId) || allVisits.find((v) => v.weather);
    const wx = visit?.weather || null;
    const col = getCategoryColor(spec.category);

    const RWY_LEN = 11321;
    const toFt = spec.takeoff_ft || 0;
    const ldgFt = spec.landing_ft || 0;
    const toPct = Math.min(100, Math.round((toFt / RWY_LEN) * 100));
    const ldgPct = Math.min(100, Math.round((ldgFt / RWY_LEN) * 100));

    if (state.rwyView === "geomap") {
      document.getElementById("runway-diagram-wrap").innerHTML = renderGeoApproachMap(spec, visit, wx, col);
    } else {
      // Schematic geometry: Runway 16 (left/NNW) to Runway 34 (right/SSE) horizontally for crystal-clear distance scale,
      // plus an accurate compass rose showing True 164°/344° and the live KPSM wind vector!
      const rX0 = 56, rX1 = 626, rW = rX1 - rX0;
      const toBarW = Math.round((Math.min(toFt, RWY_LEN) / RWY_LEN) * rW);
      const ldgBarW = Math.round((Math.min(ldgFt, RWY_LEN) / RWY_LEN) * rW);

      const ticks = [0, 2000, 4000, 6000, 8000, 10000, 11321].map((ft) => {
        const tx = rX0 + (ft / RWY_LEN) * rW;
        return `
          <line x1="${tx.toFixed(1)}" y1="154" x2="${tx.toFixed(1)}" y2="162" stroke="var(--muted-foreground)" stroke-width="1" />
          <text x="${tx.toFixed(1)}" y="176" text-anchor="middle" font-size="11" fill="var(--muted-foreground)" class="mono">${ft === 11321 ? "11.3k" : ft === 0 ? "0" : (ft / 1000) + "k"}</text>
        `;
      }).join("");

      const cX = 565, cY = 252, cR = 46;
      const rwyRad = (164 - 90) * Math.PI / 180;
      const rx1 = cX + (cR - 6) * Math.cos(rwyRad), ry1 = cY + (cR - 6) * Math.sin(rwyRad);
      const rx2 = cX - (cR - 6) * Math.cos(rwyRad), ry2 = cY - (cR - 6) * Math.sin(rwyRad);

      let windSvg = `<text x="${cX}" y="${cY + 4}" text-anchor="middle" font-size="11" fill="var(--muted-foreground)" class="mono">CALM</text>`;
      if (wx && wx.wind_deg_resolved != null && (wx.wind_knots || 0) >= 1) {
        const fromRad = (wx.wind_deg_resolved - 90) * Math.PI / 180;
        const wxStartX = cX + (cR - 2) * Math.cos(fromRad);
        const wxStartY = cY + (cR - 2) * Math.sin(fromRad);
        const wxEndX = cX - (cR - 14) * Math.cos(fromRad);
        const wxEndY = cY - (cR - 14) * Math.sin(fromRad);
        windSvg = `
          <line x1="${wxStartX.toFixed(1)}" y1="${wxStartY.toFixed(1)}" x2="${wxEndX.toFixed(1)}" y2="${wxEndY.toFixed(1)}" stroke="var(--warning)" stroke-width="2.6" stroke-linecap="round" />
          <circle cx="${wxStartX.toFixed(1)}" cy="${wxStartY.toFixed(1)}" r="3.8" fill="var(--warning)" />
        `;
      }

      const wrapSvgNote = (text, maxChars = 60) => {
        const words = String(text || "").trim().split(/\s+/).filter(Boolean);
        const lines = [];
        let cur = "";
        for (const w of words) {
          if (!cur) cur = w;
          else if ((cur + " " + w).length <= maxChars) cur += " " + w;
          else { lines.push(cur); cur = w; }
        }
        if (cur) lines.push(cur);
        if (lines.length > 2) {
          lines[1] = lines.slice(1).join(" ").slice(0, maxChars - 1).replace(/\s+\S*$/, "") + "…";
          return lines.slice(0, 2);
        }
        return lines;
      };
      const noteLines = wrapSvgNote(spec.runway_note || "", 62);

      const toInside = toBarW > rW - 185;
      const ldgInside = ldgBarW > rW - 185;
      const toLabelX = toInside ? (rX0 + toBarW - 8) : (rX0 + Math.max(8, toBarW) + 6);
      const toAnchor = toInside ? "end" : "start";
      const toFill = toInside ? "#ffffff" : "var(--foreground)";
      const ldgLabelX = ldgInside ? (rX0 + ldgBarW - 8) : (rX0 + Math.max(8, ldgBarW) + 6);
      const ldgAnchor = ldgInside ? "end" : "start";
      const ldgFill = ldgInside ? "var(--foreground)" : "var(--muted-foreground)";

      document.getElementById("runway-diagram-wrap").innerHTML = `
        <svg viewBox="0 0 680 344" style="width:100%;height:auto;display:block;" role="img" aria-label="KPSM Runway 16/34 airfield schematic and field length comparison">
          <text x="56" y="22" font-size="12" font-weight="600" fill="var(--muted-foreground)">↖ Great Bay / Newington (Rwy 16 approach)</text>
          <text x="626" y="22" text-anchor="end" font-size="12" font-weight="600" fill="var(--muted-foreground)">Portsmouth / Great Bog (Rwy 34 approach) ↘</text>

          <rect x="135" y="42" width="145" height="34" rx="6" fill="var(--card)" stroke="var(--border)" />
          <text x="207" y="57" text-anchor="middle" font-size="11" font-weight="700" fill="var(--foreground)">157th ARW (NH ANG)</text>
          <text x="207" y="70" text-anchor="middle" font-size="10.5" fill="var(--muted-foreground)">KC-46A Pegasus Ramp</text>

          <rect x="305" y="42" width="150" height="34" rx="6" fill="var(--card)" stroke="var(--primary)" stroke-dasharray="3 2" />
          <text x="380" y="57" text-anchor="middle" font-size="11" font-weight="700" fill="var(--primary)">Port City Air FBO</text>
          <text x="380" y="70" text-anchor="middle" font-size="10.5" fill="var(--muted-foreground)">24/7 Military &amp; Civil Fuel</text>

          <rect x="475" y="42" width="128" height="34" rx="6" fill="var(--card)" stroke="var(--border)" />
          <text x="539" y="57" text-anchor="middle" font-size="11" font-weight="700" fill="var(--foreground)">PlaneSense HQ</text>
          <text x="539" y="70" text-anchor="middle" font-size="10.5" fill="var(--muted-foreground)">PC-12 &amp; PC-24 Hub</text>

          <line x1="76" y1="88" x2="606" y2="88" stroke="var(--border)" stroke-width="5" stroke-linecap="round" />
          <line x1="150" y1="88" x2="150" y2="104" stroke="var(--border)" stroke-width="4" />
          <line x1="340" y1="88" x2="340" y2="104" stroke="var(--border)" stroke-width="4" />
          <line x1="510" y1="88" x2="510" y2="104" stroke="var(--border)" stroke-width="4" />
          <text x="80" y="83" font-size="10" fill="var(--muted-foreground)" class="mono">TWY A</text>

          <rect x="${rX0}" y="102" width="${rW}" height="48" rx="4" fill="var(--foreground)" opacity="0.14" stroke="var(--border)" stroke-width="1.5" />
          <line x1="${rX0 + 38}" y1="126" x2="${rX1 - 38}" y2="126" stroke="var(--foreground)" stroke-opacity="0.38" stroke-width="1.6" stroke-dasharray="10 8" />

          ${toFt > 0 ? `
            <rect x="${rX0}" y="106" width="${Math.max(8, toBarW)}" height="16" rx="2.5" fill="${col}" opacity="0.88" />
            <text x="${toLabelX}" y="118" text-anchor="${toAnchor}" font-size="11" font-weight="700" fill="${toFill}" class="mono">TO ${toFt.toLocaleString()} ft (${toPct}%)</text>
            <rect x="${rX0}" y="128" width="${Math.max(8, ldgBarW)}" height="16" rx="2.5" fill="${col}" opacity="0.45" stroke="${col}" stroke-width="1" />
            <text x="${ldgLabelX}" y="140" text-anchor="${ldgAnchor}" font-size="11" font-weight="600" fill="${ldgFill}" class="mono">LDG ${ldgFt.toLocaleString()} ft (${ldgPct}%)</text>
          ` : `
            <text x="${(rX0 + rX1) / 2}" y="130" text-anchor="middle" font-size="12" font-weight="700" fill="${col}" class="mono">VTOL ROTORCRAFT — ZERO RUNWAY ROLL REQUIRED</text>
          `}

          <text x="${rX0 + 18}" y="131" text-anchor="middle" font-size="14" font-weight="800" fill="var(--foreground)" stroke="var(--card)" stroke-width="3.5" paint-order="stroke" stroke-linejoin="round" class="mono">16</text>
          <text x="${rX1 - 18}" y="131" text-anchor="middle" font-size="14" font-weight="800" fill="var(--foreground)" stroke="var(--card)" stroke-width="3.5" paint-order="stroke" stroke-linejoin="round" class="mono">34</text>

          ${ticks}

          <rect x="56" y="200" width="160" height="36" rx="6" fill="var(--card)" stroke="var(--border)" />
          <text x="136" y="216" text-anchor="middle" font-size="11" font-weight="700" fill="var(--foreground)">Civilian Terminal</text>
          <text x="136" y="229" text-anchor="middle" font-size="10.5" fill="var(--muted-foreground)">Pease Development Auth.</text>

          <rect x="56" y="246" width="420" height="72" rx="7" fill="var(--card)" stroke="var(--border)" />
          <text x="68" y="266" font-size="12" font-weight="700" fill="var(--foreground)">${esc(spec.short_name)} on KPSM Runway 16/34</text>
          <text x="68" y="285" font-size="11.5" fill="var(--muted-foreground)">
            ${noteLines.map((ln, idx) => `<tspan x="68" dy="${idx === 0 ? 0 : 16}">${esc(ln)}</tspan>`).join("")}
          </text>

          <circle cx="${cX}" cy="${cY}" r="${cR}" fill="var(--card)" stroke="var(--border)" stroke-width="1.2" />
          <text x="${cX}" y="${cY - cR - 5}" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--muted-foreground)" class="mono">N</text>
          <text x="${cX}" y="${cY + cR + 12}" text-anchor="middle" font-size="10.5" fill="var(--muted-foreground)" class="mono">S</text>
          <text x="${cX + cR + 9}" y="${cY + 4}" text-anchor="middle" font-size="10.5" fill="var(--muted-foreground)" class="mono">E</text>
          <text x="${cX - cR - 9}" y="${cY + 4}" text-anchor="middle" font-size="10.5" fill="var(--muted-foreground)" class="mono">W</text>
          <line x1="${rx2.toFixed(1)}" y1="${ry2.toFixed(1)}" x2="${rx1.toFixed(1)}" y2="${ry1.toFixed(1)}" stroke="var(--foreground)" stroke-opacity="0.35" stroke-width="5" stroke-linecap="round" />
          ${windSvg}
          <text x="${cX}" y="${cY + cR + 26}" text-anchor="middle" font-size="10.5" fill="var(--muted-foreground)" class="mono">Wind Vector vs. Rwy 16/34</text>
        </svg>
      `;
    }

    // Telemetry card on right
    const tele = document.getElementById("runway-telemetry-wrap");
    if (visit && wx) {
      const favoredLabel = wx.favored_runway === "Calm"
        ? "Calm / Light (< 3 kt)"
        : `Runway ${wx.favored_runway} favored by wind`;
      tele.innerHTML = `
        <div class="prose-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
            <strong class="mono">${esc(visit.tail || visit.type_code)} · ${esc(visit.inbound || visit.type_code)}</strong>
            <button class="btn btn-sm" id="btn-rwy-open-visit">Open Visit ›</button>
          </div>
          <div style="font-size:12px;color:var(--muted-foreground);margin-bottom:8px;">
            ${esc(visit.operator)} · ${esc(visit.aircraft)} · ${esc(visit.stamp)} ET
          </div>
          <div class="spec-grid-full">
            <div class="spec-cell">
              <div class="spec-cell-label">KPSM Temp</div>
              <div class="spec-cell-val mono">${wx.temperature_f != null ? wx.temperature_f.toFixed(1) + "°F" : "—"}</div>
            </div>
            <div class="spec-cell">
              <div class="spec-cell-label">Observed Wind</div>
              <div class="spec-cell-val mono">${wx.wind_knots != null ? `${wx.wind_cardinal || (wx.wind_deg_resolved != null ? Math.round(wx.wind_deg_resolved) + "°" : "")} ${wx.wind_knots.toFixed(1)} kt` : "Calm"}</div>
            </div>
            <div class="spec-cell">
              <div class="spec-cell-label">Headwind / Crosswind</div>
              <div class="spec-cell-val mono">${wx.headwind_kt != null ? `${wx.headwind_kt.toFixed(1)} / ${wx.crosswind_kt.toFixed(1)} kt` : "—"}</div>
            </div>
            <div class="spec-cell">
              <div class="spec-cell-label">Sky &amp; Visibility</div>
              <div class="spec-cell-val mono">${esc(wx.sky || wx.weather || "—")}${wx.visibility_mi ? ` · ${wx.visibility_mi} mi` : ""}</div>
            </div>
          </div>
        </div>
        <div class="notice-bar">
          <strong>${esc(favoredLabel)}</strong> (computed from KPSM ASOS wind vs. True 164°/344° runway axis; actual ATC runway assignment is unconfirmed unless documented). Nearest observation: <span class="mono">${esc(wx.obs_et)} ET</span> (±${wx.delta_min} min, ${esc(wx.source)}).
        </div>
        ${wx.metar ? `<div class="spec-cell"><div class="spec-cell-label">Raw KPSM METAR</div><div class="mono" style="font-size:11.5px;word-break:break-all;">${esc(wx.metar)}</div></div>` : ""}
      `;
      document.getElementById("btn-rwy-open-visit").addEventListener("click", () => openVisitModal(visit.visit_id));
    } else {
      tele.innerHTML = `<div class="notice-bar">No KPSM ASOS weather match selected.</div>`;
    }
  }

  function renderWeatherCorrelation(allVisits) {
    const matched = allVisits.filter((v) => v.weather);
    document.getElementById("weather-summary-sub").textContent =
      `${matched.length} of ${allVisits.length} visits matched within ±30 min to real KPSM ASOS/METAR records; ${allVisits.length - matched.length} left blank`;

    const r34 = matched.filter((v) => v.weather.favored_runway === "34").length;
    const r16 = matched.filter((v) => v.weather.favored_runway === "16").length;
    const rCalm = matched.filter((v) => v.weather.favored_runway === "Calm").length;
    const temps = matched.map((v) => v.weather.temperature_f).filter((x) => x != null);
    const winds = matched.map((v) => v.weather.wind_knots).filter((x) => x != null);
    const minT = temps.length ? Math.min(...temps) : 0;
    const maxT = temps.length ? Math.max(...temps) : 70;
    const maxW = winds.length ? Math.max(...winds, 15) : 15;

    // Scatter plot: Temperature (°F) vs Wind Speed (kt) across all 58 matched visits
    const W = 500, H = 230, padL = 44, padR = 18, padT = 18, padB = 34;
    const cw = W - padL - padR, ch = H - padT - padB;
    const tLo = Math.floor(minT / 5) * 5 - 2;
    const tHi = Math.ceil(maxT / 5) * 5 + 2;
    const wHi = Math.ceil(maxW / 5) * 5;

    const xOf = (t) => padL + ((t - tLo) / Math.max(1, tHi - tLo)) * cw;
    const yOf = (w) => padT + ch - (w / Math.max(1, wHi)) * ch;

    const freezeX = xOf(32);
    const dots = matched.map((v) => {
      const t = v.weather.temperature_f;
      const w = v.weather.wind_knots ?? 0;
      if (t == null) return "";
      const cx = xOf(t), cy = yOf(w);
      const col = getCategoryColor(v.category);
      const isSel = v.visit_id === state.rwyVisitId;
      return `
        <circle class="wx-dot" data-wx-visit="${esc(v.visit_id)}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${isSel ? 6.5 : 4.5}" fill="${col}" fill-opacity="${isSel ? 1 : 0.78}" stroke="${isSel ? "var(--foreground)" : "var(--card)"}" stroke-width="${isSel ? 2 : 1}" style="cursor:pointer;">
          <title>${esc(v.tail || v.type_code)} (${esc(v.type_code)}) · ${esc(v.stamp)} ET · ${t.toFixed(1)}°F · Wind ${w.toFixed(1)} kt (${esc(v.weather.wind_cardinal || "—")}) · Click to inspect on Runway 16/34</title>
        </circle>
      `;
    }).join("");

    const chartWrap = document.getElementById("weather-chart-wrap");
    chartWrap.innerHTML = `
      <div style="font-size:12px;font-weight:600;margin-bottom:6px;">Visit Conditions: KPSM Wind Speed (kt) vs. Temperature (°F) — click any dot</div>
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;min-width:340px;height:auto;display:block;">
        <line x1="${padL}" y1="${padT + ch}" x2="${W - padR}" y2="${padT + ch}" stroke="var(--border)" />
        <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + ch}" stroke="var(--border)" />
        ${freezeX > padL && freezeX < W - padR ? `
          <line x1="${freezeX.toFixed(1)}" y1="${padT}" x2="${freezeX.toFixed(1)}" y2="${padT + ch}" stroke="var(--chart-1)" stroke-dasharray="3 3" opacity="0.6" />
          <text x="${(freezeX + 4).toFixed(1)}" y="${padT + 12}" font-size="11" fill="var(--chart-1)" class="mono">32°F freeze</text>
        ` : ""}
        <text x="${padL - 7}" y="${padT + 4}" text-anchor="end" font-size="11" fill="var(--muted-foreground)" class="mono">${wHi}kt</text>
        <text x="${padL - 7}" y="${padT + ch + 4}" text-anchor="end" font-size="11" fill="var(--muted-foreground)" class="mono">0kt</text>
        <text x="${padL}" y="${H - 10}" font-size="11" fill="var(--muted-foreground)" class="mono">${tLo}°F</text>
        <text x="${W - padR}" y="${H - 10}" text-anchor="end" font-size="11" fill="var(--muted-foreground)" class="mono">${tHi}°F</text>
        <text x="${(padL + W - padR) / 2}" y="${H - 10}" text-anchor="middle" font-size="11" fill="var(--muted-foreground)">KPSM Surface Temperature (°F)</text>
        ${dots}
      </svg>
    `;

    chartWrap.querySelectorAll("[data-wx-visit]").forEach((el) => {
      el.addEventListener("click", () => {
        const vid = el.getAttribute("data-wx-visit");
        const v = allVisits.find((x) => x.visit_id === vid);
        if (v) {
          state.rwyVisitId = vid;
          state.rwyAircraft = v.type_code;
          renderAirfieldView(allVisits);
        }
      });
    });

    const total = Math.max(1, matched.length);
    const freezingCount = temps.filter((t) => t <= 32).length;
    const cross10 = matched.filter((v) => (v.weather.crosswind_kt || 0) >= 8).length;

    document.getElementById("weather-stats-wrap").innerHTML = `
      <div style="font-size:12px;font-weight:600;margin-bottom:8px;">Wind-Favored Runway Breakdown (ASOS Headwind Axis)</div>
      ${[
        { label: "Runway 34 favored (Northbound approach)", n: r34, col: "var(--chart-1)" },
        { label: "Runway 16 favored (Southbound approach)", n: r16, col: "var(--chart-2)" },
        { label: "Calm / Light winds (< 3 kt)", n: rCalm, col: "var(--chart-6)" }
      ].map((b) => `
        <div style="margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px;">
            <span>${b.label}</span>
            <span class="mono" style="font-weight:700;">${b.n} (${Math.round((b.n / total) * 100)}%)</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.round((b.n / total) * 100)}%;background:${b.col};"></div></div>
        </div>
      `).join("")}
      <div class="spec-grid-full" style="margin-top:12px;">
        <div class="spec-cell">
          <div class="spec-cell-label">Temperature Range</div>
          <div class="spec-cell-val mono">${minT.toFixed(1)}°F – ${maxT.toFixed(1)}°F</div>
        </div>
        <div class="spec-cell">
          <div class="spec-cell-label">Sub-Freezing Arrivals</div>
          <div class="spec-cell-val mono">${freezingCount} visits (≤ 32°F)</div>
        </div>
        <div class="spec-cell">
          <div class="spec-cell-label">Strong Crosswinds (≥ 8 kt)</div>
          <div class="spec-cell-val mono">${cross10} visits</div>
        </div>
        <div class="spec-cell">
          <div class="spec-cell-label">Peak Wind Observed</div>
          <div class="spec-cell-val mono">${maxW.toFixed(1)} kt</div>
        </div>
      </div>
    `;
  }

  function renderCallsignDecoder(allVisits) {
    const counts = {};
    const samples = {};
    for (const v of allVisits) {
      if (!v.callsignPrefix) continue;
      counts[v.callsignPrefix] = (counts[v.callsignPrefix] || 0) + 1;
      if (!samples[v.callsignPrefix]) samples[v.callsignPrefix] = new Set();
      if (v.inbound) samples[v.callsignPrefix].add(v.inbound);
    }

    const q = state.decoderQuery.trim().toLowerCase();
    const entries = Object.values(DATA.callsigns || {})
      .map((c) => ({ ...c, count: counts[c.prefix] || 0, sampleList: Array.from(samples[c.prefix] || []).slice(0, 4) }))
      .filter((c) => {
        if (state.decoderGroup !== "ALL" && c.group !== state.decoderGroup) return false;
        if (q) {
          const hay = `${c.prefix} ${c.telephony} ${c.authority} ${c.group} ${c.what_it_means} ${c.provenance_limit} ${c.sampleList.join(" ")}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.count - a.count || a.prefix.localeCompare(b.prefix));

    const grid = document.getElementById("decoder-grid");
    grid.innerHTML = entries.map((c) => `
      <div class="decoder-card">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
          <div>
            <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
              <span class="icao-tag mono" style="font-size:13px;">${esc(c.prefix)}</span>
              <span style="font-weight:700;font-size:14px;">“${esc(c.telephony)}”</span>
            </div>
            <div style="font-size:12px;color:var(--muted-foreground);margin-top:3px;">${esc(c.authority)}</div>
          </div>
          <span class="badge mono">${c.count}×</span>
        </div>
        <div style="font-size:12.5px;line-height:1.5;">${esc(c.what_it_means)}</div>
        <div class="notice-bar" style="padding:7px 9px;font-size:11.5px;">
          <strong>Limit:</strong> ${esc(c.provenance_limit)}
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto;padding-top:4px;font-size:12px;">
          <span class="mono" style="color:var(--muted-foreground);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${c.sampleList.length ? esc(c.sampleList.join(", ")) : "—"}</span>
          ${c.count > 0 ? `<button class="btn btn-sm" data-filter-cs="${esc(c.prefix)}" type="button">Filter Log →</button>` : ""}
        </div>
      </div>
    `).join("") || `<div style="color:var(--muted-foreground);">No callsign prefixes match your search.</div>`;

    grid.querySelectorAll("[data-filter-cs]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pref = btn.getAttribute("data-filter-cs");
        state.logCallsign = pref;
        document.getElementById("log-cs-select").value = pref;
        switchTab("log");
      });
    });
  }

  /* -------------------- View 5: Flight Log -------------------- */
  function renderLogView(allVisits) {
    const q = state.logQuery.trim().toLowerCase();
    let list = allVisits.filter((v) => {
      if (state.logCategory !== "ALL" && v.category !== state.logCategory) return false;
      if (state.logPriority !== "ALL" && v.priority !== state.logPriority) return false;
      if (state.logCallsign !== "ALL" && v.callsignPrefix !== state.logCallsign) return false;
      if (state.logOnlyTransatlantic && !v.isTransatlantic) return false;
      if (state.logOnlyRepeat && v.tailVisitCount < 2) return false;
      if (q) {
        const hay = `${v.tail || ""} ${v.inbound || ""} ${v.aircraft} ${v.type_code} ${v.operator} ${v.origin || ""} ${v.onward_landing || ""} ${v.significance || ""} ${v.personalNote || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorters = {
      newest: (a, b) => (b.stamp || "").localeCompare(a.stamp || ""),
      oldest: (a, b) => (a.stamp || "").localeCompare(b.stamp || ""),
      stay: (a, b) => (b.durMin ?? -1) - (a.durMin ?? -1),
      distance: (a, b) => b.maxNm - a.maxNm
    };
    list.sort(sorters[state.logSort] || sorters.newest);

    document.getElementById("log-count-label").textContent = `${list.length} of ${allVisits.length} visits`;

    const tbody = document.getElementById("log-tbody");
    tbody.innerHTML = list
      .map((v) => {
        const col = getCategoryColor(v.category);
        const origLabel = v.oAp ? v.oAp.short_name : (v.origin || "—");
        const destLabel = v.dAp ? v.dAp.short_name : (v.onward_landing || "—");
        const wxCell = v.weather
          ? `<div class="mono" style="font-size:12px;white-space:nowrap;">${v.weather.temperature_f != null ? Math.round(v.weather.temperature_f) + "°F" : "—"} · ${v.weather.wind_knots != null ? (v.weather.wind_cardinal || "") + " " + Math.round(v.weather.wind_knots) + "kt" : "Calm"}</div>
             <div style="font-size:11.5px;color:var(--muted-foreground);white-space:nowrap;">${esc(v.weather.favored_runway === "Calm" ? "Calm" : "Rwy " + v.weather.favored_runway + " wind")}${v.weather.sky ? " · " + esc(v.weather.sky.split(" ")[0]) : ""}</div>`
          : `<span style="font-size:12px;color:var(--muted-foreground);">—</span>`;
        return `
          <tr data-open-visit="${esc(v.visit_id)}">
            <td class="mono" style="white-space:nowrap;">
              <div style="font-weight:600;">${esc((v.stamp || "").slice(0, 10))}</div>
              <div style="font-size:12px;color:var(--muted-foreground);">${v.arrival_et ? `↓ ${esc(v.arrival_et.slice(11, 16))}` : ""}${v.arrival_et && v.departure_et ? " · " : ""}${v.departure_et ? `↑ ${esc(v.departure_et.slice(11, 16))}` : ""}</div>
            </td>
            <td>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="dot" style="background:${col}"></span>
                <span class="mono" style="font-weight:700;">${esc(v.tail || "Reg. unavail.")}</span>
                ${v.tailVisitCount > 1 ? `<span class="badge mono">${v.tailVisitCount}×</span>` : ""}
                ${v.isLocalDraft ? `<span class="badge badge-local">Draft</span>` : ""}
              </div>
              <div class="mono" style="font-size:12px;color:var(--muted-foreground);">${esc(v.inbound || "—")}</div>
            </td>
            <td>
              <div style="font-weight:600;">${esc(v.aircraft)} <span class="mono" style="font-size:12px;color:var(--muted-foreground);">(${esc(v.type_code)})</span></div>
              <div style="font-size:12px;color:var(--muted-foreground);">${esc(v.operator)}</div>
            </td>
            <td>
              <div style="font-size:13px;">${esc(origLabel)} → ${esc(destLabel)}</div>
              <div class="mono" style="font-size:12px;color:var(--muted-foreground);">
                ${v.maxNm ? `Max leg ${v.maxNm.toLocaleString()} nm` : "Local / KPSM"}
                ${v.isTransatlantic ? " · Transatlantic" : ""}
              </div>
            </td>
            <td>${wxCell}</td>
            <td class="mono" style="white-space:nowrap;">${esc(formatDuration(v.durMin))}</td>
            <td>
              <span class="badge ${v.priority === "highlight" ? "badge-highlight" : ""}">${esc(v.priority)}</span>
              ${v.personalNote ? `<div style="font-size:12px;color:var(--primary);margin-top:3px;">✎ Has note</div>` : ""}
            </td>
          </tr>
        `;
      })
      .join("");

    // Mobile cards
    const mobile = document.getElementById("log-cards-mobile");
    mobile.innerHTML = list
      .map((v) => {
        const col = getCategoryColor(v.category);
        const origLabel = v.oAp ? v.oAp.short_name : (v.origin || "—");
        const destLabel = v.dAp ? v.dAp.short_name : (v.onward_landing || "—");
        return `
          <div class="mobile-visit-card" data-open-visit="${esc(v.visit_id)}">
            <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;">
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="dot" style="background:${col}"></span>
                <span class="mono" style="font-weight:700;">${esc(v.tail || "UNK")}</span>
                <span class="badge">${esc(v.type_code)}</span>
              </div>
              <span class="mono" style="font-size:12px;color:var(--muted-foreground);">${esc(formatShortDate(v.stamp))}</span>
            </div>
            <div style="font-weight:600;font-size:13px;">${esc(v.operator)} · ${esc(v.aircraft)}</div>
            <div style="font-size:12px;color:var(--muted-foreground);margin-top:3px;">${esc(origLabel)} → ${esc(destLabel)} · Stay ${esc(formatDuration(v.durMin))}${v.weather && v.weather.temperature_f != null ? ` · ${Math.round(v.weather.temperature_f)}°F` : ""}</div>
          </div>
        `;
      })
      .join("");

    document.querySelectorAll("#view-log [data-open-visit]").forEach((el) => {
      el.addEventListener("click", () => openVisitModal(el.getAttribute("data-open-visit")));
    });
  }

  /* -------------------- Modals: Visit Record, Aircraft Dossier, Log Entry, Export -------------------- */
  function openVisitModal(visitId) {
    const allVisits = getAllVisits();
    const v = allVisits.find((x) => x.visit_id === visitId);
    if (!v) return;
    const col = getCategoryColor(v.category);
    const csInfo = v.callsignPrefix && DATA.callsigns ? DATA.callsigns[v.callsignPrefix] : null;

    document.getElementById("detail-modal-title").innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="dot" style="background:${col}"></span>
        <span class="mono">${esc(v.tail || "Registration unavailable")}</span>
        ${v.inbound ? `<span class="mono" style="font-size:14px;color:var(--muted-foreground);font-weight:500;">· ${esc(v.inbound)}</span>` : ""}
        <span class="badge ${v.priority === "highlight" ? "badge-highlight" : ""}">${esc(v.priority)}</span>
        ${v.isLocalDraft ? `<span class="badge badge-local">Local Draft</span>` : ""}
      </div>
      <div style="font-size:13px;font-weight:500;color:var(--muted-foreground);margin-top:3px;">${esc(v.operator)} · ${esc(v.aircraft)} (${esc(v.type_code)})</div>
    `;

    const links = [
      v.source_url ? `<a class="btn btn-sm" href="${esc(v.source_url)}" target="_blank" rel="noopener noreferrer">Flight Record ↗</a>` : "",
      v.photo_url ? `<a class="btn btn-sm" href="${esc(v.photo_url)}" target="_blank" rel="noopener noreferrer">Aircraft Photo ↗</a>` : "",
      v.supporting_url ? `<a class="btn btn-sm" href="${esc(v.supporting_url)}" target="_blank" rel="noopener noreferrer">Background Source ↗</a>` : ""
    ].filter(Boolean).join("");

    const otherVisits = v.tail
      ? allVisits.filter((x) => x.tail === v.tail && x.visit_id !== v.visit_id)
      : [];

    const wxHtml = v.weather
      ? `
        <div style="margin-bottom:12px;">
          <div style="font-size:12px;font-weight:600;color:var(--muted-foreground);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:5px;">Matched KPSM Weather (${esc(v.weather.obs_et)} ET · ±${v.weather.delta_min}m)</div>
          <div class="notice-bar">
            <span class="mono"><strong>${v.weather.temperature_f != null ? v.weather.temperature_f.toFixed(1) + "°F" : "—"}</strong></span> ·
            Wind <span class="mono">${v.weather.wind_knots != null ? `${v.weather.wind_cardinal || (v.weather.wind_deg_resolved != null ? Math.round(v.weather.wind_deg_resolved) + "°" : "")} ${v.weather.wind_knots.toFixed(1)} kt` : "Calm"}</span>
            ${v.weather.crosswind_kt != null ? ` (crosswind <span class="mono">${v.weather.crosswind_kt.toFixed(1)} kt</span>)` : ""} ·
            <strong>${v.weather.favored_runway === "Calm" ? "Calm winds" : `Rwy ${v.weather.favored_runway} wind-favored`}</strong>
            ${v.weather.sky ? ` · Sky: <span class="mono">${esc(v.weather.sky)}</span>` : ""}
            ${v.weather.visibility_mi ? ` · Vis: <span class="mono">${esc(v.weather.visibility_mi)} mi</span>` : ""}
            <button class="btn btn-sm" id="btn-jump-runway" style="margin-left:8px;height:24px;">View on Runway 16/34 →</button>
          </div>
        </div>
      `
      : "";

    document.getElementById("detail-modal-body").innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
        <div style="display:flex;flex-wrap:wrap;gap:6px;">${links}</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          <button class="btn btn-sm" id="btn-jump-tail">Airframe History →</button>
          <button class="btn btn-sm" id="btn-jump-aircraft">${esc(v.type_code)} Specs →</button>
        </div>
      </div>

      <div class="spec-grid-full" style="margin-bottom:14px;">
        <div class="spec-cell">
          <div class="spec-cell-label">Arrival (ET)</div>
          <div class="spec-cell-val mono">${esc(v.arrival_et || "Not recorded")}</div>
        </div>
        <div class="spec-cell">
          <div class="spec-cell-label">Departure (ET)</div>
          <div class="spec-cell-val mono">${esc(v.departure_et || "Not recorded")}</div>
        </div>
        <div class="spec-cell">
          <div class="spec-cell-label">Ground Stay</div>
          <div class="spec-cell-val mono">${esc(formatDuration(v.durMin))}</div>
        </div>
        <div class="spec-cell">
          <div class="spec-cell-label">Origin ${v.inNm ? `(${v.inNm.toLocaleString()} nm)` : ""}</div>
          <div class="spec-cell-val">${esc(v.origin || "—")}</div>
        </div>
        <div class="spec-cell">
          <div class="spec-cell-label">Onward Landing ${v.outNm ? `(${v.outNm.toLocaleString()} nm)` : ""}</div>
          <div class="spec-cell-val">${esc(v.onward_landing || "—")}</div>
        </div>
        <div class="spec-cell">
          <div class="spec-cell-label">Callsign Telephony</div>
          <div class="spec-cell-val">${csInfo ? `“${esc(csInfo.telephony)}” (${esc(csInfo.prefix)})` : "—"}</div>
        </div>
      </div>

      ${wxHtml}

      <div style="margin-bottom:12px;">
        <div style="font-size:12px;font-weight:600;color:var(--muted-foreground);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:5px;">Confirmed Record &amp; Context</div>
        <div class="prose-box">${renderMarkdownLinks(v.significance)}</div>
      </div>

      <div style="margin-bottom:14px;">
        <div style="font-size:12px;font-weight:600;color:var(--muted-foreground);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:5px;">Mission Purpose (Provenance Discipline)</div>
        <div class="notice-bar">${renderMarkdownLinks(v.purpose || "The purpose of this visit is unconfirmed.")}</div>
      </div>

      ${otherVisits.length ? `
        <div style="margin-bottom:14px;">
          <div style="font-size:12px;font-weight:600;color:var(--muted-foreground);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:5px;">Other Logged Visits by ${esc(v.tail)}</div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${otherVisits.map((ov) => `
              <div data-jump-visit="${esc(ov.visit_id)}" style="display:flex;justify-content:space-between;gap:8px;padding:7px 10px;border-radius:7px;border:1px solid var(--border);background:var(--background);cursor:pointer;font-size:12px;">
                <span class="mono">${esc(ov.stamp)} · ${esc(ov.inbound || "—")}</span>
                <span style="color:var(--muted-foreground);">${esc(ov.origin || "?")} → ${esc(ov.onward_landing || "?")}</span>
              </div>
            `).join("")}
          </div>
        </div>
      ` : ""}

      <div>
        <label for="personal-note-input" style="display:block;font-size:12px;font-weight:600;color:var(--muted-foreground);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:5px;">Personal Spotter Notes (Column N in Visit Index)</label>
        <textarea id="personal-note-input" class="textarea" placeholder="Add sighting notes (runway, sound, weather, spotting location...)">${esc(v.personalNote)}</textarea>
      </div>
    `;

    const foot = document.getElementById("detail-modal-foot");
    foot.innerHTML = `
      <div style="display:flex;gap:8px;align-items:center;">
        <button class="btn btn-primary btn-sm" id="btn-save-note">Save Personal Note</button>
        ${v.isLocalDraft ? `<button class="btn btn-sm" id="btn-delete-draft" style="color:var(--error);border-color:var(--error);">Delete Local Draft</button>` : ""}
      </div>
      <button class="btn btn-sm" id="btn-close-detail-2">Close</button>
    `;

    document.getElementById("btn-jump-aircraft").addEventListener("click", () => openAircraftModal(v.type_code));
    document.getElementById("btn-jump-tail").addEventListener("click", () => openAirframeModal(v.tailKey));
    const rwyBtn = document.getElementById("btn-jump-runway");
    if (rwyBtn) {
      rwyBtn.addEventListener("click", () => {
        state.rwyVisitId = v.visit_id;
        state.rwyAircraft = v.type_code;
        closeModal("detail-modal");
        switchTab("airfield");
      });
    }
    document.getElementById("detail-modal-body").querySelectorAll("[data-jump-visit]").forEach((el) => {
      el.addEventListener("click", () => openVisitModal(el.getAttribute("data-jump-visit")));
    });
    document.getElementById("btn-save-note").addEventListener("click", () => {
      const txt = document.getElementById("personal-note-input").value.trim();
      if (txt) state.notes[v.visit_id] = txt;
      else delete state.notes[v.visit_id];
      safeStorageSet(STORAGE_KEYS.notes, state.notes);
      renderAll();
      showToast("Personal note saved locally");
    });
    if (v.isLocalDraft) {
      document.getElementById("btn-delete-draft").addEventListener("click", () => {
        state.localVisits = state.localVisits.filter((x) => x.visit_id !== v.visit_id);
        safeStorageSet(STORAGE_KEYS.localVisits, state.localVisits);
        closeModal("detail-modal");
        renderAll();
        showToast("Removed local draft visit");
      });
    }
    document.getElementById("btn-close-detail-2").addEventListener("click", () => closeModal("detail-modal"));
    openModal("detail-modal");
  }

  function openAircraftModal(typeCode) {
    const allVisits = getAllVisits();
    const matched = allVisits.filter((v) => v.type_code === typeCode);
    const spec = getAircraftSpec(typeCode, matched[0]?.aircraft);
    const col = getCategoryColor(spec.category);

    document.getElementById("detail-modal-title").innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="mono" style="color:${col};font-weight:700;">${esc(spec.type_code)}</span>
        <span>${esc(spec.display_name)}</span>
      </div>
      <div style="font-size:13px;font-weight:500;color:var(--muted-foreground);margin-top:2px;">${esc(spec.manufacturer)} · ${esc(spec.category)} · First flight ${spec.first_flight || "—"}</div>
    `;

    document.getElementById("detail-modal-body").innerHTML = `
      <div style="display:grid;grid-template-columns:130px minmax(0,1fr);gap:16px;align-items:center;margin-bottom:16px;">
        <div class="silhouette-box" style="height:120px;">
          ${renderAircraftSvg(spec.silhouette_kind, { width: 96, height: 96, color: col })}
        </div>
        <div style="font-size:13px;line-height:1.6;">
          <p style="margin:0 0 8px;">${esc(spec.role_summary)}</p>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            <span class="badge mono">${matched.length} logged visit${matched.length === 1 ? "" : "s"}</span>
            <span class="badge">${esc(spec.engines_count)}× ${esc(spec.engine_type)}</span>
            <button class="btn btn-sm" id="btn-send-to-compare">Compare Scale in Hangar →</button>
          </div>
        </div>
      </div>

      <div class="spec-grid-full" style="margin-bottom:14px;">
        <div class="spec-cell"><div class="spec-cell-label">Wingspan / Rotor</div><div class="spec-cell-val mono">${spec.wingspan_ft} ft</div></div>
        <div class="spec-cell"><div class="spec-cell-label">Length</div><div class="spec-cell-val mono">${spec.length_ft} ft</div></div>
        <div class="spec-cell"><div class="spec-cell-label">Height</div><div class="spec-cell-val mono">${spec.height_ft} ft</div></div>
        <div class="spec-cell"><div class="spec-cell-label">Max Takeoff Weight</div><div class="spec-cell-val mono">${spec.mtow_lb.toLocaleString()} lb</div></div>
        <div class="spec-cell"><div class="spec-cell-label">Cruise Speed</div><div class="spec-cell-val mono">${spec.cruise_kt} kt (${esc(spec.cruise_mach)})</div></div>
        <div class="spec-cell"><div class="spec-cell-label">Max Range</div><div class="spec-cell-val mono">${spec.range_nm.toLocaleString()} nm</div></div>
        <div class="spec-cell"><div class="spec-cell-label">Service Ceiling</div><div class="spec-cell-val mono">${spec.ceiling_ft.toLocaleString()} ft</div></div>
        <div class="spec-cell"><div class="spec-cell-label">Crew</div><div class="spec-cell-val">${esc(spec.crew)}</div></div>
        <div class="spec-cell" style="grid-column:1 / -1;"><div class="spec-cell-label">Powerplant</div><div class="spec-cell-val">${esc(spec.powerplant)}</div></div>
        <div class="spec-cell" style="grid-column:1 / -1;"><div class="spec-cell-label">Payload / Capacity</div><div class="spec-cell-val">${esc(spec.capacity)}</div></div>
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px;margin-bottom:14px;">
        <div class="prose-box">
          <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--muted-foreground);margin-bottom:4px;">How to Spot It</div>
          ${esc(spec.spotter_cues)}
        </div>
        <div class="prose-box">
          <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--muted-foreground);margin-bottom:4px;">Why It Visits Pease (KPSM)</div>
          ${esc(spec.pease_context)}
        </div>
      </div>

      <div class="notice-bar" style="margin-bottom:14px;">
        <strong>Engineering highlight:</strong>&nbsp;${esc(spec.notable_fact)}
      </div>

      <div>
        <div style="font-size:12px;font-weight:600;color:var(--muted-foreground);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:6px;">Logged KPSM Visits (${matched.length})</div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${matched.map((v) => `
            <div data-jump-visit="${esc(v.visit_id)}" style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 10px;border-radius:7px;border:1px solid var(--border);background:var(--background);cursor:pointer;font-size:12px;">
              <div>
                <span class="mono" style="font-weight:700;">${esc(v.tail || "UNK")}</span>
                <span style="color:var(--muted-foreground);"> · ${esc(v.operator)} · ${esc(formatShortDate(v.stamp))} ET</span>
              </div>
              <span style="color:var(--muted-foreground);white-space:nowrap;">${esc(v.oAp ? v.oAp.short_name : (v.origin || "—"))} → ${esc(v.dAp ? v.dAp.short_name : (v.onward_landing || "—"))}</span>
            </div>
          `).join("")}
        </div>
      </div>
    `;

    document.getElementById("detail-modal-foot").innerHTML = `
      <span style="font-size:12px;color:var(--muted-foreground);">Type background only; individual visit purposes remain unconfirmed unless documented.</span>
      <button class="btn btn-sm" id="btn-close-detail-3">Close</button>
    `;

    document.getElementById("btn-send-to-compare").addEventListener("click", () => {
      state.compareB = typeCode;
      if (state.compareA === typeCode) state.compareA = typeCode === "B744" ? "C17" : "B744";
      closeModal("detail-modal");
      switchTab("hangar");
    });
    document.getElementById("detail-modal-body").querySelectorAll("[data-jump-visit]").forEach((el) => {
      el.addEventListener("click", () => openVisitModal(el.getAttribute("data-jump-visit")));
    });
    document.getElementById("btn-close-detail-3").addEventListener("click", () => closeModal("detail-modal"));
    openModal("detail-modal");
  }

  /* -------------------- Log New Visit Modal -------------------- */
  function setupLogVisitForm() {
    const typeList = document.getElementById("datalist-types");
    typeList.innerHTML = Object.values(DATA.aircraft)
      .map((a) => `<option value="${esc(a.type_code)}">${esc(a.display_name)}</option>`)
      .join("");

    const apList = document.getElementById("datalist-airports");
    apList.innerHTML = Object.keys(getAirportsMap())
      .sort()
      .map((k) => `<option value="${esc(k)}"></option>`)
      .join("");

    // Auto-fill aircraft display name when selecting known type_code
    document.getElementById("f-type").addEventListener("change", (ev) => {
      const code = ev.target.value.trim().toUpperCase();
      ev.target.value = code;
      const acInput = document.getElementById("f-aircraft");
      if (DATA.aircraft[code] && !acInput.value.trim()) {
        acInput.value = DATA.aircraft[code].display_name;
      }
    });

    document.getElementById("log-visit-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const tail = document.getElementById("f-tail").value.trim().toUpperCase() || null;
      const typeCode = document.getElementById("f-type").value.trim().toUpperCase();
      const aircraft = document.getElementById("f-aircraft").value.trim();
      const operator = document.getElementById("f-operator").value.trim();
      const inbound = document.getElementById("f-inbound").value.trim().toUpperCase() || null;
      const arrRaw = document.getElementById("f-arr").value.trim();
      const depRaw = document.getElementById("f-dep").value.trim();
      const arrival_et = arrRaw ? arrRaw.replace("T", " ").slice(0, 16) : null;
      const departure_et = depRaw ? depRaw.replace("T", " ").slice(0, 16) : null;
      const origin = document.getElementById("f-origin").value.trim() || null;
      const onward_landing = document.getElementById("f-dest").value.trim() || null;
      const priority = document.getElementById("f-priority").value;
      const source_url = document.getElementById("f-source").value.trim();
      const photo_url = document.getElementById("f-photo").value.trim() || null;
      const supporting_url = document.getElementById("f-support").value.trim() || null;
      const significance = document.getElementById("f-significance").value.trim();
      const purpose = document.getElementById("f-purpose").value.trim() || "The purpose of this visit is unconfirmed.";
      const personal_notes = document.getElementById("f-notes").value.trim();

      const errEl = document.getElementById("form-error");
      if (!arrival_et && !departure_et) {
        errEl.textContent = "Please provide at least an Arrival (ET) or Departure (ET) timestamp.";
        errEl.classList.remove("hidden");
        return;
      }
      if (arrival_et && departure_et && departure_et < arrival_et) {
        errEl.textContent = "Departure time cannot be earlier than Arrival time (matches SQLite CHECK constraint).";
        errEl.classList.remove("hidden");
        return;
      }
      if (!source_url.startsWith("https://")) {
        errEl.textContent = "Flight record source URL must begin with https:// (matches SQLite CHECK constraint).";
        errEl.classList.remove("hidden");
        return;
      }
      errEl.classList.add("hidden");

      const stamp = arrival_et || departure_et;
      const cleanDate = stamp.slice(0, 10).replace(/-/g, "");
      const cleanTime = stamp.slice(11, 16).replace(/:/g, "");
      const cleanTail = (tail || inbound || typeCode).replace(/[^A-Za-z0-9]/g, "");
      const visit_id = `${cleanDate}-${cleanTime}-${cleanTail}`;

      const rec = {
        visit_id,
        tail,
        aircraft,
        type_code: typeCode,
        operator,
        inbound,
        arrival_et,
        departure_et,
        origin,
        onward_landing,
        significance,
        purpose,
        priority,
        source_url,
        photo_url,
        supporting_url,
        update_state: "logged"
      };

      state.localVisits.push(rec);
      safeStorageSet(STORAGE_KEYS.localVisits, state.localVisits);
      if (personal_notes) {
        state.notes[visit_id] = personal_notes;
        safeStorageSet(STORAGE_KEYS.notes, state.notes);
      }

      ev.target.reset();
      closeModal("log-modal");
      renderAll();
      showToast(`Logged ${tail || typeCode} — all views updated`);
    });
  }

  /* -------------------- Export / Sync Studio -------------------- */
  function sqlStr(v) {
    if (v == null || v === "") return "NULL";
    return "'" + String(v).replace(/'/g, "''") + "'";
  }

  function buildSqlPatch() {
    const rows = state.localVisits.length ? state.localVisits : getAllVisits();
    const header = state.localVisits.length
      ? `-- Pease Flight Watch SQLite patch (${state.localVisits.length} newly logged local draft${state.localVisits.length === 1 ? "" : "s"})\n-- Apply with: sqlite3 Pease-visits.sqlite < pease-new-visits.sql\nBEGIN TRANSACTION;\n`
      : `-- Full Pease Flight Watch visits export (${rows.length} rows)\nBEGIN TRANSACTION;\n`;
    const stmts = rows.map((v) =>
      `INSERT OR IGNORE INTO visits (visit_id,tail,aircraft,type_code,operator,inbound,arrival_et,departure_et,origin,onward_landing,significance,purpose,priority,source_url,photo_url,supporting_url,update_state) VALUES (${[
        v.visit_id, v.tail, v.aircraft, v.type_code, v.operator, v.inbound, v.arrival_et, v.departure_et,
        v.origin, v.onward_landing, v.significance, v.purpose, v.priority, v.source_url, v.photo_url, v.supporting_url, v.update_state || "logged"
      ].map(sqlStr).join(",")});`
    );
    return header + stmts.join("\n") + "\nCOMMIT;\n";
  }

  function csvEsc(v) {
    const s = v == null ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function buildCsvIndex() {
    const cols = ["Arrival (ET)", "Departure (ET)", "Tail", "Aircraft", "Type code", "Operator", "Inbound flight", "Origin", "Next landing", "Flight source", "Photo", "Supporting source", "Visit ID", "Personal notes"];
    const lines = [cols.map(csvEsc).join(",")];
    for (const v of getAllVisits()) {
      lines.push([
        v.arrival_et || "", v.departure_et || "", v.tail || "", v.aircraft, v.type_code, v.operator,
        v.inbound || "", v.origin || "", v.onward_landing || "", v.source_url || "", v.photo_url || "",
        v.supporting_url || "", v.visit_id, v.personalNote || ""
      ].map(csvEsc).join(","));
    }
    return lines.join("\n") + "\n";
  }

  function buildMarkdownLog() {
    const all = getAllVisits();
    const tails = new Set(all.filter((v) => v.tail).map((v) => v.tail)).size;
    const types = new Set(all.map((v) => v.type_code)).size;
    const byType = {};
    for (const v of all) {
      if (!byType[v.type_code]) byType[v.type_code] = { c: 0, t: new Set() };
      byType[v.type_code].c++;
      if (v.tail) byType[v.type_code].t.add(v.tail);
    }
    const tableRows = Object.entries(byType)
      .sort((a, b) => b[1].c - a[1].c || a[0].localeCompare(b[0]))
      .map(([tc, info]) => `| ${tc} | ${info.c} | ${info.t.size} |`)
      .join("\n");

    const entries = all.map((v) => {
      const dateStr = (v.stamp || "").slice(0, 10);
      const depPart = v.departure_et
        ? ` · Departed ${(v.arrival_et && v.arrival_et.slice(0, 10) === v.departure_et.slice(0, 10)) || !v.arrival_et ? v.departure_et.slice(11, 16) : v.departure_et}`
        : "";
      const meta = [
        `**${v.tail || "Registration unavailable"}**`,
        v.inbound || "",
        v.origin ? `From ${v.origin}` : "",
        v.arrival_et ? `Arrived ${v.arrival_et.slice(11, 16)}` : "",
        depPart ? depPart.replace(/^ · /, "") : "",
        v.onward_landing ? `Landed in ${v.onward_landing}` : ""
      ].filter(Boolean).join(" · ");
      const links = [
        v.source_url ? `[Flight record](${v.source_url})` : "",
        v.photo_url ? `[Photo of this aircraft](${v.photo_url})` : "",
        v.supporting_url ? `[Background](${v.supporting_url})` : ""
      ].filter(Boolean).join(" · ");
      return `### ${dateStr}  /  ${v.operator} · ${v.aircraft}\n\n${meta}\n\n${v.significance} ${v.purpose || "The purpose of this visit is unconfirmed."}\n\n${links}${v.personalNote ? `\n\n*Personal note:* ${v.personalNote}` : ""}`;
    }).join("\n\n");

    return `# Pease flight log\n\nPortsmouth, New Hampshire · KPSM · Eastern time\n\n**${all.length} visits** · ${tails} identified aircraft · ${types} aircraft types\n\n## Aircraft in this log\n\n| Type | Visits | Distinct aircraft |\n| --- | ---: | ---: |\n${tableRows}\n\n## Recent visits\n\n${entries}\n`;
  }

  function downloadBlob(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function setupExportModal() {
    document.getElementById("btn-exp-sql").addEventListener("click", () => {
      downloadBlob("pease-visits-patch.sql", buildSqlPatch(), "text/sql");
      showToast("Downloaded SQLite patch (.sql)");
    });
    document.getElementById("btn-exp-csv").addEventListener("click", () => {
      downloadBlob("Pease-visit-index.csv", buildCsvIndex(), "text/csv;charset=utf-8");
      showToast("Downloaded Pease visit index (.csv)");
    });
    document.getElementById("btn-exp-md").addEventListener("click", () => {
      downloadBlob("Pease-flight-log.md", buildMarkdownLog(), "text/markdown;charset=utf-8");
      showToast("Downloaded Pease flight log (.md)");
    });
    document.getElementById("btn-exp-json").addEventListener("click", () => {
      const payload = {
        exported_at: new Date().toISOString(),
        localVisits: state.localVisits,
        notes: state.notes,
        customAirports: state.customAirports
      };
      downloadBlob("pease-flight-watch-backup.json", JSON.stringify(payload, null, 2), "application/json");
      showToast("Downloaded JSON backup");
    });
    document.getElementById("import-json-file").addEventListener("change", (ev) => {
      const file = ev.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (Array.isArray(parsed.localVisits)) state.localVisits = parsed.localVisits;
          if (parsed.notes && typeof parsed.notes === "object") state.notes = parsed.notes;
          if (parsed.customAirports && typeof parsed.customAirports === "object") state.customAirports = parsed.customAirports;
          safeStorageSet(STORAGE_KEYS.localVisits, state.localVisits);
          safeStorageSet(STORAGE_KEYS.notes, state.notes);
          safeStorageSet(STORAGE_KEYS.customAirports, state.customAirports);
          renderAll();
          closeModal("export-modal");
          showToast("Imported backup snapshot");
        } catch {
          showToast("Could not parse JSON backup file");
        }
      };
      reader.readAsText(file);
    });
  }

  /* -------------------- Modal & Navigation Helpers -------------------- */
  function openModal(id) {
    document.getElementById(id).classList.add("open");
  }
  function closeModal(id) {
    document.getElementById(id).classList.remove("open");
  }

  /* -------------------- View 5: Interactive Weekly Editions Reader -------------------- */
  function renderEditionMiniMap(edVisits) {
    const geom = DATA.map_geometry || {};
    const landPaths = (geom.land || [])
      .map((ring) => {
        const pts = ring.map(([lon, lat]) => project(lat, lon));
        return ptsToPath(pts) + " Z";
      })
      .join(" ");
    const vb = MAP_PRESETS.atlantic;
    const [kx, ky] = project(KPSM.lat, KPSM.lon);

    const seenArcs = new Set();
    const arcsSvg = [];
    const aps = new Map();
    for (const v of edVisits) {
      const col = getCategoryColor(v.category);
      for (const ap of [v.oAp, v.dAp]) {
        if (!ap || ap.code === "KPSM") continue;
        aps.set(ap.code, ap);
        const key = `${ap.code}|${v.category}`;
        if (seenArcs.has(key)) continue;
        seenArcs.add(key);
        const pts = greatCirclePoints(ap.lat, ap.lon, KPSM.lat, KPSM.lon, 28).map(([la, lo]) => project(la, lo));
        arcsSvg.push(`<path d="${ptsToPath(pts)}" fill="none" stroke="${col}" stroke-width="1.5" stroke-opacity="0.65" ${ap.disputed ? 'stroke-dasharray="4 3"' : ""} />`);
      }
    }
    const dotsSvg = Array.from(aps.values()).map((ap) => {
      const [ax, ay] = project(ap.lat, ap.lon);
      return `<circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="2.6" fill="var(--foreground)" fill-opacity="0.72"><title>${esc(ap.short_name)}</title></circle>`;
    }).join("");

    return `
      <svg viewBox="${vb.x.toFixed(1)} ${vb.y.toFixed(1)} ${vb.w.toFixed(1)} ${vb.h.toFixed(1)}" style="width:100%;height:100%;min-height:190px;display:block;border-radius:7px;background:var(--background);" role="img" aria-label="Great-circle routes for this edition">
        <path d="${landPaths}" fill="var(--card)" stroke="var(--border)" stroke-width="0.65" />
        ${arcsSvg.join("")}
        ${dotsSvg}
        <circle cx="${kx.toFixed(1)}" cy="${ky.toFixed(1)}" r="4.8" fill="var(--primary)" stroke="var(--card)" stroke-width="1.6" />
      </svg>
    `;
  }

  function renderEditionMarkdown(md, knownTailsSet) {
    const tailList = Array.from(knownTailsSet).sort((a, b) => b.length - a.length);
    const formatInline = (raw) => {
      // Split markdown links first so we never mutate URLs
      const linkRe = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
      let out = "";
      let last = 0;
      let m;
      const formatSpan = (txt) => {
        let s = esc(txt);
        // Inline code spans -> upgrade to clickable tail pill if it matches a logged tail
        s = s.replace(/`([^`]+)`/g, (_, code) => {
          if (knownTailsSet.has(code)) {
            return `<button class="edition-tail-btn" data-open-tail="${esc(code)}" type="button" title="Open ${esc(code)} Airframe History">${esc(code)}</button>`;
          }
          return `<code class="mono" style="font-size:0.9em;padding:1px 5px;border-radius:4px;background:var(--secondary);">${code}</code>`;
        });
        s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
        s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
        return s;
      };
      while ((m = linkRe.exec(raw)) !== null) {
        out += formatSpan(raw.slice(last, m.index));
        const label = m[1].replace(/`/g, "");
        out += `<a href="${esc(m[2])}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
        last = linkRe.lastIndex;
      }
      out += formatSpan(raw.slice(last));
      return out;
    };

    const lines = String(md || "").split("\n");
    const html = [];
    let inUl = false;
    const closeUl = () => { if (inUl) { html.push("</ul>"); inUl = false; } };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        closeUl();
        continue;
      }
      if (line.startsWith("## ") || line.startsWith("# ")) {
        closeUl();
        const heading = line.replace(/^#{1,3}\s+/, "");
        html.push(`<h2>${formatInline(heading)}</h2>`);
      } else if (line.startsWith("> ")) {
        closeUl();
        html.push(`<blockquote>${formatInline(line.slice(2))}</blockquote>`);
      } else if (line.startsWith("- ")) {
        if (!inUl) { html.push("<ul>"); inUl = true; }
        html.push(`<li>${formatInline(line.slice(2))}</li>`);
      } else {
        closeUl();
        html.push(`<p>${formatInline(line)}</p>`);
      }
    }
    closeUl();
    return html.join("\n");
  }

  function renderEditionsView(allVisits) {
    const editions = DATA.editions || [];
    const selWrap = document.getElementById("editions-selector");
    if (!editions.length) {
      document.getElementById("edition-title").textContent = "No weekly editions bundled yet";
      document.getElementById("edition-article-wrap").innerHTML = `<div class="notice-bar">Run <code>python3 scripts/sync_all.py</code> to generate and bundle your weekly recaps here.</div>`;
      return;
    }
    if (!state.editionId || !editions.some((e) => e.id === state.editionId)) {
      state.editionId = editions[0].id;
    }
    const ed = editions.find((e) => e.id === state.editionId) || editions[0];

    selWrap.innerHTML = editions.map((e) =>
      `<button class="seg-btn ${e.id === ed.id ? "active" : ""}" data-select-edition="${esc(e.id)}" type="button">${esc(e.date)}</button>`
    ).join("");
    selWrap.querySelectorAll("[data-select-edition]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.editionId = btn.getAttribute("data-select-edition");
        renderEditionsView(allVisits);
      });
    });

    document.getElementById("edition-kind-badge").textContent = ed.kind || "Weekly Recap";
    document.getElementById("edition-title").textContent = ed.title;
    document.getElementById("edition-subtitle").textContent = ed.subtitle;

    // Filter visits in this edition's window
    const startMs = parseEt(ed.start_et) ?? -Infinity;
    const endMs = parseEt(ed.end_et) ?? Infinity;
    const edVisits = allVisits.filter((v) => {
      const ms = parseEt(v.stamp);
      return ms != null && ms >= startMs && ms <= endMs;
    });
    const edTails = Array.from(new Set(edVisits.map((v) => v.tail).filter(Boolean)));
    const edTrans = edVisits.filter((v) => v.isTransatlantic).length;
    const edWx = edVisits.filter((v) => v.weather);
    const r34 = edWx.filter((v) => v.weather.favored_runway === "34").length;
    const r16 = edWx.filter((v) => v.weather.favored_runway === "16").length;
    const temps = edWx.map((v) => v.weather.temperature_f).filter((x) => x != null);
    const maxWind = Math.max(...edWx.map((v) => v.weather.wind_knots || 0), 0);

    document.getElementById("edition-minimap-wrap").innerHTML = renderEditionMiniMap(edVisits);
    document.getElementById("edition-meta-wrap").innerHTML = `
      <div class="spec-grid-full">
        <div class="spec-cell">
          <div class="spec-cell-label">Visits in Issue</div>
          <div class="spec-cell-val mono">${edVisits.length}</div>
        </div>
        <div class="spec-cell">
          <div class="spec-cell-label">Identified Tails</div>
          <div class="spec-cell-val mono">${edTails.length}</div>
        </div>
        <div class="spec-cell">
          <div class="spec-cell-label">Transatlantic Legs</div>
          <div class="spec-cell-val mono">${edTrans}</div>
        </div>
        <div class="spec-cell">
          <div class="spec-cell-label">KPSM Temp Span</div>
          <div class="spec-cell-val mono">${temps.length ? `${Math.min(...temps).toFixed(0)}°–${Math.max(...temps).toFixed(0)}°F` : "—"}</div>
        </div>
      </div>
      <div class="notice-bar">
        <strong>KPSM Weather Strip:</strong> ${edWx.length}/${edVisits.length} matched · Wind-favored Rwy 34: <strong class="mono">${r34}</strong>, Rwy 16: <strong class="mono">${r16}</strong> · Peak wind: <strong class="mono">${maxWind.toFixed(1)} kt</strong>. Click any highlighted tail badge in the dispatch below to open its full Airframe History modal.
      </div>
      <div class="tail-pill-row">
        ${edTails.slice(0, 12).map((t) => `<button class="tail-pill" data-open-tail="${esc(t)}" type="button">${esc(t)}</button>`).join("")}
        ${edTails.length > 12 ? `<span class="panel-sub">+${edTails.length - 12} more</span>` : ""}
      </div>
    `;

    const allKnownTails = new Set(allVisits.map((v) => v.tail).filter(Boolean));
    const artWrap = document.getElementById("edition-article-wrap");
    artWrap.innerHTML = renderEditionMarkdown(ed.markdown, allKnownTails);

    document.getElementById("view-editions").querySelectorAll("[data-open-tail]").forEach((btn) => {
      btn.addEventListener("click", () => openAirframeModal(btn.getAttribute("data-open-tail")));
    });
  }

  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    ["map", "hangar", "airfield", "patterns", "editions", "log"].forEach((t) => {
      const el = document.getElementById(`view-${t}`);
      if (el) el.classList.toggle("hidden", t !== tab);
    });
    renderAll();
  }

  function buildCategoryChips() {
    const mapWrap = document.getElementById("map-cat-chips");
    mapWrap.innerHTML = CATEGORIES.map(
      (c) => `<button class="chip active" data-map-cat="${esc(c.name)}"><span class="dot" style="background:var(${c.token})"></span>${esc(c.short)}</button>`
    ).join("");
    mapWrap.querySelectorAll("[data-map-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const name = btn.getAttribute("data-map-cat");
        if (state.mapCategories.has(name) && state.mapCategories.size === 1) {
          CATEGORIES.forEach((c) => state.mapCategories.add(c.name));
        } else if (state.mapCategories.size === CATEGORIES.length) {
          state.mapCategories.clear();
          state.mapCategories.add(name);
        } else if (state.mapCategories.has(name)) {
          state.mapCategories.delete(name);
        } else {
          state.mapCategories.add(name);
        }
        mapWrap.querySelectorAll("[data-map-cat]").forEach((b) => b.classList.toggle("active", state.mapCategories.has(b.getAttribute("data-map-cat"))));
        renderMapView(getAllVisits());
      });
    });

    const hangarWrap = document.getElementById("hangar-cat-chips");
    hangarWrap.innerHTML = `<button class="chip active" data-h-cat="ALL">All Types</button>` +
      CATEGORIES.map((c) => `<button class="chip" data-h-cat="${esc(c.name)}"><span class="dot" style="background:var(${c.token})"></span>${esc(c.short)}</button>`).join("");
    hangarWrap.querySelectorAll("[data-h-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.hangarCategory = btn.getAttribute("data-h-cat");
        hangarWrap.querySelectorAll("[data-h-cat]").forEach((b) => b.classList.toggle("active", b.getAttribute("data-h-cat") === state.hangarCategory));
        renderHangarView(getAllVisits());
      });
    });

    const logCat = document.getElementById("log-cat-select");
    logCat.innerHTML = `<option value="ALL">All Categories</option>` +
      CATEGORIES.map((c) => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join("");

    const logCs = document.getElementById("log-cs-select");
    const csKeys = Object.keys(DATA.callsigns || {}).sort();
    logCs.innerHTML = `<option value="ALL">All Callsigns</option>` +
      csKeys.map((k) => `<option value="${esc(k)}">${esc(k)} (${esc(DATA.callsigns[k].telephony)})</option>`).join("");

    // Decoder group chips
    const decGroups = ["ALL", "Military Airlift & Mobility", "Military Charter / CRAF", "Special Air Mission & PAT", "Military Tactical & Rotor", "Fractional & Business Charter", "Factory & Utility"];
    const decWrap = document.getElementById("decoder-group-chips");
    decWrap.innerHTML = decGroups
      .map((g) => `<button class="chip ${g === "ALL" ? "active" : ""}" data-dec-group="${esc(g)}">${g === "ALL" ? "All Prefixes" : esc(g)}</button>`)
      .join("");
    decWrap.querySelectorAll("[data-dec-group]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.decoderGroup = btn.getAttribute("data-dec-group");
        decWrap.querySelectorAll("[data-dec-group]").forEach((b) => b.classList.toggle("active", b.getAttribute("data-dec-group") === state.decoderGroup));
        renderCallsignDecoder(getAllVisits());
      });
    });
  }

  function renderAll() {
    const allVisits = getAllVisits();
    renderHeaderAndKpis(allVisits);
    if (state.tab === "map") renderMapView(allVisits);
    else if (state.tab === "hangar") {
      document.getElementById("hangar-types-pane").classList.toggle("hidden", state.hangarMode !== "types");
      document.getElementById("hangar-tails-pane").classList.toggle("hidden", state.hangarMode !== "tails");
      document.getElementById("hangar-photos-pane").classList.toggle("hidden", state.hangarMode !== "photos");
      if (state.hangarMode === "types") renderHangarView(allVisits);
      else if (state.hangarMode === "tails") renderTailRegistry(allVisits);
      else renderPhotoDirectory(allVisits);
    } else if (state.tab === "airfield") renderAirfieldView(allVisits);
    else if (state.tab === "patterns") renderPatternsView(allVisits);
    else if (state.tab === "editions") renderEditionsView(allVisits);
    else if (state.tab === "log") renderLogView(allVisits);
  }

  function init() {
    buildCategoryChips();
    setupMapInteractions();
    setupLogVisitForm();
    setupExportModal();

    // Tabs
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Map toolbar
    document.querySelectorAll("[data-map-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.mapPreset = btn.dataset.mapPreset;
        state.viewBox = { ...MAP_PRESETS[state.mapPreset] };
        document.querySelectorAll("[data-map-preset]").forEach((b) => b.classList.toggle("active", b.dataset.mapPreset === state.mapPreset));
        renderMapView(getAllVisits());
      });
    });
    document.querySelectorAll("[data-map-dir]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.mapDirection = btn.dataset.mapDir;
        document.querySelectorAll("[data-map-dir]").forEach((b) => b.classList.toggle("active", b.dataset.mapDir === state.mapDirection));
        renderMapView(getAllVisits());
      });
    });
    document.getElementById("map-search").addEventListener("input", (ev) => {
      state.mapQuery = ev.target.value;
      renderMapView(getAllVisits());
    });

    // Hangar, Tail Registry & Photo Directory controls
    document.querySelectorAll("[data-hangar-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.hangarMode = btn.dataset.hangarMode;
        document.querySelectorAll("[data-hangar-mode]").forEach((b) => b.classList.toggle("active", b.dataset.hangarMode === state.hangarMode));
        renderAll();
      });
    });
    document.querySelectorAll("[data-tail-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tailFilter = btn.dataset.tailFilter;
        document.querySelectorAll("[data-tail-filter]").forEach((b) => b.classList.toggle("active", b.dataset.tailFilter === state.tailFilter));
        renderTailRegistry(getAllVisits());
      });
    });
    document.getElementById("tail-search").addEventListener("input", (ev) => {
      state.tailQuery = ev.target.value;
      renderTailRegistry(getAllVisits());
    });
    document.querySelectorAll("[data-photo-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.photoFilter = btn.dataset.photoFilter;
        document.querySelectorAll("[data-photo-filter]").forEach((b) => b.classList.toggle("active", b.dataset.photoFilter === state.photoFilter));
        renderPhotoDirectory(getAllVisits());
      });
    });
    document.getElementById("photo-search").addEventListener("input", (ev) => {
      state.photoQuery = ev.target.value;
      renderPhotoDirectory(getAllVisits());
    });
    document.getElementById("compare-a").addEventListener("change", (ev) => { state.compareA = ev.target.value; renderHangarView(getAllVisits()); });
    document.getElementById("compare-b").addEventListener("change", (ev) => { state.compareB = ev.target.value; renderHangarView(getAllVisits()); });
    document.getElementById("compare-c").addEventListener("change", (ev) => { state.compareC = ev.target.value; renderHangarView(getAllVisits()); });
    document.getElementById("compare-d").addEventListener("change", (ev) => { state.compareD = ev.target.value; renderHangarView(getAllVisits()); });
    document.querySelectorAll("[data-compare-set]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [a, b, c, d] = btn.dataset.compareSet.split(",");
        state.compareA = a || "B744";
        state.compareB = b || "C17";
        state.compareC = c || "";
        state.compareD = d || "";
        renderHangarView(getAllVisits());
      });
    });
    document.getElementById("hangar-sort").addEventListener("change", (ev) => {
      state.hangarSort = ev.target.value;
      renderHangarView(getAllVisits());
    });

    // Airfield, Runway 16/34, Geo Map & Decoder controls
    document.querySelectorAll("[data-rwy-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.rwyView = btn.dataset.rwyView;
        document.querySelectorAll("[data-rwy-view]").forEach((b) => b.classList.toggle("active", b.dataset.rwyView === state.rwyView));
        renderRunwayDiagram(getAllVisits());
      });
    });
    document.getElementById("rwy-aircraft-select").addEventListener("change", (ev) => {
      state.rwyAircraft = ev.target.value;
      renderRunwayDiagram(getAllVisits());
    });
    document.getElementById("rwy-visit-select").addEventListener("change", (ev) => {
      state.rwyVisitId = ev.target.value;
      const v = getAllVisits().find((x) => x.visit_id === state.rwyVisitId);
      if (v) state.rwyAircraft = v.type_code;
      renderAirfieldView(getAllVisits());
    });
    document.querySelectorAll("[data-rwy-ac]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.rwyAircraft = btn.dataset.rwyAc;
        const acSel = document.getElementById("rwy-aircraft-select");
        if (acSel) acSel.value = state.rwyAircraft;
        renderRunwayDiagram(getAllVisits());
      });
    });
    document.querySelectorAll("[data-wx-spotlight]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const kind = btn.dataset.wxSpotlight;
        const matched = getAllVisits().filter((v) => v.weather);
        let pick = null;
        if (kind === "windiest") pick = matched.slice().sort((a, b) => (b.weather.wind_knots || 0) - (a.weather.wind_knots || 0))[0];
        else if (kind === "coldest") pick = matched.slice().filter((v) => v.weather.temperature_f != null).sort((a, b) => a.weather.temperature_f - b.weather.temperature_f)[0];
        else if (kind === "warmest") pick = matched.slice().filter((v) => v.weather.temperature_f != null).sort((a, b) => b.weather.temperature_f - a.weather.temperature_f)[0];
        else if (kind === "p8") pick = matched.find((v) => v.type_code === "P8");
        if (pick) {
          state.rwyVisitId = pick.visit_id;
          state.rwyAircraft = pick.type_code;
          renderAirfieldView(getAllVisits());
          showToast(`Selected ${pick.tail || pick.type_code} (${pick.weather.temperature_f != null ? pick.weather.temperature_f + "°F" : ""} · ${pick.weather.wind_knots != null ? Math.round(pick.weather.wind_knots) + " kt" : ""})`);
        }
      });
    });
    document.getElementById("decoder-search").addEventListener("input", (ev) => {
      state.decoderQuery = ev.target.value;
      renderCallsignDecoder(getAllVisits());
    });

    // Patterns & Deeper Intelligence controls
    document.querySelectorAll("[data-sankey-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sankeyMode = btn.dataset.sankeyMode;
        state.sankeyFocus = null;
        document.querySelectorAll("[data-sankey-mode]").forEach((b) => b.classList.toggle("active", b.dataset.sankeyMode === state.sankeyMode));
        renderCorridorBridge(getAllVisits());
      });
    });
    document.querySelectorAll("[data-sankey-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sankeyFilter = btn.dataset.sankeyFilter;
        state.sankeyFocus = null;
        document.querySelectorAll("[data-sankey-filter]").forEach((b) => b.classList.toggle("active", b.dataset.sankeyFilter === state.sankeyFilter));
        renderCorridorBridge(getAllVisits());
      });
    });
    document.querySelectorAll("[data-gantt-win]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.ganttWindow = btn.dataset.ganttWin;
        state.ganttSpotlight = null;
        document.querySelectorAll("[data-gantt-win]").forEach((b) => b.classList.toggle("active", b.dataset.ganttWin === state.ganttWindow));
        document.querySelectorAll("[data-spotlight]").forEach((b) => b.classList.remove("active"));
        renderGanttTimeline(getAllVisits());
      });
    });
    document.querySelectorAll("[data-spotlight]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sp = btn.dataset.spotlight;
        state.ganttSpotlight = state.ganttSpotlight === sp ? null : sp;
        document.querySelectorAll("[data-spotlight]").forEach((b) => b.classList.toggle("active", b.dataset.spotlight === state.ganttSpotlight));
        renderGanttTimeline(getAllVisits());
      });
    });

    // Editions print control
    document.getElementById("btn-print-edition").addEventListener("click", () => window.print());

    // Log controls
    document.getElementById("log-search").addEventListener("input", (ev) => { state.logQuery = ev.target.value; renderLogView(getAllVisits()); });
    document.getElementById("log-cat-select").addEventListener("change", (ev) => { state.logCategory = ev.target.value; renderLogView(getAllVisits()); });
    document.getElementById("log-pri-select").addEventListener("change", (ev) => { state.logPriority = ev.target.value; renderLogView(getAllVisits()); });
    document.getElementById("log-cs-select").addEventListener("change", (ev) => { state.logCallsign = ev.target.value; renderLogView(getAllVisits()); });
    document.getElementById("log-sort-select").addEventListener("change", (ev) => { state.logSort = ev.target.value; renderLogView(getAllVisits()); });
    document.getElementById("log-trans-btn").addEventListener("click", (ev) => {
      state.logOnlyTransatlantic = !state.logOnlyTransatlantic;
      ev.currentTarget.classList.toggle("active", state.logOnlyTransatlantic);
      renderLogView(getAllVisits());
    });
    document.getElementById("log-repeat-btn").addEventListener("click", (ev) => {
      state.logOnlyRepeat = !state.logOnlyRepeat;
      ev.currentTarget.classList.toggle("active", state.logOnlyRepeat);
      renderLogView(getAllVisits());
    });

    // Top-level modal buttons
    document.getElementById("btn-open-log").addEventListener("click", () => openModal("log-modal"));
    document.getElementById("btn-open-export").addEventListener("click", () => {
      document.getElementById("export-summary").textContent =
        `${getAllVisits().length} total visits (${state.localVisits.length} local draft${state.localVisits.length === 1 ? "" : "s"}, ${Object.keys(state.notes).length} personal note${Object.keys(state.notes).length === 1 ? "" : "s"}).`;
      openModal("export-modal");
    });

    // Close modal backdrops & buttons
    document.querySelectorAll(".modal-backdrop").forEach((bd) => {
      bd.addEventListener("click", (ev) => {
        if (ev.target === bd) bd.classList.remove("open");
      });
    });
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        document.querySelectorAll(".modal-backdrop.open").forEach((m) => m.classList.remove("open"));
      }
    });

    // Standalone theme switcher (only shown in standalone offline HTML mode)
    const themeBtn = document.getElementById("btn-standalone-theme");
    if (themeBtn && window.PEASE_STANDALONE) {
      themeBtn.classList.remove("hidden");
      const saved = safeStorageGet(STORAGE_KEYS.theme, null);
      const initial = saved || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
      document.documentElement.setAttribute("data-theme", initial);
      themeBtn.textContent = initial === "dark" ? "☀ Light" : "☾ Dark";
      themeBtn.addEventListener("click", () => {
        const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        safeStorageSet(STORAGE_KEYS.theme, next);
        themeBtn.textContent = next === "dark" ? "☀ Light" : "☾ Dark";
        renderAll();
      });
    }

    // Live theme sync in Antigravity artifact pane
    window.addEventListener("themechange", () => renderAll());

    renderAll();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
