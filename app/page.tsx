import { redirect } from "next/navigation";
import { getLive, getReplay } from "../lib/feed";
import { healthySnapshot } from "../lib/cadence";
import { isActiveWarning, relockSummary } from "../lib/state";
import { STREAMFLOW } from "../lib/watchlist";
import { CoinGeckoBadge } from "./brand";
import { FeedbackForm } from "./feedback-form";
import { SubscribeForm } from "./subscribe-form";
import { CountUp } from "./motion";
import { SiteFooter, SiteNav } from "./site";
import { feedbackEnabled, subscribeEnabled } from "../lib/feedback";
import { demoVideo } from "../lib/demo-video";
import { formatDurationBetween, formatShortUtc, formatRatio, formatTokenAmount, formatPercentShare, solscanTxUrl } from "./format";

export const dynamic = "force-dynamic";

const steps = [
  ["Watch the schedule", "A scheduled worker follows a fixed watchlist of Streamflow escrows on Solana."],
  ["Verify on-chain", "Each cliff is checked against finalized Solana accounts. Receipts are matched to token balance changes."],
  ["Flag large unlocks", "CoinGecko DEX reserves and 24-hour volume put the size of each upcoming release in context."],
];

const questions = [
  ["What does Unlock Radar do?", "It watches a fixed list of Streamflow vesting escrows on Solana. Before a cliff, it compares the size of the release with DEX liquidity and trading volume. After a cliff, it looks for the withdrawal and the first outgoing transaction from the recipient token account, and links each step to the transaction on Solscan."],
  ["What is a token unlock?", "A token unlock makes previously locked tokens available to claim. A cliff is a scheduled release at a specific time."],
  ["What triggers a market warning?", "An upcoming verified unlock qualifies when its estimated value is at least $1,000 and reaches at least 50% of aggregate DEX reserves or one times reported 24-hour volume. These ratios describe the scale of a release, not a price forecast."],
  ["Where does the data come from?", "Schedules, withdrawals and transfers come from finalized Solana mainnet data read over Helius JSON-RPC. Token price, aggregate DEX reserves and 24-hour volume come from the CoinGecko Pro on-chain API."],
  ["How often is the feed checked?", "An external scheduler triggers the worker hourly, with GitHub’s schedule as a backup. The radar shows the snapshot time and labels a snapshot older than three hours as cached."],
  ["What can a receipt prove?", "A receipt proves a withdrawal and the first same-mint debit from the recipient token account. A relock needs a matching Streamflow escrow deposit. If transaction history is incomplete, the outcome stays unknown."],
  ["What are the limits?", "Coverage is a small, fixed Streamflow watchlist, not every Solana token. Jupiter Lock and other vesting programs are not tracked yet. Sales through a different wallet or token account are not detected. Missing market data is shown as unavailable, never filled in."],
  ["Is this financial advice?", "No. Unlock Radar shows public data and simple ratios. It does not predict prices or recommend trades. Verify every receipt on Solscan before acting."],
  ["Does it need my wallet?", "No. There is no wallet connection, no sign-in and no tracking. Email is optional: the alert signup keeps only your address with our email provider, and feedback includes an email only if you add one."],
];


export default async function HomePage({ searchParams }: {
  searchParams: Promise<{ mode?: string }>;
}) {
  const { mode } = await searchParams;
  if (mode === "live" || mode === "replay") redirect("/app?mode=" + mode);

  const [feed, replay] = await Promise.all([getLive(), getReplay()]);
  const now = new Date().toISOString();
  const isLive = healthySnapshot(feed);
  const partial = feed.mode === "live" && !isLive;
  const warnings = feed.mode === "live" ? feed.events.filter((event) => isActiveWarning(event, now)) : [];
  const event = warnings[0];
  const market = event?.market;
  const proof = replay.events[0];
  const share = proof?.withdrawal && proof?.movement?.kind === "new_lock"
    ? formatPercentShare(proof.movement.amount, proof.withdrawal.amount)
    : null;

  const showReplay = !isLive && !event && share !== null;
  const elapsed = proof?.withdrawal && proof.movement
    ? formatDurationBetween(proof.withdrawal.at, proof.movement.at)
    : null;
  const video = demoVideo();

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
              {video && <a className="text-link" href="#demo">Watch the demo <span aria-hidden="true">↓</span></a>}
            </div>
            <CoinGeckoBadge />
          </div>
          <div className="hero-visual">
            <div className="radar-disc" aria-hidden="true"><span /><span /><span /><i /><b /><div className="radar-sweep" /></div>
            <article className="hero-signal">
              <div className="signal-top">
                <span className={event ? "signal-warning" : "signal-neutral"}>{event ? "⚠ Market warning" : isLive ? "Monitoring" : showReplay ? "Confirmed relock" : "Cached snapshot"}</span>
                <span className="signal-live"><span className={"dot " + (isLive ? "dot-emerald" : "dot-amber")} />{isLive ? "Live feed" : showReplay ? "Recorded replay" : partial ? "Partial check" : "Latest available"}</span>
              </div>
              {event && market ? (
                <>
                  <h2>{event.symbol}</h2>
                  <p>{formatTokenAmount(event.amount)} tokens · {formatShortUtc(event.scheduledAt)}</p>
                  <dl className="signal-metrics">
                    <div><dt>Est. unlock value</dt><dd><CountUp value={market.estimatedUsd} format="usd" /></dd></div>
                    <div><dt>Relative to 24h volume</dt><dd>{market.volumeUsd === null ? "Unavailable" : formatRatio(market.estimatedUsd, market.volumeUsd) ?? "Undefined"}</dd></div>
                  </dl>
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
            <div><dt>Watched escrows</dt><dd><CountUp value={feed.run?.watchlistTotal ?? feed.events.length} /></dd></div>
            <div><dt>Active warnings</dt><dd>{isLive ? <CountUp value={warnings.length} /> : "Unavailable"}</dd></div>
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
        {video && (
          <section className={"landing-section demo-grid wrap" + (video.embedUrl ? "" : " demo-grid-single")} id="demo" aria-labelledby="demo-heading">
            <div>
              <p className="eyebrow">Demo video</p>
              <h2 id="demo-heading">Watch the walkthrough.</h2>
              <a className="text-link" href={video.watchUrl} target="_blank" rel="noopener noreferrer">{video.embedUrl ? "Open on " : "Watch on "}{video.provider} <span aria-hidden="true">↗</span></a>
            </div>
            {video.embedUrl && (
              <div className="demo-video">
                <iframe src={video.embedUrl} title="Unlock Radar demo video" loading="lazy" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
              </div>
            )}
          </section>
        )}
        <section className="landing-section data-section wrap" id="data">
          <h2>Data sources</h2>
          <div className="data-grid">
            <article><h3>Market context</h3><p>CoinGecko Pro provides Solana token prices, aggregate DEX reserves, and reported 24-hour volume.</p><code>GET /api/v3/onchain/networks/solana/tokens/multi/{"{addresses}"}</code><CoinGeckoBadge /></article>
            <article><h3>Chain verification</h3><p>Helius Solana mainnet JSON-RPC reads finalized Streamflow escrow accounts and SPL token transfers.</p><p className="rpc-methods"><code>getAccountInfo</code> <code>getTokenSupply</code> <code>getSignaturesForAddress</code> <code>getTransaction</code></p><a className="text-link" href={"https://solscan.io/account/" + STREAMFLOW}>Streamflow program ↗</a></article>
          </div>
        </section>
        <section className="landing-section faq-section wrap" id="faq">
          <h2>FAQs</h2>
          <div>{questions.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div>
        </section>
        <section className="landing-section feedback-section wrap" id="alerts">
          <div>
            <h2>Get unlock alerts.</h2>
            <p>Join the list for future unlock alerts and occasional product updates.</p>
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
