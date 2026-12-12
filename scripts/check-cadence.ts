import { appendFile } from "node:fs/promises";
import { refreshedThisHour } from "../lib/cadence";
import { storedFeed } from "../lib/store";

async function check() {
  const output = process.env.GITHUB_OUTPUT;
  if (!output) throw new Error("This check requires a GitHub Actions step output file.");
  const skip = refreshedThisHour(await storedFeed(), Date.now());
  await appendFile(output, `skip=${skip}\n`);
  console.log(skip ? "Already refreshed this UTC hour." : "Refresh due.");
}

check().catch(() => {
  console.error("Could not check the previous snapshot.");
  process.exitCode = 1;
});
