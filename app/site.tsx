import Link from "next/link";
import { Brand, CoinGeckoBadge } from "./brand";

export const REPO_URL = process.env.PUBLIC_REPO_URL?.startsWith("https://github.com/")
  ? process.env.PUBLIC_REPO_URL
  : undefined;

export function SiteNav() {
  return (
    <header className="site-nav wrap">
      <Brand />
      <nav aria-label="Main navigation">
        <Link href="/#how">How it works</Link>
        <Link href="/methodology">Methodology</Link>
        <Link href="/#faq">FAQ</Link>
        <Link href="/status">Status</Link>
      </nav>
      <Link className="button button-small" href="/app?mode=live">Open radar <span aria-hidden="true">→</span></Link>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer-full">
      <div className="wrap footer-grid">
        <div className="footer-brand">
          <Brand />
          <p>Early warnings for large Solana token unlocks, with receipts you can verify on-chain.</p>
          <CoinGeckoBadge />
        </div>
        <nav aria-label="Product">
          <h2>Product</h2>
          <Link href="/app?mode=live">Live radar</Link>
          <Link href="/app?mode=replay">NEET replay</Link>
          <Link href="/#how">How it works</Link>
          <Link href="/#faq">FAQ</Link>
        </nav>
        <nav aria-label="Trust">
          <h2>Trust</h2>
          <Link href="/methodology">Methodology</Link>
          <Link href="/status">Status</Link>
          <Link href="/changelog">Changelog</Link>
          <Link href="/#feedback">Feedback</Link>
          <Link href="/#alerts">Email alerts</Link>
        </nav>
        <nav aria-label="Sources">
          <h2>Sources</h2>
          <a href="https://www.coingecko.com/en/api" rel="noopener">CoinGecko API ↗</a>
          <a href="https://solscan.io/account/strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m" rel="noopener">Streamflow program ↗</a>
          {REPO_URL && <a href={REPO_URL} rel="noopener">GitHub ↗</a>}
        </nav>
      </div>
      <div className="wrap footer-legal">
        <p><strong>Not financial advice.</strong> Unlock Radar shows public on-chain data and market context. It does not predict prices or recommend trades. Check every receipt yourself.</p>
        <p>Built for the Long Tail hackathon (CoinGecko × Superteam), December 2026.</p>
      </div>
    </footer>
  );
}
