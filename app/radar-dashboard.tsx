"use client";

import { useMemo, useState } from "react";
import type { Feed, RadarEvent } from "../lib/feed";
import {
  buildReplaySteps,
  deriveEventBadge,
  isActiveWarning,
  projectFeedAtClock,
} from "../lib/state";
import type { EventStateKey, SourceHealth } from "../lib/types";
import {
  formatAge,
  formatDurationBetween,
  formatPercentShare,
  formatPriceUsd,
  formatRatio,
  formatShortUtc,
  formatTokenAmount,
  formatUsd,
  formatUtcTimestamp,
  shortenAddress,
  solscanAccountUrl,
  solscanTokenUrl,
  solscanTxUrl,
} from "./format";

type ViewMode = "live" | "replay";

const UPDATE_STATE_META: Record<
  EventStateKey,
  { label: string; tone: "amber" | "slate" | "sky" | "emerald" }
> = {
  warning: { label: "Market Warning", tone: "amber" },
  scheduled: { label: "Cliff Scheduled", tone: "slate" },
  withdrawn: { label: "Withdrawal Confirmed", tone: "sky" },
  new_lock: { label: "Relock Confirmed", tone: "emerald" },
  transfer: { label: "Transfer Confirmed", tone: "amber" },
  canceled: { label: "Schedule Canceled", tone: "slate" },
};

function healthBadge(health: SourceHealth): { label: string; tone: "emerald" | "amber" | "slate" } {
  switch (health.status) {
    case "ok":
      return { label: "OK", tone: "emerald" };
    case "partial":
      return { label: "Partial", tone: "amber" };
    case "error":
      return { label: "Error", tone: "amber" };
    case "skipped":
      return { label: "Cached", tone: "slate" };
  }
}

function EventCard({
  event,
  referenceIso,
  isReplay,
}: {
  event: RadarEvent;
  referenceIso: string;
  isReplay: boolean;
}) {
  const status = deriveEventBadge(event, referenceIso);
  const market = event.market;
  const activeWarning = isActiveWarning(event, referenceIso);
  const reserveRatio =
    market && market.reserveUsd !== null ? formatRatio(market.estimatedUsd, market.reserveUsd) : null;
  const volumeRatio =
    market && market.volumeUsd !== null ? formatRatio(market.estimatedUsd, market.volumeUsd) : null;

  const hitsReserve = Boolean(
    market &&
      market.reserveUsd !== null &&
      market.reserveUsd > 0 &&
      market.estimatedUsd >= 1000 &&
      market.estimatedUsd >= market.reserveUsd / 2,
  );
  const hitsVolume = Boolean(
    market &&
      market.volumeUsd !== null &&
      market.volumeUsd > 0 &&
      market.estimatedUsd >= 1000 &&
      market.estimatedUsd >= market.volumeUsd,
  );

  const withdrawalDelta = event.withdrawal
    ? formatDurationBetween(event.scheduledAt, event.withdrawal.at)
    : null;
  const movementDelta =
    event.withdrawal && event.movement
      ? formatDurationBetween(event.withdrawal.at, event.movement.at)
      : null;
  const relockShare =
    event.withdrawal && event.movement
      ? formatPercentShare(event.movement.amount, event.withdrawal.amount)
      : null;

  const cardClass = event.movement?.kind === "new_lock"
    ? "event-card event-card-relock"
    : activeWarning
      ? "event-card event-card-warning"
      : "event-card";

  const cliffInFuture = Date.parse(event.scheduledAt) > Date.parse(referenceIso);
  const scheduleSourceLabel =
    event.scheduleSource === "solana_rpc"
      ? "Solana RPC"
      : event.scheduleSource === "recorded_fixture"
        ? "Recorded fixture"
        : "Watchlist fallback";

  return (
    <article className={cardClass}>
      <div className="event-head">
        <div className="event-identity">
          <div className="event-title-row">
            <h2 className="event-symbol">{event.symbol}</h2>
            {activeWarning ? (
              <span className="badge badge-amber">
                <span className="dot dot-amber" />
                Market Warning
              </span>
            ) : market?.warningStatus === "indeterminate" ? (
              <span className="badge badge-amber">
                <span className="dot dot-amber" />
                Warning Indeterminate
              </span>
            ) : null}
            <span className={`badge badge-${status.tone}`}>{status.label}</span>
          </div>
          <div className="event-links">
            <span>
              Escrow:{" "}
              <a
                className="solscan-link mono"
                href={solscanAccountUrl(event.escrow)}
                target="_blank"
                rel="noopener noreferrer"
                title={event.escrow}
              >
                {shortenAddress(event.escrow)} ↗
              </a>
            </span>
            <span>·</span>
            <span>
              Mint:{" "}
              <a
                className="solscan-link mono"
                href={solscanTokenUrl(event.mint)}
                target="_blank"
                rel="noopener noreferrer"
                title={event.mint}
              >
                {shortenAddress(event.mint)} ↗
              </a>
            </span>
          </div>
        </div>

        <div className="event-schedule-summary">
          <div className="event-amount mono" title={`${event.amount} ${event.symbol}`}>
            {formatTokenAmount(event.amount)} {event.symbol}
          </div>
          <div className="event-cliff-time mono">
            Cliff: {formatUtcTimestamp(event.scheduledAt)} ({formatAge(event.scheduledAt, referenceIso)})
          </div>
          <div className="event-cliff-time mono">
            Schedule verified:{" "}
            {event.scheduleVerifiedAt
              ? `${formatUtcTimestamp(event.scheduleVerifiedAt)} · ${scheduleSourceLabel}`
              : `Unverified · ${scheduleSourceLabel}`}
          </div>
        </div>
      </div>

      {market ? (
        <div className="market-strip">
          <div className="market-head">
            <span className="market-label">CoinGecko On-Chain Market Context</span>
            <div className="market-head-meta">
              {event.marketState === "stale" ? (
                <span className="badge badge-amber">Stale Snapshot · Preserved</span>
              ) : null}
              <span className="mono banner-meta">
                Snapshot: {formatUtcTimestamp(market.at)} ({formatAge(market.at, referenceIso)})
              </span>
              <a
                className="cg-attr"
                href="https://www.coingecko.com/en/api"
                target="_blank"
                rel="noopener noreferrer"
              >
                Data powered by CoinGecko ↗
              </a>
            </div>
          </div>

          <div className="market-grid">
            <div className={`metric-cell ${activeWarning ? "metric-cell-alert" : ""}`}>
              <span className="metric-name">Est. Unlock Value</span>
              <span className="metric-val mono">{formatUsd(market.estimatedUsd)}</span>
              <span className="metric-note">
                {market.estimatedUsd >= 1000 ? "Above $1,000 floor" : "Below $1,000 floor"}
              </span>
            </div>

            <div className="metric-cell">
              <span className="metric-name">Token Price</span>
              <span className="metric-val mono">{formatPriceUsd(market.priceUsd)}</span>
              <span className="metric-note">Spot at snapshot</span>
            </div>

            <div className={`metric-cell ${hitsReserve && activeWarning ? "metric-cell-alert" : ""}`}>
              <span className="metric-name">Aggregate DEX Reserves</span>
              <span className="metric-val mono">
                {market.reserveUsd === null ? "Unavailable" : formatUsd(market.reserveUsd)}
              </span>
              <span className={`metric-note mono ${hitsReserve && activeWarning ? "metric-note-warn" : ""}`}>
                {market.reserveUsd === null
                  ? "Reserves unavailable from CoinGecko"
                  : reserveRatio
                    ? `${reserveRatio} of reserves (limit ≥ 0.50×)`
                    : "Reported as $0 (ratio undefined)"}
              </span>
            </div>

            <div className={`metric-cell ${hitsVolume && activeWarning ? "metric-cell-alert" : ""}`}>
              <span className="metric-name">24h Reported Volume</span>
              <span className="metric-val mono">
                {market.volumeUsd === null ? "Unavailable" : formatUsd(market.volumeUsd)}
              </span>
              <span className={`metric-note mono ${hitsVolume && activeWarning ? "metric-note-warn" : ""}`}>
                {market.volumeUsd === null
                  ? "24h volume unavailable from CoinGecko"
                  : volumeRatio
                    ? `${volumeRatio} of 24h turnover (limit ≥ 1.00×)`
                    : "Reported as $0 (ratio undefined)"}
              </span>
            </div>
          </div>

          {activeWarning ? (
            <div className="warning-reason">
              <strong>Policy Trigger:</strong>
              <span>
                Estimated value {formatUsd(market.estimatedUsd)} ≥ $1,000
                {hitsReserve && reserveRatio ? ` · ${reserveRatio} DEX reserves (≥ 0.50×)` : ""}
                {hitsVolume && volumeRatio ? ` · ${volumeRatio} 24h volume (≥ 1.00×)` : ""}.
                {market.reserveLeg === "missing" || market.reserveLeg === "zero_denominator"
                  ? " DEX reserve leg unavailable or $0; triggered independently on 24h volume."
                  : market.volumeLeg === "missing" || market.volumeLeg === "zero_denominator"
                    ? " 24h volume leg unavailable or $0; triggered independently on DEX reserves."
                    : ""}{" "}
                Scale indicator only — not a price forecast.
              </span>
            </div>
          ) : market.warningStatus === "indeterminate" ? (
            <div className="warning-reason">
              <strong>Warning Indeterminate:</strong>
              <span>
                Estimated value {formatUsd(market.estimatedUsd)} ≥ $1,000, but a missing or $0
                denominator prevents ruling out an alert across both liquidity legs.
              </span>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="market-missing">
          <span>
            {isReplay
              ? "No contemporaneous CoinGecko snapshot attached — historical replay is never priced with current spot data."
              : "CoinGecko market snapshot unavailable — omitted rather than estimated or zero-filled."}
          </span>
          <span className="badge badge-slate">Unpriced</span>
        </div>
      )}

      <div className="stages-grid">
        {/* Stage 1: Schedule */}
        <section className="stage-box stage-box-confirmed">
          <div className="stage-top">
            <span className="stage-num">Stage 1 · Schedule</span>
            <span className="badge badge-sky">Streamflow</span>
          </div>
          <div className="stage-main mono" title={event.amount}>
            {formatTokenAmount(event.amount)} {event.symbol}
          </div>
          <div className="stage-rows">
            <div className="stage-row">
              <span className="stage-key">Cliff Time</span>
              <span className="stage-val mono">{formatShortUtc(event.scheduledAt)}</span>
            </div>
            <div className="stage-row">
              <span className="stage-key">Escrow</span>
              <a
                className="solscan-link mono"
                href={solscanAccountUrl(event.escrow)}
                target="_blank"
                rel="noopener noreferrer"
                title={event.escrow}
              >
                {shortenAddress(event.escrow)} ↗
              </a>
            </div>
            <div className="stage-row">
              <span className="stage-key">Event ID</span>
              <span className="stage-val mono" title={event.id}>
                {shortenAddress(event.escrow, 4, 4)}:{event.scheduledAt.slice(0, 10)}
              </span>
            </div>
          </div>
          <a
            className="receipt-btn"
            href={solscanAccountUrl(event.escrow)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>Inspect Escrow on Solscan</span>
            <span className="mono">{shortenAddress(event.escrow, 4, 4)} ↗</span>
          </a>
        </section>

        {/* Stage 2: Withdrawal */}
        <section
          className={
            event.withdrawal
              ? "stage-box stage-box-confirmed"
              : event.evidenceState === "unavailable" || event.evidenceState === "incomplete_history"
                ? "stage-box stage-box-unavailable"
                : "stage-box"
          }
        >
          <div className="stage-top">
            <span className="stage-num">Stage 2 · Withdrawal</span>
            {event.withdrawal ? (
              <span className="badge badge-sky">Confirmed Tx</span>
            ) : event.evidenceState === "incomplete_history" ? (
              <span className="badge badge-amber">History Incomplete</span>
            ) : event.evidenceState === "unavailable" ? (
              <span className="badge badge-amber">Unavailable</span>
            ) : (
              <span className="badge badge-slate">Awaiting</span>
            )}
          </div>

          {event.withdrawal ? (
            <>
              <div className="stage-main mono" title={event.withdrawal.amount}>
                {formatTokenAmount(event.withdrawal.amount)} {event.symbol}
              </div>
              <div className="stage-rows">
                <div className="stage-row">
                  <span className="stage-key">Block Time</span>
                  <span className="stage-val mono">
                    {formatShortUtc(event.withdrawal.at)}
                    {withdrawalDelta ? ` (${withdrawalDelta})` : ""}
                  </span>
                </div>
                <div className="stage-row">
                  <span className="stage-key">Recipient ATA</span>
                  <a
                    className="solscan-link mono"
                    href={solscanAccountUrl(event.withdrawal.tokenAccount)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={event.withdrawal.tokenAccount}
                  >
                    {shortenAddress(event.withdrawal.tokenAccount)} ↗
                  </a>
                </div>
              </div>
              <a
                className="receipt-btn"
                href={solscanTxUrl(event.withdrawal.signature)}
                target="_blank"
                rel="noopener noreferrer"
                title={event.withdrawal.signature}
              >
                <span>Withdrawal Receipt</span>
                <span className="mono">{shortenAddress(event.withdrawal.signature, 6, 4)} ↗</span>
              </a>
            </>
          ) : (
            <p className="stage-empty">
              {event.evidenceState === "incomplete_history"
                ? "Incomplete RPC transaction history cannot establish that no withdrawal occurred. Claim status remains unknown."
                : event.evidenceState === "unavailable"
                  ? "Confirmed transaction history could not be fetched from RPC. Claim status remains unknown."
                  : cliffInFuture
                    ? "Cliff has not arrived yet. Monitoring begins automatically once the schedule timestamp passes."
                    : "Cliff reached; no confirmed Streamflow withdrawal receipt has been observed at this clock."}
            </p>
          )}
        </section>

        {/* Stage 3: Post-Withdrawal Movement / Relock */}
        <section
          className={
            event.movement
              ? event.movement.kind === "new_lock"
                ? "stage-box stage-box-relock"
                : "stage-box stage-box-transfer"
              : event.evidenceState === "unavailable" || event.evidenceState === "incomplete_history"
                ? "stage-box stage-box-unavailable"
                : "stage-box"
          }
        >
          <div className="stage-top">
            <span className="stage-num">Stage 3 · Post-Claim</span>
            {event.movement ? (
              event.movement.kind === "new_lock" ? (
                <span className="badge badge-emerald">New Lock</span>
              ) : (
                <span className="badge badge-amber">Transfer</span>
              )
            ) : event.evidenceState === "incomplete_history" ? (
              <span className="badge badge-amber">History Incomplete</span>
            ) : event.evidenceState === "unavailable" ? (
              <span className="badge badge-amber">Unknown</span>
            ) : (
              <span className="badge badge-slate">
                {event.withdrawal ? "Monitoring" : "Pending Claim"}
              </span>
            )}
          </div>

          {event.movement ? (
            <>
              <div className="stage-main mono" title={event.movement.amount}>
                {formatTokenAmount(event.movement.amount)} {event.symbol}
              </div>
              <div className="stage-rows">
                <div className="stage-row">
                  <span className="stage-key">Outcome</span>
                  <span className="stage-val">
                    {event.movement.kind === "new_lock"
                      ? `New Streamflow Escrow${relockShare ? ` (equivalent to ${relockShare} of the claim amount)` : ""}`
                      : `Same-Mint Debit${relockShare ? ` (equivalent to ${relockShare} of the claim amount)` : ""}`}
                  </span>
                </div>
                <div className="stage-row">
                  <span className="stage-key">Block Time</span>
                  <span className="stage-val mono">
                    {formatShortUtc(event.movement.at)}
                    {movementDelta ? ` (${movementDelta})` : ""}
                  </span>
                </div>
                <div className="stage-row">
                  <span className="stage-key">
                    {event.movement.kind === "new_lock" ? "New Escrow" : "Destination"}
                  </span>
                  <a
                    className="solscan-link mono"
                    href={solscanAccountUrl(event.movement.destination)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={event.movement.destination}
                  >
                    {shortenAddress(event.movement.destination)} ↗
                  </a>
                </div>
              </div>
              <a
                className={
                  event.movement.kind === "new_lock"
                    ? "receipt-btn receipt-btn-emerald"
                    : "receipt-btn"
                }
                href={solscanTxUrl(event.movement.signature)}
                target="_blank"
                rel="noopener noreferrer"
                title={event.movement.signature}
              >
                <span>
                  {event.movement.kind === "new_lock" ? "Relock Tx Receipt" : "Transfer Tx Receipt"}
                </span>
                <span className="mono">{shortenAddress(event.movement.signature, 6, 4)} ↗</span>
              </a>
            </>
          ) : (
            <p className="stage-empty">
              {event.evidenceState === "incomplete_history"
                ? "Incomplete RPC transaction history cannot establish that no post-claim debit occurred. Post-withdrawal movement remains unknown."
                : event.evidenceState === "unavailable"
                  ? "Transaction history unavailable. Post-withdrawal intent, sales, and relocks remain unknown."
                  : event.withdrawal && event.evidenceState === "checked"
                    ? "Recipient token account checked; no matching same-mint debit with instruction and balance agreement yet."
                    : event.withdrawal
                      ? "Withdrawal confirmed. Watching the recipient token account for the next verified same-mint debit."
                      : "Follow-up activates after a confirmed withdrawal establishes the recipient token account."}
            </p>
          )}
        </section>
      </div>
    </article>
  );
}

export function RadarDashboard({
  liveFeed,
  replayFeed,
  initialMode,
  renderedAt,
}: {
  liveFeed: Feed;
  replayFeed: Feed;
  initialMode: ViewMode;
  renderedAt: string;
}) {
  const [viewMode, setViewMode] = useState<ViewMode>(initialMode);
  const replaySteps = useMemo(() => buildReplaySteps(replayFeed.events), [replayFeed.events]);
  const [stepIndex, setStepIndex] = useState<number>(0);

  const clampedStepIndex = Math.min(stepIndex, Math.max(0, replaySteps.length - 1));
  const currentStep = replaySteps[clampedStepIndex];

  const activeFeed = useMemo(() => {
    if (viewMode === "live") return liveFeed;
    if (!currentStep) return replayFeed;
    return projectFeedAtClock(replayFeed, currentStep.clockMs);
  }, [viewMode, liveFeed, replayFeed, currentStep]);

  const activeEvents = activeFeed.events;
  const activeUpdates = activeFeed.updates ?? [];

  const referenceIso =
    viewMode === "replay"
      ? (currentStep?.at ?? replayFeed.checkedAt)
      : renderedAt;

  const warningCount = activeEvents.filter((event) =>
    isActiveWarning(event, referenceIso),
  ).length;
  const receiptCount = activeEvents.reduce(
    (sum, event) => sum + (event.withdrawal ? 1 : 0) + (event.movement ? 1 : 0),
    0,
  );

  const run = liveFeed.run;
  const degradedSources: { label: string; lastOkAt?: string }[] = [];
  if (run?.solana.status === "error" || run?.solana.status === "partial") {
    degradedSources.push({
      label: `Solana RPC (${run.solana.error ?? run.solana.status})`,
      lastOkAt: run.solana.lastOkAt,
    });
  }
  if (run?.coingecko.status === "error" || run?.coingecko.status === "partial") {
    degradedSources.push({
      label: `CoinGecko Pro On-Chain (${run.coingecko.error ?? run.coingecko.status})`,
      lastOkAt: run.coingecko.lastOkAt,
    });
  }

  function switchMode(nextMode: ViewMode) {
    setViewMode(nextMode);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("mode", nextMode);
      window.history.replaceState(null, "", url.toString());
    }
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <span className="brand-dot" />
          </div>
          <div>
            <h1 className="brand-title">Unlock Radar</h1>
            <p className="brand-subtitle">
              Solana Streamflow Cliff Warnings &amp; Transaction-Backed Post-Claim Evidence
            </p>
          </div>
        </div>

        <div className="topbar-controls">
          <div className="mode-toggle" role="tablist" aria-label="Feed mode">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "live"}
              className={`mode-btn ${viewMode === "live" ? "active" : ""}`}
              onClick={() => switchMode("live")}
            >
              <span
                className={`dot ${liveFeed.mode === "live" ? "dot-emerald" : "dot-amber"}`}
              />
              <span>{liveFeed.mode === "live" ? "Live Feed" : "Live (Cached)"}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "replay"}
              className={`mode-btn ${viewMode === "replay" ? "active" : ""}`}
              onClick={() => switchMode("replay")}
            >
              <span className="dot dot-sky" />
              <span>Recorded Replay</span>
            </button>
          </div>

          {viewMode === "live" ? (
            <span className={`badge ${liveFeed.mode === "live" ? "badge-emerald" : "badge-amber"}`}>
              <span className={`dot ${liveFeed.mode === "live" ? "dot-emerald" : "dot-amber"}`} />
              {liveFeed.mode === "live" ? "Live Snapshot" : "Cached Fallback"}
            </span>
          ) : (
            <span className="badge badge-sky">
              <span className="dot dot-sky" />
              Replay Clock · 0 API Calls
            </span>
          )}
        </div>
      </header>

      {/* Mode Banner */}
      {viewMode === "live" && liveFeed.mode === "cached" ? (
        <section className="banner banner-amber" aria-live="polite">
          <div className="banner-text">
            <span className="badge badge-amber">Stale / Cached Fallback</span>
            <span>
              Showing the last timestamped snapshot from{" "}
              <strong className="mono">{formatUtcTimestamp(liveFeed.checkedAt)}</strong> (
              {formatAge(liveFeed.checkedAt, renderedAt)}). No live figures are fabricated when
              scheduled storage or upstream APIs are unavailable.
            </span>
          </div>
          <button
            type="button"
            className="inline-action"
            onClick={() => switchMode("replay")}
          >
            Step Through NEET Replay →
          </button>
        </section>
      ) : viewMode === "live" ? (
        <section className="banner banner-emerald" aria-live="polite">
          <div className="banner-text">
            <span className="badge badge-emerald">Live Scheduled Run</span>
            <span>
              Last verified refresh:{" "}
              <strong className="mono">{formatUtcTimestamp(liveFeed.checkedAt)}</strong> (
              {formatAge(liveFeed.checkedAt, renderedAt)}). Scheduled worker cadence delays are
              shown verbatim via source timestamps.
            </span>
          </div>
          <button
            type="button"
            className="inline-action"
            onClick={() => switchMode("replay")}
          >
            Open NEET Replay →
          </button>
        </section>
      ) : null}

      {/* Degraded Source Alert Banner */}
      {viewMode === "live" && degradedSources.length > 0 ? (
        <section className="banner banner-amber" aria-live="polite">
          <div className="banner-text">
            <span className="badge badge-amber">Upstream Degraded</span>
            <span>
              Degraded source{degradedSources.length > 1 ? "s" : ""}:{" "}
              <strong className="mono">
                {degradedSources
                  .map(
                    (source) =>
                      `${source.label} — last OK ${
                        source.lastOkAt
                          ? `${formatUtcTimestamp(source.lastOkAt)} (${formatAge(source.lastOkAt, renderedAt)})`
                          : "no prior OK run"
                      }`,
                  )
                  .join(" · ")}
              </strong>
              {liveFeed.lastAttemptAt
                ? ` · Last attempt ${formatUtcTimestamp(liveFeed.lastAttemptAt)}`
                : ""}
              .
            </span>
          </div>
        </section>
      ) : null}

      {/* KPI Strip */}
      <section className="kpi-grid" aria-label="Feed summary">
        <div className="kpi-card">
          <span className="kpi-label">
            {viewMode === "replay" ? "Simulated Replay Clock" : "Last Verified Snapshot"}
          </span>
          <span className="kpi-value mono">
            {viewMode === "replay"
              ? formatShortUtc(currentStep?.at ?? replayFeed.checkedAt)
              : formatShortUtc(liveFeed.checkedAt)}
          </span>
          <span className="kpi-sub">
            {viewMode === "replay"
              ? `Step ${clampedStepIndex + 1} of ${Math.max(1, replaySteps.length)} · Recorded NEET bundle`
              : `${liveFeed.mode === "live" ? "Fresh snapshot" : "Cached snapshot"} · ${formatAge(liveFeed.checkedAt, renderedAt)}`}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Watched Escrows</span>
          <span className="kpi-value mono">{activeEvents.length}</span>
          <span className="kpi-sub">Explicit Streamflow watchlist</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Active Market Warnings</span>
          <span className="kpi-value mono">{warningCount}</span>
          <span className="kpi-sub">≥ $1k &amp; ≥ 0.5× reserves or ≥ 1× vol</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Verified Tx Receipts</span>
          <span className="kpi-value mono">{receiptCount}</span>
          <span className="kpi-sub">Instruction + balance delta matched</span>
        </div>
      </section>

      {/* Coverage & Source Health Strip (Live Mode) */}
      {viewMode === "live" ? (
        <section className="telemetry-strip" aria-label="Coverage and source health">
          <div className="telemetry-item">
            <div className="telemetry-top">
              <span className="telemetry-label">Coverage</span>
              <span className="badge badge-sky">Fixed Watchlist</span>
            </div>
            <div className="telemetry-val mono">
              {run
                ? `${run.schedulesLoaded}/${run.watchlistTotal} Streamflow escrows decoded · ${run.upcomingPriced} upcoming priced`
                : `${activeEvents.length}/${activeEvents.length} Streamflow escrows · snapshot loaded`}
            </div>
            <span className="telemetry-sub">Fixed watchlist · past cliffs omit current spot pricing</span>
          </div>

          <div className="telemetry-item">
            <div className="telemetry-top">
              <span className="telemetry-label">Solana RPC (Helius)</span>
              {run ? (
                <span className={`badge badge-${healthBadge(run.solana).tone}`}>
                  {healthBadge(run.solana).label}
                </span>
              ) : (
                <span className="badge badge-slate">Snapshot</span>
              )}
            </div>
            <div className="telemetry-val mono">
              {run?.solana.lastOkAt
                ? `${formatShortUtc(run.solana.lastOkAt)} (${formatAge(run.solana.lastOkAt, renderedAt)})`
                : formatShortUtc(liveFeed.checkedAt)}
            </div>
            <span className="telemetry-sub">
              {run?.solana.error ?? "Schedule decode & confirmed jsonParsed receipts"}
            </span>
          </div>

          <div className="telemetry-item">
            <div className="telemetry-top">
              <span className="telemetry-label">CoinGecko Pro On-Chain</span>
              {run ? (
                <span className={`badge badge-${healthBadge(run.coingecko).tone}`}>
                  {healthBadge(run.coingecko).label}
                </span>
              ) : (
                <span className="badge badge-slate">Snapshot</span>
              )}
            </div>
            <div className="telemetry-val mono">
              {run?.coingecko.lastOkAt
                ? `${formatShortUtc(run.coingecko.lastOkAt)} (${formatAge(run.coingecko.lastOkAt, renderedAt)})`
                : formatShortUtc(liveFeed.checkedAt)}
            </div>
            <span className="telemetry-sub">
              {run?.coingecko.error ?? "Token price, aggregate DEX reserves & 24h volume"}
            </span>
          </div>

          <div className="telemetry-item">
            <div className="telemetry-top">
              <span className="telemetry-label">Worker Cadence &amp; Dedupe</span>
              <span className="badge badge-emerald">Hourly :17 UTC</span>
            </div>
            <div className="telemetry-val mono">
              {run
                ? `Run #${run.runNumber} · +${run.newUpdates} new / ${run.suppressedDuplicates} suppressed`
                : `${activeUpdates.length} persisted states`}
            </div>
            <span className="telemetry-sub">
              Upserted by (escrow:cliff, state) on each scheduled run
            </span>
          </div>
        </section>
      ) : null}

      {/* Replay Step Controls */}
      {viewMode === "replay" && replaySteps.length > 0 ? (
        <section className="replay-panel" aria-label="Replay clock controls">
          <div className="replay-header">
            <div className="replay-title-group">
              <span className="replay-heading">Deterministic Evidence Replay</span>
              <span className="replay-clock mono">
                Clock: {formatUtcTimestamp(currentStep.at)}
              </span>
            </div>

            <div className="replay-nav">
              <button
                type="button"
                className="ctrl-btn"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                disabled={clampedStepIndex === 0}
              >
                ← Prev
              </button>
              <button
                type="button"
                className="ctrl-btn ctrl-btn-primary"
                onClick={() =>
                  setStepIndex((i) => Math.min(replaySteps.length - 1, i + 1))
                }
                disabled={clampedStepIndex >= replaySteps.length - 1}
              >
                Next Step →
              </button>
              <button
                type="button"
                className="ctrl-btn"
                onClick={() => setStepIndex(0)}
                disabled={clampedStepIndex === 0}
              >
                Reset
              </button>
            </div>
          </div>

          <div className="replay-steps">
            {replaySteps.map((step, index) => {
              const isCurrent = index === clampedStepIndex;
              const isReached = index < clampedStepIndex;
              return (
                <button
                  key={step.id}
                  type="button"
                  aria-current={isCurrent ? "step" : undefined}
                  className={`step-pill ${isCurrent ? "current" : isReached ? "reached" : ""}`}
                  onClick={() => setStepIndex(index)}
                >
                  <div className="step-pill-top">
                    <span>{step.label}</span>
                    <span
                      className={`dot ${
                        isCurrent ? "dot-sky" : isReached ? "dot-emerald" : "dot-slate"
                      }`}
                    />
                  </div>
                  <div className="step-pill-time mono">{formatShortUtc(step.at)}</div>
                  <div className="step-pill-desc">{step.description}</div>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Evidence Feed */}
      <section className="feed-list" aria-label="Unlock evidence feed">
        {activeEvents.length > 0 ? (
          activeEvents.map((event) => (
            <EventCard
              key={event.id}
              event={event}
              referenceIso={referenceIso}
              isReplay={viewMode === "replay"}
            />
          ))
        ) : (
          <div className="empty-card">
            <strong>No events available in the current feed snapshot.</strong>
            <span className="banner-meta">
              Switch to Recorded Replay to inspect verified historical Streamflow receipts offline.
            </span>
            <button
              type="button"
              className="inline-action"
              onClick={() => switchMode("replay")}
            >
              Open Recorded Replay
            </button>
          </div>
        )}
      </section>

      {/* Persisted Event-State Update Log */}
      <section className="updates-panel" aria-label="Persisted event-state updates">
        <div className="updates-head">
          <div className="updates-title-row">
            <h2 className="updates-title">Persisted Event-State Updates</h2>
            <span className="badge badge-sky mono">{activeUpdates.length} unique states</span>
            {viewMode === "live" && run ? (
              <span className="badge badge-slate mono">
                Latest run: +{run.newUpdates} new · {run.suppressedDuplicates} duplicates suppressed
              </span>
            ) : null}
          </div>
          <p className="updates-subtitle">
            Upserted by <span className="mono">(escrow:cliff, state)</span>. Rerunning the worker
            checks for new receipts without duplicating existing feed entries.
          </p>
        </div>

        {activeUpdates.length > 0 ? (
          <div className="updates-list">
            {activeUpdates.map((update) => {
              const meta = UPDATE_STATE_META[update.state];
              return (
                <div key={update.id} className="update-row">
                  <div className="update-meta">
                    <span className="update-time mono">{formatShortUtc(update.at)}</span>
                    <span className="update-symbol">{update.symbol}</span>
                    <span className={`badge badge-${meta.tone}`}>{meta.label}</span>
                  </div>
                  <p className="update-summary">{update.summary}</p>
                  <div className="update-link-cell">
                    {update.txSignature ? (
                      <a
                        className="solscan-link mono"
                        href={solscanTxUrl(update.txSignature)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={update.txSignature}
                      >
                        {shortenAddress(update.txSignature, 6, 4)} ↗
                      </a>
                    ) : (
                      <span className="update-no-tx mono">Schedule / Market</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="update-empty">No persisted event-state updates in this snapshot.</div>
        )}
      </section>

      {/* Policy & Verification Footer */}
      <footer className="policy-grid" aria-label="Methodology and alert policy">
        <div className="policy-card">
          <h3 className="policy-title">Warning Threshold Policy</h3>
          <p className="policy-copy">
            Flags a warning only when CoinGecko estimated unlock value is at least{" "}
            <strong className="mono">$1,000</strong> and reaches either{" "}
            <strong className="mono">≥ 50%</strong> of aggregate DEX reserves or{" "}
            <strong className="mono">≥ 1.0×</strong> reported 24-hour turnover. Ratios are scale
            indicators, not price predictions.
          </p>
        </div>

        <div className="policy-card">
          <h3 className="policy-title">Receipt Verification Standard</h3>
          <p className="policy-copy">
            Same-mint withdrawals and post-claim debits are recorded only when parsed SPL token
            instructions agree with exact pre/post token balance deltas. A relock label requires a
            verified Streamflow <span className="mono">create</span> escrow deposit.
          </p>
        </div>

        <div className="policy-card">
          <h3 className="policy-title">Explicit Unknown Boundaries</h3>
          <p className="policy-copy">
            Missing RPC history, stale snapshots, wallet-wide transfers outside the recipient token
            account, and unverified sales remain explicitly labeled unknown or unavailable — never
            filled with synthetic values.
          </p>
        </div>
      </footer>

      <div className="footer-note">
        <span>
          Market context:{" "}
          <a
            className="cg-attr"
            href="https://www.coingecko.com/en/api"
            target="_blank"
            rel="noopener noreferrer"
          >
            Data powered by CoinGecko ↗
          </a>
        </span>
        <span>·</span>
        <span>On-chain receipts verified from Solana mainnet finalized JSON-RPC</span>
      </div>
    </main>
  );
}
