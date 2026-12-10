import Link from "next/link";
import { SiteFooter, SiteNav } from "./site";

export default function NotFound() {
  return (
    <div className="landing">
      <SiteNav />
      <main className="doc-page wrap not-found">
        <p className="eyebrow">404</p>
        <h1>This page is off the radar.</h1>
        <p className="doc-lead">The link may be old or mistyped.</p>
        <p className="hero-actions">
          <Link className="button button-dark" href="/">Go home</Link>
          <Link className="text-link" href="/app?mode=live">Open the live radar →</Link>
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
