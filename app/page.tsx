import { redirect } from "next/navigation";
import { getLive, getReplay } from "../lib/feed";
import { healthySnapshot, summarizeScheduler } from "../lib/cadence";
import { resolveRunDecisions } from "../lib/decisions";
import { groupSimultaneousCliffs } from "../lib/ranking";
import { relockSummary } from "../lib/state";
import { STREAMFLOW, THIN_POOL_RESERVE_USD } from "../lib/watchlist";
import { Scope } from "./scope";
import { DAY, scopeSignals } from "./scope-data";
import { ReceiptArc, RunMandala, ShareDial, SignalArcs, SonarRings, SourceMap, StepGlyph, UnlockSkyline } from "./art";
import { RunPulse } from "./run-pulse";
import { TraceCard } from "./agent-trace";
import { featuredReasoning, verdictCounts } from "../lib/reasoning";
import { CoinGeckoBadge } from "./brand";
import { SITE_URL } from "./site-url";
import { TOOLS } from "../lib/agent-api";
import { FeedbackForm } from "./feedback-form";
import { SubscribeForm } from "./subscribe-form";
import { SiteFooter, SiteNav } from "./site";
import { feedbackEnabled, subscribeEnabled } from "../lib/feedback";
import { formatUsd, formatDurationBetween, formatShortUtc, formatTokenAmount, formatPercentShare, solscanTxUrl } from "./format";

export const dynamic = "force-dynamic";

const steps = [
  ["Observe", "Every hour the worker scans Streamflow escrows on Solana, verifies each cliff against finalized accounts and groups same-time releases by token mint."],
  ["Price", "It asks CoinGecko's on-chain API for each token's price, aggregate DEX reserves and 24-hour volume, and marks any missing input as unavailable."],
  ["Decide", "Four checks per cliff group lead to an alert, a hold or a skip, written up with its reason, its confidence and the market change that would flip it."],
  ["Act", "New warnings go out on the live feed and the RSS feed. States it already published are suppressed, so a warning is sent once."],
  ["Follow up", "After the cliff it looks for the claim and the first outgoing transaction, and records what happened next to its warning in the outcomes ledger."],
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
    ["Can my own AI agent use it?", `Yes. Unlock Radar is also a read-only MCP server at ${SITE_URL}/api/mcp. Add it to any agent that speaks the Model Context Protocol and it can list upcoming unlocks with the agent's verdicts, read the full decision trace for a token, check what happened after each warning, and see the latest run. No key or sign-in is needed.`],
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
  const groups = groupSimultaneousCliffs(feed.events, now);
  const warningGroups = groups.filter(group => group.activeWarning);
  const signals = scopeSignals(groups);
  const traces = featuredReasoning(groups, feed.events, now, 2, feed.runHistory);
  const verdicts = verdictCounts(groups, feed.events, now);
  const decided = verdicts.alert + verdicts.hold + verdicts.skip;
  const nextTest = traces
    .filter(trace => trace.verdict === "alert")
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))[0];
  const nowMs = Date.parse(now);
  const inRadarWindow = (at: string) => {
    const left = Date.parse(at) - nowMs;
    return left > 0 && left <= 7 * DAY;
  };
  const radarCliffs = signals.filter(signal => inRadarWindow(signal.scheduledAt)).length;
  const warningsInWindow = warningGroups.filter(group => inRadarWindow(group.scheduledAt)).length;
  const warningsLater = warningGroups.length - warningsInWindow;
  const proof = replay.events[0];
  const share = proof?.withdrawal && proof?.movement?.kind === "new_lock"
    ? formatPercentShare(proof.movement.amount, proof.withdrawal.amount)
    : null;

  const showReplay = !isLive && (!warningGroups.length || !partial) && share !== null;
  const elapsed = proof?.withdrawal && proof.movement
    ? formatDurationBetween(proof.withdrawal.at, proof.movement.at)
    : null;

  return (
    <div className="landing">
      <SiteNav />
      <main>
        <section className="landing-hero wrap">
          <div className="hero-copy">
            <p className="eyebrow"><span className="solana-mark" aria-hidden="true" /> Solana unlock monitor</p>
            <h1>See unlocks<br /><em>coming.</em></h1>
            <p className="hero-description">Our agent flags large unlocks against market volume and liquidity, then traces the first transfer after withdrawal.</p>
            <div className="hero-actions">
              <a className="button button-dark" href={showReplay ? "/app?mode=replay" : "/app?mode=live"}>
                {showReplay ? "Replay NEET" : "Open radar"} <span aria-hidden="true">→</span>
              </a>
              <a className="button button-ghost" href={showReplay ? "/app?mode=live" : "/app?mode=replay"}>
                {showReplay ? "Inspect last check" : "Replay NEET"} <span aria-hidden="true">↗</span>
              </a>
            </div>
            <CoinGeckoBadge />
          </div>
          <Scope signals={signals} renderedAt={now} label={isLive ? "Live feed" : partial ? "Partial feed" : "Cached feed"} />
        </section>
        <div className="stats-band">
          <div className="skyline-wrap wrap">
            <UnlockSkyline points={signals} renderedAt={now} />
            <div className="skyline-axis" aria-hidden="true"><span>Now</span><span>+7 days</span></div>
          </div>
          <dl className="landing-stats wrap">
            {feed.run?.ranking && <div><dt>Eligible 7-day cliffs</dt><dd>{feed.run.ranking.candidates}</dd></div>}
            <div><dt>Watched escrows</dt><dd>{feed.events.length}</dd></div>
            <div>
              <dt>All active warnings{partial ? " · Partial coverage could undercount warnings" : ""}</dt>
              <dd>{isLive ? warningGroups.length : "Unavailable"}</dd>
              {isLive && warningGroups.length > 0 && (
                <dd className="stat-note">{warningsInWindow} on the 7-day radar{warningsLater > 0 ? ` · ${warningsLater} later` : ""}</dd>
              )}
            </div>
            <div><dt>Snapshot{isLive ? "" : partial ? " · Partial" : " · Cached"}</dt><dd><a className="check-link" href="/status"><time dateTime={feed.checkedAt}>{formatShortUtc(feed.checkedAt)}</time> <span aria-hidden="true">↗</span></a></dd></div>
          </dl>
        </div>
        <section className="landing-section decision-band wrap" id="decisions" aria-labelledby="decisions-heading">
          <div className="decision-band-head">
            {decisions && (
              <figure className="run-art">
                <RunMandala mix={{
                  warned: decisions.warningsActive,
                  within: decisions.withinMarketLimitsGroups,
                  below: decisions.belowThresholdGroups,
                  indeterminate: decisions.indeterminateGroups,
                  total: decisions.cliffGroupsEvaluated,
                }} />
                <figcaption>
                  <span><i className="seed-key warn" />{decisions.warningsActive} warned</span>
                  <span><i className="seed-key ok" />{decisions.withinMarketLimitsGroups} within limits</span>
                  <span><i className="seed-key low" />{decisions.belowThresholdGroups} below floor</span>
                  {decisions.indeterminateGroups > 0 && <span><i className="seed-key unknown" />{decisions.indeterminateGroups} indeterminate</span>}
                </figcaption>
              </figure>
            )}
            <div>
              <p className="eyebrow">Latest agent run {!!feed.run?.runNumber && "#" + feed.run.runNumber}</p>
              <h2 id="decisions-heading">What the agent decided</h2>
            </div>
            <div className="decision-band-links">
              <a className="text-link" href="/status#agent-decisions">Run history <span aria-hidden="true">↗</span></a>
              <a className="text-link" href="/ledger">Outcomes ledger <span aria-hidden="true">↗</span></a>
            </div>
          </div>
          <RunPulse history={feed.runHistory} cadence={scheduler.cadence} />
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
                  {radarCliffs !== decisions.cliffGroupsEvaluated
                    ? ` ${radarCliffs} of them are still ahead within seven days and plotted on the radar now.`
                    : ""}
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
        {traces.length > 0 && (
          <section className="landing-section trace-section wrap" id="reasoning" aria-labelledby="reasoning-heading">
            <div className="trace-section-head">
              <div>
                <p className="eyebrow">Decision trace</p>
                <h2 id="reasoning-heading">Why the agent decided</h2>
              </div>
              <p>
                The agent weighed {decided} upcoming priced cliff{decided === 1 ? "" : "s"}:{" "}
                <strong>{verdicts.alert}</strong> alert{verdicts.alert === 1 ? "" : "s"}, <strong>{verdicts.skip}</strong> skipped
                {verdicts.hold > 0 ? <>, <strong>{verdicts.hold}</strong> on hold for missing data</> : null}.
                Every reason below is written from the release value, CoinGecko&apos;s DEX reserves and 24h volume,
                and the escrow state read on Solana. Here are all the alerts, any holds, and the skips that came closest to a line.
              </p>
            </div>
            <div className="trace-grid">
              {traces.map(trace => <TraceCard key={trace.key} reasoning={trace} />)}
            </div>
            {nextTest && (
              <p className="trace-next-test">
                <b>Next call to be tested:</b> {nextTest.symbol} unlocks at{" "}
                <time dateTime={nextTest.scheduledAt}>{formatShortUtc(nextTest.scheduledAt)}</time>. After that the agent
                checks on Solana whether the tokens were claimed and where they went first, and records the result in the{" "}
                <a className="text-link" href="/ledger">outcomes ledger <span aria-hidden="true">↗</span></a>.
              </p>
            )}
            <a className="text-link" href="/app">See every cliff with its reasoning <span aria-hidden="true">↗</span></a>
          </section>
        )}
        <section className="landing-section wrap" id="how">
          <p className="eyebrow">How it works</p>
          <h2>The agent loop, every hour</h2>
          <ol className="process-grid loop-grid">
            {steps.map(([title, description], index) => (
              <li key={title}><StepGlyph index={index} /><span className="process-index">0{index + 1}</span><h3>{title}</h3><p>{description}</p></li>
            ))}
          </ol>
        </section>
        <section className="landing-section agent-api-section wrap" id="mcp" aria-labelledby="mcp-heading">
          <div className="agent-api-copy">
            <p className="eyebrow">For other agents</p>
            <h2 id="mcp-heading">Ask the radar from your own agent</h2>
            <p>
              The same decisions are served as a read-only Model Context Protocol server. Point any MCP client at the address
              below and your agent can ask what unlocks are coming, why each was flagged or skipped, and how past warnings turned out.
            </p>
            <pre className="agent-api-url"><code>{`${SITE_URL}/api/mcp`}</code></pre>
          </div>
          <ul className="agent-api-tools">
            {TOOLS.map(tool => (
              <li key={tool.name}><code>{tool.name}</code><span>{tool.title}</span></li>
            ))}
          </ul>
        </section>
        <section className="proof-band wrap" id="proof">
          <div>
            <p className="eyebrow">On-chain proof · NEET</p>
            <h2>Follow the receipts.</h2>
            {share && <ReceiptArc share={parseFloat(share) / 100} />}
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
              <div className="dial-wrap">
                <ShareDial share={parseFloat(share) / 100} />
                <strong>{share}</strong>
              </div>
              <div className="relock-legend"><span>Relocked</span><span>Outside this deposit</span></div>
              <dl>
                <div><dt>Time after withdrawal</dt><dd>{elapsed}</dd></div>
                <div><dt>Tokens relocked</dt><dd>{formatTokenAmount(proof.movement.amount)} NEET</dd></div>
              </dl>
            </figure>
          </section>
        )}
        <section className="landing-section data-section wrap" id="data">
          <p className="eyebrow">Infrastructure</p><h2>Data sources</h2>
          <SourceMap />
          <div className="data-grid">
            <article><h3>Market context</h3><p>CoinGecko Pro provides Solana token prices, aggregate DEX reserves, and reported 24-hour volume.</p><code>GET /api/v3/onchain/networks/solana/tokens/multi/{"{addresses}"}</code><CoinGeckoBadge /></article>
            <article><h3>Chain verification</h3><p>Helius Solana mainnet JSON-RPC reads finalized Streamflow escrow accounts and SPL token transfers.</p><p className="rpc-methods"><code>getProgramAccounts</code> <code>getMultipleAccounts</code> <code>getAccountInfo</code> <code>getTokenSupply</code> <code>getSignaturesForAddress</code> <code>getTransaction</code></p><a className="text-link" href={"https://solscan.io/account/" + STREAMFLOW}>Streamflow program ↗</a></article>
          </div>
        </section>
        <section className="landing-section faq-section wrap" id="faq">
          <div className="faq-art"><h2>FAQs</h2><SonarRings /></div>
          <div>{questions.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div>
        </section>
        <section className="landing-section feedback-section wrap" id="alerts">
          <div>
            <SignalArcs />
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
