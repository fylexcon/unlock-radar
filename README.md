# Unlock Radar

**What happens when a Solana token unlocks?** Unlock Radar is an autonomous monitor for Streamflow vesting cliffs on Solana. Before a cliff, it sizes the scheduled release against CoinGecko onchain DEX reserves and 24-hour volume and raises an advance warning when the release is large for its market. After a cliff, it follows the tokens from the escrow withdrawal to the recipient token account's first outgoing transaction, and links every step to a Solana transaction.

Built for the Long Tail hackathon (CoinGecko × Superteam), track: **AI Agents with CoinGecko Data**. Built from Dec 10, 2026.

Website: [unlockradar-app.vercel.app](https://unlockradar-app.vercel.app) · **Powered by [CoinGecko API](https://www.coingecko.com/en/api)**

| Landing | Live monitor | NEET replay |
|---|---|---|
| [![Unlock Radar landing page with the seven-day radar and the STREAM market warning](docs/images/landing.png)](https://unlockradar-app.vercel.app) | [![Live monitor with the STREAM warning and CoinGecko market context](docs/images/live.png)](https://unlockradar-app.vercel.app/app?mode=live) | [![NEET replay at step 3, relock confirmed](docs/images/replay.png)](https://unlockradar-app.vercel.app/app?mode=replay) |
| 32 cliffs in the next 7 days, snapshot of Dec 13, 15:00 UTC | STREAM: $17,657 release, 18.3× its 24h volume | NEET: claimed 16s after the cliff. 10h 56m later, the first outgoing transaction included a verified 20.01M NEET relock (78.05% of the claim) |

<p align="center"><a href="https://unlockradar-app.vercel.app"><img src="docs/images/landing-phone.png" alt="Unlock Radar landing page at phone width" width="300"></a><br><sub>Landing page at phone width</sub></p>

**Why it matters:** an unlock calendar tells you when tokens become claimable. It doesn't tell you whether the tokens left escrow, or whether the recipient moved them or locked them up again. On Dec 10, a scan of the Streamflow program found **41,256** open vesting contracts, **28,433** of them with locked balances across **15,630** mints, and **1,588** mints with a release due in the next seven days ([research](research/unlock-radar-report.md#feasibility-and-coverage), [snapshot](research/data/streamflow-open.json)). On May 31, **25,642,128.23** NEET became claimable. The first outgoing transaction included a verified **20.01M NEET relock (78.05% of the claim)** and a separate transfer. Details on the [methodology page](https://unlockradar-app.vercel.app/methodology).

## Try it

| | |
|---|---|
| **Website** | https://unlockradar-app.vercel.app |
| **Live monitor** | [/app?mode=live](https://unlockradar-app.vercel.app/app?mode=live): the watched escrows, CoinGecko market context, source health and activity history from the latest worker run |
| **RSS alerts** | [Subscribe](https://unlockradar-app.vercel.app/feed.xml) for market warnings, withdrawals, relocks and transfers. No account required. |
| **NEET replay** | [/app?mode=replay](https://unlockradar-app.vercel.app/app?mode=replay): step from the cliff to the withdrawal to the relock, with both Solscan receipts |
| **Methodology** | https://unlockradar-app.vercel.app/methodology: schedule checks, the warning rule, receipt rules and limits |
| **Status** | https://unlockradar-app.vercel.app/status: time of the last check and the health of each data source |
| **Repo** | https://github.com/fylexcon/unlock-radar |

### How the demo works

1. The **landing page** shows the highest-ranked active warning from the live feed, the number of watched escrows and the time of the last check. A snapshot older than three hours is labeled **Cached**.
2. Open the **live monitor**. It lists the Streamflow cliffs due in the next seven days, decoded from Solana, not from a calendar, so the tokens on it change as cliffs pass. In the Dec 10 run, for example, the escrow [`9RrqCZ…27PD`](https://solscan.io/account/9RrqCZDTX3ZE7zSb3kqJNCSAddi84H9x1EgsLL3S27PD) scheduled **501,160.9999** doge-head-coin for **2026-12-25 09:50 UTC**.
3. The **CoinGecko market context** sizes each release against the token's aggregate DEX reserves and 24-hour volume. The Dec 10, 14:42:27 UTC run priced doge-head-coin at **$1.1565**, so that release was worth about **$579,609**: **2.81×** its DEX reserves ($206,445) and **6,299×** its 24-hour volume ($92.01). Both legs passed the rule, so the card showed a **Market Warning**. The landing page leads with whichever warning ranks highest in the latest run.
4. The **activity history** records each state once. The [status page](https://unlockradar-app.vercel.app/status) reports the latest trigger, automatic refresh time and duplicate suppression from recorded runs.
5. Switch to the **NEET replay** and press **Next Step**. The cliff unlocked **25,642,128.2269** NEET at **07:00:00 UTC** on May 31. A Streamflow withdrawal credited the recipient token account **16 seconds** later ([withdrawal tx](https://solscan.io/tx/3C7rAsf2noPPgFqmdm6tMJsAu7Uwb7Ah9kdH2mQzpLQBhAfxGMv65nGZh54pX4hL2BK5JGRAyCjY5wyT6YBvhcgp)).
6. The first outgoing transaction included a verified **20.01M NEET relock (78.05% of the claim)**. At **17:56:21 UTC**, **20,014,555.44972 NEET** entered a new Streamflow escrow. The same transaction shows a separate **100,072.777248 NEET** transfer, the 0.5% Streamflow protocol fee paid to the Streamflow treasury, excluded from the relock percentage ([relock tx](https://solscan.io/tx/2i38b7A8mFcBrkhHkqeAUeSZbrZEMAcZY3WbwEzidLnrvcgF7nccj8tJJGkFnAw6WCM3L2xf9XkHLybp8qkFvTg2)). The replay is never priced with today's CoinGecko data, so it shows **Unpriced**.

## RSS alerts

Each refresh saves the deduplicated activity ledger in the same snapshot as the dashboard. The [RSS route](app/feed.xml/route.ts) renders its 100 most recently recorded alerts without another worker, database or API account. The GUID identifies the escrow, cliff time and state. Repricing changes the estimate and its as-of time while keeping the GUID and original publication date. Links open the escrow or transaction on Solscan. Schedules, canceled warnings and bundled examples are excluded. An unconfigured store returns an empty channel and a failed read returns HTTP 503 for retry.

## Building in public

- **Data sources.** The live feed comes from a worker that reads Solana mainnet and CoinGecko and publishes each snapshot to the [`radar-feed`](https://github.com/fylexcon/unlock-radar/tree/radar-feed) branch. The NEET replay runs the same transaction parser over the [recorded transactions](fixtures/neet-transactions.json).
- **Test coverage.** Run `npm run build` and then `npm test` to check the refresh cadence, manual overrides, snapshot age, run history, warning rules, receipts, duplicate suppression, storage, forms and rate limits. The suite also crawls internal links and checks the server-rendered monitor and replay.
- **Project history.** Browse the [commits](https://github.com/fylexcon/unlock-radar/commits/main), [merged pull requests](https://github.com/fylexcon/unlock-radar/pulls?q=is%3Apr+is%3Amerged) and [research](research).

## Architecture

```mermaid
flowchart TB
  subgraph Browser
    LAND["Landing page /"]
    LIVE["Live monitor /app?mode=live"]
    REPLAY["NEET replay /app?mode=replay"]
    DOCS["Methodology · Status · Changelog"]
  end

  subgraph Vercel["Vercel (Next.js 16)"]
    PAGES["Server-rendered pages"]
    FEEDREAD["lib/feed.ts<br/>reads the latest snapshot"]
    FIXTURES[("Recorded fixtures<br/>NEET transactions · doge market")]
    FORMS["Routes /api/feedback · /api/subscribe"]
  end

  QSTASH(["External scheduler (connecting)<br/>workflow_dispatch, trigger=scheduler"])
  CRON(["GitHub backup cron<br/>:07, :27, :47 UTC"])
  MANUAL(["Manual dispatch<br/>trigger=manual"])

  subgraph Worker["Worker (GitHub Actions)"]
    REFRESH["scripts/refresh.ts"]
    STATE["lib/state.ts<br/>one update per (escrow:cliff, state)"]
  end

  subgraph Data["Market data (CoinGecko API)"]
    MULTI["onchain/networks/solana/tokens/multi/:addresses"]
  end

  subgraph Solana["Solana mainnet (Helius JSON-RPC)"]
    ACCT["getProgramAccounts · getMultipleAccounts · getAccountInfo · getTokenSupply"]
    TXS["getSignaturesForAddress · getTransaction"]
    SCAN["Solscan links"]
  end

  STORE[("Feed snapshot<br/>radar-feed branch or Supabase")]
  RESEND["Resend<br/>feedback and alert sign-ups"]
  REDIS[("Upstash Redis<br/>form limits")]

  LAND --> LIVE
  LAND --> REPLAY
  LAND --> DOCS
  LIVE --> PAGES
  REPLAY --> PAGES
  DOCS --> PAGES
  PAGES --> FEEDREAD
  FEEDREAD --> STORE
  FEEDREAD -- "replay, or no snapshot" --> FIXTURES
  LIVE --> SCAN
  REPLAY --> SCAN
  LAND -- "feedback, sign-up" --> FORMS
  FORMS --> REDIS
  FORMS --> RESEND
  QSTASH --> REFRESH
  CRON --> REFRESH
  MANUAL --> REFRESH
  REFRESH -- "decode Streamflow escrows" --> ACCT
  REFRESH -- "withdrawal and first debit" --> TXS
  REFRESH -- "upcoming cliffs" --> MULTI
  REFRESH --> STATE
  STATE --> STORE
```

- **Why a scheduled worker:** the agent works on its own clock. Visitors read the last snapshot, so page loads make **0** CoinGecko or Solana calls, and the pages always show when the data was checked.
- **Why decode the escrow:** the cliff time and amount come from the Streamflow account itself, decoded with the official `@streamflow/stream` SDK after checking the program owner and mint. A canceled escrow switches its warning off.
- **Why two warning legs:** a release can be large against liquidity, against trading volume, or both. Each leg is checked on its own, and a missing or zero figure makes the result indeterminate instead of clear.
- **Why receipts need exact balance changes:** a withdrawal or relock counts only when the Streamflow instruction, the SPL transfer and the token account's pre/post balance all agree. Anything less stays **unknown**, never "no movement".

## How Solana is used

The [worker](lib/refresh.ts) scans open Streamflow accounts at finalized commitment. [Discovery](lib/discovery.ts) reads a 16-byte cliff slice with `getProgramAccounts` and fetches full accounts for the next seven days with `getMultipleAccounts` in batches of 100. It checks the program owner, SDK layout, time bounds, deposited amount and mint decimals. Only positive individual cliff amounts count. The Dec 10 research figure of 1,588 mints also includes recurring installments.

The worker groups priced cliffs by token mint and ranks the top 25 tokens by summed cliff amount × CoinGecko USD price, with mint address as the tie-breaker. Each total includes all priced cliffs for that mint. The feed publishes details for up to 15 of the largest escrows per ranked token and 150 across the ranking, reserving a slot for every ranked token. Each truncated row shows the omitted count.

The worker rechecks published picks for seven days after the cliff. Two pinned escrows (doge-head-coin and NEET) use `getAccountInfo` and `getTokenSupply`. Unranked watches appear separately. A run is healthy when the core scan and price batches succeed, every ranked escrow has a fresh price, and at least 90% of upcoming watched schedules are priced. This percentage covers upcoming escrows published in the feed. The full seven-day candidate count is reported separately. Pending or incomplete post-cliff receipt checks appear on each card and do not mark the run partial.

After a cliff, the worker calls `getSignaturesForAddress` and `getTransaction` with finalized commitment to follow the withdrawal and the first outgoing transaction from the recipient token account. The [parser](lib/transactions.ts) checks SPL instructions against exact pre/post token balance deltas. Only a matching deposit into a newly created Streamflow escrow counts as a relock. Solscan links expose the [withdrawal](https://solscan.io/tx/3C7rAsf2noPPgFqmdm6tMJsAu7Uwb7Ah9kdH2mQzpLQBhAfxGMv65nGZh54pX4hL2BK5JGRAyCjY5wyT6YBvhcgp) and [relock](https://solscan.io/tx/2i38b7A8mFcBrkhHkqeAUeSZbrZEMAcZY3WbwEzidLnrvcgF7nccj8tJJGkFnAw6WCM3L2xf9XkHLybp8qkFvTg2) receipts for independent verification.

## How CoinGecko API is used

CoinGecko is the market layer of the agent: it decides whether an upcoming unlock is large for its market.

| Endpoint | Use |
|---|---|
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | Price, aggregate DEX reserves (`total_reserve_in_usd`) and 24-hour volume (`volume_usd.h24`) in batches of up to 30 distinct mints ([`lib/refresh.ts`](lib/refresh.ts)) |

**Warning rule:** releases for the same token mint unlocking at the exact same timestamp are grouped and summed before threshold checks (`cliff amount × price_usd` across the group). A warning needs a combined value of at least **$1,000** that is at least **50%** of aggregate DEX reserves or at least **1×** the 24-hour volume, a verified schedule, and market data younger than three hours ([`lib/watchlist.ts`](lib/watchlist.ts), [`lib/state.ts`](lib/state.ts)). Every ranked row shows aggregate DEX reserves and 24-hour volume from the run, and tokens with aggregate DEX reserves below **$5,000** are labeled **thin pool** even when they trigger a valid warning. The ratios describe the size of a release, not a price forecast. Valid zeros are kept apart from missing or empty fields (`parseCoinGeckoNumber`), so missing data never creates a zero-liquidity alarm.

**Call budget:** at most 80 requests per run (2,400 mints). At one run per hour that caps usage at 59,520 requests per 31-day month against the hackathon plan’s 500,000. A failed batch stops the price scan. Manual runs and retries after failures can add calls. Visitor page loads and the replay make **0** CoinGecko calls. The research scan that sized the market used **53** calls in batches of 30 mints ([`scripts/unlock_density.py`](scripts/unlock_density.py), [output](research/data/unlock-density.json)).

## Repo map

| Folder | What |
|---|---|
| [`app/`](app) | Next.js App Router: landing page, `/app` monitor and replay, `/methodology`, `/status`, `/changelog` and the form components |
| [`app/api/`](app/api) | Route handlers: `feedback` and `subscribe` |
| [`lib/`](lib) | Worker and app logic: watchlist and warning rule, refresh, transaction parser, state and duplicate suppression, feed storage, forms and rate limits |
| [`scripts/`](scripts) | `refresh.ts` (the worker entry) and the research probes |
| [`fixtures/`](fixtures) | Recorded NEET transactions, escrow accounts and a doge-head-coin market snapshot for replay and offline fallback |
| [`supabase/`](supabase) | Optional schema for storing events and state updates in Supabase |
| [`.github/workflows/`](.github/workflows) | Refresh workflow (backup cron :07/:27/:47, external scheduler hook, manual dispatch) |
| [`tests/`](tests) | Unit tests and the route crawl |
| [`research/`](research) | Idea research, kill test, coverage scans, build plan and the submission summary |
| [`docs/images/`](docs/images) | README screenshots of the landing page, monitor and replay |

## Run it locally

Requirements: Node.js 24 and npm.

```bash
git clone https://github.com/fylexcon/unlock-radar.git
cd unlock-radar
npm ci
npm run build
npm test
npm start                    # http://localhost:3000
```

No keys are needed: the NEET replay (`/app?mode=replay`) and the live monitor's cached fallback run end to end from the recorded fixtures. Use `npm run dev` while developing.

To run the worker yourself, copy `.env.example` to `.env`, set `SOLANA_RPC_URL` and `COINGECKO_API_KEY`, then:

```bash
npm run refresh
```

Snapshots are written to `.radar/feed.json`, or to Supabase when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set. The feedback and alert forms need the Resend variables in [`.env.example`](.env.example) and show "opens soon" until they're set. All variables are server-only.

## Limits

- **Scoped coverage.** Up to 25 priced tokens (grouped by mint, expandable to their individual Streamflow cliffs) due in seven days, pinned examples and recent follow-ups. Paused, rate-modified and unsupported schedules are excluded.
- **Streamflow only.** Jupiter Lock and other vesting programs aren't tracked yet.
- **One token account.** Receipts follow the recipient's token account only. Moves through other wallets or token accounts aren't followed, and a transfer is never labeled a sale.
- **Timing can vary.** External hourly scheduling (`workflow_dispatch` with `trigger=scheduler`) is the primary trigger, with GitHub’s backup cron (`:07`, `:27`, `:47` UTC) and manual dispatches as fallbacks; the status page shows which of these have actually run. Automatic triggers skip an hour that already has a healthy snapshot. The [status page](https://unlockradar-app.vercel.app/status) counts recorded runs by trigger (external scheduler, GitHub backup cron, and manual), claims hourly external scheduling only after three consecutive scheduler runs 45–75 minutes apart (the newest at most 90 minutes old), and otherwise shows a warming-up count, and marks snapshots older than three hours as cached. See the [run history](https://github.com/fylexcon/unlock-radar/actions/workflows/radar.yml) and [refresh rules](docs/refresh-trigger.md).
- **One market snapshot per run.** Market figures can lag fast markets, and the historical NEET replay is never priced with current data.
- **Not financial advice.** The ratios show the scale of a release, not where the price will go.

## Built with

- **[CoinGecko API](https://www.coingecko.com/en/api)**: Solana onchain token price, aggregate DEX reserves and 24-hour volume for the warning rule ([`lib/refresh.ts`](lib/refresh.ts)).
- **[Solana](https://solana.com)**: finalized mainnet state over [Helius](https://www.helius.dev) JSON-RPC for escrow schedules and transaction receipts, linked to [Solscan](https://solscan.io).
- **[Streamflow](https://streamflow.finance)**: the vesting program, decoded with the `@streamflow/stream` SDK ([`lib/refresh.ts`](lib/refresh.ts)), with receipts matched in [`lib/transactions.ts`](lib/transactions.ts).
- **[Next.js](https://nextjs.org)**: App Router pages and Route Handlers.
- **[GitHub Actions](https://github.com/features/actions)**: the scheduled worker ([`radar.yml`](.github/workflows/radar.yml)).
- **[Vercel](https://vercel.com)**: hosting for the site and the form routes.
- **[Resend](https://resend.com)**: feedback email and alert sign-ups ([`lib/feedback.ts`](lib/feedback.ts)).
- **[Upstash](https://upstash.com)**: Redis for shared rate limits on the forms ([`lib/form-rate-limit.ts`](lib/form-rate-limit.ts)), and QStash as the external hourly dispatcher (a schedule at minute 0 of every UTC hour).

## Team

- **Selim** ([@fylexcon](https://github.com/fylexcon)): research, worker, app and site

## License

MIT. See [LICENSE](LICENSE).
