/* Crisp top-down vector silhouettes for all 16 aircraft families observed at Pease (KPSM).
   All paths are normalized to a 100x100 viewBox (nose pointing UP at y=6, tail at y=94, wingtips near x=6..94)
   so they render cleanly in Hangar cards AND scale proportionally in the True-to-Scale Comparator! */

const AIRCRAFT_SILHOUETTES = {
  b744: `
    <g>
      <!-- Boeing 747-400: swept 4-engine widebody + subtle hump accent -->
      <path d="M50 4 C53 4 54.5 11 54.5 19 L54.5 34 L94 56 L94 61 L54.5 49 L54.5 78 L71 88 L71 92 L53.5 87 L51.5 95 L48.5 95 L46.5 87 L29 92 L29 88 L45.5 78 L45.5 49 L6 61 L6 56 L45.5 34 L45.5 19 C45.5 11 47 4 50 4 Z" fill="currentColor"/>
      <!-- 4 underwing pods -->
      <rect x="64" y="40" width="3.8" height="10" rx="1.8" fill="currentColor"/>
      <rect x="77" y="47" width="3.5" height="9" rx="1.7" fill="currentColor"/>
      <rect x="32.2" y="40" width="3.8" height="10" rx="1.8" fill="currentColor"/>
      <rect x="19.5" y="47" width="3.5" height="9" rx="1.7" fill="currentColor"/>
    </g>
  `,
  c17: `
    <g>
      <!-- C-17A Globemaster III: stout fuselage, high swept wing, winglets, T-tail, 4 engines -->
      <path d="M50 6 C54.5 6 56.5 13 56.5 22 L56.5 32 L94 50 L94 56 L56.5 47 L56.5 79 L53.5 89 L71 93 L71 96 L52 94 L50 96 L48 94 L29 96 L29 93 L46.5 89 L43.5 79 L43.5 47 L6 56 L6 50 L43.5 32 L43.5 22 C43.5 13 45.5 6 50 6 Z" fill="currentColor"/>
      <rect x="64" y="34" width="4" height="10" rx="2" fill="currentColor"/>
      <rect x="76" y="40" width="3.8" height="9.5" rx="1.9" fill="currentColor"/>
      <rect x="32" y="34" width="4" height="10" rx="2" fill="currentColor"/>
      <rect x="20.2" y="40" width="3.8" height="9.5" rx="1.9" fill="currentColor"/>
    </g>
  `,
  a400: `
    <g>
      <!-- Airbus A400M Atlas: mildly swept high wing, 4 huge turboprop nacelles + prop discs, T-tail -->
      <path d="M50 7 C54 7 56 14 56 23 L56 35 L94 46 L94 52 L56 48 L56 79 L53 89 L72 93 L72 96 L28 96 L28 93 L47 89 L44 79 L44 48 L6 52 L6 46 L44 35 L44 23 C44 14 46 7 50 7 Z" fill="currentColor"/>
      <rect x="62" y="32" width="3.6" height="11" rx="1.5" fill="currentColor"/>
      <rect x="75" y="35" width="3.6" height="11" rx="1.5" fill="currentColor"/>
      <rect x="34.4" y="32" width="3.6" height="11" rx="1.5" fill="currentColor"/>
      <rect x="21.4" y="35" width="3.6" height="11" rx="1.5" fill="currentColor"/>
      <line x1="59" y1="31" x2="68.5" y2="31" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="72" y1="34" x2="81.5" y2="34" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="31.5" y1="31" x2="41" y2="31" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="18.5" y1="34" x2="28" y2="34" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
    </g>
  `,
  b763: `
    <g>
      <!-- Boeing 767-300ER: twin-engine widebody -->
      <path d="M50 5 C53 5 54.3 12 54.3 20 L54.3 36 L93 55 L93 60 L54.3 49 L54.3 79 L70 89 L70 93 L53 88 L50 95 L47 88 L30 93 L30 89 L45.7 79 L45.7 49 L7 60 L7 55 L45.7 36 L45.7 20 C45.7 12 47 5 50 5 Z" fill="currentColor"/>
      <rect x="63" y="40" width="4.4" height="11" rx="2" fill="currentColor"/>
      <rect x="32.6" y="40" width="4.4" height="11" rx="2" fill="currentColor"/>
    </g>
  `,
  p8: `
    <g>
      <!-- Boeing P-8A Poseidon: 737-800 fuselage + long swept raked wingtips -->
      <path d="M50 6 C52.8 6 54 13 54 21 L54 37 L96 57 L93 60 L54 49 L54 79 L69 89 L69 93 L52.5 88 L50 95 L47.5 88 L31 93 L31 89 L46 79 L46 49 L7 60 L4 57 L46 37 L46 21 C46 13 47.2 6 50 6 Z" fill="currentColor"/>
      <rect x="61.5" y="40" width="4" height="10" rx="1.8" fill="currentColor"/>
      <rect x="34.5" y="40" width="4" height="10" rx="1.8" fill="currentColor"/>
    </g>
  `,
  b737: `
    <g>
      <!-- Boeing C-40A Clipper (737-700C): stubby agile twinjet -->
      <path d="M50 7 C53 7 54.4 14 54.4 22 L54.4 37 L93 55 L93 59.5 L54.4 49 L54.4 79 L69 89 L69 93 L52.5 88 L50 94 L47.5 88 L31 93 L31 89 L45.6 79 L45.6 49 L7 59.5 L7 55 L45.6 37 L45.6 22 C45.6 14 47 7 50 7 Z" fill="currentColor"/>
      <rect x="61.5" y="40" width="4" height="10" rx="1.8" fill="currentColor"/>
      <rect x="34.5" y="40" width="4" height="10" rx="1.8" fill="currentColor"/>
    </g>
  `,
  c130: `
    <g>
      <!-- C-130T / KC-130J Hercules: straight tapered high wing, 4 props, conventional tail -->
      <path d="M50 9 C53.8 9 55.5 16 55.5 25 L55.5 36 L95 40 L95 47 L55.5 49 L55.5 79 L72 86 L72 91 L53 89 L50 95 L47 89 L28 91 L28 86 L44.5 79 L44.5 49 L5 47 L5 40 L44.5 36 L44.5 25 C44.5 16 46.2 9 50 9 Z" fill="currentColor"/>
      <rect x="62" y="30" width="3.5" height="11" rx="1.5" fill="currentColor"/>
      <rect x="75" y="32" width="3.5" height="11" rx="1.5" fill="currentColor"/>
      <rect x="34.5" y="30" width="3.5" height="11" rx="1.5" fill="currentColor"/>
      <rect x="21.5" y="32" width="3.5" height="11" rx="1.5" fill="currentColor"/>
      <line x1="59.5" y1="29" x2="68" y2="29" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <line x1="72.5" y1="31" x2="81" y2="31" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <line x1="32" y1="29" x2="40.5" y2="29" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <line x1="19" y1="31" x2="27.5" y2="31" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </g>
  `,
  bizjet_large: `
    <g>
      <!-- Global 7500 / Global 5500 / Gulfstream C-37B: long sleek rear-engine T-tail -->
      <path d="M50 5 C52.2 5 53.5 13 53.5 22 L53.5 40 L94 60 L94 64 L53.5 53 L53.5 67 L58.5 67 L58.5 78 L53.5 78 L53.5 85 L68 92 L68 95 L51.5 92 L50 96 L48.5 92 L32 95 L32 92 L46.5 85 L46.5 78 L41.5 78 L41.5 67 L46.5 67 L46.5 53 L6 64 L6 60 L46.5 40 L46.5 22 C46.5 13 47.8 5 50 5 Z" fill="currentColor"/>
    </g>
  `,
  bizjet_mid: `
    <g>
      <!-- Citation X / Falcon 2000LX / Falcon 20F / Hawker 4000 / Citation III -->
      <path d="M50 7 C52.4 7 53.6 15 53.6 24 L53.6 42 L91 61 L91 65 L53.6 54 L53.6 66 L58.5 66 L58.5 77 L53.6 77 L53.6 84 L67 91 L67 94 L51.5 91 L50 95 L48.5 91 L33 94 L33 91 L46.4 84 L46.4 77 L41.5 77 L41.5 66 L46.4 66 L46.4 54 L9 65 L9 61 L46.4 42 L46.4 24 C46.4 15 47.6 7 50 7 Z" fill="currentColor"/>
    </g>
  `,
  bizjet_light: `
    <g>
      <!-- Learjet 75 / Citation CJ2+ / Pilatus PC-24: nimble straight/mild-sweep rear-engine -->
      <path d="M50 8 C52 8 53.2 16 53.2 25 L53.2 44 L90 53 L90 58 L53.2 54 L53.2 67 L57.8 67 L57.8 77 L53.2 77 L53.2 84 L65 90 L65 93 L51.5 90 L50 94 L48.5 90 L35 93 L35 90 L46.8 84 L46.8 77 L42.2 77 L42.2 67 L46.8 67 L46.8 54 L10 58 L10 53 L46.8 44 L46.8 25 C46.8 16 48 8 50 8 Z" fill="currentColor"/>
    </g>
  `,
  twin_turboprop: `
    <g>
      <!-- C-12 Huron / C-26E Metroliner: straight wing twin turboprop -->
      <path d="M50 8 C52.5 8 53.6 16 53.6 26 L53.6 38 L94 42 L94 48 L53.6 49 L53.6 82 L68 87 L68 92 L52 90 L50 95 L48 90 L32 92 L32 87 L46.4 82 L46.4 49 L6 48 L6 42 L46.4 38 L46.4 26 C46.4 16 47.5 8 50 8 Z" fill="currentColor"/>
      <rect x="61.5" y="31" width="4" height="13" rx="1.8" fill="currentColor"/>
      <rect x="34.5" y="31" width="4" height="13" rx="1.8" fill="currentColor"/>
      <line x1="58" y1="30" x2="69" y2="30" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="31" y1="30" x2="42" y2="30" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
    </g>
  `,
  single_turboprop: `
    <g>
      <!-- Pilatus PC-12 PRO: long nose single prop, broad straight wing with winglets, T-tail -->
      <path d="M50 7 L52.2 14 L53.6 25 L53.6 39 L94 42 L94 48 L53.6 50 L53.6 83 L68 88 L68 92 L52 90 L50 94 L48 90 L32 92 L32 88 L46.4 83 L46.4 50 L6 48 L6 42 L46.4 39 L46.4 25 L47.8 14 Z" fill="currentColor"/>
      <line x1="43" y1="6.5" x2="57" y2="6.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
    </g>
  `,
  highwing_prop: `
    <g>
      <!-- Cessna 208B Grand Caravan: boxy fuselage, wide straight high wing, single prop -->
      <path d="M50 10 L53 16 L54.2 28 L54.2 35 L95 36 L95 45 L54.2 46 L54.2 82 L67 84 L67 90 L52 89 L50 93 L48 89 L33 90 L33 84 L45.8 82 L45.8 46 L5 45 L5 36 L45.8 35 L45.8 28 L47 16 Z" fill="currentColor"/>
      <line x1="43" y1="9" x2="57" y2="9" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
    </g>
  `,
  vtail: `
    <g>
      <!-- Beechcraft Model 35 Bonanza: iconic butterfly V-tail single piston -->
      <path d="M50 12 L53 19 L54 34 L92 38 L92 46 L54 48 L53 76 L67 89 L64 92 L50 83 L36 92 L33 89 L47 76 L46 48 L8 46 L8 38 L46 34 L47 19 Z" fill="currentColor"/>
      <line x1="43" y1="11" x2="57" y2="11" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
    </g>
  `,
  helicopter: `
    <g>
      <!-- Sikorsky UH-60M Black Hawk: sleek fuselage, 4-blade X main rotor, tail boom & canted tail rotor -->
      <path d="M50 16 C54.5 16 56.5 23 56.5 34 L56.5 52 L53 60 L52 86 L61 89 L61 93 L51.5 91 L50 94 L48.5 91 L39 93 L39 89 L48 86 L47 60 L43.5 52 L43.5 34 C43.5 23 45.5 16 50 16 Z" fill="currentColor"/>
      <line x1="16" y1="14" x2="84" y2="66" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>
      <line x1="84" y1="14" x2="16" y2="66" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>
      <circle cx="50" cy="40" r="4.5" fill="currentColor"/>
    </g>
  `,
  gyroplane: `
    <g>
      <!-- Magni Gyro M24 Orion: compact enclosed pod, 2-blade overhead teetering rotor, pusher prop, NO tail rotor -->
      <ellipse cx="50" cy="48" rx="9" ry="18" fill="currentColor"/>
      <path d="M47 64 L53 64 L52 84 L62 87 L62 91 L38 91 L38 87 L48 84 Z" fill="currentColor"/>
      <!-- 2-blade teetering rotor -->
      <line x1="10" y1="44" x2="90" y2="44" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/>
      <circle cx="50" cy="44" r="4" fill="currentColor"/>
      <!-- Pusher prop bar behind cabin -->
      <line x1="42" y1="69" x2="58" y2="69" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
    </g>
  `
};

function renderAircraftSvg(kind, opts = {}) {
  const w = opts.width || 68;
  const h = opts.height || 68;
  const color = opts.color || "currentColor";
  const body = AIRCRAFT_SILHOUETTES[kind] || AIRCRAFT_SILHOUETTES.bizjet_mid;
  return `<svg viewBox="0 0 100 100" width="${w}" height="${h}" style="color:${color};display:block;flex-shrink:0;" aria-hidden="true">${body}</svg>`;
}
