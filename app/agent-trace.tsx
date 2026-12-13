import type { AgentReasoning, CheckResult, Confidence, DecisionCheck } from "../lib/reasoning";

const RESULT_LABEL: Record<CheckResult, string> = { hit: "met", clear: "not met", unknown: "no data" };
const CONFIDENCE_BARS: Record<Confidence, number> = { high: 3, medium: 2, low: 1 };

export function ConfidenceMeter({ level }: { level: Confidence }) {
  const filled = CONFIDENCE_BARS[level];
  return (
    <span className={`confidence confidence-${level}`}>
      <svg viewBox="0 0 22 14" aria-hidden="true">
        {[0, 1, 2].map(i => (
          <rect key={i} x={i * 8} y={10 - i * 4} width="5" height={4 + i * 4} rx="1.2" className={i < filled ? "on" : "off"} />
        ))}
      </svg>
      {level} confidence
    </span>
  );
}

/** A track with the rule's line in the middle; the fill runs from 0 to twice the line on a log scale. */
function PressureBar({ check }: { check: DecisionCheck }) {
  if (check.pressure === undefined) return null;
  const p = Math.max(check.pressure, 0.01);
  // log scale: 0.01× line → 0%, 1× line → 50%, 100× line → 100%
  const width = Math.min(100, Math.max(2, ((Math.log10(p) + 2) / 4) * 100));
  return (
    <span className={`pressure ${check.result}`} aria-hidden="true">
      <span className="pressure-fill" style={{ width: `${width}%` }} />
      <span className="pressure-line" />
    </span>
  );
}

export function TraceChecks({ checks }: { checks: DecisionCheck[] }) {
  return (
    <ol className="trace-checks">
      {checks.map(check => (
        <li key={check.id} className={`trace-check ${check.result}`}>
          <span className="trace-check-label">{check.label}</span>
          <span className="trace-check-observed">{check.observed}</span>
          <PressureBar check={check} />
          <span className="trace-check-rule">
            {check.rule} · <b>{RESULT_LABEL[check.result]}</b>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function TraceCard({ reasoning, headingLevel = 3 }: { reasoning: AgentReasoning; headingLevel?: 3 | 4 }) {
  const Heading = headingLevel === 3 ? "h3" : "h4";
  return (
    <article className={`trace-card verdict-${reasoning.verdict}`}>
      <header className="trace-head">
        <span className="verdict-chip">{reasoning.verdictLabel}</span>
        <Heading>{reasoning.symbol}</Heading>
        <ConfidenceMeter level={reasoning.confidence} />
      </header>
      <p className="trace-reason">{reasoning.reason}</p>
      <TraceChecks checks={reasoning.checks} />
      <p className="trace-note"><b>Why this confidence:</b> {reasoning.confidenceWhy}</p>
      {reasoning.history && <p className="trace-note"><b>Recipient history:</b> {reasoning.history}</p>}
      {reasoning.trend && <p className="trace-note"><b>Since earlier runs:</b> {reasoning.trend}</p>}
      {reasoning.boundary && <p className="trace-note trace-boundary"><b>What would change it:</b> {reasoning.boundary}</p>}
      <p className="trace-note"><b>Next step:</b> {reasoning.next}</p>
    </article>
  );
}

/** Compact form for feed cards: the verdict and reason up front, the trace behind a disclosure. */
export function AgentVerdict({ reasoning }: { reasoning: AgentReasoning }) {
  return (
    <div className={`agent-verdict verdict-${reasoning.verdict}`}>
      <p className="agent-verdict-line">
        <span className="verdict-chip">{reasoning.verdictLabel}</span>
        <ConfidenceMeter level={reasoning.confidence} />
      </p>
      <p className="trace-reason">{reasoning.reason}</p>
      <details className="agent-verdict-trace">
        <summary>Show the agent&apos;s checks</summary>
        <TraceChecks checks={reasoning.checks} />
        <p className="trace-note"><b>Why this confidence:</b> {reasoning.confidenceWhy}</p>
        {reasoning.history && <p className="trace-note"><b>Recipient history:</b> {reasoning.history}</p>}
        {reasoning.trend && <p className="trace-note"><b>Since earlier runs:</b> {reasoning.trend}</p>}
        {reasoning.boundary && <p className="trace-note trace-boundary"><b>What would change it:</b> {reasoning.boundary}</p>}
        <p className="trace-note"><b>Next step:</b> {reasoning.next}</p>
      </details>
    </div>
  );
}
