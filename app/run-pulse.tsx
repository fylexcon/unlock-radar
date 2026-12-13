import type { Feed } from "../lib/types";
import { formatShortUtc } from "./format";

const triggers = { manual: "Manual", scheduler: "Scheduler", "github-schedule": "Backup cron" };

export function RunPulse({ history }: { history: Feed["runHistory"] }) {
  if (!history?.length) return null;
  return <ol className="pulse" aria-label="Last recorded runs, newest first">
    {history.slice(0, 3).map((run, index) => (
      <li key={run.at + index} className={run.status === "healthy" ? "" : "warn"}>
        <svg viewBox="0 0 66 30" aria-hidden="true">
          <path d="M0 16H14L18 12L23 20L29 3L35 27L40 16H47L51 12L55 16H66" />
        </svg>
        <div><b>{triggers[run.trigger]} · {run.status}</b><time dateTime={run.at}>{formatShortUtc(run.at)}</time></div>
      </li>
    ))}
  </ol>;
}
