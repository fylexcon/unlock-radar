import type { Metadata } from "next";
import { cachedReason, healthySnapshot, PRICE_TOLERANCE, summarizeScheduler } from "../../lib/cadence";
import { resolveRunDecisions, warningChanges } from "../../lib/decisions";
import { getLive } from "../../lib/feed";
import { formatAge, formatDurationBetween, formatShortUtc, formatUsd, formatUtcTimestamp, shortenAddress, solscanAccountUrl } from "../format";
import { RunPulse } from "../run-pulse";
import { SiteFooter, SiteNav } from "../site";
import type { DecisionFollowUpItem, RefreshTrigger, SourceHealth } from "../../lib/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Status | Unlock Radar",
  description: "Freshness of the Unlock Radar feed and health of its data sources.",
};

const TRIGGER: Record<RefreshTrigger, string> = {
  scheduler: "External scheduler (trigger=scheduler)",
  "github-schedule": "GitHub backup cron (:07/:27/:47)",
  manual: "Manual dispatch",
};

const LABEL: Record<SourceHealth["status"], string> = { ok: "Operational", partial: "Partial", error: "Error", skipped: "Not needed this run" };

const FOLLOW_UP_STAGE: Record<DecisionFollowUpItem["stage"], string> = {
  awaiting_claim: "Awaiting withdrawal",
  awaiting_movement: "Watching post-claim move",
  retry_history: "Retry RPC history",
};

export default async function StatusPage() {
  const feed = await getLive();
  const now = new Date().toISOString();
  const run = feed.run;
  const history = feed.runHistory ?? [];
  const scheduler = summarizeScheduler(feed, Date.parse(now));
  const { counts, latestAutomatic: latest, previousAutomatic: previous } = scheduler;
  const resolvedDecisions = resolveRunDecisions(feed);
  const decisions = resolvedDecisions?.decisions;
  const totalPendingFollowUps = decisions
    ? decisions.pendingFollowUps.awaitingClaim +
      decisions.pendingFollowUps.awaitingMovement +
      decisions.pendingFollowUps.retryHistory
    : 0;
  const live = healthySnapshot(feed);
  const partial = feed.mode === "live" && !live;
  const tolerancePct = Math.round(PRICE_TOLERANCE * 100);
  const sources: [string, string, SourceHealth | undefined][] = [
    ["Solana RPC (Helius)", "Schedules and transaction receipts", run?.solana],
    ["CoinGecko Pro on-chain API", "Price, DEX reserves and 24-hour volume", run?.coingecko],
  ];
  return (
    <div className="landing">
      <SiteNav />
      <main className="doc-page status-page wrap">
        <p className="eyebrow"><span className={"dot " + (live ? "dot-emerald" : "dot-amber")} /> Status</p>
        <h1>{live ? "Feed is current." : partial ? "Feed coverage is partial." : "Feed is showing a cached snapshot."}</h1>
        <p className="doc-lead">
          Snapshot time: <strong><time dateTime={feed.checkedAt}>{formatUtcTimestamp(feed.checkedAt)}</time></strong> ({formatAge(feed.checkedAt, now)}).
          {live ? " The snapshot is at most three hours old." : partial ? " Some checks are incomplete. See the source details below." : " " + cachedReason(feed, Date.parse(now))}
        </p>
        <RunPulse history={history} />
        <div className="status-grid">
          {sources.map(([name, purpose, health]) => (
            <article key={name} className="status-card">
              <h2>{name}</h2>
              <p>{purpose}</p>
              <p className="status-line"><span className={"dot " + (health?.status === "ok" ? "dot-emerald" : health ? "dot-amber" : "")} />{run?.runNumber === 0 ? "Recorded fallback" : health ? LABEL[health.status] : "No data in this snapshot"}</p>
              {health?.lastOkAt && <small>Last observation: {formatUtcTimestamp(health.lastOkAt)}</small>}
            </article>
          ))}
          <article className="status-card">
            <h2>Refresh worker</h2>
            <p className="status-line">
              <span className={"dot " + (scheduler.externalSchedulerActive ? "dot-emerald" : counts.githubSchedule > 0 ? "dot-sky" : "dot-amber")} />
              {scheduler.headline}
            </p>
            <p>{scheduler.detail}</p>
            <dl className="trigger-counts">
              <div><dt>External scheduler (<code>trigger=scheduler</code>)</dt><dd>{counts.scheduler}</dd></div>
              <div><dt>GitHub backup cron (<code>:07/:27/:47</code>)</dt><dd>{counts.githubSchedule}</dd></div>
              <div><dt>Manual runs</dt><dd>{counts.manual}</dd></div>
            </dl>
            <a className="text-link" href="https://github.com/fylexcon/unlock-radar/actions/workflows/radar.yml">Check run history ↗</a>
            <p className="status-line">{run?.runNumber ? `Run #${run.runNumber} · ${run.newUpdates} new, ${run.suppressedDuplicates} duplicates suppressed` : "No run summary in this snapshot"}</p>
            <p>Latest run trigger: <strong>{run?.trigger ? TRIGGER[run.trigger] : "Not recorded in this snapshot"}</strong></p>
            {!!run?.runNumber && <small>{run.schedulesLoaded}/{feed.events.length} schedules decoded · {run.upcomingPriced} upcoming priced</small>}
            {run?.ranking && (
              <p>
                Seven-day scan · {run.ranking.complete ? "complete" : "partial"}<br />
                {run.ranking.pricedTokens !== undefined
                  ? `${run.ranking.pricedTokens} priced tokens (${run.ranking.priced}/${run.ranking.candidates} eligible cliffs) · ${run.ranking.ranked} ranked tokens (${run.ranking.rankedEscrows ?? run.ranking.ranked} escrows shown) · ${run.ranking.marketCalls} CoinGecko calls`
                  : `${run.ranking.priced}/${run.ranking.candidates} eligible cliffs priced · ${run.ranking.ranked} ranked · ${run.ranking.marketCalls} CoinGecko calls`}
                {!!run.ranking.omittedEscrows && <> · {run.ranking.omittedEscrows} escrow details omitted</>}
              </p>
            )}
            {run?.followUps && run.followUps.total > 0 && (
              <p>Post-cliff follow-ups · {run.followUps.total} tracked
                {run.followUps.awaiting > 0 ? ` · ${run.followUps.awaiting} awaiting` : ""}
                {run.followUps.incomplete > 0 ? ` · ${run.followUps.incomplete} incomplete` : ""}</p>
            )}
          </article>
        </div>
        <section aria-labelledby="agent-decisions-heading" id="agent-decisions">
          <h2 id="agent-decisions-heading">What the agent decided</h2>
          {decisions && run ? (
            <>
              <p>
                Recorded from <strong>Run #{run.runNumber}</strong> at{" "}
                <time dateTime={feed.checkedAt}>{formatUtcTimestamp(feed.checkedAt)}</time>
                {run.trigger ? ` (${TRIGGER[run.trigger]})` : ""}.
                {resolvedDecisions?.source === "derived" ? " Derived directly from this snapshot’s recorded events and scan summary." : ""}
                {" "}See what happened after each warning in the <a className="text-link" href="/ledger">outcomes ledger</a>.
              </p>
              <div className="decision-grid">
                <article className="decision-card">
                  <h3>1. Found</h3>
                  <ul className="decision-list">
                    {decisions.candidatesFound !== undefined ? (
                      <li>
                        <strong>{decisions.candidatesFound}</strong> eligible 7-day Streamflow cliffs scanned
                        {decisions.pricedCandidates !== undefined && (
                          <> · <strong>{decisions.pricedCandidates}</strong> priced{decisions.pricedTokens !== undefined ? ` across ${decisions.pricedTokens} tokens` : ""}</>
                        )}
                      </li>
                    ) : (
                      <li>
                        <strong>{run.schedulesLoaded}</strong> of {run.watchlistTotal} watched schedules verified on Solana
                      </li>
                    )}
                    <li>
                      <strong>{decisions.cliffGroupsEvaluated}</strong> upcoming verified cliff group{decisions.cliffGroupsEvaluated === 1 ? "" : "s"} evaluated against market thresholds
                      {decisions.simultaneousGroups > 0 && (
                        <> (including <strong>{decisions.simultaneousGroups}</strong> combining multiple same-time releases)</>
                      )}
                    </li>
                    {decisions.omittedEscrows > 0 && (
                      <li>
                        <strong>{decisions.omittedEscrows}</strong> lower-value escrow detail{decisions.omittedEscrows === 1 ? "" : "s"} omitted by the display cap (still counted in token totals)
                      </li>
                    )}
                  </ul>
                </article>

                <article className="decision-card">
                  <h3>2. Rejected &amp; why</h3>
                  <ul className="decision-list">
                    {decisions.unpricedCandidates !== undefined && (
                      <li>
                        <strong>{decisions.unpricedCandidates}</strong> unpriced candidate cliff{decisions.unpricedCandidates === 1 ? "" : "s"} (no CoinGecko price; excluded from ranking and warnings)
                      </li>
                    )}
                    {decisions.unpricedWatches > 0 && (
                      <li>
                        <strong>{decisions.unpricedWatches}</strong> published upcoming watch{decisions.unpricedWatches === 1 ? "" : "es"} missing a fresh price
                      </li>
                    )}
                    {decisions.belowRankCutoffTokens !== undefined && decisions.belowRankCutoffTokens > 0 && (
                      <li>
                        <strong>{decisions.belowRankCutoffTokens}</strong> priced token{decisions.belowRankCutoffTokens === 1 ? "" : "s"} outside the top-25 rank cutoff
                      </li>
                    )}
                    <li>
                      <strong>{decisions.belowThresholdGroups}</strong> below the <code>$1,000</code> combined floor
                      {decisions.thinPoolBelowThresholdGroups > 0 && (
                        <> ({decisions.thinPoolBelowThresholdGroups} in thin pools)</>
                      )}
                    </li>
                    <li>
                      <strong>{decisions.withinMarketLimitsGroups}</strong> ≥ <code>$1,000</code> but below both <code>50%</code> reserves and <code>1×</code> 24h volume
                    </li>
                    {decisions.indeterminateGroups > 0 && (
                      <li>
                        <strong>{decisions.indeterminateGroups}</strong> indeterminate (≥ <code>$1,000</code> with missing or <code>$0</code> liquidity/volume)
                      </li>
                    )}
                    <li>
                      <strong>{decisions.thinPoolGroups}</strong> evaluated cliff group{decisions.thinPoolGroups === 1 ? "" : "s"} in thin pools (reserves &lt; <code>$5,000</code>; labeled on cards)
                    </li>
                    {decisions.canceledSchedules > 0 && (
                      <li>
                        <strong>{decisions.canceledSchedules}</strong> canceled schedule{decisions.canceledSchedules === 1 ? "" : "s"} (warnings turned off)
                      </li>
                    )}
                    <li>
                      <strong>{run.suppressedDuplicates}</strong> duplicate event state{run.suppressedDuplicates === 1 ? "" : "s"} suppressed
                    </li>
                  </ul>
                </article>

                <article className="decision-card">
                  <h3>{resolvedDecisions?.source === "derived" ? "3. Warned about (re-evaluated under current rules)" : "3. Warned about"}</h3>
                  {decisions.warningsActive > 0 ? (
                    <>
                      <p>
                        <strong>{decisions.warningsActive}</strong> active cliff warning{decisions.warningsActive === 1 ? "" : "s"} ({run.newUpdates} new state update{run.newUpdates === 1 ? "" : "s"} recorded this run).
                      </p>
                      <ul className="decision-list">
                        {decisions.warned.map((item) => (
                          <li key={`${item.mint}:${item.scheduledAt}`}>
                            {item.reason.startsWith(`${item.symbol} `) ? (
                              <><strong>{item.symbol}</strong>{item.reason.slice(item.symbol.length)}</>
                            ) : (
                              <>
                                <strong>{item.symbol}</strong> · {formatUsd(item.combinedEstimatedUsd)}
                                {item.releaseCount > 1 ? ` (${item.releaseCount} releases combined)` : ""} · {item.reason}
                                {item.thinPool ? " · Thin pool" : ""}
                              </>
                            )}
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p>No upcoming verified cliff exceeded the warning thresholds in this run.</p>
                  )}
                </article>

                <article className="decision-card">
                  <h3>4. Checking next</h3>
                  <ul className="decision-list">
                    <li>
                      <strong>{totalPendingFollowUps}</strong> pending post-cliff follow-up{totalPendingFollowUps === 1 ? "" : "s"}:{" "}
                      {decisions.pendingFollowUps.awaitingClaim} awaiting withdrawal ·{" "}
                      {decisions.pendingFollowUps.awaitingMovement} watching post-claim move ·{" "}
                      {decisions.pendingFollowUps.retryHistory} queued to retry RPC history
                    </li>
                    {decisions.nextUpcomingAt && decisions.nextUpcomingSymbol && (
                      <li>
                        Next upcoming cliff: <strong>{decisions.nextUpcomingSymbol}</strong> at{" "}
                        <time dateTime={decisions.nextUpcomingAt}>{formatShortUtc(decisions.nextUpcomingAt)}</time>
                      </li>
                    )}
                    {decisions.pendingFollowUps.items.map((item) => (
                      <li key={`${item.escrow}:${item.scheduledAt}`}>
                        <strong>{item.symbol}</strong> (
                        <a className="text-link" href={solscanAccountUrl(item.escrow)} rel="noopener">
                          {shortenAddress(item.escrow, 4, 4)} ↗
                        </a>
                        ) · {FOLLOW_UP_STAGE[item.stage]}
                      </li>
                    ))}
                  </ul>
                </article>
              </div>
            </>
          ) : (
            <p>
              {run?.runNumber === 0
                ? "Showing bundled recorded examples — no live worker run has been recorded in this environment yet."
                : "The latest run failed before live checks completed, so the prior snapshot is preserved without new decisions."}
            </p>
          )}
        </section>
        <section aria-labelledby="health-rule">
          <h2 id="health-rule">Health rule</h2>
          <p>A run is marked <strong>healthy</strong> when the open-account scan, prior-watch batch, every pinned and upcoming schedule, and every CoinGecko price batch finish, every ranked row has a fresh price from this run, and at least <strong>{tolerancePct}%</strong> of upcoming watched schedules are priced. Pending or incomplete post-cliff receipt checks are shown per card and never mark a run partial.</p>
          <p>Price coverage counts upcoming escrows published in the feed, including pinned watches. The seven-day scan counts all eligible cliffs separately. A <strong>failed</strong> run leaves the previous snapshot in place as <strong>cached</strong>.</p>
        </section>
        <section aria-labelledby="last-automatic">
          <h2 id="last-automatic">Recorded cadence by trigger</h2>
          <p>
            Of <strong>{counts.total}</strong> recorded runs in this snapshot:{" "}
            <strong>{counts.scheduler}</strong> external scheduler (<code>trigger=scheduler</code>),{" "}
            <strong>{counts.githubSchedule}</strong> GitHub backup cron (<code>:07/:27/:47</code>), and{" "}
            <strong>{counts.manual}</strong> manual.
          </p>
          {latest ? (
            <p>
              Latest automatic run: <strong><time dateTime={latest.at}>{formatUtcTimestamp(latest.at)}</time></strong> ({formatAge(latest.at, now)}) · {TRIGGER[latest.trigger]} · {latest.status}
              {previous && <><br />Time since the preceding automatic run: {formatDurationBetween(previous.at, latest.at)?.slice(1)}.</>}
            </p>
          ) : (
            <p>
              No automatic runs (external scheduler or GitHub backup cron) have been recorded in this snapshot yet.
              {counts.manual > 0 ? ` ${counts.manual} manual run${counts.manual === 1 ? " is" : "s are"} recorded.` : ""}
            </p>
          )}
          {history.length > 0 && (
            <details className="run-history">
              <summary>
                Observed runs ({history.length}) · {counts.scheduler} scheduler · {counts.githubSchedule} GitHub cron · {counts.manual} manual
              </summary>
              <ol>
                {history.map((entry, index) => (
                  <li key={index} className="run-history-item">
                    <div className="run-history-top">
                      <time dateTime={entry.at}>{formatUtcTimestamp(entry.at)}</time>
                      <span>{TRIGGER[entry.trigger] ?? entry.trigger} · {entry.status}</span>
                      <span>{entry.newUpdates} new · {entry.suppressedDuplicates} suppressed</span>
                    </div>
                    {entry.decisions ? (
                      <p className="run-decision-line">
                        {entry.decisions.candidatesFound !== undefined ? `Found ${entry.decisions.candidatesFound} cliffs` : `Evaluated ${entry.decisions.cliffGroupsEvaluated} groups`}
                        {entry.decisions.unpricedCandidates ? ` · ${entry.decisions.unpricedCandidates} unpriced` : ""}
                        {` · ${entry.decisions.belowThresholdGroups} below $1k`}
                        {entry.decisions.withinMarketLimitsGroups ? ` · ${entry.decisions.withinMarketLimitsGroups} within limits` : ""}
                        {entry.decisions.indeterminateGroups ? ` · ${entry.decisions.indeterminateGroups} indeterminate` : ""}
                        {entry.decisions.thinPoolGroups ? ` · ${entry.decisions.thinPoolGroups} thin pool` : ""}
                        {` · Warned ${entry.decisions.warningsActive}`}
                        {entry.decisions.warnedSymbols.length > 0 ? ` (${entry.decisions.warnedSymbols.join(", ")})` : ""}
                        {` · Next: ${entry.decisions.pendingFollowUps} follow-up${entry.decisions.pendingFollowUps === 1 ? "" : "s"}`}
                      </p>
                    ) : null}
                    {entry.decisions && (() => {
                      const change = warningChanges(entry.decisions, history[index + 1]?.decisions);
                      if (!change) return null;
                      return (
                        <p className="run-change-line">
                          {change.added.length === 0 && change.cleared.length === 0
                            ? "Compared with the run before: no warning appeared or cleared."
                            : <>Compared with the run before:{change.added.length > 0 ? ` raised ${change.added.join(", ")}` : ""}{change.added.length > 0 && change.cleared.length > 0 ? ";" : ""}{change.cleared.length > 0 ? ` cleared ${change.cleared.join(", ")}` : ""}.</>}
                        </p>
                      );
                    })()}
                    {entry.decisions?.warnedReasons && entry.decisions.warnedReasons.length > 0 && (
                      <details className="run-reasons">
                        <summary>Why it warned ({entry.decisions.warnedReasons.length})</summary>
                        <ul>{entry.decisions.warnedReasons.map((reason, i) => <li key={i}>{reason}</li>)}</ul>
                      </details>
                    )}
                    {!entry.decisions && entry.status === "failed" && (
                      <p className="run-decision-line">Run failed; previous snapshot preserved.</p>
                    )}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </section>
        <p><a className="button button-small" href="/app?mode=live">Open the live radar →</a></p>
      </main>
      <SiteFooter />
    </div>
  );
}
