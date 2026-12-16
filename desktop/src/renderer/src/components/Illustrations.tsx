/**
 * Flat illustrations for the welcome panel, drawn for EduPercept (decorative: the slide
 * headline carries the meaning, so these are hidden from screen readers).
 */
const SKIN = "#f1c19c";
const SKIN_SHADE = "#e3a882";
const HAIR = "#3b2418";
const CORAL = "#e07a6f";
const TEAL = "#5f9f8f";
const BLUE = "#0a46a8";
const YELLOW = "#f6b73c";
const CREAM = "#f8e7c4";

function Blob() {
  return (
    <path
      d="M58 70c6-38 52-58 104-56 40 1 66-14 102-4 40 11 58 48 54 92-3 32 12 52 6 84-6 30-30 46-66 46H76c-34 0-50-22-48-54 2-32 24-50 30-108Z"
      fill={CREAM}
    />
  );
}

function Floor() {
  return <path d="M22 212h296" stroke="#1f2937" strokeWidth="2" strokeLinecap="round" opacity="0.85" />;
}

function Plant({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <path d="M14 212h20l-3-26H17z" fill="#e6a23c" />
      <path d="M24 186c0-22 0-38 0-52" stroke="#3f7f5f" strokeWidth="2.5" fill="none" />
      <path d="M24 170c-12-4-18-14-16-24 10 2 16 12 16 24Z" fill="#5fae7f" />
      <path d="M24 160c12-4 18-14 16-24-10 2-16 12-16 24Z" fill="#4c9a6c" />
      <path d="M24 148c-10-4-14-12-12-20 8 2 12 10 12 20Z" fill="#6cc08d" />
      <path d="M24 182c10-2 16-10 16-18-9 0-15 8-16 18Z" fill="#5fae7f" />
    </g>
  );
}

/** Slide 1: a teacher signing next to a lesson on screen. */
export function TeacherScene() {
  return (
    <svg viewBox="0 0 340 230" className="h-full w-full" aria-hidden="true" focusable="false">
      <Blob />
      {/* speech bubble + lightbulb */}
      <rect x="146" y="30" width="50" height="28" rx="5" fill="#5b7fd6" />
      <path d="M156 58l-4 9 12-9Z" fill="#5b7fd6" />
      {[160, 168, 176, 184].map((cx) => <circle key={cx} cx={cx} cy="44" r="2.4" fill="#fff" />)}
      <circle cx="122" cy="80" r="11" fill={YELLOW} />
      <rect x="117" y="90" width="10" height="7" rx="2" fill="#9ca3af" />
      {([[-18, 0], [18, 0], [0, -17], [-13, -12], [13, -12]] as const).map(([dx, dy], i) => (
        <path key={i} d={`M${122 + dx * 0.7} ${80 + dy * 0.7}l${dx * 0.35} ${dy * 0.35}`} stroke={YELLOW} strokeWidth="2" strokeLinecap="round" />
      ))}
      {/* magnifier */}
      <circle cx="262" cy="52" r="11" fill="#fff" stroke="#374151" strokeWidth="3" />
      <path d="M270 60l10 10" stroke="#e8a23c" strokeWidth="5" strokeLinecap="round" />
      {/* monitor */}
      <rect x="92" y="96" width="132" height="92" rx="7" fill={TEAL} />
      <rect x="100" y="104" width="116" height="70" rx="3" fill="#eef5f1" />
      <circle cx="132" cy="134" r="20" fill="#cfe3da" />
      <path d="M132 134V114a20 20 0 0 1 19 14Z" fill="#9cc7b5" />
      <rect x="160" y="118" width="44" height="5" rx="2.5" fill="#cfe3da" />
      <rect x="160" y="128" width="34" height="5" rx="2.5" fill="#cfe3da" />
      {/* caption bar on the lesson */}
      <rect x="108" y="160" width="100" height="9" rx="2" fill="#1f2937" opacity="0.85" />
      <rect x="114" y="163" width="60" height="3" rx="1.5" fill="#fff" />
      <rect x="148" y="188" width="20" height="14" fill="#4b8a7b" />
      <rect x="132" y="200" width="52" height="7" rx="3" fill="#4b8a7b" />
      {/* teacher */}
      <path d="M226 212c0-34 8-60 30-64h12c22 4 30 30 30 64Z" fill={CORAL} />
      <path d="M252 150l10 16 10-16Z" fill="#fff" />
      <path d="M240 94c-6 28-2 54 8 60h40c12-10 12-44 2-62-12-22-42-20-50 2Z" fill={HAIR} />
      <rect x="254" y="136" width="14" height="16" rx="5" fill={SKIN_SHADE} />
      <ellipse cx="261" cy="116" rx="19" ry="22" fill={SKIN} />
      <path d="M242 108c4-18 30-24 40-4-12-2-26-2-40 4Z" fill={HAIR} />
      <circle cx="254" cy="117" r="1.8" fill="#1f2937" />
      <circle cx="268" cy="117" r="1.8" fill="#1f2937" />
      <path d="M255 127c4 3 8 3 12 0" stroke="#b45f4f" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      {/* raised signing hand */}
      <path d="M230 170c-8-10-12-22-10-34" stroke={CORAL} strokeWidth="12" strokeLinecap="round" fill="none" />
      <path d="M214 120v-12a2.6 2.6 0 0 1 5.2 0v10m0-12a2.6 2.6 0 0 1 5.2 0v12m0-10a2.6 2.6 0 0 1 5.2 0v14c0 6-4 10-10 10h-3c-4 0-6-3-7-6l-4-9a2.5 2.5 0 0 1 4.4-2.3l3.2 5.3" fill={SKIN} stroke={SKIN_SHADE} strokeWidth="1.2" />
      <Floor />
      <Plant x={30} />
      {/* books + graduation cap */}
      <rect x="66" y="194" width="34" height="9" rx="1.5" fill="#d9534f" />
      <rect x="69" y="185" width="30" height="9" rx="1.5" fill={YELLOW} />
      <rect x="64" y="203" width="38" height="9" rx="1.5" fill="#5b7fd6" />
      <path d="M58 182l26-10 26 10-26 10Z" fill="#1f2937" />
      <path d="M70 186v8c8 4 20 4 28 0v-8" fill="#374151" />
      <path d="M106 184v12" stroke={YELLOW} strokeWidth="2" />
      {/* pencil cup */}
      <rect x="292" y="190" width="18" height="22" rx="2" fill="#5b7fd6" />
      <path d="M296 190l-3-14M302 190v-16M307 190l4-12" stroke="#374151" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

/** Slide 2: a student watching a lecture with captions and a sign-language window. */
export function CaptionsScene() {
  return (
    <svg viewBox="0 0 340 230" className="h-full w-full" aria-hidden="true" focusable="false">
      <Blob />
      {/* big screen */}
      <rect x="54" y="38" width="200" height="128" rx="8" fill="#1f2937" />
      <rect x="62" y="46" width="184" height="112" rx="4" fill="#eaf1fc" />
      <circle cx="120" cy="88" r="16" fill={SKIN} />
      <path d="M96 140c0-20 10-32 24-32s24 12 24 32Z" fill={BLUE} />
      <path d="M104 80c2-14 30-16 32 0-10-4-22-4-32 0Z" fill={HAIR} />
      <rect x="160" y="70" width="70" height="6" rx="3" fill="#bcd0f2" />
      <rect x="160" y="82" width="56" height="6" rx="3" fill="#bcd0f2" />
      <rect x="160" y="94" width="64" height="6" rx="3" fill="#bcd0f2" />
      {/* captions */}
      <rect x="74" y="140" width="160" height="12" rx="3" fill="#111827" opacity="0.9" />
      <rect x="82" y="144" width="98" height="4" rx="2" fill="#fff" />
      <rect x="184" y="144" width="40" height="4" rx="2" fill={YELLOW} />
      {/* sign window */}
      <rect x="208" y="98" width="68" height="76" rx="8" fill="#fff" stroke={BLUE} strokeWidth="3" />
      <circle cx="242" cy="122" r="10" fill={SKIN} />
      <path d="M224 166c0-16 8-26 18-26s18 10 18 26Z" fill={CORAL} />
      <path d="M226 150l-8-16" stroke={SKIN} strokeWidth="6" strokeLinecap="round" />
      <path d="M258 150l9-18" stroke={SKIN} strokeWidth="6" strokeLinecap="round" />
      <circle cx="216" cy="130" r="5" fill={SKIN} />
      <circle cx="268" cy="129" r="5" fill={SKIN} />
      <rect x="160" y="166" width="20" height="16" fill="#374151" />
      <rect x="140" y="182" width="60" height="7" rx="3" fill="#374151" />
      <Floor />
      <Plant x={270} />
      <g transform="translate(36 150)">
        <rect x="0" y="44" width="58" height="18" rx="3" fill={TEAL} />
        <rect x="6" y="20" width="46" height="26" rx="3" fill="#374151" />
        <rect x="10" y="24" width="38" height="18" rx="2" fill="#cfe3da" />
      </g>
    </svg>
  );
}

/** Slide 3: notes being read aloud. */
export function ListenScene() {
  return (
    <svg viewBox="0 0 340 230" className="h-full w-full" aria-hidden="true" focusable="false">
      <Blob />
      {/* document */}
      <path d="M92 34h104l26 26v142H92Z" fill="#fff" stroke="#d1d5db" strokeWidth="2" />
      <path d="M196 34v26h26" fill="#eef2f7" stroke="#d1d5db" strokeWidth="2" />
      <rect x="108" y="58" width="60" height="8" rx="3" fill={BLUE} />
      {[78, 90, 102, 114, 126, 138].map((y, i) => (
        <rect key={y} x="108" y={y} width={i % 3 === 2 ? 70 : 96} height="5" rx="2.5" fill={i === 2 ? YELLOW : "#d6dae3"} />
      ))}
      <rect x="108" y="154" width="52" height="34" rx="4" fill="#eaf1fc" />
      <path d="M118 180l10-12 8 8 6-6 10 10Z" fill="#9cb7e8" />
      {/* speaker + waves */}
      <circle cx="252" cy="96" r="30" fill={BLUE} />
      <path d="M238 88h8l10-9v34l-10-9h-8Z" fill="#fff" />
      <path d="M262 86c4 6 4 14 0 20M268 80c8 10 8 22 0 32" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" />
      {/* headphones */}
      <path d="M236 176c0-22 14-36 32-36s32 14 32 36" stroke="#1f2937" strokeWidth="6" fill="none" strokeLinecap="round" />
      <rect x="228" y="168" width="16" height="28" rx="6" fill={CORAL} />
      <rect x="292" y="168" width="16" height="28" rx="6" fill={CORAL} />
      <Floor />
      <Plant x={36} />
    </svg>
  );
}
