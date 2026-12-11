# Unlock Radar

Unlock Radar is an autonomous Solana Streamflow cliff monitor built for the **AI Agents with CoinGecko Data** track of the December 2026 Long Tail hackathon. Before an upcoming cliff, it prices the scheduled release against CoinGecko on-chain DEX reserves and 24-hour turnover to issue an advance market warning. After a cliff passes, its scheduled worker tracks finalized Solana transactions from the escrow withdrawal to the recipient token account's first subsequent debit and records verified receipts without duplicating prior states.

**Examples:**
- **Upcoming warning (`doge-head-coin`):** Escrow [`9RrqCZ…27PD`](https://solscan.io/account/9RrqCZDTX3ZE7zSb3kqJNCSAddi84H9x1EgsLL3S27PD) schedules `501,161` tokens for `2026-12-25 09:50 UTC`. In the `2026-12-10 10:35 UTC` live run, CoinGecko priced the release at `$579,528` (`$1.1564/token`) against `$204,623` in aggregate DEX reserves (`2.83×`) and `$88.02` in 24-hour volume (`6,584×`). [Separate bundled fallback](fixtures/doge-market.json)
- **Post-claim follow-up (`NEET`):** Escrow [`6BAe3e…LPhX`](https://solscan.io/account/6BAe3es9sNWi3t7xmL7M4Evo66oVqf6r55ntghweLPhX) released `25,642,128.23` NEET at `2026-05-31 07:00:16 UTC`. Almost eleven hours later (`17:56:21 UTC`), the first outgoing transaction from the recipient token account deposited `20,014,555.45` NEET (equivalent to `78.05%` of the claimed amount) into a new Streamflow escrow. [Withdrawal tx](https://solscan.io/tx/3C7rAsf2noPPgFqmdm6tMJsAu7Uwb7Ah9kdH2mQzpLQBhAfxGMv65nGZh54pX4hL2BK5JGRAyCjY5wyT6YBvhcgp) · [Relock tx](https://solscan.io/tx/2i38b7A8mFcBrkhHkqeAUeSZbrZEMAcZY3WbwEzidLnrvcgF7nccj8tJJGkFnAw6WCM3L2xf9XkHLybp8qkFvTg2) · [Recorded fixtures](fixtures/neet-transactions.json)

**Live app:** [unlockradar-app.vercel.app](https://unlockradar-app.vercel.app/) · **Repository:** [github.com/fylexcon/unlock-radar](https://github.com/fylexcon/unlock-radar) · **Demo video:** to be added once recorded.  
**Pages:** [Landing](https://unlockradar-app.vercel.app/) · [Live radar](https://unlockradar-app.vercel.app/app?mode=live) · [NEET replay](https://unlockradar-app.vercel.app/app?mode=replay) · [Methodology](https://unlockradar-app.vercel.app/methodology) · [Status](https://unlockradar-app.vercel.app/status) · [Changelog](https://unlockradar-app.vercel.app/changelog)  
Built from scratch during the Long Tail hackathon (from 1 Dec 2026).

## Screenshots

![Unlock Radar landing page with an active market warning](docs/screenshots/v2/landing-1440.png)

![NEET replay with the verified withdrawal and new escrow deposit](docs/screenshots/v2/replay-1440.png)

[Live monitor on mobile](docs/screenshots/v2/live-375.png)

## Run locally

Use Node.js 24 and npm. From a fresh clone, run:

```bash
npm ci
npm run build
npm test
npm start
```

Open [localhost:3000](http://localhost:3000). **Recorded Replay** (`/app?mode=replay`) and the **Live** (`/app?mode=live`) cached fallback run end to end without any credentials or upstream network calls. For development, use `npm run dev` in place of `npm run build` and `npm start`.

To run the live collector yourself, copy [.env.example](.env.example) to `.env`, set server-side `SOLANA_RPC_URL` and `COINGECKO_API_KEY`, and run:

```bash
npm run refresh
```

Snapshots write atomically to `.radar/feed.json` locally, to Supabase via [the schema](supabase/schema.sql) when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set, or to the `radar-feed` branch in [the scheduled workflow](.github/workflows/radar.yml). Keep all API keys and bearer tokens server-side only; never commit `.env`. [Environment template](.env.example) · [Worker entry](scripts/refresh.ts)

## Feedback and email alerts

`POST /api/feedback` (rating 1–5, message, optional reply email) sends plain text to `FEEDBACK_TO_EMAIL` through Resend. `POST /api/subscribe` (email plus explicit consent) saves a pending, unsubscribed contact in `RESEND_AUDIENCE_ID`. Signup sends no confirmation email. When the Resend key or destination is missing, the forms show an "opens soon" state.

Both endpoints accept same-origin JSON up to 8 KiB, validate input, and ignore submissions that fill the honeypot. Upstash Redis limits each client to five submissions per form in ten minutes and reserves at most 50 feedback sends in a rolling 24-hour window. Redis stores expiring admission timestamps keyed by a client digest or aggregate budget. A configured Redis failure stops the submission before Resend is called. Vercel Production and Preview require `KV_REST_API_URL` and `KV_REST_API_TOKEN`, or the corresponding `UPSTASH_REDIS_REST_*` pair. Local development can use in-memory limits without Redis. [Environment template](.env.example) · [Resend](https://resend.com) · [Upstash Vercel integration](https://upstash.com/docs/redis/howto/vercelintegration)

## How CoinGecko API is used

During each refresh, the worker calls CoinGecko Pro's Solana on-chain multi-token endpoint (`GET /api/v3/onchain/networks/solana/tokens/multi/{addresses}` with `x-cg-pro-api-key` held strictly server-side) for upcoming watchlist cliffs (`lib/refresh.ts`). From each response it extracts `price_usd`, `total_reserve_in_usd`, and `volume_usd.h24`, separating valid `0` metrics from missing or empty values (`parseCoinGeckoNumber`).

- **Advance warning policy:** Flags a market warning only when estimated unlock value (`amount × price_usd`) is at least `$1,000` and reaches at least `50%` of aggregate DEX reserves or `1.0×` reported 24-hour volume (`lib/watchlist.ts`). Ratios are labeled as scale indicators, not price forecasts.
- **Historical & outage discipline:** Past cliffs (such as the May 2026 `NEET` release) are never priced with current spot CoinGecko data. If CoinGecko fails or returns empty fields, prior snapshots keep their original timestamp and are marked `Stale Snapshot · Preserved`.
- **Credit budget & attribution:** One multi-token call prices the upcoming watchlist (`1` API call per hourly run = ~`744` calls/month, or `0.15%` of the `500,000`/month Analyst budget). Visitor page loads make zero CoinGecko requests. Market data powered by [CoinGecko](https://www.coingecko.com/en/api).

## How Solana is used

The engine reads live Solana mainnet finalized state in two stages (`lib/refresh.ts`, `lib/transactions.ts`):

1. **Schedule verification:** Queries `getAccountInfo` on each watched Streamflow escrow, verifies `strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m` ownership, decodes the binary account with `@streamflow/stream`, validates the mint and non-canceled cliff, and fetches `getTokenSupply` decimals.
2. **Transaction-backed post-claim evidence:** Queries `getSignaturesForAddress` and `getTransaction` (`jsonParsed`) for the escrow and recipient token account. A withdrawal is recorded only when a Streamflow `withdraw` instruction matches both the SPL inner transfer and the recipient token account's exact pre/post token balance delta. The first subsequent same-mint debit on that token account is recorded as a `new_lock` only when paired with a Streamflow `create` instruction funding the new escrow; unproven claims and off-account wallet movements stay explicitly marked unknown.

## Autonomous schedule and duplicate suppression

The scheduled worker in [.github/workflows/radar.yml](.github/workflows/radar.yml) is configured for `:47 UTC` each hour (`47 * * * *`). GitHub can delay or skip scheduled runs. The [status page](https://unlockradar-app.vercel.app/status) shows when the last successful refresh completed. State transitions are keyed by `(escrow:cliff, state)` in `mergeUpdates` (`lib/state.ts`) and `public.radar_event_updates` (`supabase/schema.sql`), so rerunning the worker logs `newUpdates: 0` and suppresses duplicate feed entries while updating run telemetry (`Run #`, Solana RPC health, CoinGecko health, and source timestamps).
