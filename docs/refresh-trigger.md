# Hourly refresh trigger

The feed is refreshed by the `Refresh Unlock Radar` workflow (`.github/workflows/radar.yml`).
It has two triggers:

- `schedule` at :47 UTC. GitHub runs scheduled workflows on a best-effort basis and often delays or skips them.
- `workflow_dispatch`, which an external cron calls at :47 UTC every hour so the refresh does not depend on GitHub's scheduler.

The site marks a snapshot older than three hours as cached, so one missed run never shows stale data as live.

## Why an external cron

| Option | Cost | Reliability | Verdict |
| --- | --- | --- | --- |
| External cron calling `workflow_dispatch` (cron-job.org) | Free | Fires on time; GitHub starts a dispatched run within seconds | **Used** |
| Vercel Cron Job calling `workflow_dispatch` | Free on Hobby | Hobby allows once per day only, with ±59 min precision | Rejected |
| Extra `schedule` lines in the workflow | Free | Same best-effort GitHub scheduler | Not enough on its own |

The GitHub `schedule` line stays as a free backup. A scheduled run skips itself when the feed was refreshed in the last 40 minutes, so the worker still makes one run, and one CoinGecko call, per hour. The workflow's `concurrency` group queues overlapping runs.

## Setup

No secret lives in this repository. The token is stored only in the cron service.

### 1. Fine-grained token

1. On GitHub, open your avatar menu → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. **Token name:** `unlock-radar-cron`. **Expiration:** 30 days.
3. **Resource owner:** `fylexcon`. **Repository access:** **Only select repositories** → `fylexcon/unlock-radar`.
4. **Permissions** → **Repository permissions** → **Actions:** **Read and write**. (GitHub adds **Metadata: Read-only** by itself.) Leave everything else at **No access**.
5. **Generate token** and copy it. GitHub shows it only once.

### 2. cron-job.org job

1. Create a free account at cron-job.org and confirm the email.
2. **Cronjobs** → **Create cronjob**.
3. **Title:** `Unlock Radar refresh`.
4. **URL:** `https://api.github.com/repos/fylexcon/unlock-radar/actions/workflows/radar.yml/dispatches`
5. **Execution schedule:** **Custom**, minute `47`, every hour, every day. Time zone: **UTC**.
6. Open the **Advanced** tab:
   - **Request method:** `POST`
   - **Headers:**
     - `Accept: application/vnd.github+json`
     - `Authorization: Bearer <the token from step 1>`
     - `X-GitHub-Api-Version: 2022-11-28`
     - `Content-Type: application/json`
   - **Request body:** `{"ref":"main"}`
7. Turn on the notification for failed executions, then **Create**.
8. Use **Test run** on the job. A working setup answers **HTTP 204** and a new `workflow_dispatch` run appears under **Actions** within a few seconds.

### Check

After two hours, the **Actions** tab shows two consecutive `workflow_dispatch` runs started at about :47 UTC, and `/status` shows a last successful check less than an hour old.

To stop it, pause or delete the job on cron-job.org, or revoke the token on GitHub.
