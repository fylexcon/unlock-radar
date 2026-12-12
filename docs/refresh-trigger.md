# Keeping the monitor current

[Refresh Unlock Radar](../.github/workflows/radar.yml) checks at 07, 27 and 47 minutes past each UTC hour. GitHub can delay or skip scheduled runs. Three opportunities give a delayed worker another chance to refresh. They do not guarantee an hourly snapshot.

For each scheduled start, the [cadence check](../lib/cadence.ts) reads the previous snapshot from the configured store. When a healthy live snapshot already exists for the current UTC hour, the job skips the market and chain queries and does not publish. Cached, partial and failed checks stay eligible for a retry. When there are no upcoming cliffs, the worker can skip CoinGecko and still complete a healthy check. The workflow concurrency group serializes runs.

The [status page](https://unlockradar-app.vercel.app/status) reports the latest observation and source health. The [workflow history](https://github.com/fylexcon/unlock-radar/actions/workflows/radar.yml) distinguishes scheduled runs from manual runs. Check the **Refresh feed** step to distinguish a new observation from a skipped check.

## Manual recovery

A repository maintainer can trigger an immediate refresh even when a recent snapshot exists.

```sh
gh workflow run radar.yml --ref main
gh run list --workflow radar.yml --limit 5
```

The website labels an observation older than three hours as cached. The recorded NEET replay uses verified fixtures independently of the scheduler.
