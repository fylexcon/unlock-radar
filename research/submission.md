# Unlock Radar

**AI Agents with CoinGecko Data · Long Tail Hackathon**

[Live monitor](https://unlockradar-app.vercel.app/app?mode=live) · [NEET replay](https://unlockradar-app.vercel.app/app?mode=replay) · [Worker status](https://unlockradar-app.vercel.app/status) · [Source](https://github.com/fylexcon/unlock-radar)

Unlock Radar monitors a fixed watchlist of Streamflow vesting escrows on Solana. Before a cliff, the agent checks whether the release is large relative to the token’s market. Afterward, it looks for a confirmed withdrawal and the first outgoing transaction from the recipient token account.

## How the agent works

The [worker](../.github/workflows/radar.yml) supports an external hourly dispatch (`workflow_dispatch` with `trigger=scheduler`, sent hourly by an Upstash QStash schedule), GitHub’s backup cron at `:07/:27/:47` UTC, and manual runs. Automatic runs skip a UTC hour that already has a healthy snapshot. Partial checks stay eligible for retry. The [state engine](../lib/state.ts) records each event state once, so repeated observations do not duplicate alerts. The status page counts recorded runs by trigger, claims hourly external scheduling only after three consecutive scheduler runs 45–75 minutes apart (the newest at most 90 minutes old), and otherwise shows a warming-up count, and reports actual refresh times, sources, outcomes and suppressed duplicates. Snapshots older than three hours are labeled cached.

## Advance warnings

For upcoming cliffs, the [worker](../lib/refresh.ts) decodes the escrow account and batches Solana mints into CoinGecko Pro on-chain requests. Releases for the same mint unlocking at the same timestamp are combined before threshold checks. The price times the combined unlock amount gives the estimated USD value. A warning requires a verified schedule, fresh data and a combined release worth at least $1,000 that reaches either 50% of aggregate DEX reserves or 100% of reported 24-hour volume. Missing inputs stay distinct from zero.

The [doge-head-coin escrow](https://solscan.io/account/9RrqCZDTX3ZE7zSb3kqJNCSAddi84H9x1EgsLL3S27PD) schedules approximately 501,161 tokens for December 25, 2026 at 09:50 UTC. The [live monitor](https://unlockradar-app.vercel.app/app?mode=live) shows the snapshot time alongside the market figures.

## Verified outcome

On May 31, 2026, the NEET cliff became claimable at 07:00:00 UTC. A [Streamflow withdrawal](https://solscan.io/tx/3C7rAsf2noPPgFqmdm6tMJsAu7Uwb7Ah9kdH2mQzpLQBhAfxGMv65nGZh54pX4hL2BK5JGRAyCjY5wyT6YBvhcgp) credited 25,642,128.226969 NEET to the recipient’s token account 16 seconds later.

The first outgoing transaction included a verified **20.01M NEET relock (78.05% of the claim)**. The [17:56:21 UTC receipt](https://solscan.io/tx/2i38b7A8mFcBrkhHkqeAUeSZbrZEMAcZY3WbwEzidLnrvcgF7nccj8tJJGkFnAw6WCM3L2xf9XkHLybp8qkFvTg2) shows a 20,014,555.44972 NEET deposit into a new Streamflow escrow and a separate 100,072.777248 NEET transfer: the 0.5% Streamflow protocol fee, paid to the Streamflow treasury in the same Create instruction. Only the escrow deposit counts toward the percentage.

The [parser](../lib/transactions.ts) matches finalized Streamflow instructions with SPL transfers and exact token balance changes. The [replay](../fixtures/neet-transactions.json) uses the same checks and omits current market prices for this historical event. Incomplete history leaves the outcome unknown.

[Methodology](https://unlockradar-app.vercel.app/methodology) · [Run locally](../README.md#run-it-locally) · [Powered by CoinGecko](https://www.coingecko.com/en/api)
