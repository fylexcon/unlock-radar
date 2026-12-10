# Unlock Radar submission draft

**Live app:** https://longtail-agents.vercel.app/  
**Demo video:** to be added after recording  
**Screenshots:** [Live desktop](../docs/screenshots/live-desktop.png) · [NEET replay relock](../docs/screenshots/replay-relock.png) · [Live mobile](../docs/screenshots/live-mobile.png)

## Superteam Earn description

When a Solana vesting cliff unlocks, calendars tell you what became claimable — not whether tokens actually left escrow or whether the recipient immediately moved or relocked them. Unlock Radar is an autonomous monitoring agent that checks a fixed Streamflow watchlist on its own, prices upcoming cliffs against CoinGecko DEX liquidity and turnover before they land, and follows confirmed withdrawals to the recipient token account's next transaction.

On `doge-head-coin` (cliff `2026-12-25 09:50 UTC`), the agent decodes `501,161` locked tokens directly from Streamflow and pairs them with CoinGecko Pro on-chain data (`$579,528` estimated release vs `$204,623` aggregate DEX reserves and `$88.02` 24-hour volume on the `2026-12-10 10:35 UTC` run) to raise an advance warning. On the historical `NEET` cliff (`2026-05-31 07:00 UTC`), the same parser confirms the `25,642,128.23` NEET auto-claim (`07:00:16 UTC`) and verifies that the recipient token account's first subsequent debit (`17:56:21 UTC`) deposited `20,014,555.45` NEET (`78.05%`) into a new Streamflow escrow. [Recorded fixtures](../fixtures/neet-transactions.json) · [Research validation](unlock-radar-report.md)

Each run separates valid zero market figures from missing data, preserves timestamped snapshots on RPC or CoinGecko errors, and upserts distinct `(escrow:cliff, state)` updates so reruns check for new receipts without duplicating the feed (`+0 new / 4 suppressed` verified on Run #2). [Worker](../scripts/refresh.ts) · [State engine](../lib/state.ts) · [Setup and methodology](../README.md)

## Superteam Earn form fields

- **Project name and one-line pitch:** **Unlock Radar** — Autonomous Solana Streamflow cliff monitor that pairs pre-unlock CoinGecko liquidity warnings with transaction-verified withdrawal and relock receipts.
- **What role does CoinGecko API play in your project?** CoinGecko Pro's Solana on-chain multi-token endpoint (`/api/v3/onchain/networks/solana/tokens/multi/{addresses}`) supplies `price_usd`, `total_reserve_in_usd`, and `volume_usd.h24` for upcoming cliffs, driving the advance warning policy (`>= $1,000` and `>= 0.50×` DEX reserves or `>= 1.00×` 24h volume) while preserving stale snapshot ages during upstream outages.
- **How does your project use Solana?** It reads finalized Streamflow escrow accounts via Solana mainnet JSON-RPC (`getAccountInfo` + `@streamflow/stream` + `getTokenSupply`), and parses finalized `getSignaturesForAddress` + `getTransaction` (`jsonParsed`) records to confirm SPL token balance deltas matching Streamflow `withdraw` and `create` instructions, linking every escrow, mint, token account, and receipt to Solscan.
- **Team members' X handles:** `[add X handle before submitting]`
- **Feedback on building with CoinGecko API:** `/onchain/networks/solana/tokens/multi/{addresses}` lets a scheduled agent batch price, aggregate DEX reserves, and 24h volume into a single request (`~744 calls/month` on an hourly cron, `0.15%` of the Analyst quota). Keeping numeric fields consistent (`null` vs `""` vs `"0"`) matters for automated thresholds; our parser explicitly separates valid zeros from empty strings so missing snapshots never fabricate zero-liquidity alerts.

## Demo script (2:55)

| Time | On screen | Voiceover |
|---|---|---|
| 0:00–0:30 | Open `https://longtail-agents.vercel.app/` in Live mode. Point to `Live Scheduled Run`, coverage strip (`2/2 Streamflow escrows`), and the `doge-head-coin` Market Warning card. | “Token unlock calendars stop at the unlock date. Unlock Radar watches Streamflow escrows on its own, warns when an upcoming cliff outweighs DEX liquidity, and follows up with on-chain receipts after the cliff hits. Right now on the live feed, `doge-head-coin` has a `501,161`-token cliff on December 25th — valued around `$580,000` by CoinGecko against `$205,000` in DEX reserves and under `$100` in daily volume.” |
| 0:30–1:00 | Hover the `Data powered by CoinGecko` badge, snapshot timestamp (`10:35:02 UTC`), and click the `doge-head-coin` Streamflow escrow link on Solscan. | “Every figure is grounded in a timestamped CoinGecko on-chain snapshot and a live Streamflow account decoded from Solana mainnet RPC. Ratios are surfaced as scale context against our `$1,000` and half-reserves or one-day volume threshold, not as price predictions.” |
| 1:00–1:55 | Click **Open NEET Replay →**, then step through `1. Cliff Scheduled`, `2. Withdrawal Confirmed`, and `3. Relock Confirmed`. Open both Solscan receipt links. | “What happens after a cliff arrives? Let's replay our recorded `NEET` bundle offline using the exact same parser. Step 1 marks the May 31st `25.64 million` NEET cliff. Step 2 at `07:00:16 UTC` confirms the auto-claim because the Streamflow withdraw instruction matches the recipient token account's exact balance delta. Step 3, nearly eleven hours later, verifies that the account's first outgoing movement locked `78.05%` of those tokens into a brand-new Streamflow escrow — not a sell.” |
| 1:55–2:30 | Return to Live Feed, scroll to **Persisted Event-State Updates** (`Run #2 · +0 new / 4 suppressed`), and point to `Explicit Unknown Boundaries`. | “In autonomous mode, GitHub Actions runs hourly at `:17 UTC`, spending one CoinGecko request per run — about 744 calls a month. State updates upsert by `(escrow:cliff, state)`, so Run 2 suppressed all four existing entries without duplicating the feed. When RPC history is missing or CoinGecko errors out, Unlock Radar keeps the prior snapshot age visible and labels unproven outcomes unknown.” |
| 2:30–2:55 | Show `README.md` setup commands (`npm ci`, `npm test`, `npm run build`, `npm start`) and the live URL. | “Everything — including the 11-test suite and recorded replay — runs locally from the README with zero API keys, and the production feed is live at `longtail-agents.vercel.app`.” |

Recording fallback: if Vercel or network access stalls while recording, run `npm run build` and `npm start` locally; `/?mode=replay` runs offline with zero keys and Live mode renders the bundled snapshot cleanly. [README](../README.md) · [NEET fixtures](../fixtures/neet-transactions.json)

## Judge questions

**Isn't this just a CoinGecko Builder Kit recipe?** No. The Builder Kit Market Agent recipe answers ad-hoc wallet questions using LLM tool calls. Unlock Radar is a deterministic state machine that pairs Solana binary vesting-account decoding (`@streamflow/stream`) with pre/post SPL token balance-delta matching across finalized transactions and scheduled deduplicated state persistence. [Builder Kit check](whitespace.md) · [Transaction parser](../lib/transactions.ts)

**How is it different from Vestream?** Vestream tracks on-chain vesting schedules, risk ratios, and advance alerts. Unlock Radar targets what happens after a cliff becomes claimable by linking the scheduled escrow directly to the confirmed withdrawal signature and the recipient token account's next verified debit or relock receipt. [Competitive check](unlock-radar-report.md)

**Why Solana?** Streamflow escrows store cliff timestamps and raw amounts on-chain, and Solana finalized `jsonParsed` transactions expose both top-level Streamflow discriminators (`withdraw`, `create`) and exact SPL token balance changes in one atomic trace. [Refresh pipeline](../lib/refresh.ts)

**What does CoinGecko give you beyond a DEX API?** One call to `/onchain/networks/solana/tokens/multi/{addresses}` provides normalized USD price, aggregate cross-pool DEX reserves, and 24-hour reported volume for long-tail mints — including tokens without CoinGecko coin IDs — letting the agent evaluate unlock scale without scraping or aggregating raw pool states manually. [Market context](../lib/refresh.ts)

**Would anyone use it after the hackathon?** Long-tail token holders, market researchers, and treasury operators watching specific vesting cliffs care whether unlocked supply actually left escrow or got relocked rather than sold. Recurring retention is a hypothesis to validate with those early users rather than proven demand. [Product path](unlock-radar-report.md)

## Submission checklist

- [x] Verify the deployed app (`/`, `/?mode=live`, `/?mode=replay`, 404, `375px` mobile, and live token-authenticated feed refresh) on `https://longtail-agents.vercel.app/` and add the live URL + screenshots to `README.md` and `research/submission.md`.
- [ ] Record the demo video (`<= 3 min`), upload public/unlisted to YouTube, Loom, or X, and add the link to `README.md` and `research/submission.md`.
- [ ] Before flipping repository visibility public (target freeze `13 Dec 20:00 TR`): regenerate `package-lock.json` against `registry.npmjs.org`, re-run the full git-history secret scan, confirm with Selim/HEAD to flip `fylexcon/longtail-agents` public, and delete `RADAR_FEED_AUTH_TOKEN` from Vercel.
- [ ] Run a fresh-clone end-to-end verification (`git clone` -> `npm ci` -> `npm test` -> `npm run build` -> `npm start`) following `README.md` (`15 Dec 18:00 TR`).
- [ ] Submit the Superteam Earn entry (`15 Dec 22:00 TR` target).
