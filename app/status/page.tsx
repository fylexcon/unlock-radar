import type { Metadata } from "next";
import { cachedReason, healthySnapshot, PRICE_TOLERANCE, summarizeScheduler } from "../../lib/cadence";
import { getLive } from "../../lib/feed";
import { formatAge, formatDurationBetween, formatUtcTimestamp } from "../format";
import { SiteFooter, SiteNav } from "../site";
import type { RefreshTrigger, SourceHealth } from "../../lib/types";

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

export default async function StatusPage() {
  const feed = await getLive();
  const now = new Date().toISOString();
  const run = feed.run;
  const history = feed.runHistory ?? [];
  const scheduler = summarizeScheduler(feed, Date.parse(now));
  const { counts, latestAutomatic: latest, previousAutomatic: previous } = scheduler;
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
      <main className="doc-page wrap">
        <p className="eyebrow"><span className={"dot " + (live ? "dot-emerald" : "dot-amber")} /> Status</p>
        <h1>{live ? "Feed is current." : partial ? "Feed coverage is partial." : "Feed is showing a cached snapshot."}</h1>
        <p className="doc-lead">
          Snapshot time: <strong><time dateTime={feed.checkedAt}>{formatUtcTimestamp(feed.checkedAt)}</time></strong> ({formatAge(feed.checkedAt, now)}).
          {live ? " The snapshot is at most three hours old." : partial ? " Some checks are incomplete. See the source details below." : " " + cachedReason(feed, Date.parse(now))}
        </p>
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
                  <li key={index}>
                    <time dateTime={entry.at}>{formatUtcTimestamp(entry.at)}</time>
                    <span>{TRIGGER[entry.trigger] ?? entry.trigger} · {entry.status}</span>
                    <span>{entry.newUpdates} new · {entry.suppressedDuplicates} suppressed</span>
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
