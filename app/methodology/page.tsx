import type { Metadata } from "next";
import { PRICE_TOLERANCE, summarizeScheduler } from "../../lib/cadence";
import { getLive } from "../../lib/feed";
import { MAX_ESCROWS_PER_TOKEN, MAX_RANKED_ESCROWS, STREAMFLOW, THIN_POOL_RESERVE_USD } from "../../lib/watchlist";
import { formatUsd } from "../format";
import { CoinGeckoBadge } from "../brand";
import { SiteFooter, SiteNav } from "../site";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Methodology | Unlock Radar",
  description: "How Unlock Radar reads Streamflow schedules, sizes unlocks against CoinGecko market data, and verifies receipts.",
};

export default async function MethodologyPage() {
  const tolerancePct = Math.round(PRICE_TOLERANCE * 100);
  const feed = await getLive();
  const scheduler = summarizeScheduler(feed, Date.now());
  return (
    <div className="landing">
      <SiteNav />
      <main className="doc-page wrap">
        <p className="eyebrow">Methodology</p>
        <h1>How the radar decides.</h1>
        <p className="doc-lead">Every label on the radar comes from one of three checks. Each check has a fixed rule. When the data is missing, the label says so.</p>

        <section aria-labelledby="m-schedule">
          <h2 id="m-schedule">1. Schedule</h2>
          <p>Each run scans open Streamflow accounts with <code>getProgramAccounts</code>. The worker fetches full candidate accounts and mint decimals in batches with <code>getMultipleAccounts</code>. It groups eligible cliffs by token mint and ranks up to 25 tokens due in the next seven days by summed estimated USD value.</p>
          <p>Each token total includes every priced cliff for that mint. The ranking shows up to {MAX_ESCROWS_PER_TOKEN} of the largest escrows per token and {MAX_RANKED_ESCROWS} across all tokens. Each row reports how many details were omitted. Simultaneous cliff totals include omitted escrows sharing the exact unlock timestamp; post-cliff receipts cover published escrows only.</p>
          <p>The ranking excludes recurring installments, paused or rate-modified schedules, and cliffs without a current price. The monitor shows both priced tokens and eligible cliffs. A missing batch makes the scan partial.</p>
          <p>The worker reads pinned escrows with <code>getAccountInfo</code> and prior picks in batches. It decodes finalized Solana accounts with the Streamflow SDK and checks the owner, mint, cliff time and amount. A confirmed cancellation turns off warnings. If a finalized batch confirms that an upcoming non-pinned account is gone, the worker drops that watch. A failed read leaves the schedule <strong>unavailable</strong>.</p>
          <p>Program: <a className="text-link" href={"https://solscan.io/account/" + STREAMFLOW} rel="noopener">Streamflow {STREAMFLOW.slice(0, 6)}…{STREAMFLOW.slice(-4)} ↗</a></p>
        </section>

        <section aria-labelledby="m-market">
          <h2 id="m-market">2. Market warning</h2>
          <p>For upcoming cliffs, the worker requests each token&apos;s price, aggregate DEX reserves and reported 24-hour volume from CoinGecko. Releases for the same token mint that unlock at the exact same timestamp are grouped and summed before any threshold check, so split escrows cannot slip below the floor individually.</p>
          <div className="rule-card">
            <p><strong>A warning fires</strong> when the combined estimated value of a cliff (or simultaneous cliff group) is at least <code>$1,000</code> and at least one leg triggers:</p>
            <ul>
              <li>Reserve leg: value ≥ <code>50%</code> of aggregate DEX reserves.</li>
              <li>Volume leg: value ≥ <code>1×</code> reported 24-hour volume.</li>
            </ul>
            <p>Each leg is checked on its own. A missing or zero figure makes that leg <strong>indeterminate</strong>, not clear. An active warning also needs a verified schedule and market data younger than three hours.</p>
            <p>Every ranked row displays aggregate DEX reserves and reported 24-hour volume from the run. A large unlock against a small pool is still a valid warning, and any token with aggregate DEX reserves below <code>{formatUsd(THIN_POOL_RESERVE_USD)}</code> is labeled <strong>thin pool</strong>.</p>
          </div>
          <p>These ratios show how big a release is compared with the market. They do not predict the price.</p>
          <CoinGeckoBadge />
        </section>

        <section aria-labelledby="m-receipts">
          <h2 id="m-receipts">3. Receipts</h2>
          <p>After the cliff, the worker scans the escrow history with <code>getSignaturesForAddress</code> and <code>getTransaction</code>.</p>
          <ul>
            <li><strong>Withdrawal:</strong> a successful transaction where parsed SPL instructions and exact pre/post token balances agree that the recipient received the mint.</li>
            <li><strong>Next movement:</strong> the first later transaction that lowers the balance of the same recipient token account.</li>
            <li><strong>Relock:</strong> that transaction includes a verified deposit into a newly created Streamflow escrow. Other transfers in the same transaction are excluded from the relock amount.</li>
            <li><strong>Transfer:</strong> any other verified same-mint debit. Unlock Radar does not label it as a sale.</li>
          </ul>
          <p>The worker marks a check <strong>history incomplete</strong> (<code>incomplete_history</code>) if it reaches the history time or page limit, or if required transaction data is missing. The outcome remains unknown.</p>
        </section>

        <section aria-labelledby="m-health">
          <h2 id="m-health">4. Snapshot health</h2>
          <p>Run history records healthy, partial or failed checks. Price coverage counts upcoming watched schedules, meaning upcoming escrows published in the feed, including pinned watches. The seven-day scan counts all eligible cliffs separately.</p>
          <ul>
            <li>A <strong>healthy</strong> run completes the scan, prior-watch batch, pinned and upcoming schedule checks and all price batches. Every ranked row has a fresh price and at least <strong>{tolerancePct}%</strong> of upcoming watched schedules are priced. Automatic triggers skip the rest of the UTC hour once a healthy snapshot is stored.</li>
            <li>A <strong>partial</strong> run has a core scan or batch error, an unpriced ranked row, or price coverage below <strong>{tolerancePct}%</strong>. Backup triggers keep retrying within the hour.</li>
            <li><strong>Post-cliff follow-ups:</strong> receipt checks for cliffs that have already passed (awaiting claim, incomplete history or unavailable RPC) are reported on each card and on the status page, and never make a snapshot partial.</li>
            <li>A run is <strong>failed (cached)</strong> when all live sources fail and the worker keeps the last stored snapshot. A snapshot also becomes <strong>cached</strong> after three hours, even if its run was healthy.</li>
          </ul>
        </section>

        <section aria-labelledby="m-limits">
          <h2 id="m-limits">Limits</h2>
          <ul>
            <li>The worker keeps doge-head-coin and NEET pinned and follows ranked escrows for seven days after their cliffs. These watches appear separately when outside the ranking. Jupiter Lock is not tracked.</li>
            <li>Moves from other wallets or token accounts owned by the same person are not followed.</li>
            <li>{scheduler.detail} Runs can be delayed or missed. The radar shows the time of the last check, and <a className="text-link" href="/status">Status</a> reports recorded run counts by trigger.</li>
            <li>Market figures come from one CoinGecko snapshot per run and can lag fast markets.</li>
          </ul>
          <p className="doc-note"><strong>Not financial advice.</strong> Verify every receipt on Solscan.</p>
        </section>

        <p><a className="button button-small" href="/app?mode=live">Open the live radar →</a></p>
      </main>
      <SiteFooter />
    </div>
  );
}
