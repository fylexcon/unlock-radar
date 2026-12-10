import { getLive, getReplay } from "../lib/feed";
import { RadarDashboard } from "./radar-dashboard";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{ mode?: string }>;
};

export default async function HomePage({ searchParams }: PageProps) {
  const params = await searchParams;
  const [liveFeed, replayFeed] = await Promise.all([getLive(), getReplay()]);
  const requested = params?.mode === "replay" ? "replay" : params?.mode === "live" ? "live" : null;
  const initialMode = requested ?? (liveFeed.events.length > 0 ? "live" : "replay");
  const renderedAt = new Date().toISOString();

  return (
    <RadarDashboard
      liveFeed={liveFeed}
      replayFeed={replayFeed}
      initialMode={initialMode}
      renderedAt={renderedAt}
    />
  );
}
