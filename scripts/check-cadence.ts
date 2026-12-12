import { appendFile } from "node:fs/promises";
import { refreshTrigger, shouldSkipRefresh } from "../lib/cadence";
import { storedFeed } from "../lib/store";

async function check() {
  const output = process.env.GITHUB_OUTPUT;
  if (!output) throw new Error("This check requires a GitHub Actions step output file.");
  // The refresh step reads the store independently. Give a transient read failure a retry.
  const previous = await storedFeed().catch(() => {
    console.warn("Could not verify the previous snapshot. Refresh due.");
    return undefined;
  });
  const skip = shouldSkipRefresh(previous, Date.now(), refreshTrigger());
  await appendFile(output, `skip=${skip}\n`);
  console.log(skip ? "Already refreshed this UTC hour." : "Refresh due.");
}

check().catch(() => {
  console.error("Could not check the previous snapshot.");
  process.exitCode = 1;
});
