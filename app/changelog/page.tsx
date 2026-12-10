import type { Metadata } from "next";
import { SiteFooter, SiteNav } from "../site";

export const metadata: Metadata = {
  title: "Changelog | Unlock Radar",
  description: "What changed in Unlock Radar.",
};

const entries: { date: string; title: string; items: string[] }[] = [
  { date: "10 Dec 2026", title: "Product pages and feedback", items: [
    "Added methodology, status and changelog pages, a longer FAQ, a feedback form and an email alert signup.",
    "Added a site footer with sources and a not-financial-advice note.",
  ] },
  { date: "10 Dec 2026", title: "New design", items: [
    "New landing page. The live monitor and the replay moved to /app.",
  ] },
  { date: "10 Dec 2026", title: "Correctness fixes after an independent review", items: [
    "A canceled escrow now shows as canceled and switches its warning off.",
    "Receipts carry forward only for the exact same event.",
    "Incomplete transaction history is labeled as such, never as \u201cno movement\u201d.",
    "Each warning leg is checked on its own, and missing data makes it indeterminate.",
    "The worker's secrets are limited to the refresh step, and its actions are pinned.",
  ] },
  { date: "10 Dec 2026", title: "Scheduled worker and source health", items: [
    "A scheduled worker checks the watchlist and records each event state once.",
    "The monitor shows source health, coverage and the age of every snapshot.",
  ] },
  { date: "10 Dec 2026", title: "First release", items: [
    "Live warning for the doge-head-coin cliff on 25 Dec 2026.",
    "Recorded NEET replay: cliff, withdrawal, then relock into a new Streamflow escrow.",
  ] },
];

export default function ChangelogPage() {
  return (
    <div className="landing">
      <SiteNav />
      <main className="doc-page wrap">
        <p className="eyebrow">Changelog</p>
        <h1>What changed.</h1>
        <ol className="changelog">
          {entries.map((entry) => (
            <li key={entry.title}>
              <time>{entry.date}</time>
              <h2>{entry.title}</h2>
              <ul>{entry.items.map((item) => <li key={item}>{item}</li>)}</ul>
            </li>
          ))}
        </ol>
      </main>
      <SiteFooter />
    </div>
  );
}
