# Unlock Radar build plan

Start only after the phase 5 decision. Budget one to one and a half build days, with times in Türkiye (UTC+3).

| Milestone | Target | Acceptance |
|---|---|---|
| 1. Working replay and live URL | 12 Dec 14:00 | Deploy a public Next.js page showing the recorded NEET schedule and confirmed transactions. A replay clock reveals the same statuses the live engine emits. Include initial setup and .env.example. Run npm test and npm run build. |
| 2. Autonomous follow-up | 13 Dec 14:00 | A scheduled worker checks the supported vesting watchlist without a browser session, reads Helius confirmed transactions, fetches CoinGecko market fields and persists a distinct update per event state. Run the worker twice to test duplicate suppression. Show the last successful refresh, coverage and source age. |
| 3. Demo lock | 13 Dec 20:00 | Feature freeze. Check one fresh warning and one recorded follow-up. Simulate RPC and CoinGecko errors and confirm the previous snapshot remains visible with its age. Run npm test and npm run build. |
| 4. Submission assets | 14 Dec 18:00 | Record a video under three minutes and collect 2–4 screenshots. Complete the root README, submission copy and answers to the judge questions. |
| 5. Fresh clone and submission | 15 Dec 18:00 check, 22:00 target | Follow the public README in a fresh clone, verify demo and video links, and test replay without secrets. Run npm ci, npm test and npm run build. Prepare the listing fields for submission. |

## Stack and files

- TypeScript on Next.js. Use the Streamflow SDK for schedule decoding, Helius JSON-RPC for transactions, and CoinGecko Pro on-chain REST for market context.
- Use Vercel for the UI and a single GitHub Actions scheduled worker for the demo. Use Supabase Postgres for event states and run metadata. Verify free-tier availability, scheduler cadence and permissions at milestone 1. Keep cron delays visible in the UI.
- app/ contains the event feed and detail view. lib/ holds the schedule, movement, severity and replay logic. scripts/refresh.ts is the worker entry point. fixtures/ holds a small reviewed replay bundle. Keep research beside the app.
- .env.example documents COINGECKO_API_KEY, SOLANA_RPC_URL, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Server-side code and the scheduled worker read these variables. Repository secrets hold scheduled-worker credentials.

## Core behavior

Track a small, explicit Streamflow watchlist seeded from research. Use a Streamflow account and cliff timestamp as the event identity. Record the scheduled amount, claim transaction and recipient token account. On a later successful transaction, classify a same-mint debit only when parsed instruction and balance evidence agree. Label a new lock only when the destination deposit and vesting-program instruction are visible. Leave unproven outcomes unknown.

Compute estimated unlock value from CoinGecko price and report it against aggregate DEX reserves and reported 24-hour volume as context. For the demo, flag a warning when estimated value is at least $1,000 and at least half of DEX reserves or one day of turnover. Treat the ratios as scale indicators and expose the policy in the UI. Use source timestamps, block times and Solscan links in each event. Upsert each event/state pair so reruns do not create new feed entries. Separate missing or stale market snapshots from valid zero values and recompute after recovery.

Cut Telegram delivery, wallet connect, Jupiter Lock production support, broad scanning and swap classification first. Keep the scheduled public feed, live Streamflow read, CoinGecko context and verified replay. Save a working commit after each milestone.

Hosting references for milestone 1 include [Vercel Hobby](https://vercel.com/docs/plans/hobby), the [Supabase free tier](https://supabase.com/pricing), and [GitHub Actions schedule behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule). Run away from the top of the hour and show the timestamp from the last successful run.
