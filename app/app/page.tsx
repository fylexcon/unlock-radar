import { getLive, getReplay } from "../../lib/feed";
import { RadarDashboard } from "../radar-dashboard";

export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<{ mode?: string }> };

export default async function AppPage({ searchParams }: PageProps) {
  const [params, liveFeed, replayFeed] = await Promise.all([searchParams, getLive(), getReplay()]);
  return (
    <RadarDashboard
      liveFeed={liveFeed}
      replayFeed={replayFeed}
      initialMode={params.mode === "replay" ? "replay" : "live"}
      renderedAt={new Date().toISOString()}
    />
  );
}
