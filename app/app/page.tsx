import { getLive, getReplay } from "../../lib/feed";
import { RadarDashboard } from "../radar-dashboard";
import { SiteFooter } from "../site";
import { FeedbackForm } from "../feedback-form";
import { feedbackEnabled } from "../../lib/feedback";

export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<{ mode?: string }> };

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
