import { formatUtcTimestamp, solscanAccountUrl, solscanTxUrl } from "../app/format";
import { warningSummary } from "./state";
import type { Feed, RadarUpdate } from "./types";
import { applyCliffGroupThresholds, cliffGroupKey, isThinPool } from "./watchlist";

const labels = {
  warning: "Market warning",
  withdrawn: "Withdrawal confirmed",
  new_lock: "Relock confirmed",
  transfer: "Post-claim transfer",
};

function escapeXml(value: string) {
  return value.toWellFormed()
    .replace(/[^\x09\x0a\x0d\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

export function buildRss(feed: Feed | undefined, site: string) {
  const published = feed && feed.mode !== "replay" && feed.run?.runNumber ? feed : undefined;
  const normalizedEvents = published ? applyCliffGroupThresholds(published.events) : [];
  const events = new Map(normalizedEvents.map(event => [event.id, event]));
  const alerts = new Map<string, RadarUpdate>();
  const seenWarningGroups = new Set<string>();
  for (const update of published?.updates ?? []) {
    if (!Object.hasOwn(labels, update.state) || !Number.isFinite(Date.parse(update.recordedAt))) continue;
    if (update.state !== "warning" && !update.txSignature) continue;
    const event = events.get(update.eventId);
    if (event?.scheduleSource === "recorded_fixture") continue;
    if (update.state === "warning" && event?.scheduleState === "canceled") continue;
    if (update.state === "warning" && event) {
      const groupKey = cliffGroupKey(event.mint, event.scheduledAt);
      if (seenWarningGroups.has(groupKey)) continue;
      seenWarningGroups.add(groupKey);
    }
    alerts.set(update.id, update);
  }

  const items = [...alerts.values()].sort((a, b) =>
    Date.parse(b.recordedAt) - Date.parse(a.recordedAt) || Date.parse(b.at) - Date.parse(a.at)
  ).slice(0, 100).map(update => {
    const event = events.get(update.eventId);
    const baseLabel = labels[update.state as keyof typeof labels];
    const label = update.state === "warning" && isThinPool(event?.market)
      ? `${baseLabel} (Thin pool)`
      : baseLabel;
    const escrow = event?.escrow ?? update.eventId.split(":")[0];
    const link = update.txSignature ? solscanTxUrl(update.txSignature) : solscanAccountUrl(escrow);
    const description = update.state === "warning"
      ? `${warningSummary(event)} Cliff scheduled for ${formatUtcTimestamp(event?.scheduledAt ?? update.eventId.slice(escrow.length + 1))}.`
      : `${update.summary} Observed on Solana at ${formatUtcTimestamp(update.at)}.`;
    // RSS descriptions are HTML inside XML. Escape token metadata for both parsers.
    return `    <item>
      <guid isPermaLink="false">${escapeXml(update.id)}</guid>
      <title>${escapeXml(update.symbol)} · ${label}</title>
      <link>${escapeXml(link)}</link>
      <pubDate>${new Date(update.recordedAt).toUTCString()}</pubDate>
      <description>${escapeXml(escapeXml(description))}</description>
    </item>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Unlock Radar · Solana alerts</title>
    <link>${escapeXml(site)}/app?mode=live</link>
    <atom:link href="${escapeXml(site)}/feed.xml" rel="self" type="application/rss+xml" />
    <description>Streamflow cliff warnings and verified withdrawals, relocks and transfers. Powered by CoinGecko.</description>
    ${published ? `<lastBuildDate>${new Date(published.lastAttemptAt ?? published.checkedAt).toUTCString()}</lastBuildDate>` : ""}
${items.join("\n")}
  </channel>
</rss>
`;
}
