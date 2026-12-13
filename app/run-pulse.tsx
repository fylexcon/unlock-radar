import type { Feed } from "../lib/types";
import type { SchedulerCadence } from "../lib/cadence";
import { SCHEDULER_HOURLY_MIN_INTERVALS } from "../lib/cadence";
import { formatShortUtc } from "./format";

const triggers = { manual: "Manual run", scheduler: "Scheduler run", "github-schedule": "Backup cron run" };

function cadenceLabel(cadence: SchedulerCadence) {
  if (cadence.state === "hourly") return "Hourly cadence confirmed";
  if (cadence.state === "warming_up" && cadence.hourlyIntervals >= SCHEDULER_HOURLY_MIN_INTERVALS) {
    return "Hourly runs recorded · waiting for the next run";
  }
  if (cadence.state === "warming_up") return `Hourly cadence warming up · ${Math.min(cadence.hourlyIntervals, SCHEDULER_HOURLY_MIN_INTERVALS)}/${SCHEDULER_HOURLY_MIN_INTERVALS} hourly intervals seen`;
  if (cadence.state === "stale") return "Scheduler quiet in the last six hours";
  return "No scheduler runs recorded yet";
}

export function RunPulse({ history, cadence }: { history: Feed["runHistory"]; cadence?: SchedulerCadence }) {
  if (!history?.length) return null;
  return <div className="pulse-wrap">
    {cadence && <p className={"cadence-chip" + (cadence.state === "hourly" ? "" : " warn")}><a href="/status">{cadenceLabel(cadence)} <span aria-hidden="true">↗</span></a></p>}
    <ol className="pulse" aria-label="Last recorded runs, newest first">
      {history.slice(0, 3).map((run, index) => (
        <li key={run.at + index} className={run.status === "healthy" ? "" : "warn"}>
          <svg viewBox="0 0 66 30" aria-hidden="true">
            <path d="M0 16H14L18 12L23 20L29 3L35 27L40 16H47L51 12L55 16H66" />
          </svg>
          <div><b>{triggers[run.trigger]} · {run.status}</b><time dateTime={run.at}>{formatShortUtc(run.at)}</time></div>
        </li>
      ))}
    </ol>
  </div>;
}
