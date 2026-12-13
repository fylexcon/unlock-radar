import type { Metadata, ResolvingMetadata } from "next";
import { getLive, getReplay } from "../../lib/feed";
import { relockSummary } from "../../lib/state";
import { RadarDashboard } from "../radar-dashboard";
import { SiteFooter } from "../site";
import { FeedbackForm } from "../feedback-form";
import { feedbackEnabled } from "../../lib/feedback";

export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<{ mode?: string }> };

export async function generateMetadata({ searchParams }: PageProps, parent: ResolvingMetadata): Promise<Metadata> {
  const replay = (await searchParams).mode === "replay";
  // Replacing openGraph and twitter drops the root share image unless it is carried over.
  const inherited = await parent;
  const title = replay ? "NEET relock replay | Unlock Radar" : "Live Solana unlock monitor | Unlock Radar";
  const description = replay
    ? `Trace the NEET withdrawal on Solana. ${relockSummary((await getReplay()).events[0])}`
    : "Monitor Streamflow cliffs, CoinGecko liquidity warnings and verified Solana withdrawal receipts.";
  return {
    title,
    description,
    openGraph: {
      title, description, siteName: "Unlock Radar", type: "website",
      url: replay ? "/app?mode=replay" : "/app?mode=live",
      images: inherited.openGraph?.images,
    },
    twitter: { card: "summary_large_image", title, description, images: inherited.twitter?.images },
  };
}

export default async function AppPage({ searchParams }: PageProps) {
  const [params, liveFeed, replayFeed] = await Promise.all([searchParams, getLive(), getReplay()]);
  return (
    <>
    <RadarDashboard
      liveFeed={liveFeed}
      replayFeed={replayFeed}
      initialMode={params.mode === "replay" ? "replay" : "live"}
      renderedAt={new Date().toISOString()}
    />
    <section className="landing-section feedback-section wrap" id="feedback" aria-labelledby="app-feedback">
      <div>
        <h2 id="app-feedback">Something look wrong?</h2>
        <p>Tell us about a missing receipt, a confusing label or a token we should watch.</p>
      </div>
      <FeedbackForm enabled={feedbackEnabled()} page={params.mode === "replay" ? "/app?mode=replay" : "/app?mode=live"} />
    </section>
    <SiteFooter />
    </>
  );
}
