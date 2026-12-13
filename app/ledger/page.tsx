import type { Metadata } from "next";
import { getLive, getReplay } from "../../lib/feed";
import {
  buildHistoricalExample,
  buildLedger,
  mixedLabel,
  type HistoricalExample,
  type LedgerEntry,
  type LedgerMember,
  type LedgerStatus,
} from "../../lib/ledger";
import { CoinGeckoBadge } from "../brand";
import {
  formatDurationBetween,
  formatPercentShare,
  formatTokenAmount,
  formatUsd,
  formatUtcTimestamp,
  shortenAddress,
  solscanAccountUrl,
  solscanTokenUrl,
  solscanTxUrl,
} from "../format";
import { SiteFooter, SiteNav } from "../site";
import styles from "./ledger.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Outcomes ledger | Unlock Radar",
  description: "Every cliff warning Unlock Radar issued and what the chain recorded next: claims, transfers and relocks, with Solscan receipts.",
};

type Tone = "emerald" | "amber" | "sky" | "slate";
const STATUS: Record<LedgerStatus, { label: string; tone: Tone }> = {
  awaiting_cliff: { label: "Awaiting cliff", tone: "slate" },
  canceled: { label: "Schedule canceled", tone: "slate" },
  awaiting_claim: { label: "Cliff passed · no claim recorded yet", tone: "amber" },
  claimed: { label: "Claimed · no outgoing transfer recorded yet", tone: "sky" },
  transferred: { label: "Claimed · moved by transfer", tone: "amber" },
  relocked: { label: "Claimed · relocked into a new escrow", tone: "emerald" },
  unknown: { label: "Cliff passed · history incomplete", tone: "amber" },
  untracked: { label: "No longer tracked", tone: "slate" },
};

function Time({ iso }: { iso: string }) {
  return <time dateTime={iso}>{formatUtcTimestamp(iso)}</time>;
}

function Badge({ status, label }: { status: LedgerStatus; label?: string }) {
  const { tone } = STATUS[status];
  return <span className={`${styles.badge} ${styles[tone]}`}>{label ?? STATUS[status].label}</span>;
}

function TxLink({ signature, label }: { signature: string; label: string }) {
  return (
    <a className={styles.tx} href={solscanTxUrl(signature)} rel="noopener">
      {label} <span className={styles.mono}>{shortenAddress(signature, 6, 6)}</span> on Solscan<span aria-hidden="true"> ↗</span>
    </a>
  );
}

function AccountLink({ address }: { address: string }) {
  return (
    <a href={solscanAccountUrl(address)} rel="noopener" className={styles.mono}>
      {shortenAddress(address)}<span className={styles.srOnly}> (account on Solscan)</span><span aria-hidden="true"> ↗</span>
    </a>
  );
}

function pendingText(member: LedgerMember, cliffPassed: boolean): string {
  switch (member.status) {
    case "awaiting_cliff": return "Cliff still ahead. Nothing to claim yet.";
    case "awaiting_claim": return "Cliff passed. No withdrawal recorded yet; the worker keeps checking.";
    case "unknown": return member.evidenceState === "unavailable" || !member.evidenceState
      ? "Cliff passed. Transaction history was unavailable, so the outcome is unknown."
      : "Cliff passed. Transaction history was incomplete, so the outcome is unknown.";
    case "untracked": return cliffPassed
      ? "This escrow is no longer in the snapshot and no claim was recorded for it. Its outcome is not recorded."
      : "This escrow is no longer in the snapshot. While it is absent the agent is not following it, so no outcome is recorded.";
    case "canceled": return member.canceledAt
      ? `Schedule canceled on-chain (${formatUtcTimestamp(member.canceledAt)}).`
      : "Schedule canceled on-chain.";
    default: return "";
  }
}

function afterClaimText(member: LedgerMember): string {
  if (member.movement) return "";
  switch (member.evidenceState) {
    case "checked": return "No outgoing same-mint transfer observed as of this snapshot.";
    case "incomplete_history": return "Transaction history after the claim was incomplete, so movement is unknown.";
    case "unavailable": return "The follow-up check was unavailable, so movement is unknown.";
    default: return "Follow-up check for an outgoing transfer is pending.";
  }
}

function Member({ member, symbol, scheduledAt, cliffPassed }: {
  member: LedgerMember; symbol: string; scheduledAt: string; cliffPassed: boolean;
}) {
  const { claim, movement } = member;
  const claimDelta = claim && formatDurationBetween(scheduledAt, claim.at);
  const moveDelta = claim && movement && formatDurationBetween(claim.at, movement.at);
  const share = claim?.amount && movement?.amount ? formatPercentShare(movement.amount, claim.amount) : null;
  return (
    <li className={styles.member}>
      <p className={styles.memberHead}>
        <span>Escrow <AccountLink address={member.escrow} /></span>
        {member.amount && <span>{formatTokenAmount(member.amount, 2)} {symbol}</span>}
      </p>
      {claim ? (
        <div className={styles.step}>
          <p>
            <strong>Claimed</strong>{claim.amount ? <> {formatTokenAmount(claim.amount, 2)} {symbol}</> : null}{" "}
            at <Time iso={claim.at} />{claimDelta ? ` (${claimDelta} after the cliff)` : ""}.
          </p>
          {!claim.amount && claim.summary && <p className={styles.recorded}>Recorded: “{claim.summary}”</p>}
          <TxLink signature={claim.signature} label="Claim" />
        </div>
      ) : (
        <p className={styles.pending}>{pendingText(member, cliffPassed)}</p>
      )}
      {claim && movement && (
        <div className={styles.step}>
          <p>
            <strong>First outgoing transfer: {movement.kind === "new_lock" ? "relock (Streamflow escrow deposit)" : "transfer (not a relock)"}</strong>
            {movement.amount ? <> of {formatTokenAmount(movement.amount, 2)} {symbol}{share ? ` (${share} of the claim)` : ""}</> : null}{" "}
            at <Time iso={movement.at} />{moveDelta ? ` (${moveDelta} after the claim)` : ""}.
          </p>
          {movement.destination && (
            <p>{movement.kind === "new_lock" ? "New escrow" : "Destination"} <AccountLink address={movement.destination} /></p>
          )}
          {!!movement.additionalTransfers?.length && (
            <p className={styles.recorded}>
              The same transaction also made {movement.additionalTransfers.length} other same-mint transfer{movement.additionalTransfers.length === 1 ? "" : "s"}, excluded from this amount.
            </p>
          )}
          {!movement.amount && movement.summary && <p className={styles.recorded}>Recorded: “{movement.summary}”</p>}
          <TxLink signature={movement.signature} label={movement.kind === "new_lock" ? "Relock" : "Transfer"} />
        </div>
      )}
      {claim && !movement && <p className={styles.pending}>{afterClaimText(member)}</p>}
    </li>
  );
}

function Entry({ entry }: { entry: LedgerEntry }) {
  const headingId = `ledger-${entry.warningId.replace(/[^A-Za-z0-9_-]/g, "-")}`;
  return (
    <article className={styles.entry} aria-labelledby={headingId}>
      <header className={styles.entryHead}>
        <h3 id={headingId}>{entry.symbol}{entry.releaseCount > 1 ? ` · ${entry.releaseCount} releases at the same time` : ""}</h3>
        <Badge status={entry.status} label={entry.mixed ? mixedLabel(entry.memberCounts) : undefined} />
      </header>
      <dl className={styles.facts}>
        <div><dt>Scheduled cliff</dt><dd><Time iso={entry.scheduledAt} /></dd></div>
        <div><dt>Warning issued</dt><dd><Time iso={entry.warnedAt} /></dd></div>
        {entry.mint && <div><dt>Token</dt><dd><a href={solscanTokenUrl(entry.mint)} rel="noopener" className={styles.mono}>{shortenAddress(entry.mint)}<span className={styles.srOnly}> (token on Solscan)</span><span aria-hidden="true"> ↗</span></a></dd></div>}
        {entry.warningActive !== undefined && (
          <div><dt>Warning now</dt><dd>{entry.warningActive ? "Still active in this snapshot" : "Not active in this snapshot"}</dd></div>
        )}
        {entry.latestEstimate && (
          <div>
            <dt>Latest estimate</dt>
            <dd>{formatUsd(entry.latestEstimate.usd)}{entry.latestEstimate.combined ? " combined" : ""} as of <Time iso={entry.latestEstimate.at} /> <small>(re-quoted each run, not the value at warning time)</small></dd>
          </div>
        )}
      </dl>
      {!entry.tracked && (
        <p className={styles.recorded}>
          This cliff is no longer in the snapshot. Only the warned escrow’s recorded receipts remain; other escrows that released at the same time, if any, are not shown.
        </p>
      )}
      {entry.releaseCount > entry.members.length && (
        <p className={styles.recorded}>{entry.releaseCount - entry.members.length} more release{entry.releaseCount - entry.members.length === 1 ? " is" : "s are"} in this group but not stored in the snapshot.</p>
      )}
      <ul className={styles.memberList} aria-label={`Escrows in the ${entry.symbol} cliff`}>
        {entry.members.map((member) => (
          <Member key={member.eventId} member={member} symbol={entry.symbol} scheduledAt={entry.scheduledAt} cliffPassed={entry.cliffPassed} />
        ))}
      </ul>
    </article>
  );
}

function Historical({ example }: { example: HistoricalExample }) {
  return (
    <section className={styles.historical} aria-labelledby="historical-heading">
      <p className={styles.kicker}>Historical example · recorded replay · not a live warning</p>
      <h2 id="historical-heading">NEET, 31 May 2026: what a resolved row looks like</h2>
      <p>
        This cliff passed before the radar issued warnings, so the agent never warned it and it is not in any count above.
        It is rebuilt from recorded transactions and checked with the same receipt rules as live rows.
      </p>
      <article className={styles.entry} aria-labelledby="historical-entry">
        <header className={styles.entryHead}>
          <h3 id="historical-entry">{example.symbol}</h3>
          <Badge status={example.member.status} />
        </header>
        <dl className={styles.facts}>
          <div><dt>Scheduled cliff</dt><dd><Time iso={example.scheduledAt} /></dd></div>
          <div><dt>Warning issued</dt><dd>None (before the radar)</dd></div>
        </dl>
        <ul className={styles.memberList} aria-label="Escrow in the NEET replay">
          <Member member={example.member} symbol={example.symbol} scheduledAt={example.scheduledAt} cliffPassed />
        </ul>
      </article>
      <a className="text-link" href="/app?mode=replay">Step through the NEET replay <span aria-hidden="true">→</span></a>
    </section>
  );
}

export default async function LedgerPage() {
  const feed = await getLive();
  const ledger = buildLedger(feed);
  const example = await getReplay().then(buildHistoricalExample).catch(() => undefined);
  const { summary, escrows } = ledger;
  const fallback = feed.run?.runNumber === 0;
  const counts: [string, number, string][] = [
    ["Warned", summary.warned, "Cliff groups the agent warned about"],
    ["Cliff passed", summary.cliffPassed, "Warned cliffs whose time has passed"],
    ["Claimed", summary.claimed, "Passed cliffs where at least one escrow has a recorded withdrawal"],
    ["Moved", summary.moved, "Passed cliffs where at least one claim was followed by a recorded outgoing transfer"],
    ["Relocked", summary.relocked, "Passed cliffs where at least one move funded a new Streamflow escrow"],
    ["Unresolved", summary.unresolved, "Passed cliffs where at least one escrow has no recorded claim yet"],
  ];
  return (
    <div className="landing">
      <SiteNav />
      <main className={`doc-page wrap ${styles.page}`}>
        <p className="eyebrow">Outcomes ledger</p>
        <h1>What happened after each warning.</h1>
        <p className="doc-lead">
          Every cliff warning the agent issued, and what the chain recorded next: the claim, the first outgoing transfer, and whether it was a relock.
          Built only from recorded data in the snapshot of <strong><Time iso={ledger.asOf} /></strong>. Nothing here is estimated or inferred.
        </p>
        {fallback && (
          <p className={styles.notice} role="note">
            Live storage is unavailable, so this page is reading the bundled recorded snapshot. It holds no live warnings.
          </p>
        )}
        {!fallback && feed.mode === "cached" && (
          <p className={styles.notice} role="note">This snapshot is cached. Check <a href="/status">Status</a> for the latest run.</p>
        )}

        <section aria-labelledby="summary-heading">
          <h2 id="summary-heading" className={styles.srOnly}>Summary</h2>
          <dl className={styles.counts}>
            {counts.map(([label, value, hint]) => (
              <div key={label}>
                <dt>{label}<span className={styles.srOnly}>: {hint}</span></dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className={styles.subcounts}>
            Awaiting cliff: <strong>{summary.awaitingCliff}</strong> · Moved by plain transfer: <strong>{summary.transferred}</strong> ·
            {" "}Canceled: <strong>{summary.canceled}</strong> · No longer tracked: <strong>{summary.untracked}</strong>
          </p>
          <p className={styles.subcounts}>
            Counts are cliff groups; a group with escrows in different states counts under each state one of them reached.
            {escrows.passed > 0 && <> By escrow: <strong>{escrows.passed}</strong> passed · <strong>{escrows.claimed}</strong> claimed · <strong>{escrows.moved}</strong> moved (<strong>{escrows.relocked}</strong> relocked) · <strong>{escrows.unresolved}</strong> with no claim recorded.</>}
          </p>
          {summary.warned === 0 ? (
            <p className={styles.notice}>No cliff warning is recorded in this snapshot’s history yet, so there are no outcomes to report.</p>
          ) : summary.cliffPassed === 0 ? (
            <p className={styles.notice}>
              History is still thin: none of the {summary.warned} warned cliffs has passed as of this snapshot, so there are no outcomes to report yet.
              {ledger.nextCliff && <> The next warned cliff is <strong>{ledger.nextCliff.symbol}</strong> at <Time iso={ledger.nextCliff.scheduledAt} />.</>}
              {" "}Claimed, moved and relocked stay at zero until the worker records a receipt.
            </p>
          ) : null}
          <div className={styles.attribution}>
            <span>Market values and warning thresholds use CoinGecko on-chain data.</span>
            <CoinGeckoBadge />
          </div>
        </section>

        {ledger.entries.length > 0 && (
          <section aria-labelledby="warnings-heading">
            <h2 id="warnings-heading">Warnings, by cliff time</h2>
            <div className={styles.entries}>
              {ledger.entries.map((entry) => <Entry key={entry.warningId} entry={entry} />)}
            </div>
          </section>
        )}

        {example && <Historical example={example} />}

        <section aria-labelledby="rules-heading">
          <h2 id="rules-heading">How this ledger is built</h2>
          <ul>
            <li>Each row is one recorded warning. Escrows releasing the same token at the same time are grouped into one cliff, as on the radar, and each escrow’s receipts are listed separately.</li>
            <li><strong>Claimed</strong> means a verified Streamflow withdrawal to the recipient. <strong>Moved</strong> means the first same-mint debit from that token account after the claim. It is a <strong>relock</strong> only when that transaction deposits into a newly created Streamflow escrow; otherwise it is a plain transfer.</li>
            <li>Incomplete or unavailable transaction history is shown as unknown, never as “not claimed” or “no movement”.</li>
            <li>Past cliffs are followed for a week. Warning history is kept while an escrow is watched and for about 30 days after. Warnings for canceled schedules, and for releases later merged into a same-time group, are removed from history, so they cannot appear here.</li>
            <li>The latest estimate is re-quoted every run. The value at the moment of the warning is not stored.</li>
          </ul>
          <p>See the <a className="text-link" href="/methodology">methodology</a> for the warning thresholds.</p>
        </section>

        <nav className={styles.links} aria-label="Related">
          <a className="text-link" href="/feed.xml">RSS alerts (feed.xml) <span aria-hidden="true">→</span></a>
          <a className="text-link" href="/status">Feed status <span aria-hidden="true">→</span></a>
          <a className="text-link" href="/app?mode=live">Open the live radar <span aria-hidden="true">→</span></a>
        </nav>
      </main>
      <SiteFooter />
    </div>
  );
}
