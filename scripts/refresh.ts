import { loadEnvConfig } from "@next/env";
import { refreshFeed } from "../lib/refresh";
import { saveFeed, storedFeed } from "../lib/store";

async function main() {
  loadEnvConfig(process.cwd());
  const current = await refreshFeed(await storedFeed());
  await saveFeed(current);
  console.log(JSON.stringify({
    checkedAt: current.checkedAt,
    events: current.events.map(({ symbol, amount, market, withdrawal, movement, evidenceState }) => ({
      symbol, amount, warning: market?.warning, withdrawal: withdrawal?.signature,
      movement: movement?.signature, evidenceState,
    })),
  }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Refresh failed.");
  process.exitCode = 1;
});
