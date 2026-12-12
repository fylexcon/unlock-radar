import { loadEnvConfig } from "@next/env";
import { refreshTrigger } from "../lib/cadence";
import { refreshFeed } from "../lib/refresh";
import { saveFeed, storedFeed } from "../lib/store";

async function main() {
  loadEnvConfig(process.cwd());
  const current = await refreshFeed(await storedFeed(), { trigger: refreshTrigger() });
  await saveFeed(current);
  console.log(
    JSON.stringify(
      {
        mode: current.mode,
        checkedAt: current.checkedAt,
        lastAttemptAt: current.lastAttemptAt,
        run: current.run
          ? {
              runNumber: current.run.runNumber,
              trigger: current.run.trigger,
              newUpdates: current.run.newUpdates,
              suppressedDuplicates: current.run.suppressedDuplicates,
              schedulesLoaded: current.run.schedulesLoaded,
              watchlistTotal: current.run.watchlistTotal,
              upcomingPriced: current.run.upcomingPriced,
              ranking: current.run.ranking,
              solana: current.run.solana.status,
              coingecko: current.run.coingecko.status,
            }
          : undefined,
        events: current.events.map(
          ({ symbol, amount, market, marketState, withdrawal, movement, evidenceState }) => ({
            symbol,
            amount,
            marketState,
            warning: market?.warning,
            withdrawal: withdrawal?.signature,
            movement: movement?.signature,
            evidenceState,
          }),
        ),
      },
      null,
      2,
    ),
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Refresh failed.");
  process.exitCode = 1;
});
