"use client";

import { useEffect, useId, useState } from "react";
import { formatShortUtc } from "./format";
import { plotSignals, type Signal } from "./scope-data";

function Countdown({ at, now }: { at: string; now: number }) {
  const seconds = Math.max(0, Math.ceil((Date.parse(at) - now) / 1000));
  const days = Math.floor(seconds / 86400);
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, "0")).join(":");
  return <time dateTime={at} title={formatShortUtc(at)}><span className="sr-only">Time until unlock </span>{days > 0 && days + "d "}{clock}</time>;
}

const grid = (
  <svg className="reticle" viewBox="-250 -250 500 500" aria-hidden="true">
    {Array.from({ length: 12 }, (_, i) =>
      <path key={i} d="M0 -221V0" transform={"rotate(" + i * 30 + ")"} strokeDasharray={i % 3 ? "2 5" : undefined} />)}
    {[1, 2, 3, 4, 5, 6, 7].map(days =>
      <circle key={days} r={Math.sqrt(days / 7) * 220} strokeDasharray={days % 2 ? undefined : "2 5"} />)}
    <circle r="231" strokeDasharray="1 5.048" strokeWidth="7" />
    <circle r="231" strokeDasharray="2 38.32" strokeWidth="14" />
    <circle r="244" strokeDasharray="24 167.64" strokeWidth="2" />
    {[1, 3, 5, 7].map(d => <text key={d} x="13" y={-Math.sqrt(d / 7) * 220 + 14}>{d}D</text>)}
    <path d="M-10 0H10M0 -10V10" stroke="currentColor" strokeWidth="2" />
  </svg>
);

export function Scope({ signals, renderedAt, label, queue = false }: { signals: Signal[]; renderedAt: string; label: string; queue?: boolean }) {
  const listId = useId();
  const [clock, setClock] = useState(Date.parse(renderedAt));
  const [selected, setSelected] = useState<string>();
  useEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;
    const sync = () => {
      window.clearInterval(timer);
      if (document.hidden) return;
      setClock(Date.now());
      if (!reduced.matches) timer = window.setInterval(() => setClock(Date.now()), 1000);
    };
    sync();
    reduced.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(timer);
      reduced.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  const points = plotSignals(signals, clock);
  const warnedBeyond = signals.filter(s => s.activeWarning && Date.parse(s.scheduledAt) - clock > 7 * 86_400_000).length;
  const topWarning = points.filter(p => p.activeWarning)
    .sort((a, b) => (b.estimatedUsd ?? 0) - (a.estimatedUsd ?? 0))[0];
  const current = points.find(p => p.key === selected) ?? topWarning ?? points[0];

  return <section className={queue ? "scope with-queue" : "scope"} aria-label="Seven-day unlock radar">
    <p className="sr-only">Each point is a verified unlock. Closer to the center means sooner. Focus a point to inspect the cliff.</p>
    <div className="scope-screen">
      <div className={"scope-caption" + (/partial|cached/i.test(label) ? " warn" : "")}>{label}</div>
      <div className="scope-count">{points.length} {points.length === 1 ? "cliff" : "cliffs"}</div>
      {points.length > 0 && <a className="skip-scope" href={"#" + listId}
        onClick={() => { const list = document.getElementById(listId)?.parentElement; if (list instanceof HTMLDetailsElement) list.open = true; }}>Skip to cliff list</a>}
      <div className="dial">
        {grid}
        {points.length > 0 && <div className="beam-mask" aria-hidden="true"><div className="beam" /></div>}
        <ol aria-label="Upcoming verified cliffs, soonest first">
          {points.map(p => {
            const active = p.key === current.key;
            return <li key={p.key} style={{ left: p.x + "%", top: p.y + "%" }}>
              <button type="button" className={"blip" + (p.activeWarning ? " warn" : "")}
                aria-pressed={active} onFocus={() => setSelected(p.key)}
                onMouseEnter={() => setSelected(p.key)} onClick={() => setSelected(p.key)}>
                <span className="sr-only">{p.symbol}, {formatShortUtc(p.scheduledAt)}, {p.value}{p.activeWarning && ", market warning"} </span>
                {active && <span aria-hidden="true" className={"callout" + (p.x > 60 ? " flip" : "")}>{p.symbol}</span>}
              </button>
            </li>;
          })}
        </ol>
      </div>
      <div className="scope-key"><i /> Scheduled <i /> Warning</div>
      <span className="scope-range">7 days{warnedBeyond > 0 && ` · ${warnedBeyond} warned beyond`}</span>
    </div>
    <div className="scope-details">
      {queue && points.length > 0 && <>
        <h2>Next unlocks</h2>
        <ul className="queue">
          {points.slice(0, 4).map(point => <li key={point.key}>
            <button type="button" aria-pressed={point === current} onClick={() => setSelected(point.key)}>
              <strong>{point.symbol}</strong>
              <span className={point.activeWarning ? "warn" : ""}>{point.activeWarning ? "Warning" : "Scheduled"}</span>
              <b>{point.value}</b>
              <Countdown at={point.scheduledAt} now={clock} />
            </button>
          </li>)}
        </ul>
      </>}
      {current ? <div className="readout">
        <div>
          <strong>{current.symbol}</strong>
          <span className={current.activeWarning ? "warn" : ""}>{current.activeWarning ? "Market warning" : "Scheduled"}{current.thin && " · Thin pool"}</span>
        </div>
        <div><b>{current.value}</b><span>{current.releaseCount > 1 ? current.releaseCount + " combined" : "Est. unlock"}</span></div>
        <div><Countdown at={current.scheduledAt} now={clock} /><span>{formatShortUtc(current.scheduledAt).replace(/:\d\d UTC$/, " UTC")}</span></div>
        <small>
          {current.volume ? current.volume + " of 24h volume" : "Volume ratio unavailable"} ·{" "}
          {current.reserve ? current.reserve + " of reserves" : "Reserve ratio unavailable"}
        </small>
      </div> : <div className="scope-empty">No verified cliffs in the next seven days in this snapshot.</div>}
      {points.length > 0 && <details className="signal-list">
        <summary id={listId}>All seven-day cliffs ({points.length})</summary>
        <ol>
          {points.map(p => <li key={p.key}>
            <strong>{p.symbol}{p.activeWarning && <span className="warn"> · Warning</span>}</strong>
            <time dateTime={p.scheduledAt}>{formatShortUtc(p.scheduledAt)}</time>
            <span>{p.value}</span>
          </li>)}
        </ol>
      </details>}
    </div>
  </section>;
}
