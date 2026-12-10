# Unlock Radar phase 4

## Decision

Conditional go for automatically publishing transaction-backed outcomes after a cliff. The historical trace passed for a new escrow deposit. A reliable end-to-end follow-up in the deployed agent is the final build gate. If the build can deliver only a calendar, advance alerts or withdrawal totals, drop the entry.

## Problem and competing products

An unlock can make tokens claimable before any assets leave escrow. A subsequent withdrawal can fund another lock. The NEET evidence below shows how a calendar alone can misdescribe the practical outcome. Keyrock reports a relationship between unlocks and price pressure in its proprietary dataset. That study does not establish the incidence of relocks or demand for this product. First-user demand is unverified. [Keyrock study](https://keyrock.com/from-locked-to-liquidity-what-16000-token-unlocks-teach-us/) · [CoinGecko supply methodology](https://assets.coingecko.com/methodology/CoinGecko-Supply-Methodology.pdf)

| Search | Observed result |
|---|---|
| Prior 399-repo local entrant index for vesting or unlock | Zero text matches in the indexed fields. This was a sample search rather than code coverage. The track listing displayed 362 submissions on 10 Dec, distinct from the cross-track repo sample. [Track](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data) |
| GitHub code, exact terms getSignaturesForAddress and streamflow | 41 results from gh api search/code. Functional overlap across all 41 is unverified. Prior repository searches and counts are in idea-candidates.md. |
| Commercial and app-store search for on-chain schedules, risk and alerts | Vestream covers Streamflow and Jupiter Lock, token watchlists, background notifications, withdrawal totals and liquidity/volume thresholds. No automatic transaction-paired follow-up appeared in its reviewed explorer, FAQ, methodology, risk example and Play listing. [Explorer](https://www.vestream.io/docs/explorer) · [FAQ](https://www.vestream.io/faq) · [Methodology](https://www.vestream.io/methodology) · [Risk example](https://www.vestream.io/token/101/4qr3ApZgvynwa3ZdFp3ZDPKPhTiQX9KeUenGzU9Xpump) · [Google Play](https://play.google.com/store/apps/details?id=io.vestream.app) |
| Unlock Pulse and Tokenomist | Unlock Pulse sends advance Telegram alerts and checks team wallets. Tokenomist describes measuring absorption capacity. [Unlock Pulse](https://github.com/Billibo6/unlockpulse) · [Tokenomist](https://tokenomist.ai/learn/glossary-term/absorption-capacity) |
| Colosseum and Superteam site searches for vesting and monitoring after withdrawal | Microscope is configurable program monitoring and notifications. Streamflow itself offers automated withdrawal and notifications. No reliable total hit count or full platform coverage from the indexed search. [Microscope](https://blog.colosseum.com/cohort-v-demo-day-solana-microscope-alpenglow-migration/) · [Superteam Streamflow guide](https://blog.superteam.fun/p/streamflow-enabling-streaming-payments) |
| Product Hunt and Chrome Web Store site searches for Solana vesting alerts | No close Product Hunt result surfaced. Chrome results included a generic token inspector. Native search totals and Apple App Store results are unverified. [Chrome result](https://chromewebstore.google.com/detail/solana-token-inspector/knkfmagnahpokaifceplfflplgjbmmac) |

## Historical kill test

| Time (UTC) | Evidence |
|---|---|
| 31 May 07:00:00 | Streamflow scheduled a 25,642,128.226969 NEET cliff in account 6BAe3es9sNWi3t7xmL7M4Evo66oVqf6r55ntghweLPhX, as documented in the decoded artifact and confirmed against the creation history. [Schedule account](https://solscan.io/account/6BAe3es9sNWi3t7xmL7M4Evo66oVqf6r55ntghweLPhX) · [Creation](https://solscan.io/tx/ASDtRwjJGsmdnw6CZV5YqZFuNRETHtApAyGRGWd78FqL5ewYmUTgWRP2xJZzebNE6h7UMC6hZSJmEBqYgriKTYa) |
| 31 May 07:00:16 | Auto-claim credited the same amount to the recipient's NEET token account, from an initial zero balance. [Withdrawal](https://solscan.io/tx/3C7rAsf2noPPgFqmdm6tMJsAu7Uwb7Ah9kdH2mQzpLQBhAfxGMv65nGZh54pX4hL2BK5JGRAyCjY5wyT6YBvhcgp) |
| 31 May 17:56:21 | The first subsequent transaction returned for that token account funded a new Streamflow escrow with 20,014,555.449720 NEET (78.05% of the withdrawal amount) and separately transferred 100,072.777248 NEET. [Escrow creation](https://solscan.io/tx/2i38b7A8mFcBrkhHkqeAUeSZbrZEMAcZY3WbwEzidLnrvcgF7nccj8tJJGkFnAw6WCM3L2xf9XkHLybp8qkFvTg2) |

Verification used Helius getSignaturesForAddress on the escrow and recipient token account (until the withdrawal signature, 218 results), and getTransaction with jsonParsed. The two transactions establish an account-level sequence. Keep the exact token account and mint in the evidence. Treat intent, wallet-wide activity, and sales as unknown. An independent second-pass review re-read both finalized transactions and confirmed the follow-up is the build-worthy part.

## Feasibility and coverage

- Streamflow Helius getProgramAccounts (open flag at offset 671, SDK 13.5.0 decode) returned 41,256 open accounts in 185.157 s. One decode failed. 28,433 contracts had locked balances, spanning 15,630 mints. 1,588 mints had positive net scheduled release over seven days, and 4,721 over 30 days. The complete snapshot is in data/streamflow-open.json.
- Jupiter Lock Helius getProgramAccounts filtered by VestingEscrow discriminator and sliced the first 208 bytes. 421,598 accounts returned in 77.95 s, 3,772 canceled, zero decode failures, and 507 mints had positive estimated release over seven days. The SDK and time-window parity should be confirmed before production Jupiter support. [Layout and schedule](https://www.vestream.io/resources/jupiter-lock-api-solana-escrows)
- Run python scripts/unlock_density.py from the repository root. It joins the Streamflow snapshot to the CoinGecko on-chain multi-token endpoint in batches of 30. 53 successful calls in 82.95 s measured via WARP. A batch can return fewer mints than requested. The response returned 1,457 of 1,588, with 329 eligible after requiring positive price, supply, reserves and 24h volume. Twelve eligible mint-week totals crossed both 0.85% of supply and $1,000 estimated value, including four with no CoinGecko coin ID. A pump suffix is recorded as a heuristic. These are weekly totals and can include repeated installments. The five-material-per-week bar clears for the measured Streamflow week. Recurrence and distinct cliff frequency are unverified. [Endpoint](https://docs.coingecko.com/reference/tokens-data-contract-addresses) · [Output](data/unlock-density.json)
- One CoinGecko request can price a small watchlist; replay uses zero. Token-level reserve and 24h turnover are scale indicators, and the threshold policy is provisional. Pool sums can cover a different pool set, so keep the source field consistent across the dashboard. Full-universe scans are research probes; avoid relying on a two-minute-plus scan in the public request path.
- Live demo candidate. The doge-head-coin cliff is scheduled for 25 Dec at 09:50 UTC. The decoded account shows 501,161 tokens. A fresh multi-token call took 0.64 s via WARP and returned $1.1998246754 per token, $213,352 in token-level reserves and $113.35 of 24h volume. That gives ~$601k nominal value, or 2.82 times the token-level reserves. The earlier ~$418k figure used a different pool aggregation. Refresh and timestamp the figures when recording. [Account](https://solscan.io/account/9RrqCZDTX3ZE7zSb3kqJNCSAddi84H9x1EgsLL3S27PD)

- Combined run, python scripts/unlock_density.py --combined. 2,076 distinct mints requested, 1,910 returned and 417 eligible. 20 crossed the same threshold, 12 with Streamflow-only releases and eight with Jupiter Lock-only releases in the qualifying set. Eight had no CoinGecko coin ID, five of which also had the pump suffix. This was 70 successful market requests in 88.75 s via WARP. The two source snapshots were taken about 20 minutes apart. Treat the combined run as a breadth check and keep Jupiter Lock out of the demo scope. [Combined output](data/unlock-density-combined.json)

## Demo and product path

| Video time | Scene |
|---|---|
| 0:00–0:30 | Open the latest scheduled run and doge-head-coin warning. Show the scheduled time and why the CoinGecko data raised its alert. |
| 0:30–1:00 | Open the source account and the market snapshot with timestamp. |
| 1:00–2:15 | Switch to the clearly labeled NEET replay. Advance from cliff to auto-claim to the later deposit. Open both transaction receipts. |
| 2:15–2:50 | Show the next autonomous run and duplicate suppression. Explain the unknown state when transaction history is unavailable. |
| 2:50–3:00 | Show the public link and replay command. |

If a live source fails, show the timestamped doge snapshot and run the recorded NEET evidence through the same parser. Do not price the historical withdrawal as though the current CoinGecko snapshot were contemporaneous.

Recruit the first ten testers as groups, with no commitments yet: four long-tail token holders through project Discords, three Solana market researchers through Superteam, and three treasury or community operators through Streamflow's ecosystem. Test whether they return for outcome updates on their watched tokens over two weeks. Paid team webhooks or audit exports are a hypothesis. Proposal Impact Reviewer remains a weak backup until relevant governance activity and an example decode are measured.

## Judging forecast

Author estimate out of five for the proposed implementation. Usefulness 3 (one concrete case, demand untested). CoinGecko 4 (market data controls advance alert severity). Execution 3 (live scheduler and fresh clone pending). Solana 5 (contract state and transaction evidence). Demo 4 (concrete live cliff and historical outcome). Track lens 4 if completed (scheduled state updates, market data and receipts). A credible entry with modest winning prospects. Vestream overlap and an outcome demonstrated only in replay could cost the submission. The announced five paid spots and listing count are not a basis for assigning a probability. [Judging and prizes](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data)
