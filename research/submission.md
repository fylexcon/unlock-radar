# Unlock Radar submission draft

**Live app:** https://unlockradar-app.vercel.app/  
**Demo video:** to be added after recording  
**Repository:** https://github.com/fylexcon/unlock-radar (private until release approval)

**Screenshots:** [Live desktop](../docs/screenshots/v2/live-1440.png) · [NEET replay relock](../docs/screenshots/v2/replay-1440.png) · [Live mobile](../docs/screenshots/v2/live-375.png)

## Superteam Earn description

When a Solana vesting cliff unlocks, calendars tell you what became claimable — not whether tokens actually left escrow or whether the recipient immediately moved or relocked them. Unlock Radar is an autonomous monitoring agent that checks a fixed Streamflow watchlist on its own, prices upcoming cliffs against CoinGecko DEX liquidity and turnover before they land, and follows confirmed withdrawals to the recipient token account's first observed outgoing movement.

On `doge-head-coin` (cliff `2026-12-25 09:50 UTC`), the agent decodes `501,161` locked tokens directly from Streamflow and pairs them with CoinGecko Pro on-chain data (`$579,528` estimated release vs `$204,623` aggregate DEX reserves and `$88.02` 24-hour volume on the `2026-12-10 10:35 UTC` run) to raise an advance warning. On the historical `NEET` cliff (`2026-05-31 07:00 UTC`), the same parser confirms the `25,642,128.23` NEET auto-claim (`07:00:16 UTC`) and verifies that the recipient token account's first subsequent debit (`17:56:21 UTC`) deposited `20,014,555.45` NEET (equivalent to `78.05%` of the claim amount) into a new Streamflow escrow. [Recorded fixtures](../fixtures/neet-transactions.json) · [Research validation](unlock-radar-report.md)

Each run separates valid zero market figures from missing data, preserves timestamped snapshots on RPC or CoinGecko errors, and upserts distinct `(escrow:cliff, state)` updates so reruns check for new receipts without duplicating the feed (`+0 new / 4 suppressed` verified on Run #2). [Worker](../scripts/refresh.ts) · [State engine](../lib/state.ts) · [Setup and methodology](../README.md)

## Superteam Earn form fields

- **Project name and one-line pitch:** **Unlock Radar** — Autonomous Solana Streamflow cliff monitor that pairs pre-unlock CoinGecko liquidity warnings with transaction-verified withdrawal and relock receipts.
- **What role does CoinGecko API play in your project?** CoinGecko Pro's Solana on-chain multi-token endpoint (`/api/v3/onchain/networks/solana/tokens/multi/{addresses}`) supplies `price_usd`, `total_reserve_in_usd`, and `volume_usd.h24` for upcoming cliffs, driving the advance warning policy (`>= $1,000` and `>= 0.50×` DEX reserves or `>= 1.00×` 24h volume) while preserving stale snapshot ages during upstream outages.
- **How does your project use Solana?** It reads finalized Streamflow escrow accounts via Solana mainnet JSON-RPC (`getAccountInfo` + `@streamflow/stream` + `getTokenSupply`), and parses finalized `getSignaturesForAddress` + `getTransaction` (`jsonParsed`) records to confirm SPL token balance deltas matching Streamflow `withdraw` and `create` instructions, linking every escrow, mint, token account, and receipt to Solscan.
- **Team members' X handles:** `[add X handle before submitting]`
- **Feedback on building with CoinGecko API:** `/onchain/networks/solana/tokens/multi/{addresses}` lets a scheduled agent batch price, aggregate DEX reserves, and 24h volume into a single request (`~744 calls/month` on an hourly cron, `0.15%` of the Analyst quota). Keeping numeric fields consistent (`null` vs `""` vs `"0"`) matters for automated thresholds; our parser explicitly separates valid zeros from empty strings so missing snapshots never fabricate zero-liquidity alerts.

## Demo script (2:45)

| Time | On screen | Voiceover |
|---|---|---|
| 0:00?0:24 | Open the [landing page](https://unlockradar-app.vercel.app/), then choose the live radar. | ?A vesting cliff tells you when tokens become claimable. Unlock Radar shows the scale of the release before it happens, then follows a confirmed withdrawal through the recipient?s token account.? |
| 0:24?0:57 | Show the doge-head-coin event, price, reserves, turnover and timestamp. Open the escrow on Solscan. | ?This Streamflow escrow schedules about 501,161 tokens for December 25 at 09:50 UTC. CoinGecko prices the release and compares it with DEX reserves and recent trading volume. When a fresh snapshot crosses the rule, the radar shows a warning. These figures describe the size of the release relative to the market.? |
| 0:57?1:55 | Open [NEET replay](https://unlockradar-app.vercel.app/app?mode=replay). Advance at each receipt. Show the two Solscan links. | ?Next, replay a historical NEET cliff. At seven UTC, 25.64 million NEET became claimable. Sixteen seconds later, a Streamflow withdrawal credited that amount to the recipient token account. The first observed debit from that account came nearly eleven hours later. It funded a new Streamflow escrow with 20.01 million NEET, an amount equivalent to 78.05 percent of the claim. Both steps have Solana transaction receipts.? |
| 1:55?2:25 | Show the [status page](https://unlockradar-app.vercel.app/status), run timestamp and source health. | ?The worker checks a fixed watchlist. A repeat run preserves existing events and adds each new state once. The status page shows the actual last check so you can see when market data or transaction history needs another refresh.? |
| 2:25?2:45 | Show the landing page link and the README setup commands. | ?Try the live feed and replay at unlockradar-app dot vercel dot app. The recorded replay runs locally from a fresh clone without API keys.? |

Use the values and timestamp visible on screen when recording. If the live snapshot is old, show its cached label and timestamp. The [10:35 UTC example](../README.md) is a dated comparison. If the site is unreachable, run `npm run build` and `npm start` locally and use `/app?mode=replay`.

## Judge questions

**Isn't this just a CoinGecko Builder Kit recipe?** No. The Builder Kit Market Agent recipe answers ad-hoc wallet questions using LLM tool calls. Unlock Radar is a deterministic state machine that pairs Solana binary vesting-account decoding (`@streamflow/stream`) with pre/post SPL token balance-delta matching across finalized transactions and scheduled deduplicated state persistence. [Builder Kit check](whitespace.md) · [Transaction parser](../lib/transactions.ts)

**How is it different from Vestream?** Vestream tracks on-chain vesting schedules, risk ratios, and advance alerts. Unlock Radar targets what happens after a cliff becomes claimable by linking the scheduled escrow directly to the confirmed withdrawal signature and the recipient token account's next verified debit or relock receipt. [Competitive check](unlock-radar-report.md)

**Why Solana?** Streamflow escrows store cliff timestamps and raw amounts on-chain, and Solana finalized `jsonParsed` transactions expose both top-level Streamflow discriminators (`withdraw`, `create`) and exact SPL token balance changes in one atomic trace. [Refresh pipeline](../lib/refresh.ts)

**What does CoinGecko give you beyond a DEX API?** One call to `/onchain/networks/solana/tokens/multi/{addresses}` provides normalized USD price, aggregate cross-pool DEX reserves, and 24-hour reported volume for long-tail mints — including tokens without CoinGecko coin IDs — letting the agent evaluate unlock scale without scraping or aggregating raw pool states manually. [Market context](../lib/refresh.ts)

**Would anyone use it after the hackathon?** Long-tail token holders, market researchers, and treasury operators watching specific vesting cliffs care whether unlocked supply actually left escrow or got relocked rather than sold. Recurring retention is a hypothesis to validate with those early users rather than proven demand. [Product path](unlock-radar-report.md)

## Submission checklist

- [x] Verify the deployed app (`/`, `/?mode=live`, `/?mode=replay`, 404, `375px` mobile, and live token-authenticated feed refresh) on `https://unlockradar-app.vercel.app/` and add the live URL + screenshots to `README.md` and `research/submission.md`.
- [ ] Record the demo video (`<= 3 min`), upload public/unlisted to YouTube, Loom, or X, and add the link to `README.md` and `research/submission.md`.
- [ ] After Selim approves the visibility change, verify anonymous repository and feed access, remove `RADAR_FEED_AUTH_TOKEN` from Vercel, set `PUBLIC_REPO_URL=https://github.com/fylexcon/unlock-radar`, and verify production again.
- [ ] Run a fresh-clone end-to-end verification (`git clone` -> `npm ci` -> `npm run build` -> `npm test` -> `npm start`) following `README.md` (`15 Dec 18:00 TR`).
- [ ] Submit the Superteam Earn entry (`15 Dec 22:00 TR` target).
