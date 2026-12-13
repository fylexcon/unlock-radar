// Decorative and data-driven SVG artwork for the landing page.
// Every figure is drawn only from values already shown as text nearby,
// so the art never introduces a number of its own.

const TAU = Math.PI * 2;
const DAY_MS = 86_400_000;

function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** 7-day skyline: one stroke per upcoming cliff, height by log USD value. */
export function UnlockSkyline({ points, renderedAt }: {
  points: { key: string; scheduledAt: string; estimatedUsd: number | null; activeWarning: boolean; symbol: string }[];
  renderedAt: string;
}) {
  const now = Date.parse(renderedAt);
  const W = 1200, H = 120, base = 104;
  const inWindow = points.filter(p => {
    const t = Date.parse(p.scheduledAt) - now;
    return t > 0 && t <= 7 * DAY_MS;
  });
  const values = inWindow.map(p => p.estimatedUsd ?? 0).filter(v => v > 0);
  const max = Math.log10(Math.max(10, ...values));
  const min = Math.log10(Math.max(1, Math.min(1000, ...values)));
  const bars = inWindow.map(p => {
    const x = r2(((Date.parse(p.scheduledAt) - now) / (7 * DAY_MS)) * (W - 40) + 20);
    const v = p.estimatedUsd && p.estimatedUsd > 0 ? Math.log10(p.estimatedUsd) : min;
    const h = r2(14 + ((v - min) / Math.max(0.5, max - min)) * (base - 30));
    return { ...p, x, h };
  });
  const ridge = bars.length
    ? "M0 " + base + bars.map(b => ` L${b.x - 14} ${base} L${b.x} ${r2(base - b.h * 0.42)} L${b.x + 14} ${base}`).join("") + ` L${W} ${base}`
    : `M0 ${base}H${W}`;
  return (
    <svg className="art art-skyline" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="sky-fade" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--primary)" stopOpacity=".28" />
          <stop offset="1" stopColor="var(--primary)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {Array.from({ length: 8 }, (_, d) => (
        <line key={d} className="art-grid" x1={20 + (d * (W - 40)) / 7} x2={20 + (d * (W - 40)) / 7} y1="8" y2={base} />
      ))}
      <path d={ridge + ` V${H} H0Z`} fill="url(#sky-fade)" />
      <path className="art-ridge" d={ridge} />
      {bars.map(b => (
        <g key={b.key} className={b.activeWarning ? "art-warn" : "art-ok"}>
          <line x1={b.x} x2={b.x} y1={base} y2={base - b.h} />
          <circle cx={b.x} cy={base - b.h} r={b.activeWarning ? 4 : 2.4} />
          {b.activeWarning && <circle className="art-ping" cx={b.x} cy={base - b.h} r="9" />}
        </g>
      ))}
      <line className="art-base" x1="0" x2={W} y1={base} y2={base} />
    </svg>
  );
}

export type RunMix = { warned: number; within: number; below: number; indeterminate: number; total: number };

/** Phyllotaxis of every evaluated cliff group, coloured by the agent's verdict. */
export function RunMandala({ mix }: { mix: RunMix }) {
  const total = Math.max(0, Math.min(400, mix.total));
  const kinds: string[] = [];
  const push = (n: number, k: string) => { for (let i = 0; i < n && kinds.length < total; i++) kinds.push(k); };
  push(mix.warned, "warn");
  push(mix.indeterminate, "unknown");
  push(mix.within, "ok");
  push(mix.below, "low");
  while (kinds.length < total) kinds.push("other");
  const golden = Math.PI * (3 - Math.sqrt(5));
  const spread = 92 / Math.sqrt(Math.max(1, total));
  return (
    <svg className="art art-mandala" viewBox="-110 -110 220 220" aria-hidden="true">
      {[30, 60, 90, 104].map(r => <circle key={r} className="art-ring" r={r} />)}
      {Array.from({ length: 24 }, (_, i) => (
        <line key={i} className="art-tick" x1="0" y1="-104" x2="0" y2={i % 6 ? "-99" : "-94"} transform={`rotate(${i * 15})`} />
      ))}
      <g className="art-sweep"><path d="M0 0 L0 -104 A104 104 0 0 1 52 -90.07 Z" /></g>
      {kinds.map((kind, i) => {
        const r = spread * Math.sqrt(i + 0.6);
        const a = i * golden;
        return <circle key={i} className={"seed seed-" + kind} cx={r2(r * Math.cos(a))} cy={r2(r * Math.sin(a))} r={kind === "warn" ? 5 : 3.3} />;
      })}
      <circle className="art-core" r="4" />
    </svg>
  );
}

/** Small glyphs for the three process steps. */
export function StepGlyph({ index }: { index: number }) {
  if (index === 0) {
    return (
      <svg className="art art-glyph" viewBox="-50 -50 100 100" aria-hidden="true">
        <circle className="art-ring" r="40" />
        <circle className="art-ring" r="26" strokeDasharray="3 5" />
        {Array.from({ length: 7 }, (_, i) => {
          const a = (i / 7) * TAU - Math.PI / 2;
          return <circle key={i} className={i === 2 ? "seed seed-warn" : "seed seed-ok"} cx={r2(40 * Math.cos(a))} cy={r2(40 * Math.sin(a))} r={i === 2 ? 5 : 3} />;
        })}
        <path className="art-hand" d="M0 0 L0 -26" />
        <circle className="art-core" r="3.5" />
      </svg>
    );
  }
  if (index === 1) {
    const hex = (cx: number, cy: number, s: number) =>
      Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * TAU + Math.PI / 6;
        return `${r2(cx + s * Math.cos(a))},${r2(cy + s * Math.sin(a))}`;
      }).join(" ");
    return (
      <svg className="art art-glyph" viewBox="-50 -50 100 100" aria-hidden="true">
        <polygon className="art-cell" points={hex(-17, -10, 15)} />
        <polygon className="art-cell" points={hex(17, -10, 15)} />
        <polygon className="art-cell art-cell-on" points={hex(0, 19, 15)} />
        <path className="art-hand" d="M-6 19 l4 5 9 -11" />
      </svg>
    );
  }
  if (index === 3) {
    return (
      <svg className="art art-glyph" viewBox="-50 -50 100 100" aria-hidden="true">
        <circle className="art-ring" r="40" />
        <circle className="seed seed-warn" cx="-18" r="7" />
        <path className="art-hand" d="M-6 0 H26 M16 -10 L26 0 L16 10" />
        <circle className="seed seed-ok" cx="30" cy="-24" r="3" />
        <circle className="seed seed-ok" cx="30" cy="24" r="3" />
      </svg>
    );
  }
  if (index === 4) {
    return (
      <svg className="art art-glyph" viewBox="-50 -50 100 100" aria-hidden="true">
        <circle className="art-ring" r="40" strokeDasharray="3 5" />
        <path className="art-hand" d="M-26 -12 A28 28 0 1 1 -22 18 M-22 18 l-2 -11 M-22 18 l10 -4" />
        <circle className="seed seed-warn" r="6" />
      </svg>
    );
  }
  return (
    <svg className="art art-glyph" viewBox="-50 -50 100 100" aria-hidden="true">
      {[12, 24, 36, 46].map((r, i) => <circle key={r} className="art-wave" r={r} style={{ animationDelay: i * 0.6 + "s" }} />)}
      <circle className="seed seed-warn" r="7" />
    </svg>
  );
}

/** Claim → relock: an arc whose weight is the relocked share. */
export function ReceiptArc({ share }: { share: number }) {
  const s = Math.max(0, Math.min(1, share));
  return (
    <svg className="art art-receipt" viewBox="0 0 400 150" aria-hidden="true">
      {[0, 1, 2].map(i => <circle key={i} className="art-wave" cx="62" cy="112" r={18 + i * 14} style={{ animationDelay: i * 0.7 + "s" }} />)}
      <path className="art-arc-ghost" d="M62 112 C140 -10 260 -10 338 112" />
      <path className="art-arc" d="M62 112 C140 -10 260 -10 338 112" strokeWidth={r2(2 + s * 14)} pathLength={1} strokeDasharray={`${r2(s)} 1`} />
      <circle className="art-node" cx="62" cy="112" r="10" />
      <circle className="art-node art-node-lock" cx="338" cy="112" r="10" />
      <text x="62" y="142" textAnchor="middle">claim</text>
      <text x="338" y="142" textAnchor="middle">escrow</text>
    </svg>
  );
}

/** Radial gauge for the relocked share (value printed beside it as text). */
export function ShareDial({ share }: { share: number }) {
  const s = Math.max(0, Math.min(1, share));
  const ticks = 60;
  return (
    <svg className="art art-dial" viewBox="-100 -100 200 200" aria-hidden="true">
      {Array.from({ length: ticks }, (_, i) => (
        <line key={i} className={i / ticks < s ? "dial-tick on" : "dial-tick"} x1="0" y1="-92" x2="0" y2={i % 5 ? "-84" : "-78"} transform={`rotate(${(i * 360) / ticks})`} />
      ))}
      <circle className="art-ring" r="66" />
      <circle className="dial-fill" r="66" pathLength={1} strokeDasharray={`${r2(s)} 1`} transform="rotate(-90)" />
      <circle className="art-ring" r="44" strokeDasharray="2 6" />
    </svg>
  );
}

/** Two sources feeding the radar. */
export function SourceMap() {
  const rand = seeded(7);
  const stars = Array.from({ length: 46 }, () => [r2(rand() * 1000), r2(rand() * 220), r2(0.6 + rand() * 1.4)]);
  return (
    <svg className="art art-sources" viewBox="0 0 1000 220" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {stars.map(([x, y, r], i) => <circle key={i} className="art-star" cx={x} cy={y} r={r} />)}
      <path className="art-flow" d="M150 70 C 330 70 380 110 500 110" />
      <path className="art-flow" d="M150 150 C 330 150 380 110 500 110" />
      <path className="art-flow art-flow-out" d="M500 110 C 640 110 700 110 850 110" />
      <g transform="translate(150 70)"><circle className="art-node" r="12" /><text x="0" y="-22" textAnchor="middle">CoinGecko · market</text></g>
      <g transform="translate(150 150)"><circle className="art-node art-node-sol" r="12" /><text x="0" y="36" textAnchor="middle">Helius · Solana</text></g>
      <g transform="translate(500 110)">
        {[16, 28, 40].map(r => <circle key={r} className="art-ring" r={r} />)}
        <circle className="art-core" r="6" />
      </g>
      <g transform="translate(850 110)"><circle className="art-node art-node-warn" r="12" /><text x="0" y="-22" textAnchor="middle">signal</text></g>
    </svg>
  );
}

/** Concentric sonar rings with a sweep, used as a quiet backdrop. */
export function SonarRings({ className = "" }: { className?: string }) {
  return (
    <svg className={"art art-sonar " + className} viewBox="-120 -120 240 240" aria-hidden="true">
      {[20, 40, 60, 80, 100, 116].map((r, i) => <circle key={r} className="art-ring" r={r} strokeDasharray={i % 2 ? "2 6" : undefined} />)}
      <line className="art-tick" x1="-116" x2="116" y1="0" y2="0" />
      <line className="art-tick" y1="-116" y2="116" x1="0" x2="0" />
      <g className="art-sweep"><path d="M0 0 L0 -116 A116 116 0 0 1 58 -100.46 Z" /></g>
      <circle className="seed seed-warn" cx="38" cy="-52" r="4.5" />
      <circle className="seed seed-ok" cx="-62" cy="30" r="3" />
      <circle className="seed seed-ok" cx="20" cy="74" r="3" />
      <circle className="art-core" r="4" />
    </svg>
  );
}

/** Broadcast arcs for the alerts section. */
export function SignalArcs() {
  return (
    <svg className="art art-arcs" viewBox="0 0 240 140" aria-hidden="true">
      {[24, 48, 72, 96].map((r, i) => (
        <path key={r} className="art-wave-arc" d={`M${120 - r} 120 A${r} ${r} 0 0 1 ${120 + r} 120`} style={{ animationDelay: i * 0.5 + "s" }} />
      ))}
      <circle className="seed seed-warn" cx="120" cy="120" r="7" />
    </svg>
  );
}

/** Contour lines across the footer. */
export function Contours() {
  const lines = Array.from({ length: 9 }, (_, i) => {
    const amp = 10 + i * 3;
    const y = 18 + i * 13;
    const pts = Array.from({ length: 41 }, (_, k) => {
      const x = k * 30;
      const v = y + Math.sin(k * 0.42 + i * 0.7) * amp * 0.45 + Math.sin(k * 0.13 + i) * amp * 0.35;
      return `${k ? "L" : "M"}${x} ${r2(v)}`;
    }).join(" ");
    return pts;
  });
  return (
    <svg className="art art-contours" viewBox="0 0 1200 140" preserveAspectRatio="none" aria-hidden="true">
      {lines.map((d, i) => <path key={i} d={d} style={{ opacity: 0.12 + (i % 3) * 0.08 }} />)}
    </svg>
  );
}
