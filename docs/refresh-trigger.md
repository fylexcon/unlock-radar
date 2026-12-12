# Keeping the monitor current

Upstash QStash triggers [Refresh Unlock Radar](../.github/workflows/radar.yml) hourly. GitHub’s schedule provides backup checks at 07, 27 and 47 minutes past each UTC hour. Both use the same GitHub Actions worker and concurrency group. Runs can be delayed or missed.

## External dispatch

The scheduler sends an authenticated POST to `https://api.github.com/repos/fylexcon/unlock-radar/actions/workflows/radar.yml/dispatches` with this JSON body.

```json
{"ref":"main","inputs":{"trigger":"scheduler"}}
```

The dispatch input `trigger` accepts `scheduler` or `manual` (default). Keep the GitHub credential in the scheduler’s secret storage. The workflow labels GitHub cron starts `github-schedule` internally.

For either automatic source, the [cadence check](../lib/cadence.ts) reads the previous snapshot from the configured store. A healthy live snapshot in the current UTC hour skips market and chain queries and publication. Cached, partial and failed checks stay eligible for retry. With no upcoming cliffs the worker can skip CoinGecko and still complete a healthy check.

## Evidence

The [status page](https://unlockradar-app.vercel.app/status) shows the latest trigger, the most recent automatic attempt and its outcome, and the spacing of recorded runs. The feed keeps up to 24 published summaries, newest first. An outage can leave a failed attempt with a newer timestamp than the preserved snapshot. Skipped jobs and failures before publication are visible only in [workflow history](https://github.com/fylexcon/unlock-radar/actions/workflows/radar.yml). Older snapshots have no inferred trigger history.

## Manual recovery

A maintainer can force a refresh even when a healthy snapshot already exists.

```sh
gh workflow run radar.yml --ref main -f trigger=manual
gh run list --workflow radar.yml --limit 5
```

The website labels an observation older than three hours as cached. The recorded NEET replay uses verified fixtures independently of the scheduler.
