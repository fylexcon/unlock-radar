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
          <a className="button button-dark" href="/">Go home</a>
          <a className="text-link" href="/app?mode=live">Open the live radar →</a>
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
