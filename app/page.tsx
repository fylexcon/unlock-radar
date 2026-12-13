import { redirect } from "next/navigation";
import { getLive, getReplay } from "../lib/feed";
import { healthySnapshot, summarizeScheduler } from "../lib/cadence";
import { resolveRunDecisions } from "../lib/decisions";
import { formatSimultaneousCliffLabel, groupSimultaneousCliffs } from "../lib/ranking";
import { relockSummary } from "../lib/state";
import { isThinPool, STREAMFLOW, THIN_POOL_RESERVE_USD } from "../lib/watchlist";
import { CoinGeckoBadge } from "./brand";
import { FeedbackForm } from "./feedback-form";
import { SubscribeForm } from "./subscribe-form";
import { SiteFooter, SiteNav } from "./site";
import { feedbackEnabled, subscribeEnabled } from "../lib/feedback";
import { formatUsd, formatDurationBetween, formatShortUtc, formatRatio, formatTokenAmount, formatPercentShare, solscanTxUrl } from "./format";

export const dynamic = "force-dynamic";

const steps = [
  ["Watch the schedule", "The worker scans Streamflow escrows on Solana, groups cliffs by token mint, and ranks up to 25 tokens due in the next seven days by summed USD value."],
  ["Verify on-chain", "Each cliff is checked against finalized Solana accounts. Receipts are matched to token balance changes."],
  ["Flag large unlocks", "CoinGecko DEX reserves and 24-hour volume put the size of each upcoming release in context and flag thin pools."],
];

function buildQuestions(scheduleAnswer: string): [string, string][] {
  return [
    ["What does Unlock Radar do?", "It groups verified Streamflow cliffs by token mint and watches up to 25 of the highest-value priced tokens due in the next seven days (with each token expandable to its individual escrows), plus pinned escrows and recent follow-ups. Before a cliff, it compares the size of the release with DEX liquidity and trading volume. After a cliff, it looks for the withdrawal and the first outgoing transaction from the recipient token account, and links each step to the transaction on Solscan."],
    ["What is a token unlock?", "A token unlock makes previously locked tokens available to claim. A cliff is a scheduled release at a specific time."],
    ["What triggers a market warning?", `Upcoming verified releases for the same token mint that unlock at the exact same timestamp are summed before any threshold check. A warning fires when the combined estimated value is at least $1,000 and reaches at least 50% of aggregate DEX reserves or one times reported 24-hour volume. Tokens with aggregate DEX reserves below ${formatUsd(THIN_POOL_RESERVE_USD)} are also labeled thin pool. These ratios describe the scale of a release, not a price forecast.`],
    ["Where does the data come from?", "Schedules, withdrawals and transfers come from finalized Solana mainnet data read over Helius JSON-RPC. Token price, aggregate DEX reserves and 24-hour volume come from the CoinGecko Pro on-chain API."],
    ["How often is the feed checked?", scheduleAnswer],
    ["What can a receipt prove?", "A receipt proves a withdrawal and the first same-mint debit from the recipient token account. A relock needs a matching Streamflow escrow deposit. If transaction history is incomplete, the outcome stays unknown."],
    ["What are the limits?", "Only verified Streamflow cliffs with a CoinGecko price can enter the ranking. Recurring installments are excluded. Jupiter Lock and other vesting programs are not tracked yet. Sales through a different wallet or token account are not detected. Missing market data is shown as unavailable, never filled in."],
    ["Is this financial advice?", "No. Unlock Radar shows public data and simple ratios. It does not predict prices or recommend trades. Verify every receipt on Solscan before acting."],
    ["Does it need my wallet?", "No. There is no wallet connection, no sign-in and no tracking. Email is optional: the alert signup keeps only your address with our email provider, and feedback includes an email only if you add one."],
  ];
}


export default async function HomePage({ searchParams }: {
  searchParams: Promise<{ mode?: string }>;
}) {
  const { mode } = await searchParams;
  if (mode === "live" || mode === "replay") redirect("/app?mode=" + mode);

  const [feed, replay] = await Promise.all([getLive(), getReplay()]);
  const now = new Date().toISOString();
  const scheduler = summarizeScheduler(feed, Date.parse(now));
  const questions = buildQuestions(scheduler.faqAnswer);
  const resolvedDecisions = resolveRunDecisions(feed);
  const decisions = resolvedDecisions?.decisions;
  const totalPendingFollowUps = decisions
    ? decisions.pendingFollowUps.awaitingClaim +
      decisions.pendingFollowUps.awaitingMovement +
      decisions.pendingFollowUps.retryHistory
    : 0;
  const isLive = healthySnapshot(feed);
  const partial = feed.mode === "live" && !isLive;
  const warningGroups = feed.mode === "live"
    ? groupSimultaneousCliffs(feed.events, now)
        .filter((group) => group.activeWarning)
        .sort((a, b) => b.combinedEstimatedUsd - a.combinedEstimatedUsd || a.key.localeCompare(b.key))
    : [];
  const topWarning = warningGroups[0];
  const market = topWarning?.market;
  const proof = replay.events[0];
  const share = proof?.withdrawal && proof?.movement?.kind === "new_lock"
    ? formatPercentShare(proof.movement.amount, proof.withdrawal.amount)
    : null;

  const showReplay = !isLive && !topWarning && share !== null;
  const elapsed = proof?.withdrawal && proof.movement
    ? formatDurationBetween(proof.withdrawal.at, proof.movement.at)
    : null;

  return (
    <div className="landing">
      <SiteNav />
      <main>
        <section className="landing-hero wrap">
          <div className="hero-copy">
            <p className="eyebrow"><span className="dot dot-sky" /> Solana unlock monitor</p>
            <h1>See the <em>unlock</em> coming.</h1>
            <p className="hero-description">Compare a Solana token unlock with trading volume and liquidity. Then trace the first transfer after withdrawal.</p>
            <div className="hero-actions">
              <a className="button button-dark" href={showReplay ? "/app?mode=replay" : "/app?mode=live"}>
                {showReplay ? "Replay NEET" : "Open radar"} <span aria-hidden="true">→</span>
              </a>
              <a className="text-link" href={showReplay ? "/app?mode=live" : "/app?mode=replay"}>
                {showReplay ? "Inspect last check" : "Replay NEET"} <span aria-hidden="true">↗</span>
              </a>
            </div>
            <CoinGeckoBadge />
          </div>
          <div className="hero-visual">
            <div className="radar-disc" aria-hidden="true"><span /><span /><span /><i /><b /><div className="radar-sweep" /></div>
            <article className="hero-signal">
              <div className="signal-top">
                <span className={topWarning ? "signal-warning" : "signal-neutral"}>{topWarning ? (isThinPool(market) ? "⚠ Market warning · Thin pool" : "⚠ Market warning") : isLive ? "Monitoring" : showReplay ? "Confirmed relock" : "Cached snapshot"}</span>
                <span className="signal-live"><span className={"dot " + (isLive ? "dot-emerald" : "dot-amber")} />{isLive ? "Live feed" : showReplay ? "Recorded replay" : partial ? "Partial check" : "Latest available"}</span>
              </div>
              {topWarning && market ? (
                <>
                  <h2>{topWarning.symbol}</h2>
                  <p>
                    {topWarning.releaseCount > 1
                      ? `${formatSimultaneousCliffLabel(topWarning.releaseCount, topWarning.combinedEstimatedUsd)} · ${formatShortUtc(topWarning.scheduledAt)}`
                      : `${formatTokenAmount(topWarning.combinedAmount)} tokens · ${formatShortUtc(topWarning.scheduledAt)}`}
                  </p>
                  <dl className="signal-metrics">
                    <div><dt>{topWarning.releaseCount > 1 ? "Combined unlock value" : "Est. unlock value"}</dt><dd>{formatUsd(topWarning.combinedEstimatedUsd)}</dd></div>
                    <div><dt>Relative to 24h volume</dt><dd>{market.volumeUsd === null ? "Unavailable" : formatRatio(topWarning.combinedEstimatedUsd, market.volumeUsd) ?? "Undefined"}</dd></div>
                  </dl>
                  <small>
                    {market.reserveUsd === null ? "Reserves unavailable" : `Reserves ${formatUsd(market.reserveUsd)}`} ·{" "}
                    {market.volumeUsd === null ? "24h vol unavailable" : `24h vol ${formatUsd(market.volumeUsd)}`} · As of {formatShortUtc(market.at)}
                  </small>
                </>
              ) : showReplay && proof.withdrawal && proof.movement ? (
                <>
                  <h2>{share} relocked</h2>
                  <p>NEET · {formatShortUtc(proof.movement.at)}</p>
                  <dl className="signal-metrics">
                    <div><dt>Withdrawn</dt><dd>≈{formatTokenAmount(proof.withdrawal.amount.split(".")[0])}</dd></div>
                    <div><dt>New escrow</dt><dd>≈{formatTokenAmount(proof.movement.amount.split(".")[0])}</dd></div>
                  </dl>
                </>
              ) : (
                <>
                  <h2>{isLive ? "No active warnings" : "Awaiting a fresh check"}</h2>
                  <p>{isLive ? "The worker continues to check watched escrows." : "Review the last available snapshot in the monitor."}</p>
                </>
              )}
              <a className="text-link" href={showReplay ? "/app?mode=replay" : "/app?mode=live"}>{showReplay ? "Trace the relock" : "View feed"} <span aria-hidden="true">↗</span></a>
            </article>
          </div>
        </section>
        <div className="stats-band">
          <dl className="landing-stats wrap">
            <div><dt>Watched escrows</dt><dd>{feed.events.length}</dd></div>
            <div>
              <dt>Cliffs with active warnings{partial ? " · Partial coverage could undercount warnings" : ""}</dt>
              <dd>{isLive ? warningGroups.length : "Unavailable"}</dd>
            </div>
            <div><dt>Snapshot{isLive ? "" : partial ? " · Partial" : " · Cached"}</dt><dd><a className="check-link" href="/status"><time dateTime={feed.checkedAt}>{formatShortUtc(feed.checkedAt)}</time> <span aria-hidden="true">↗</span></a></dd></div>
          </dl>
        </div>
        <section className="landing-section wrap" id="how">
          <h2>From schedule to signal.</h2>
          <ol className="process-grid">
            {steps.map(([title, description], index) => (
              <li key={title}><span className="process-index">{index + 1}</span><h3>{title}</h3><p>{description}</p></li>
            ))}
          </ol>
        </section>
        <section className="landing-section decision-band wrap" id="decisions" aria-labelledby="decisions-heading">
          <div className="decision-band-head">
            <div>
              <p className="eyebrow">Latest agent run</p>
              <h2 id="decisions-heading">What the agent decided.</h2>
            </div>
            <a className="text-link" href="/status#agent-decisions">Full per-run trail on Status <span aria-hidden="true">↗</span></a>
          </div>
          {decisions && feed.run ? (
            <div className="decision-grid">
              <article className="decision-card">
                <h3>Found</h3>
                <p>
                  {decisions.candidatesFound !== undefined
                    ? `${decisions.candidatesFound} eligible 7-day cliffs scanned (${decisions.pricedCandidates ?? 0} priced${decisions.pricedTokens !== undefined ? ` across ${decisions.pricedTokens} tokens` : ""}). `
                    : `${feed.run.schedulesLoaded}/${feed.run.watchlistTotal} watched schedules verified. `}
                  Evaluated <strong>{decisions.cliffGroupsEvaluated}</strong> upcoming cliff group{decisions.cliffGroupsEvaluated === 1 ? "" : "s"}
                  {decisions.simultaneousGroups > 0 ? ` (${decisions.simultaneousGroups} combining same-time releases)` : ""}.
                </p>
              </article>
              <article className="decision-card">
                <h3>Rejected &amp; filtered</h3>
                <p>
                  {decisions.unpricedCandidates !== undefined ? `${decisions.unpricedCandidates} unpriced · ` : ""}
                  {decisions.belowThresholdGroups} below $1,000 floor ·{" "}
                  {decisions.withinMarketLimitsGroups} within market limits
                  {decisions.indeterminateGroups > 0 ? ` · ${decisions.indeterminateGroups} indeterminate` : ""}
                  {decisions.thinPoolGroups > 0 ? ` · ${decisions.thinPoolGroups} in thin pools` : ""}
                  {` · ${feed.run.suppressedDuplicates} duplicate states suppressed`}.
                </p>
              </article>
              <article className="decision-card">
                <h3>{resolvedDecisions?.source === "derived" ? "Warned about (re-evaluated under current rules)" : "Warned about"}</h3>
                {decisions.warningsActive > 0 ? (
                  <p>
                    <strong>{decisions.warningsActive}</strong> active cliff warning{decisions.warningsActive === 1 ? "" : "s"}:{" "}
                    {decisions.warned
                      .slice(0, 4)
                      .map((item) =>
                        `${item.symbol} (${formatUsd(item.combinedEstimatedUsd)}${item.releaseCount > 1 ? `, ${item.releaseCount} combined` : ""}${item.thinPool ? ", thin pool" : ""})`,
                      )
                      .join(" · ")}
                    {decisions.warningsActive > 4 ? ` · +${decisions.warningsActive - 4} more` : ""}.
                  </p>
                ) : (
                  <p>No upcoming verified cliff exceeded the warning threshold in Run #{feed.run.runNumber}.</p>
                )}
              </article>
              <article className="decision-card">
                <h3>Checking next</h3>
                <p>
                  <strong>{totalPendingFollowUps}</strong> pending post-cliff follow-up{totalPendingFollowUps === 1 ? "" : "s"} ({decisions.pendingFollowUps.awaitingClaim} awaiting claim, {decisions.pendingFollowUps.awaitingMovement} post-claim watch, {decisions.pendingFollowUps.retryHistory} history retries).
                  {decisions.nextUpcomingAt && decisions.nextUpcomingSymbol
                    ? ` Next upcoming cliff: ${decisions.nextUpcomingSymbol} at ${formatShortUtc(decisions.nextUpcomingAt)}.`
                    : ""}
                </p>
              </article>
            </div>
          ) : (
            <p className="decision-empty">
              {feed.run?.runNumber === 0
                ? "Showing bundled recorded fixtures — no live worker run is recorded in this environment yet."
                : "The latest run failed before completing live checks, leaving the previous snapshot preserved."}
            </p>
          )}
        </section>
        <section className="proof-band wrap" id="proof">
          <div>
            <p className="eyebrow">On-chain proof</p>
            <h2>Every confirmed move comes with a receipt.</h2>
            <p>The recipient claimed NEET {proof?.withdrawal && formatDurationBetween(proof.scheduledAt, proof.withdrawal.at)?.slice(1)} after the scheduled unlock. {proof && relockSummary(proof)}</p>
          </div>
          <div className="proof-receipts">
            {proof?.withdrawal && <a href={solscanTxUrl(proof.withdrawal.signature)}>
              <span><strong>Withdrawal confirmed</strong><small>{formatTokenAmount(proof.withdrawal.amount)} {proof.symbol}</small></span><span>Solscan ↗</span>
            </a>}
            {proof?.movement && <a href={solscanTxUrl(proof.movement.signature)}>
              <span><strong>Relock confirmed</strong><small>{formatTokenAmount(proof.movement.amount)} {proof.symbol}{share ? " · " + share + " of the claim" : ""}</small></span><span>Solscan ↗</span>
            </a>}
          </div>
        </section>
        {proof?.withdrawal && proof.movement && share && (
          <section className="landing-section demo-grid wrap" aria-labelledby="replay-heading">
            <div>
              <p className="eyebrow">Recorded replay · NEET</p>
              <h2 id="replay-heading">How much went back into escrow?</h2>
              <p>Inspect the first outgoing transaction. Compare the escrow deposit with the claim and see the separate Streamflow fee transfer in the same receipt.</p>
              <a className="button button-dark" href="/app?mode=replay">Step through the evidence <span aria-hidden="true">→</span></a>
            </div>
            <figure className="relock-figure">
              <figcaption>Share of the withdrawal sent to a new escrow</figcaption>
              <strong>{share}</strong>
              <div className="relock-scale" aria-hidden="true"><span style={{ width: share }} /></div>
              <div className="relock-legend"><span>Relocked</span><span>Outside this deposit</span></div>
              <dl>
                <div><dt>Time after withdrawal</dt><dd>{elapsed}</dd></div>
                <div><dt>Tokens relocked</dt><dd>{formatTokenAmount(proof.movement.amount)} NEET</dd></div>
              </dl>
            </figure>
          </section>
        )}
        <section className="landing-section data-section wrap" id="data">
          <h2>Data sources</h2>
          <div className="data-grid">
            <article><h3>Market context</h3><p>CoinGecko Pro provides Solana token prices, aggregate DEX reserves, and reported 24-hour volume.</p><code>GET /api/v3/onchain/networks/solana/tokens/multi/{"{addresses}"}</code><CoinGeckoBadge /></article>
            <article><h3>Chain verification</h3><p>Helius Solana mainnet JSON-RPC reads finalized Streamflow escrow accounts and SPL token transfers.</p><p className="rpc-methods"><code>getProgramAccounts</code> <code>getMultipleAccounts</code> <code>getAccountInfo</code> <code>getTokenSupply</code> <code>getSignaturesForAddress</code> <code>getTransaction</code></p><a className="text-link" href={"https://solscan.io/account/" + STREAMFLOW}>Streamflow program ↗</a></article>
          </div>
        </section>
        <section className="landing-section faq-section wrap" id="faq">
          <h2>FAQs</h2>
          <div>{questions.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div>
        </section>
        <section className="landing-section feedback-section wrap" id="alerts">
          <div>
            <h2>Get unlock alerts.</h2>
            <p><a className="text-link" href="/feed.xml">Subscribe via RSS ↗</a> for market warnings and verified movements. No account needed.</p>
            <p>Or join the list for future email alerts and product updates.</p>
          </div>
          <SubscribeForm enabled={subscribeEnabled()} />
        </section>
        <section className="landing-section feedback-section wrap" id="feedback">
          <div>
            <h2>Didn&apos;t find your answer?</h2>
            <p>Tell us what is missing or which unlock we should watch next. Read the <a className="text-link" href="/methodology">methodology</a> for the full rules.</p>
          </div>
          <FeedbackForm enabled={feedbackEnabled()} page="/" />
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
