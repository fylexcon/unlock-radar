"use client";


import { Scope } from "./scope";
import { scopeSignals } from "./scope-data";
import { Brand, CoinGeckoBadge } from "./brand";

import "./dashboard.css";
import { AgentVerdict } from "./agent-trace";
import { eventInput, groupInput, isDecidable, reasonAbout } from "../lib/reasoning";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";

import { healthySnapshot, MAX_SNAPSHOT_AGE_MS, snapshotMode, summarizeScheduler } from "../lib/cadence";
import type { Feed, RadarEvent } from "../lib/feed";
import {
  formatLiquidityLine,
  formatSimultaneousCliffLabel,
  groupRankedEvents,
  groupSimultaneousCliffs,
  type CliffGroup,
} from "../lib/ranking";
import {
  buildReplaySteps,
  deriveEventBadge,
  isActiveWarning,
  projectFeedAtClock,
  type ReplayStep,
} from "../lib/state";
import type { EventStateKey, SourceHealth } from "../lib/types";
import { isThinPool, THIN_POOL_RESERVE_USD } from "../lib/watchlist";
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

const FEED_PAGE_SIZE = 10;

const UPDATE_STATE_META: Record<
  EventStateKey,
  { label: string; tone: "amber" | "slate" | "sky" | "emerald" }
> = {
  warning: { label: "Market Warning", tone: "amber" },
  scheduled: { label: "Cliff Scheduled", tone: "slate" },
  withdrawn: { label: "Withdrawal Confirmed", tone: "emerald" },
  new_lock: { label: "Relock Confirmed", tone: "emerald" },
  transfer: { label: "Transfer Confirmed", tone: "emerald" },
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

function subtractDecimalStrings(totalRaw: string, partRaw: string): string | null {
  const parse = (value: string) => {
    const trimmed = value.trim();
    if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
    const [whole, frac = ""] = trimmed.split(".");
    return { whole, frac };
  };
  const total = parse(totalRaw);
  const part = parse(partRaw);
  if (!total || !part) return null;
  const scale = Math.max(total.frac.length, part.frac.length);
  const totalInt = BigInt(total.whole + total.frac.padEnd(scale, "0"));
  const partInt = BigInt(part.whole + part.frac.padEnd(scale, "0"));
  const diff = totalInt - partInt;
  if (diff < 0n) return null;
  if (scale === 0) return diff.toString();
  const digits = diff.toString().padStart(scale + 1, "0");
  const whole = digits.slice(0, -scale);
  const frac = digits.slice(-scale).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

function computeSharePercent(partRaw: string, totalRaw: string): number | null {
  const part = Number(partRaw);
  const total = Number(totalRaw);
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return null;
  return Math.max(0, Math.min(100, (part / total) * 100));
}

function getStepCardDisplay(step: ReplayStep, index: number, current: number, event?: RadarEvent) {
  const locked = index > current;
  const pending = step.stage === "withdrawal" ? "Withdrawal check" : "Next movement";
  return {
    isCurrent: index === current,
    isReached: index < current,
    isRelock: !locked && step.stage === "movement" && event?.movement?.kind === "new_lock",
    stateTag: locked ? (index === current + 1 ? "Up next" : "Pending") : index === current ? "Active" : "Verified",
    title: locked ? pending : step.label.replace(/^\d+\.\s*/, ""),
    timeText: locked ? step.stage === "withdrawal" ? "Was the grant claimed?" : "Where did the tokens go?" : formatShortUtc(step.at),
  };
}

function ReplayWalkthrough({
  replaySteps,
  clampedStepIndex,
  currentStep,
  spotlightEvent,
  referenceIso,
  onSelectStep,
  onPrev,
  onNext,
  onReset,
}: {
  replaySteps: ReplayStep[];
  clampedStepIndex: number;
  currentStep: ReplayStep;
  spotlightEvent: RadarEvent | undefined;
  referenceIso: string;
  onSelectStep: (index: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onReset: () => void;
}) {
  const [playing, setPlaying] = useState(false);
  const stepRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const isFinalStep = clampedStepIndex >= replaySteps.length - 1;

  useEffect(() => {
    if (!playing || isFinalStep) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => setPlaying(false);
    if (reduced.matches) return stop();
    const timer = window.setTimeout(() => {
      onSelectStep(clampedStepIndex + 1);
      if (clampedStepIndex + 2 === replaySteps.length) stop();
    }, 3500);
    reduced.addEventListener("change", stop);
    return () => {
      window.clearTimeout(timer);
      reduced.removeEventListener("change", stop);
    };
  }, [playing, clampedStepIndex, isFinalStep, onSelectStep, replaySteps.length]);

  function handleStepKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let targetIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      targetIndex = Math.min(replaySteps.length - 1, index + 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      targetIndex = Math.max(0, index - 1);
    } else if (event.key === "Home") {
      targetIndex = 0;
    } else if (event.key === "End") {
      targetIndex = replaySteps.length - 1;
    }
    if (targetIndex !== null) {
      event.preventDefault();
      if (targetIndex === index) return;
      setPlaying(false);
      onSelectStep(targetIndex);
      stepRefs.current[targetIndex]?.focus();
    }
  }

  const badge = spotlightEvent ? deriveEventBadge(spotlightEvent, referenceIso) : null;
  const withdrawal = spotlightEvent?.withdrawal;
  const movement = spotlightEvent?.movement;
  const withdrawalDelta =
    spotlightEvent && withdrawal
      ? formatDurationBetween(spotlightEvent.scheduledAt, withdrawal.at)
      : null;
  const movementDelta =
    withdrawal && movement ? formatDurationBetween(withdrawal.at, movement.at) : null;

  const isMovementStage = currentStep.stage === "movement" && Boolean(withdrawal && movement);
  const isWithdrawalStage = currentStep.stage === "withdrawal" && Boolean(withdrawal);
  const isRelockOutcome = isMovementStage && movement?.kind === "new_lock";

  const movementShare =
    isMovementStage && withdrawal && movement
      ? formatPercentShare(movement.amount, withdrawal.amount)
      : null;
  const movementPct =
    isMovementStage && withdrawal && movement
      ? computeSharePercent(movement.amount, withdrawal.amount)
      : null;
  const remainderRaw =
    isMovementStage && withdrawal && movement
      ? subtractDecimalStrings(withdrawal.amount, movement.amount)
      : null;
  const remainderShare =
    remainderRaw !== null && withdrawal
      ? formatPercentShare(remainderRaw, withdrawal.amount)
      : null;

  const primaryAmountRaw =
    isMovementStage && movement
      ? movement.amount
      : isWithdrawalStage && withdrawal
        ? withdrawal.amount
        : spotlightEvent?.amount;

  const spotlightToneClass = isRelockOutcome
    ? "replay-spotlight-relock"
    : isWithdrawalStage
      ? "replay-spotlight-withdrawal"
      : "replay-spotlight-schedule";

  const figureLabel = isRelockOutcome
    ? "Verified Relock Deposit"
    : isMovementStage
      ? "Verified Post-Claim Transfer"
      : isWithdrawalStage
        ? "Confirmed Claim Amount"
        : "Scheduled Cliff Amount";

  const stageSummary = isRelockOutcome
    ? currentStep.description
    : isMovementStage
      ? "The next transfer moved tokens out of the recipient account. Its purpose is unknown."
      : isWithdrawalStage
        ? "The transfer instruction and the balance change agree. The recipient received the grant."
        : "The cliff has passed. The recipient can claim the tokens, but a withdrawal is still unconfirmed.";

  const liveAnnouncement = `Step ${clampedStepIndex + 1} of ${replaySteps.length}: ${currentStep.label}. ${
    primaryAmountRaw && spotlightEvent
      ? `${formatTokenAmount(primaryAmountRaw)} ${spotlightEvent.symbol}. `
      : ""
  }${stageSummary}`;

  return (
    <section className="replay-panel" aria-label="Replay transaction walkthrough">
      <p className="sr-only" role="status" aria-atomic="true">
        {liveAnnouncement}
      </p>

      <div className="replay-header">
        <div className="replay-title-group">
          <div className="replay-title-row">
            <span className="replay-heading">
              {spotlightEvent ? `${spotlightEvent.symbol} transaction walkthrough` : "Unlock replay"}
            </span>
            <span className={`badge mono ${isRelockOutcome ? "badge-emerald" : "badge-sky"}`}>
              Step {clampedStepIndex + 1} of {replaySteps.length}
            </span>
          </div>
          <span className="replay-clock mono">
            Clock: {formatUtcTimestamp(currentStep.at)}
          </span>
        </div>

        <div className="replay-nav" role="group" aria-label="Replay clock controls">
          <button type="button" className="ctrl-btn play-btn" onClick={() => {
            if (isFinalStep) onReset();
            setPlaying(!playing);
          }}>{playing ? "Ⅱ Pause" : "▷ Play"}</button>
          <button
            type="button"
            className="ctrl-btn"
            onClick={clampedStepIndex > 0 ? () => { setPlaying(false); onPrev(); } : undefined}
            aria-disabled={clampedStepIndex === 0}
          >
            ← Prev
          </button>
          <button
            type="button"
            className="ctrl-btn ctrl-btn-primary"
            onClick={isFinalStep ? undefined : onNext}
            aria-disabled={isFinalStep}
          >
            Next Step →
          </button>
          <button
            type="button"
            className={`ctrl-btn ${isFinalStep ? "ctrl-btn-reset" : ""}`}
            onClick={clampedStepIndex > 0 ? () => { setPlaying(false); onReset(); } : undefined}
            aria-disabled={clampedStepIndex === 0}
          >
            Reset
          </button>
        </div>
      </div>

      <ol className="replay-steps" aria-label="Replay stages">
        {replaySteps.map((step, index) => {
          const card = getStepCardDisplay(step, index, clampedStepIndex, spotlightEvent);
          const connectorDone = index < clampedStepIndex;
          return (
            <li
              key={step.id}
              className={`replay-step-item ${
                card.isCurrent
                  ? "is-current"
                  : card.isReached
                    ? "is-reached"
                    : "is-locked"
              } ${connectorDone ? "is-connector-done" : ""} ${
                card.isRelock ? "is-relock" : ""
              }`}
            >
              <button
                ref={(el) => {
                  stepRefs.current[index] = el;
                }}
                type="button"
                aria-current={card.isCurrent ? "step" : undefined}
                className={`step-pill ${
                  card.isCurrent ? "current" : card.isReached ? "reached" : "unreached"
                } ${card.isRelock ? "step-pill-relock" : ""}`}
                onClick={() => { setPlaying(false); onSelectStep(index); }}
                onKeyDown={(event) => handleStepKeyDown(event, index)}
              >
                <div className="step-pill-top">
                  <span className="step-node-wrap">
                    <span className="step-node mono" aria-hidden="true">
                      {card.isReached ? "✓" : index + 1}
                    </span>
                    <span className="step-pill-title">{card.title}</span>
                  </span>
                  <span
                    className={`step-state-chip ${
                      card.isCurrent
                        ? card.isRelock
                          ? "step-state-emerald"
                          : "step-state-sky"
                        : card.isReached
                          ? "step-state-emerald"
                          : "step-state-slate"
                    }`}
                  >
                    {card.stateTag}
                  </span>
                </div>
                <div className="step-pill-time mono">{card.timeText}</div>
              </button>
            </li>
          );
        })}
      </ol>

      {spotlightEvent ? (
        <div key={currentStep.id} className={`replay-spotlight ${spotlightToneClass}`}>
          <div className="spotlight-top">
            <div className="spotlight-badges">
              <span className="spotlight-stage-tag mono">
                Stage {clampedStepIndex + 1} of {replaySteps.length}
              </span>
              {badge ? (
                <span className={`badge badge-${badge.tone}`}>{badge.label}</span>
              ) : null}
              {isWithdrawalStage && withdrawalDelta ? (
                <span className="badge badge-sky mono">{withdrawalDelta} after cliff</span>
              ) : null}
              {isMovementStage && movementDelta ? (
                <span className="badge badge-emerald mono">{movementDelta} after claim</span>
              ) : null}
            </div>
            <span className="spotlight-time mono">
              {formatUtcTimestamp(currentStep.at)}
            </span>
          </div>

          <div className="spotlight-body">
            <div className="spotlight-figure">
              <span className="spotlight-figure-label">{figureLabel}</span>
              <div className="spotlight-amount-row">
                <div
                  className="spotlight-amount mono"
                  title={
                    primaryAmountRaw
                      ? `${primaryAmountRaw} ${spotlightEvent.symbol}`
                      : undefined
                  }
                >
                  {primaryAmountRaw ? formatTokenAmount(primaryAmountRaw) : "—"}{" "}
                  {spotlightEvent.symbol}
                </div>
              </div>
              <p className="spotlight-copy">{stageSummary}</p>
            </div>

            <div className="spotlight-receipts" aria-label="Verified Solscan receipts">
              {isMovementStage && movement && withdrawal ? (
                <>
                  <a
                    className={`receipt-btn spotlight-receipt-primary ${
                      movement.kind === "new_lock" ? "receipt-btn-emerald" : ""
                    }`}
                    href={solscanTxUrl(movement.signature)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={movement.signature}
                  >
                    <span>
                      {movement.kind === "new_lock"
                        ? "Relock Tx on Solscan"
                        : "Transfer Tx on Solscan"}
                    </span>
                    <span className="mono">{shortenAddress(movement.signature, 6, 4)} ↗</span>
                  </a>
                  <div className="spotlight-secondary-links">
                    <a
                      className="receipt-chip"
                      href={solscanAccountUrl(movement.destination)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={movement.destination}
                    >
                      <span>{movement.kind === "new_lock" ? "New Escrow" : "Destination"}</span>
                      <span className="mono">{shortenAddress(movement.destination, 6, 4)} ↗</span>
                    </a>
                    <a
                      className="receipt-chip"
                      href={solscanTxUrl(withdrawal.signature)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={withdrawal.signature}
                    >
                      <span>Withdrawal Tx</span>
                      <span className="mono">{shortenAddress(withdrawal.signature, 6, 4)} ↗</span>
                    </a>
                  </div>
                </>
              ) : isWithdrawalStage && withdrawal ? (
                <>
                  <a
                    className="receipt-btn spotlight-receipt-primary"
                    href={solscanTxUrl(withdrawal.signature)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={withdrawal.signature}
                  >
                    <span>Withdrawal Tx on Solscan</span>
                    <span className="mono">{shortenAddress(withdrawal.signature, 6, 4)} ↗</span>
                  </a>
                  <div className="spotlight-secondary-links">
                    <a
                      className="receipt-chip"
                      href={solscanAccountUrl(withdrawal.tokenAccount)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={withdrawal.tokenAccount}
                    >
                      <span>Recipient ATA</span>
                      <span className="mono">
                        {shortenAddress(withdrawal.tokenAccount, 6, 4)} ↗
                      </span>
                    </a>
                    <a
                      className="receipt-chip"
                      href={solscanAccountUrl(spotlightEvent.escrow)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={spotlightEvent.escrow}
                    >
                      <span>Escrow</span>
                      <span className="mono">{shortenAddress(spotlightEvent.escrow, 6, 4)} ↗</span>
                    </a>
                  </div>
                </>
              ) : (
                <>
                  <a
                    className="receipt-btn spotlight-receipt-primary"
                    href={solscanAccountUrl(spotlightEvent.escrow)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={spotlightEvent.escrow}
                  >
                    <span>Inspect Escrow on Solscan</span>
                    <span className="mono">{shortenAddress(spotlightEvent.escrow, 6, 4)} ↗</span>
                  </a>
                  <div className="spotlight-secondary-links">
                    <a
                      className="receipt-chip"
                      href={solscanTokenUrl(spotlightEvent.mint)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={spotlightEvent.mint}
                    >
                      <span>Token Mint</span>
                      <span className="mono">{shortenAddress(spotlightEvent.mint, 6, 4)} ↗</span>
                    </a>
                  </div>
                </>
              )}
            </div>
          </div>

          {isMovementStage &&
          withdrawal &&
          movement &&
          movementPct !== null &&
          movementShare !== null ? (
            <div className="relock-split" aria-label="Claimed token breakdown">
              <div className="split-head">
                <span className="split-title">Claimed amount breakdown</span>
                <span className="split-total mono">
                  Total claimed: {formatTokenAmount(withdrawal.amount)} {spotlightEvent.symbol}
                </span>
              </div>

              <div
                className="split-bar"
                role="img"
                aria-label={`${movementShare} ${
                  movement.kind === "new_lock"
                    ? "relocked in new Streamflow escrow"
                    : "transferred post-claim"
                }${remainderShare ? `, ${remainderShare} outside this deposit` : ""}`}
              >
                <div
                  className="split-seg-relock"
                  style={{ width: `${movementPct}%` }}
                >
                </div>
                {remainderShare && <div className="split-seg-unclassified" />}
              </div>

              <div className="split-legend">
                <div className="split-item split-item-relock">
                  <div className="split-item-top">
                    <span className="split-swatch split-swatch-relock" aria-hidden="true" />
                    <span className="split-item-label">
                      {movement.kind === "new_lock"
                        ? "Relocked"
                        : "Post-claim transfer"}
                    </span>
                    <strong className="split-item-pct mono">{movementShare}</strong>
                  </div>
                  <div
                    className="split-item-amt mono"
                    title={`${movement.amount} ${spotlightEvent.symbol}`}
                  >
                    {formatTokenAmount(movement.amount)} {spotlightEvent.symbol}
                  </div>
                </div>

                {remainderRaw !== null && remainderShare !== null ? (
                  <div className="split-item split-item-unclassified">
                    <div className="split-item-top">
                      <span
                        className="split-swatch split-swatch-unclassified"
                        aria-hidden="true"
                      />
                      <span className="split-item-label">Outside this deposit</span>
                      <strong className="split-item-pct mono">{remainderShare}</strong>
                    </div>
                    <div
                      className="split-item-amt mono"
                      title={`${remainderRaw} ${spotlightEvent.symbol}`}
                    >
                      {formatTokenAmount(remainderRaw)} {spotlightEvent.symbol}
                    </div>
                  </div>
                ) : null}
              </div>

              <p className="split-note">
                This split compares the deposit with the original claim. It does not establish what happened to the balance afterward.
              </p>
            </div>
          ) : null}

          <div className="tx-flow" aria-label="Observed on-chain path">
            <div className={`tx-node ${!withdrawal ? "tx-node-active" : "tx-node-done"}`}>
              <span className="tx-node-label">Streamflow Escrow</span>
              <a
                className="solscan-link mono"
                href={solscanAccountUrl(spotlightEvent.escrow)}
                target="_blank"
                rel="noopener noreferrer"
                title={spotlightEvent.escrow}
              >
                {shortenAddress(spotlightEvent.escrow)} ↗
              </a>
            </div>

            <span className="tx-hop mono" aria-hidden="true">
              {withdrawalDelta ? withdrawalDelta : "→"}
            </span>

            {withdrawal ? (
              <div
                className={`tx-node ${!movement ? "tx-node-active" : "tx-node-done"}`}
              >
                <span className="tx-node-label">Recipient ATA</span>
                <a
                  className="solscan-link mono"
                  href={solscanAccountUrl(withdrawal.tokenAccount)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={withdrawal.tokenAccount}
                >
                  {shortenAddress(withdrawal.tokenAccount)} ↗
                </a>
              </div>
            ) : (
              <div className="tx-node tx-node-pending">
                <span className="tx-node-label">On-Chain Claim</span>
                <span className="tx-node-muted">Awaiting next step</span>
              </div>
            )}

            {withdrawal ? (
              <>
                <span className="tx-hop mono" aria-hidden="true">
                  {movementDelta ? movementDelta : "→"}
                </span>
                {movement ? (
                  <div className="tx-node tx-node-verified">
                    <span className="tx-node-label">
                      {movement.kind === "new_lock"
                        ? "New Streamflow Escrow"
                        : "Destination Account"}
                    </span>
                    <a
                      className="solscan-link mono"
                      href={solscanAccountUrl(movement.destination)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={movement.destination}
                    >
                      {shortenAddress(movement.destination)} ↗
                    </a>
                  </div>
                ) : (
                  <div className="tx-node tx-node-pending">
                    <span className="tx-node-label">Post-Claim Watch</span>
                    <span className="tx-node-muted">No debit observed yet</span>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function EventCard({
  event,
  referenceIso,
  isReplay,
  activeReplayStage,
  allEvents,
}: {
  event: RadarEvent;
  referenceIso: string;
  isReplay: boolean;
  activeReplayStage?: ReplayStep["stage"];
  allEvents?: RadarEvent[];
}) {
  const status = deriveEventBadge(event, referenceIso);
  const market = event.market;
  const activeWarning = isActiveWarning(event, referenceIso);
  const thinPool = isThinPool(market);
  const agentReasoning = !isReplay && isDecidable(event, referenceIso)
    ? reasonAbout(eventInput(event, activeWarning, thinPool), allEvents, referenceIso)
    : null;
  const isGroupedMarket = Boolean(
    market && market.groupCount && market.groupCount > 1 && market.groupEstimatedUsd !== undefined,
  );
  const assessedUsd = isGroupedMarket ? market!.groupEstimatedUsd! : (market?.estimatedUsd ?? 0);
  const reserveRatio =
    market && market.reserveUsd !== null ? formatRatio(assessedUsd, market.reserveUsd) : null;
  const volumeRatio =
    market && market.volumeUsd !== null ? formatRatio(assessedUsd, market.volumeUsd) : null;

  const hitsReserve = Boolean(
    market &&
      market.reserveUsd !== null &&
      market.reserveUsd > 0 &&
      assessedUsd >= 1000 &&
      assessedUsd >= market.reserveUsd / 2,
  );
  const hitsVolume = Boolean(
    market &&
      market.volumeUsd !== null &&
      market.volumeUsd > 0 &&
      assessedUsd >= 1000 &&
      assessedUsd >= market.volumeUsd,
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
  const remainderRaw =
    isReplay && event.withdrawal && event.movement
      ? subtractDecimalStrings(event.withdrawal.amount, event.movement.amount)
      : null;
  const remainderShare =
    remainderRaw !== null && event.withdrawal
      ? formatPercentShare(remainderRaw, event.withdrawal.amount)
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
              <span className="badge badge-warning">
                Market Warning
              </span>
            ) : market?.warningStatus === "indeterminate" ? (
              <span className="badge badge-amber">
                <span className="dot dot-amber" />
                Warning Indeterminate
              </span>
            ) : null}
            {thinPool ? <span className="badge badge-amber">Thin pool</span> : null}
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
              {event.marketState === "stale" || Date.parse(referenceIso) - Date.parse(market.at) > MAX_SNAPSHOT_AGE_MS ? (
                <span className="badge badge-amber">Stale Snapshot · Preserved</span>
              ) : null}
              <span className="mono banner-meta">
                As of {formatUtcTimestamp(market.at)} ({formatAge(market.at, referenceIso)})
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
              <span className="metric-name">{isGroupedMarket ? "Est. Combined Value" : "Est. Unlock Value"}</span>
              <span className="metric-val mono">{formatUsd(assessedUsd)}</span>
              <span className="metric-note">
                {isGroupedMarket
                  ? `${formatUsd(market.estimatedUsd)} this escrow · ${market.groupCount} releases combined`
                  : assessedUsd >= 1000
                    ? "Above $1,000 floor"
                    : "Below $1,000 floor"}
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
                    ? `${reserveRatio} of reserves (limit ≥ 0.50×)${thinPool ? ` · Thin pool (< ${formatUsd(THIN_POOL_RESERVE_USD)})` : ""}`
                    : `Reported as $0 (ratio undefined)${thinPool ? " · Thin pool" : ""}`}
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

          {agentReasoning && <AgentVerdict reasoning={agentReasoning} />}
          {activeWarning ? (
            <div className="warning-reason">
              <strong>Policy Trigger:</strong>
              <span>
                {isGroupedMarket
                  ? `Combined value across ${market.groupCount} simultaneous releases (${formatUsd(assessedUsd)})`
                  : `Estimated value ${formatUsd(assessedUsd)}`}{" "}
                ≥ $1,000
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
                {isGroupedMarket
                  ? `Combined value (${formatUsd(assessedUsd)})`
                  : `Estimated value ${formatUsd(assessedUsd)}`}{" "}
                ≥ $1,000, but a missing or $0
                denominator prevents ruling out an alert across both liquidity legs.
              </span>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="market-missing">
          <span>
            {isReplay || (!cliffInFuture && event.scheduleState !== "canceled")
              ? "Historical pricing is deliberately omitted for past unlocks. Today’s CoinGecko price would misrepresent the event."
              : "CoinGecko market snapshot unavailable — omitted rather than estimated or zero-filled."}
          </span>
          <span className="badge badge-slate">Unpriced</span>
        </div>
      )}

      <details className="receipt-details" open={isReplay || Boolean(event.withdrawal || event.movement)}><summary>Schedule and transaction receipts</summary>
      <div className="stages-grid">
        {/* Stage 1: Schedule */}
        <section
          className={`stage-box stage-box-confirmed ${
            isReplay && activeReplayStage === "schedule" ? "stage-box-active" : ""
          }`}
        >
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
          className={`${
            event.withdrawal
              ? "stage-box stage-box-confirmed"
              : event.evidenceState === "unavailable" || event.evidenceState === "incomplete_history"
                ? "stage-box stage-box-unavailable"
                : "stage-box"
          } ${isReplay && activeReplayStage === "withdrawal" ? "stage-box-active" : ""}`}
        >
          <div className="stage-top">
            <span className="stage-num">Stage 2 · Withdrawal</span>
            {event.withdrawal ? (
              <span className="badge badge-emerald">Confirmed Tx</span>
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
          className={`${
            event.movement
              ? event.movement.kind === "new_lock"
                ? "stage-box stage-box-relock"
                : "stage-box stage-box-transfer"
              : event.evidenceState === "unavailable" || event.evidenceState === "incomplete_history"
                ? "stage-box stage-box-unavailable"
                : "stage-box"
          } ${isReplay && activeReplayStage === "movement" ? "stage-box-active" : ""}`}
        >
          <div className="stage-top">
            <span className="stage-num">Stage 3 · Post-Claim</span>
            {event.movement ? (
              event.movement.kind === "new_lock" ? (
                <span className="badge badge-emerald">New Lock</span>
              ) : (
                <span className="badge badge-emerald">Transfer</span>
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
                {formatTokenAmount(event.movement.amount, 6)} {event.symbol}
              </div>
              <div className="stage-rows">
                <div className="stage-row">
                  <span className="stage-key">Outcome</span>
                  <span className="stage-val">
                    {event.movement.kind === "new_lock"
                      ? `Verified Streamflow relock${relockShare ? ` (${relockShare} of the claim)` : ""}`
                      : `Same-Mint Debit${relockShare ? ` (equivalent to ${relockShare} of the claim amount)` : ""}`}
                  </span>
                </div>
                {event.movement.additionalTransfers?.map(({ amount, destination }, index) => (
                  <div className="stage-row" key={`${destination}-${index}`}>
                    <span className="stage-key">Separate transfer in this transaction</span>
                    <span className="stage-val mono">
                      {formatTokenAmount(amount, 6)} {event.symbol} to{" "}
                      <a href={solscanAccountUrl(destination)} target="_blank" rel="noopener noreferrer" title={destination}>
                        {shortenAddress(destination)} ↗
                      </a>
                    </span>
                  </div>
                ))}
                {remainderRaw !== null && remainderShare !== null ? (
                  <div className="stage-row">
                    <span className="stage-key">Outside this deposit</span>
                    <span className="stage-val mono" title={`${remainderRaw} ${event.symbol}`}>
                      {formatTokenAmount(remainderRaw)} {event.symbol} ({remainderShare})
                    </span>
                  </div>
                ) : null}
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
      </details>
    </article>
  );
}

function GroupedCliffCard({
  group,
  referenceIso,
  allEvents,
}: {
  group: CliffGroup;
  referenceIso: string;
  allEvents?: RadarEvent[];
}) {
  const { primary, market, activeWarning, thinPool } = group;
  const agentReasoning = isDecidable(primary, referenceIso)
    ? reasonAbout(groupInput(group), allEvents, referenceIso)
    : null;
  const status = deriveEventBadge(primary, referenceIso);
  const assessedUsd = group.combinedEstimatedUsd;
  const reserveRatio =
    market && market.reserveUsd !== null ? formatRatio(assessedUsd, market.reserveUsd) : null;
  const volumeRatio =
    market && market.volumeUsd !== null ? formatRatio(assessedUsd, market.volumeUsd) : null;

  const hitsReserve = Boolean(
    market &&
      market.reserveUsd !== null &&
      market.reserveUsd > 0 &&
      assessedUsd >= 1000 &&
      assessedUsd >= market.reserveUsd / 2,
  );
  const hitsVolume = Boolean(
    market &&
      market.volumeUsd !== null &&
      market.volumeUsd > 0 &&
      assessedUsd >= 1000 &&
      assessedUsd >= market.volumeUsd,
  );

  const cardClass = activeWarning ? "event-card event-card-warning" : "event-card";
  const groupHeadline = formatSimultaneousCliffLabel(group.releaseCount, group.combinedEstimatedUsd);

  return (
    <article className={cardClass}>
      <div className="event-head">
        <div className="event-identity">
          <div className="event-title-row">
            <h2 className="event-symbol">{group.symbol}</h2>
            {activeWarning ? (
              <span className="badge badge-warning">Market Warning</span>
            ) : market?.warningStatus === "indeterminate" ? (
              <span className="badge badge-amber">
                <span className="dot dot-amber" />
                Warning Indeterminate
              </span>
            ) : null}
            {thinPool ? <span className="badge badge-amber">Thin pool</span> : null}
            <span className={`badge badge-${status.tone}`}>{status.label}</span>
          </div>
          <p className="grouped-cliff-headline mono">{groupHeadline}</p>
          <div className="event-links">
            <span>
              Mint:{" "}
              <a
                className="solscan-link mono"
                href={solscanTokenUrl(group.mint)}
                target="_blank"
                rel="noopener noreferrer"
                title={group.mint}
              >
                {shortenAddress(group.mint)} ↗
              </a>
            </span>
            <span>·</span>
            <span>
              {group.omittedInGroup > 0
                ? `${group.events.length} releases shown · +${group.omittedInGroup} omitted`
                : `${group.events.length} Streamflow escrows`}
            </span>
          </div>
        </div>

        <div className="event-schedule-summary">
          <div
            className="event-amount mono"
            title={`${group.combinedAmount} ${group.symbol}${group.omittedInGroup > 0 ? " (shown escrows)" : ""}`}
          >
            {formatTokenAmount(group.combinedAmount)} {group.symbol}
          </div>
          <div className="event-cliff-time mono">
            Cliff: {formatUtcTimestamp(group.scheduledAt)} ({formatAge(group.scheduledAt, referenceIso)})
          </div>
          <div className="event-cliff-time mono">
            Combined threshold check · {group.releaseCount} releases
          </div>
        </div>
      </div>

      {market ? (
        <div className="market-strip">
          <div className="market-head">
            <span className="market-label">CoinGecko On-Chain Market Context (Combined Cliff)</span>
            <div className="market-head-meta">
              {primary.marketState === "stale" || Date.parse(referenceIso) - Date.parse(market.at) > MAX_SNAPSHOT_AGE_MS ? (
                <span className="badge badge-amber">Stale Snapshot · Preserved</span>
              ) : null}
              <span className="mono banner-meta">
                As of {formatUtcTimestamp(market.at)} ({formatAge(market.at, referenceIso)})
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
              <span className="metric-name">Combined Unlock Value</span>
              <span className="metric-val mono">{formatUsd(assessedUsd)}</span>
              <span className="metric-note">
                {assessedUsd >= 1000
                  ? `Above $1,000 floor · ${group.releaseCount} releases combined`
                  : `Below $1,000 floor · ${group.releaseCount} releases combined`}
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
                    ? `${reserveRatio} of reserves (limit ≥ 0.50×)${thinPool ? ` · Thin pool (< ${formatUsd(THIN_POOL_RESERVE_USD)})` : ""}`
                    : `Reported as $0 (ratio undefined)${thinPool ? " · Thin pool" : ""}`}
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

          {agentReasoning && <AgentVerdict reasoning={agentReasoning} />}
          {activeWarning ? (
            <div className="warning-reason">
              <strong>Policy Trigger:</strong>
              <span>
                Combined value across {group.releaseCount} simultaneous releases ({formatUsd(assessedUsd)}) ≥ $1,000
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
                Combined value ({formatUsd(assessedUsd)}) ≥ $1,000, but a missing or $0
                denominator prevents ruling out an alert across both liquidity legs.
              </span>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="market-missing">
          <span>CoinGecko market snapshot unavailable — omitted rather than estimated or zero-filled.</span>
          <span className="badge badge-slate">Unpriced</span>
        </div>
      )}

      <div className="grouped-releases" aria-label={`Individual releases for ${group.symbol}`}>
        <div className="grouped-releases-head">
          <strong>
            Individual releases ({group.events.length}
            {group.omittedInGroup > 0 ? ` shown of ${group.releaseCount}` : ""})
          </strong>
          <span className="banner-meta">All scheduled at {formatShortUtc(group.scheduledAt)}</span>
        </div>
        <ol className="grouped-releases-list">
          {group.events.map((ev, idx) => (
            <li key={ev.id} className="grouped-release-row">
              <span className="grouped-release-id">
                <span className="rank-number mono">#{idx + 1}</span>
                <a
                  className="solscan-link mono"
                  href={solscanAccountUrl(ev.escrow)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={ev.escrow}
                >
                  {shortenAddress(ev.escrow)} ↗
                </a>
              </span>
              <span className="grouped-release-amount mono" title={`${ev.amount} ${ev.symbol}`}>
                {formatTokenAmount(ev.amount)} {ev.symbol}
              </span>
              <span className="grouped-release-usd mono">
                {ev.market ? formatUsd(ev.market.estimatedUsd) : "Unpriced"}
              </span>
            </li>
          ))}
        </ol>
        {group.omittedInGroup > 0 ? (
          <p className="banner-meta grouped-omitted-note">
            +{group.omittedInGroup} smaller escrow{group.omittedInGroup === 1 ? "" : "s"} at this exact unlock time omitted by the display cap (still included in the combined {formatUsd(assessedUsd)} total).
          </p>
        ) : null}
      </div>
    </article>
  );
}

export function RadarDashboard({
  liveFeed: snapshot,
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
  const [now, setNow] = useState(renderedAt);
  useEffect(() => {
    const update = () => setNow(new Date().toISOString());
    const onVisibility = () => { if (!document.hidden) update(); };
    update();
    const timer = window.setInterval(update, 30_000);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  const mode = snapshotMode(snapshot, Date.parse(now));
  const liveFeed = useMemo(() => ({ ...snapshot, mode }), [snapshot, mode]);
  const replaySteps = useMemo(() => buildReplaySteps(replayFeed.events), [replayFeed.events]);
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [warningsOnly, setWarningsOnly] = useState(false);
  const [visibleItems, setVisibleItems] = useState(FEED_PAGE_SIZE);
  const [focusItem, setFocusItem] = useState<number | null>(null);
  const feedListRef = useRef<HTMLElement>(null);

  const clampedStepIndex = Math.min(stepIndex, Math.max(0, replaySteps.length - 1));
  const currentStep = replaySteps[clampedStepIndex];

  const activeFeed = useMemo(() => {
    if (viewMode === "live") return liveFeed;
    if (!currentStep) return replayFeed;
    return projectFeedAtClock(replayFeed, currentStep.clockMs);
  }, [viewMode, liveFeed, replayFeed, currentStep]);

  const activeEvents = activeFeed.events;
  const ranking = activeFeed.run?.ranking;
  const referenceIso =
    viewMode === "replay"
      ? (currentStep?.at ?? replayFeed.checkedAt)
      : now;
  const rankedGroups = useMemo(
    () => groupRankedEvents(activeEvents, referenceIso),
    [activeEvents, referenceIso],
  );
  const rankedEscrowCount = rankedGroups.reduce((sum, group) => sum + group.events.length, 0);
  const unranked = useMemo(
    () => activeEvents.filter(event => event.rank === undefined),
    [activeEvents],
  );
  const unrankedGroups = useMemo(
    () => groupSimultaneousCliffs(unranked, referenceIso),
    [unranked, referenceIso],
  );
  const pagingActive = viewMode === "live";
  const filteredRanked = useMemo(
    () => (pagingActive && warningsOnly ? rankedGroups.filter((group) => group.warningCount > 0) : rankedGroups),
    [pagingActive, warningsOnly, rankedGroups],
  );
  const filteredUnranked = useMemo(
    () => (pagingActive && warningsOnly ? unrankedGroups.filter((cliff) => cliff.activeWarning) : unrankedGroups),
    [pagingActive, warningsOnly, unrankedGroups],
  );
  const feedTotal = filteredRanked.length + filteredUnranked.length;
  const feedLimit = pagingActive ? visibleItems : Infinity;
  const shownRanked = filteredRanked.slice(0, feedLimit);
  const shownUnranked = filteredUnranked.slice(0, Math.max(0, feedLimit - shownRanked.length));
  const feedShown = shownRanked.length + shownUnranked.length;
  useEffect(() => {
    if (focusItem === null) return;
    const item = feedListRef.current?.querySelector<HTMLElement>(`[data-feed-item="${focusItem}"]`);
    const target = item?.querySelector<HTMLElement>("summary, button, a") ?? item;
    target?.focus();
    setFocusItem(null);
  }, [focusItem, feedShown]);
  const activeUpdates = useMemo(() => [...(activeFeed.updates ?? [])].sort((a, b) =>
    Date.parse(b.recordedAt) - Date.parse(a.recordedAt) ||
    Number(a.state === "scheduled") - Number(b.state === "scheduled")
  ), [activeFeed.updates]);
  const spotlightEvent =
    viewMode === "replay" && currentStep
      ? (activeEvents.find((event) => currentStep.id.startsWith(`${event.id}:`)) ??
        activeEvents[0])
      : undefined;

  const cliffGroups = useMemo(
    () => groupSimultaneousCliffs(activeEvents, referenceIso),
    [activeEvents, referenceIso],
  );
  const warningCount = cliffGroups.filter(group => group.activeWarning).length;
  const signals = useMemo(() => scopeSignals(cliffGroups), [cliffGroups]);
  const receiptCount = activeEvents.reduce(
    (sum, event) => sum + (event.withdrawal ? 1 : 0) + (event.movement ? 1 : 0),
    0,
  );

  const run = liveFeed.run;
  const healthy = healthySnapshot(liveFeed);
  const scheduler = useMemo(
    () => summarizeScheduler(liveFeed, Date.parse(now)),
    [liveFeed, now],
  );
  const snapshotLabel = healthy ? "Fresh snapshot" : liveFeed.mode === "live" ? "Partial snapshot" : "Cached snapshot";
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
    <main className="radar-board">
      <nav className="board-nav" aria-label="Site navigation">
        <Brand />
        <div className="board-links">
          <CoinGeckoBadge />
          <a href="/methodology">Methodology</a>
          <a href="/status">Status</a>
          <a href="/#faq">FAQ</a>
          <a href="#feedback">Feedback</a>
        </div>
      </nav>
      <header className="board-heading">
        <div>
          <h1>{viewMode === "live" ? "Unlock monitor" : "NEET replay"}</h1>
          <p>{viewMode === "live" ? "Solana token unlocks, market warnings, and verified receipts." : "Follow the withdrawal from the original cliff to the next verified transfer."}</p>
        </div>
        <div className="topbar-controls">
          <div className="mode-toggle" role="group" aria-label="Feed mode">
            <button
              type="button"
              aria-pressed={viewMode === "live"}
              className={`mode-btn ${viewMode === "live" ? "active" : ""}`}
              onClick={() => switchMode("live")}
            >
              <span
                className={`dot ${healthy ? "dot-emerald" : "dot-amber"}`}
              />
              <span>{healthy ? "Live feed" : liveFeed.mode === "live" ? "Partial feed" : "Cached feed"}</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "replay"}
              className={`mode-btn ${viewMode === "replay" ? "active" : ""}`}
              onClick={() => switchMode("replay")}
            >
              <span aria-hidden="true">▷</span>
              <span>Recorded Replay</span>
            </button>
          </div>

        </div>
      </header>



      {/* Replay Transaction Walkthrough (above the fold in replay mode) */}
      {viewMode === "replay" && replaySteps.length > 0 && currentStep ? (
        <ReplayWalkthrough
          replaySteps={replaySteps}
          clampedStepIndex={clampedStepIndex}
          currentStep={currentStep}
          spotlightEvent={spotlightEvent}
          referenceIso={referenceIso}
          onSelectStep={setStepIndex}
          onPrev={() => setStepIndex((i) => Math.max(0, i - 1))}
          onNext={() => setStepIndex((i) => Math.min(replaySteps.length - 1, i + 1))}
          onReset={() => setStepIndex(0)}
        />
      ) : null}

      {/* Mode Banner */}
      {viewMode === "live" && liveFeed.mode === "cached" ? (
        <section className="banner banner-amber" aria-live="polite">
          <div className="banner-text">
            <span className="badge badge-amber">Cached snapshot</span>
            <span>
              Showing the last timestamped snapshot from{" "}
              <strong className="mono">{formatUtcTimestamp(liveFeed.checkedAt)}</strong> (
              {formatAge(liveFeed.checkedAt, now)}).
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
        <section className={healthy ? "banner banner-emerald" : "banner banner-amber"} aria-live="polite">
          <div className="banner-text">
            <span className={healthy ? "badge badge-emerald" : "badge badge-amber"}>{snapshotLabel}</span>
            <span>
              Snapshot time:{" "}
              <strong className="mono">{formatUtcTimestamp(liveFeed.checkedAt)}</strong> (
              {formatAge(liveFeed.checkedAt, now)}).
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
                      `${source.label} — last observation ${
                        source.lastOkAt
                          ? `${formatUtcTimestamp(source.lastOkAt)} (${formatAge(source.lastOkAt, now)})`
                          : "no prior observation"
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

      {viewMode === "live" && <Scope signals={signals} renderedAt={now} label={snapshotLabel} queue />}

      {/* KPI Strip */}
      <section className="kpi-grid" aria-label="Feed summary">
        <div className="kpi-card">
          <span className="kpi-label">
            {viewMode === "replay" ? "Replay clock" : "Last snapshot"}
          </span>
          <span className="kpi-value mono">
            {formatShortUtc(viewMode === "replay" ? currentStep?.at ?? replayFeed.checkedAt : liveFeed.checkedAt).replace(/ (UTC)$/, "\u00a0$1")}
          </span>
          <span className="kpi-sub">
            {viewMode === "replay"
              ? `Step ${clampedStepIndex + 1} of ${Math.max(1, replaySteps.length)} · Recorded NEET bundle`
              : `${snapshotLabel} · ${formatAge(liveFeed.checkedAt, now)}`}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Watched Escrows</span>
          <span className="kpi-value mono">{activeEvents.length}</span>
          <span className="kpi-sub">{ranking
            ? `${rankedGroups.length} ranked tokens (${rankedEscrowCount} escrows) · ${unranked.length} other`
            : "Streamflow schedules"}</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Active cliff warnings</span>
          <span className="kpi-value mono">{viewMode === "live" && healthy ? warningCount : "—"}</span>
          <span className="kpi-sub">{viewMode === "replay" ? "No historical market snapshot" : healthy
            ? "≥ $1k combined and ≥ 0.5× reserves or ≥ 1× vol"
            : liveFeed.mode === "live" ? "Partial coverage could undercount warnings" : "A fresh snapshot is needed"}</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Verified receipts</span>
          <span className="kpi-value mono">{receiptCount}</span>
          <span className="kpi-sub">Confirmed on Solana</span>
        </div>
      </section>

      {/* Coverage & Source Health Strip (Live Mode) */}
      {viewMode === "live" ? (
        <details className="health-details">
          <summary>
            <span>Source health</span>
            {run && (
              <span className="health-chips">
                <span className={"badge badge-" + healthBadge(run.solana).tone}>Solana · {healthBadge(run.solana).label}</span>
                <span className={"badge badge-" + healthBadge(run.coingecko).tone}>CoinGecko · {healthBadge(run.coingecko).label}</span>
              </span>
            )}
          </summary>
        <section className="telemetry-strip" aria-label="Coverage and source health">
          <div className="telemetry-item">
            <div className="telemetry-top">
              <span className="telemetry-label">Coverage</span>
              <span className="badge badge-sky">{ranking ? "7-day scan" : "Watchlist"}</span>
            </div>
            <div className="telemetry-val mono">
              {run
                ? `${run.schedulesLoaded}/${activeEvents.length} Streamflow escrows decoded · ${run.upcomingPriced} upcoming priced`
                : `${activeEvents.length}/${activeEvents.length} Streamflow escrows · snapshot loaded`}
            </div>
            <span className="telemetry-sub">Past cliffs omit current spot pricing</span>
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
                ? `${formatShortUtc(run.solana.lastOkAt)} (${formatAge(run.solana.lastOkAt, now)})`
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
                ? `${formatShortUtc(run.coingecko.lastOkAt)} (${formatAge(run.coingecko.lastOkAt, now)})`
                : formatShortUtc(liveFeed.checkedAt)}
            </div>
            <span className="telemetry-sub">
              {run?.coingecko.error ?? "Token price, aggregate DEX reserves & 24h volume"}
            </span>
          </div>

          <div className="telemetry-item">
            <div className="telemetry-top">
              <span className="telemetry-label">Refresh schedule</span>
              <span className={`badge badge-${scheduler.badgeTone}`}>{scheduler.badgeLabel}</span>
            </div>
            <div className="telemetry-val mono">
              {run?.runNumber
                ? `Run #${run.runNumber} · +${run.newUpdates} new / ${run.suppressedDuplicates} suppressed`
                : `${activeUpdates.length} persisted states`}
            </div>
            <span className="telemetry-sub">
              {scheduler.counts.total > 0
                ? `${scheduler.counts.scheduler} scheduler · ${scheduler.counts.githubSchedule} GitHub cron · ${scheduler.counts.manual} manual`
                : scheduler.headline}
            </span>
          </div>
        </section></details>
      ) : null}

      <div className="monitor-columns">
      <section className="feed-list" aria-label="Unlock evidence feed" ref={feedListRef}>
        {pagingActive && (
          <div className="feed-controls">
            <button
              type="button"
              className="feed-filter"
              aria-pressed={warningsOnly}
              onClick={() => {
                setWarningsOnly((value) => !value);
                setVisibleItems(FEED_PAGE_SIZE);
              }}
            >
              <span className="feed-filter-box" aria-hidden="true">{warningsOnly ? "✓" : ""}</span>
              Warnings only
            </button>
            <p className="banner-meta feed-count" role="status" aria-live="polite">
              {warningsOnly && feedTotal === 0 && activeEvents.length > 0
                ? "No active warnings in this snapshot."
                : `Showing ${feedShown} of ${feedTotal}${warningsOnly ? " warned" : ""} item${feedTotal === 1 ? "" : "s"}`}
            </p>
          </div>
        )}
        {ranking && (
          <section className="cliff-ranking" aria-labelledby="ranking-title">
            <h2 className="feed-title" id="ranking-title">Next 7 days · ranked by token unlock value</h2>
            <p className="banner-meta">
              {ranking.complete ? "" : "Partial scan · "}
              {ranking.pricedTokens !== undefined
                ? `${ranking.pricedTokens} priced tokens (${ranking.priced} of ${ranking.candidates} eligible cliffs) · top ${rankedGroups.length} shown`
                : `${ranking.priced} of ${ranking.candidates} eligible cliffs priced · ${rankedGroups.length} tokens shown`}
              {" "}· as of {formatUtcTimestamp(activeFeed.checkedAt)}.
              {" "}Expand a token for individual escrows, market context and receipts.
            </p>
            {!rankedGroups.length && <p>No priced cliffs to rank in this snapshot.</p>}
            {rankedGroups.length > 0 && !filteredRanked.length && <p>No ranked token has an active warning in this snapshot.</p>}
            {shownRanked.map((group, rankedIndex) => {
              const singleSimultaneous =
                group.cliffGroups.length === 1 && group.cliffGroups[0].releaseCount > 1
                  ? group.cliffGroups[0]
                  : undefined;
              const multiReleaseCount = group.cliffGroups.filter((c) => c.releaseCount > 1).length;
              return (
              <div className="feed-item" key={group.mint} data-feed-item={rankedIndex}>
              <details className="ranked-cliff">
                <summary>
                  <span className="rank-number mono">#{group.rank}</span>
                  <span className="rank-asset">
                    <span className="rank-asset-top">
                      <strong>{group.symbol}</strong>
                      <span className="rank-escrow-count mono">
                        {singleSimultaneous && group.omittedEscrows === 0
                          ? formatSimultaneousCliffLabel(singleSimultaneous.releaseCount, singleSimultaneous.combinedEstimatedUsd)
                          : (
                            <>
                              {group.events.length === 1 ? "1 escrow" : `${group.events.length} escrows`}
                              {group.omittedEscrows > 0 &&
                                ` shown · +${group.omittedEscrows} more escrow${group.omittedEscrows === 1 ? "" : "s"} omitted`}
                              {singleSimultaneous
                                ? ` · ${singleSimultaneous.releaseCount} releases at the same time`
                                : multiReleaseCount > 0
                                  ? ` · ${group.cliffGroups.length} unlock times`
                                  : ""}
                            </>
                          )}
                      </span>
                    </span>
                    <span className="banner-meta">
                      Next {formatShortUtc(group.earliestAt)} · {formatLiquidityLine(group.market)} · as of {formatShortUtc(group.market?.at ?? activeFeed.checkedAt)}
                    </span>
                  </span>
                  <span className="rank-quote">
                    <strong className="mono">{formatUsd(group.totalEstimatedUsd)}</strong>
                    <span className="rank-badges">
                      {group.warningCount > 0 && (
                        <span className="badge badge-warning">
                          {group.warningCount > 1 ? `Warning (${group.warningCount})` : "Warning"}
                        </span>
                      )}
                      {group.thinPool && <span className="badge badge-amber">Thin pool</span>}
                    </span>
                  </span>
                </summary>
                <div className="ranked-group-body">
                  {group.events.length + group.omittedEscrows > 1 && (
                    <p className="banner-meta ranked-group-note">
                      {singleSimultaneous
                        ? `${formatSimultaneousCliffLabel(singleSimultaneous.releaseCount, singleSimultaneous.combinedEstimatedUsd)} for ${group.symbol} as of ${formatUtcTimestamp(group.market?.at ?? activeFeed.checkedAt)}.`
                        : (
                          <>
                            {group.events.length + group.omittedEscrows} upcoming Streamflow escrows for {group.symbol} across {group.cliffGroups.length} unlock times · summed{" "}
                            <strong className="mono">{formatUsd(group.totalEstimatedUsd)}</strong> as of{" "}
                            {formatUtcTimestamp(group.market?.at ?? activeFeed.checkedAt)}.
                          </>
                        )}
                      {group.omittedEscrows > 0 && " Simultaneous cliff totals include omitted escrows sharing the exact unlock time; receipts cover published escrows."}
                    </p>
                  )}
                  {group.cliffGroups.map(cliff =>
                    cliff.events.length > 1 ? (
                      <GroupedCliffCard key={cliff.key} group={cliff} referenceIso={referenceIso} allEvents={activeFeed.events} />
                    ) : (
                      <EventCard key={cliff.primary.id} event={cliff.primary} referenceIso={referenceIso} isReplay={false} allEvents={activeFeed.events} />
                    ),
                  )}
                </div>
              </details>
              </div>
              );
            })}
          </section>
        )}
        {shownUnranked.length > 0 && <h2 className="feed-title">
          {viewMode === "replay" ? "Recorded unlock evidence" : ranking ? "Other watches and follow-ups" : "Watched unlocks"}
        </h2>}
        {activeEvents.length > 0 ? (
          shownUnranked.map((cliff, unrankedIndex) => {
            const itemIndex = shownRanked.length + unrankedIndex;
            return (
              <div className="feed-item" key={cliff.key} data-feed-item={itemIndex} tabIndex={-1}>
                {cliff.events.length > 1 && viewMode !== "replay" ? (
                  <GroupedCliffCard group={cliff} referenceIso={referenceIso} allEvents={activeFeed.events} />
                ) : (
                  <EventCard
                    event={cliff.primary}
                    referenceIso={referenceIso}
                    isReplay={viewMode === "replay"}
                    activeReplayStage={viewMode === "replay" ? currentStep?.stage : undefined}
                    allEvents={activeFeed.events}
                  />
                )}
              </div>
            );
          })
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
        {pagingActive && feedShown < feedTotal && (
          <button
            type="button"
            className="feed-more"
            onClick={() => {
              setFocusItem(feedShown);
              setVisibleItems((value) => value + FEED_PAGE_SIZE);
            }}
          >
            Show more ({feedTotal - feedShown} remaining)
          </button>
        )}
      </section>

      {/* Persisted Event-State Update Log */}
      <section className="updates-panel" aria-label="Unlock activity">
        <div className="updates-head">
          <div className="updates-title-row">
            <h2 className="updates-title">Activity history</h2>
            {viewMode === "live" && <a className="text-link" href="/feed.xml">RSS alerts ↗</a>}
            <span className="badge badge-sky mono">{activeUpdates.length > 50 ? "Showing 50 of " : ""}{activeUpdates.length} unique {activeUpdates.length === 1 ? "state" : "states"}</span>
            {viewMode === "live" && run ? (
              <span className="badge badge-slate mono">
                Latest run: +{run.newUpdates} new · {run.suppressedDuplicates} duplicates suppressed
              </span>
            ) : null}
          </div>

        </div>

        {activeUpdates.length > 0 ? (
          <div className="updates-list" tabIndex={activeUpdates.length > 5 ? 0 : undefined} aria-label="Recorded updates" role="region">
            {activeUpdates.slice(0, 50).map((update) => {
              const meta = UPDATE_STATE_META[update.state];
              return (
                <div key={update.id} className="update-row">
                  <div className="update-meta">
                    <span className="update-time mono">{formatShortUtc(update.state === "scheduled" ? update.recordedAt : update.at)}</span>
                    <span className="update-symbol">{update.symbol}</span>
                    <span className={`badge badge-${update.state === "warning" ? "warning" : meta.tone}`}>{meta.label}</span>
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

      </div>

      {/* Policy & Verification Footer */}
      <footer className="policy-grid" aria-label="Methodology and alert policy">
        <div className="policy-card">
          <h3 className="policy-title">Warning Threshold Policy</h3>
          <p className="policy-copy">
            Releases for the same token mint unlocking at the same timestamp are combined before
            threshold checks. Flags a warning only when the combined CoinGecko estimated unlock
            value is at least <strong className="mono">$1,000</strong> and reaches either{" "}
            <strong className="mono">≥ 50%</strong> of aggregate DEX reserves or{" "}
            <strong className="mono">≥ 1.0×</strong> reported 24-hour turnover. Tokens with DEX
            reserves below <strong className="mono">{formatUsd(THIN_POOL_RESERVE_USD)}</strong> are
            also labeled <strong>Thin pool</strong>. Ratios are scale indicators, not price predictions.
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
          <h3 className="policy-title">Limits of coverage</h3>
          <p className="policy-copy">
            Missing RPC history, stale snapshots, wallet-wide transfers outside the recipient token
            account, and unverified sales remain explicitly labeled unknown or unavailable — never
            filled with synthetic values.
          </p>
        </div>
      </footer>

      <footer className="footer-note"><CoinGeckoBadge /></footer>
    </main>
  );
}
