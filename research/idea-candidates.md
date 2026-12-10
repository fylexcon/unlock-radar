# Idea candidates: AI Agents track

> **10 Dec: Claim Check (idea 1) and its Copycat mode are DROPPED** (density test failed, collisions with Sunny and claims-cross-examiner, reach depends on other people's groups). See [claimcheck-report.md](claimcheck-report.md). Sprint 2 is at the end of this file.

Updated 10 Dec 2026 ~09:15 TR. Inputs: [event-and-judging.md](event-and-judging.md), [platform.md](platform.md), [winners.md](winners.md), [whitespace.md](whitespace.md), [data/longtail-github-entrants.tsv](data/longtail-github-entrants.tsv) (399 entrant repos).

> **Correction (10 Dec 09:50 TR):** the "0 entrants" claim for idea 1 was wrong: [`claims-cross-examiner`](https://github.com/whisper-web3/claims-cross-examiner) is in this track, and Sunny guards Telegram groups. Also, public call channels showed 0 safety claims in 475 posts. See [claimcheck-report.md](claimcheck-report.md).

## Key facts that shape the filter
- **This track is crowded:** 350 submissions, the most of the five tracks ([API count](https://superteam.fun/api/listings/d80f40f5-6673-42bf-9db2-0afb119e095e/submission-count/), 9 Dec 21:26 UTC).
- **The public entrant repos cluster on the same ideas:** new-pool scout (122 of 399), token due-diligence memo (95), CoinGecko MCP wrapper (71), "zero-hallucination receipts" (69), pre-swap guard (37) ([whitespace.md](whitespace.md)). Grounding and receipts are now table stakes.
- **Track lens:** "does it act reliably on its own, and are its answers grounded in data?" Nearly every entrant waits for a user to ask about a token. Few act on their own on text that other people wrote.

## Source A: real pain evidence (quoted or summarised, with links)

| # | Pain | Evidence | Countable? |
|---|---|---|---|
| A1 | Most new Solana tokens rug or pump-and-dump | Solidus Labs: 98.6% of Pump.fun tokens collapse into pump-and-dumps; 93% of 361,000 Raydium pools show "soft rug pull characteristics" ([Solidus](https://www.soliduslabs.com/reports/solana-rug-pulls-pump-dumps-crypto-compliance), [CoinDesk](https://hotfix.coindesk.com/business/2025/05/07/98-of-tokens-on-pump-fun-have-been-rug-pulls-or-an-act-of-fraud-new-report-says)); Pump.fun disputes it. arXiv 2603.24625: 76,469 of 100,063 new Solana tokens in H1 2025 were rug pulls ([arXiv](https://arxiv.org/abs/2603.24625)) | Yes |
| A2 | Copycat tokens with the same name or ticker | Phantom lists "buying a fake token by accident" as a common scam ([Phantom help](https://help.phantom.com/hc/en-us/articles/37418827844755)); guides say to check the full address against CoinGecko ([DEXTools](https://www.dextools.io/tutorials/fake-tokens-same-ticker-verify-real-contract)) | Partly |
| A3 | Wallet spam and dust tokens | Phantom: an unfamiliar token is "usually spam" ([Phantom help](https://help.phantom.com/hc/en-us/articles/38409446731539)) | Per wallet |
| A4 | Tax tools miss prices for small caps | Koinly: trades with an unpriced token are "very common with small-cap memecoins" ([Koinly feedback](https://feedback.koinly.io/feature-requests/p/solana-api-automatically-merge-trades-with-unknown-tokens)); $0 cost basis default ([Koinly](https://feedback.koinly.io/feature-requests/p/cost-basis)) | Yes |
| A5 | Telegram calls can't be audited | "A call inside a Telegram or paid alpha group leaves no public timestamp outsiders can inspect" ([MadeOnSol](https://madeonsol.com/blog/how-to-evaluate-solana-signal-callers-win-rate-roi)); a guide says "subscriber count is close to useless" for call channels and points to GMGN for call history ([MadeOnSol list](https://madeonsol.com/blog/best-solana-telegram-trading-groups-2026)), not verified in detail | Yes, but tools exist |
| A6 | Paid shills in Telegram | CertiK: channels hired actors to endorse scam tokens, ~$3.2M taken ([CertiK](https://www.certik.com/blog/beware-the-honeypot-how-telegram-channels-used-actors-to-promote-scams)); scam groups invite members from real groups ([Bitdefender](https://www.bitdefender.com/blog/hotforsecurity/8-telegram-scams-how-not-to-get-scammed/)) | Partly; we can measure it (see idea 1) |
| A7 | Tokenized stocks drift from the underlying off-hours | ([OneBullEx, opinion](https://www.onebullex.com/explore/acoes-tokenizadas-solana-premios-descontos)) | Yes |
| A8 | AI agents act on wrong numbers | The Lobstar Wilde agent misread token decimals and sent ~$250k-$440k ([Cointelegraph](https://cointelegraph.com/news/openai-employee-s-ai-agent-accidentally-sent-442k-to-beggar)). Prompt injection via token metadata: research and threat models only, no incident found ([arXiv 2503.16248](https://arxiv.org/abs/2503.16248)) | Anecdotal |
| A9 | One token check needs many tools | DEXTools lists a DexScreener + RugCheck + Bubblemaps + Honeypot.is stack ([DEXTools](https://www.dextools.io/tutorials/best-memecoin-trading-tools-2026)) | Weak (vendor sources) |
| A10 | Small Solana DAOs lack treasury reports | No Solana small-team tool found ([Solana Compass](https://solanacompass.com/projects/category/governance/treasury)) | Weak |

Reddit blocks scripted search (`reddit.com/r/solana/search.json` returned an HTML block page, 10 Dec), so Reddit quotes are **not verified**.

## Probes run for phase 3 (no key printed)
- `GET /key` -> plan "Other", 500 RPM, 500,000 monthly credits, 499,822 left (10 Dec ~00:45 TR).
- `GET /coins/{bonk|jupiter-exchange-solana|dogwifcoin|pyth-network}/supply_breakdown` -> `non_circulating_wallets: []` for all four (~0.5 s each). The `anomaly` flag has nothing to watch on these Solana coins, which kills idea 15.
- `GET /onchain/networks/solana/tokens/<BONK>/holders_chart?days=7` -> holder-count snapshots about every 20 min (2.1 s). Holder claims can be checked **at a past time**.
- `curl -A "Mozilla/5.0" https://t.me/s/<channel>` -> public channel previews return the last 20 posts with ISO timestamps (`durov`: 21 posts; `SIGNALCALLS`, a public call channel: 20 posts). So public call channels can be read without a Telegram account. A later probe of `/onchain/search/pools` failed with a connection reset (network); retry in phase 4.

## Ideas and gates
Gates: 1 not ours/other entries · 2 fits track · 3 new among past/entrants · 4 new outside · 5 CoinGecko core · 6 Solana real · 7 real countable pain · 8 fits 1-1.5 days · 9 demo can't break · 10 showable in 3 min · 11 product after 22 Dec · 12 long-tail bonus.
An idea stops at its first failed gate.

| # | Src | Idea (one line) | Result | First failed gate / note |
|---|---|---|---|---|
| 1 | A6, B27 | **Claim Check**: a bot sits in Telegram groups and public call channels, pulls token claims out of other people's posts ("$300k mcap", "LP burned", "2k holders", "mint renounced", "listed on CoinGecko", "the real $X") and replies with a verdict per claim and the data behind it | **KEPT** | Passes 1-11; 12 bonus (long-tail memecoins) |
| 2 | A5, B28 | **Call Auditor**: reads a public call channel's history (t.me/s), finds each call (mint + post time) and grades it from the post minute using pool OHLCV: peak, drawdown, alive after 7 days | **KEPT (flag 4)** | GMGN reportedly tracks channel call history (not verified); KOL *wallet* rankers exist (Kolscan, Kaizen). Needs the honesty/claims angle of idea 1 to stand apart |
| 3 | B | **Promise Ledger**: reads project announcement channels for checkable promises ("burn 5% Friday", "buyback", "lock LP 6 months"), then watches the chain and CoinGecko supply/price to mark each kept or broken | **KEPT (flag 8)** | Promise extraction plus several onchain checks: scope risk for 1.5 days |
| 4 | A2, D | **Copycat Guard**: a group-admin bot that knows the community's real mint and flags lookalike tickers/mints posted in the group, with the CoinGecko evidence for which one is real | **KEPT (flag 3)** | Ticker-audit entrants exist (`lowtide`, `solana-ticker-audit`, `solana-ticker-join-audit`), but as audits, not group moderation. Thin alone; fits as a mode of idea 1 |
| 5 | C | **Listing-readiness agent**: a token team signs with the mint's update authority to prove ownership; the agent assembles CoinGecko-listing evidence (pools, volume, holders) and tracks gaps | KEPT (weak) | 7 weak: no count of teams that need it; 11 unclear (CoinGecko listing is free) |
| 6 | A2 | Copycat ticker resolver for buyers (paste a ticker, get the real mint) | Dropped | 3: `lowtide`, `solana-ticker-audit`, `solana-ticker-join-audit` |
| 7 | A3 | Wallet spam / dead-token cleanup with rent reclaim | Dropped | 3: `sol-cleanup`, `Haircut`, `jooskiii/longtail`, `tidy-solana-wallet-cleanup` |
| 8 | A4 | Unpriced-trade filler for tax tools (minute pool OHLCV at trade time) | Dropped | 3: `thopatevijay/unpriced`, `last-call`, `vda-ledger`; 2: fits Analytics/Consumer better |
| 9 | A4 | Dead-memecoin tax-loss harvest before 31 Dec | Dropped | 3: `LeonardoRyuta/last-call`; 2: Trading ("managing money") |
| 10 | A8 | Decimals/amount sanity guard for agent transfers | Dropped | 3: 37 pre-swap guards / firewalls |
| 11 | A1 | Rug post-mortem investigator | Dropped | 3: `chotimontheway/rug-detective`, `esteexbt/gooplabb` |
| 12 | A10 | Squads/DAO treasury runway agent | Dropped | 3: official idea #3; 21 entrants |
| 13 | A7 | xStock off-hours dislocation agent | Dropped | 1: Analytics entry seed "weekend oracle"; 3: `tangdino/sentinel` |
| 14 | B29 | LP add/remove watcher on `/liquidity_events` | Dropped | 1: Trading entry's pick ("Liquidity Withdrawal Replay") uses the same data |
| 15 | C4 | Unlock watch on `supply_breakdown` `anomaly` flag | Dropped | 9/5: probe shows `non_circulating_wallets: []` for BONK, JUP, WIF, PYTH |
| 16 | C2 | Launchpad graduation stream agent (`OnchainNewToken` WS) | Dropped | 3: same job as the 122 scouts; only the transport is new |
| 17 | C3 | Tokens paired against xStocks (`quote_token_preset=rwa_stock`) explorer | Dropped | 2: Analytics; 1: near Analytics entry's tokenized-stock seeds |
| 18 | C8 | Fear & Greed-conditioned risk alerts | Dropped | 4/5: thin twist on alert bots |
| 19 | C9 | Public-company treasury transaction agent | Dropped | 2: Analytics (official Analytics idea "treasury tracker"); 12: not long tail |
| 20 | C6 | Prompt-injection firewall for token metadata read by agents | Dropped | 7: threat model only; no documented incident found ([arXiv](https://arxiv.org/abs/2503.16248)) |
| 21 | D | Perp funding/OI anomaly agent for long-tail perps (CoinGecko derivatives) | Dropped | 2: Trading track |
| 22 | D | Browser extension that checks $ticker claims on X posts | Dropped (folded into 1) | 8/9: X DOM is fragile; keep as a later surface of idea 1 |
| 23 | D | KOL "honesty bond": KOL stakes USDC, the agent slashes on false claims | Dropped | 8: needs a custom program; keep as the product path of idea 1 |
| 24 | B | CoinGecko-data QA agent (CoinGecko pool data vs chain records) | Dropped | 3: `firgisotya/solana-pool-evidence` |
| 25 | B | KOL pre-campaign token check | Dropped | 3: `btcperksia-crypto/before-i-shill` |

Source mix: A 9 (1, 2, 6-11, 13), B 7 (3, 12, 14, 24, 25 + parts of 1, 2), C 6 (15-20), D 4 (4, 21-23). Idea 5 is mixed B/D.

## Top 5

| Idea | One-line pitch | Mechanism | CoinGecko endpoints | Solana use | The number we'd show | Biggest risk | Overlap with our other entries |
|---|---|---|---|---|---|---|---|
| **1. Claim Check (PICK)** | "Community Notes for crypto chats: every shill gets fact-checked, unasked." | Listen -> extract claims from others' posts (LLM, strict schema) -> check each one deterministically against data *at the post time* -> reply TRUE / FALSE / UNVERIFIABLE with the call behind it | `/onchain/networks/solana/tokens/{mint}/info` (mint/freeze authority, holders), `/tokens/{mint}/pools`, `/pools/{pool}/ohlcv` (price/mcap at post time), `/tokens/{mint}/holders_chart` (holders at post time), `/top_holders`, `/search/pools` (same-ticker mints), `/coins/{platform}/contract/{mint}` ("listed on CoinGecko") | Mainnet RPC: mint account (authorities, supply), `getTokenLargestAccounts`, LP mint supply for "LP burned"; group admins pay a monthly plan in USDC via Solana Pay/Blink (to confirm in phase 4) | "Of N token claims posted in M public Solana call channels in the last 30 days, X% were false when posted" (measured by us, retro run) | Claim extraction accuracy on messy posts; LP-lock claims are hard to check on every DEX (answer UNVERIFIABLE, don't guess) | Low. Our Trading entry uses `liquidity_events`; we don't. Analytics "Before the headline" uses `/news`; we don't |
| 2. Call Auditor (backup) | "The honest scoreboard for Telegram call channels." | Scrape t.me/s history -> detect calls (mint + timestamp) -> entry price from pool OHLCV at the post minute -> peak, drawdown, 7-day survival -> leaderboard | `/pools/{pool}/ohlcv` (minute), `/tokens/{mint}/pools`, `/tokens/{mint}/info` | Mint reads; signed leaderboard snapshot (memo) | "Median call from channel X lost Y% within 24 h" | GMGN/others may already do this (to verify); pure scoring drifts toward Analytics | Low; analytics "Before the headline" is about news, not calls |
| 3. Promise Ledger | "Kept or broken: every promise a token team makes, checked onchain." | Read announcement channel -> extract dated promises -> schedule checks -> chain + CoinGecko verify -> ledger | `/coins/{id}` supply, `/tokens/{mint}/info`, `/top_holders`, OHLCV around promised dates | Reads burns (supply change), token-account moves, LP mint supply | "% of promises kept across N projects" | Few promises are checkable; slow feedback (dates in the future) | None found |
| 4. Copycat Guard | "Your group's bouncer for fake tickers." | Admin sets real mint -> bot scans posts for same-symbol mints -> warns with liquidity/age/holders and CoinGecko listing evidence | `/search/pools`, `/tokens/{mint}/info`, `/coins/{platform}/contract/{mint}` | Mint reads; admin signs to register their mint | "Lookalike mints of top-50 Solana tokens: count" | Entrants already audit tickers; narrow alone | None |
| 5. Listing-readiness agent | "Prove you're the team, see what CoinGecko data says about you." | Sign with update authority -> agent compiles pool/volume/holder evidence and gaps | pools, info, holders_chart, OHLCV | Signature from update-authority wallet | "Teams helped" (no baseline) | Weak pain evidence; unclear buyers | None |

**Selim's pick (10 Dec): 1 (Claim Check) main; backup = Copycat Guard as a Claim Check mode. Call Auditor dropped (overlaps Analytics' "Priced In").** My original proposal was 1 main, 2 backup. Idea 4 becomes a mode inside idea 1 if time allows.

Why 1:
- **Lens fit:** it acts on its own, on text it wasn't asked about, and every verdict is a data lookup. That matches both halves of "acts reliably on its own" and "answers grounded in data".
- **Whitespace:** 0 entrants in the sample. Rick/Phanes-style group bots post a token card when someone pastes a contract address (common in Solana groups; not verified as a count). A card shows data; Claim Check compares what the person *said* with the data. That gap is the product.
- **CoinGecko is the core:** checking a claim at the post time needs historical minute OHLCV, holder history and same-ticker search across the long tail. Most of that isn't available from a plain RPC.
- **Fits Selim:** Telegram bots and agents are your strengths; Turkish crypto Telegram groups are a ready first audience (bonus).

## Critic review
Critic: independent second-pass review, 10 Dec ~09:30 TR, no file edits.

| Idea | Critic: strongest reason it loses |
|---|---|
| 1 Claim Check | Gives a confident verdict from the wrong mint or wrong time; one bad verdict in the demo sinks it |
| 2 Call Auditor | Scores a thin-pool candle high as an attainable return, so the leaderboard rewards hype |
| 3 Promise Ledger | Demo ends with a queue of pending promises; too much for 1.5 days |
| 4 Copycat Guard | Admin already supplies the real mint, so it looks like an allowlist with stats |
| 5 Listing-readiness | No demonstrated path to a listing and no reason to come back |

**Agreed:** idea 1 stays the pick ("the unprompted reply to a claim in someone else's post gives it the clearest agent demo").

**Disagreements:**
1. **Backup:** the critic would make Copycat Guard (idea 4, reworked: flag a mismatch and show which pool the posted mint really trades in) the backup instead of Call Auditor. The reason: it reuses the Telegram listener and mint resolution, while Call Auditor adds historical pool choice and scoring assumptions. **My view:** Copycat Guard alone collides with three ticker-audit entrants, so I'd build it as a mode inside Claim Check, not as a backup. Call Auditor stays the backup, but only as a *real* standalone fallback, with the critic's fix: score with realizable prices (VWAP of actual trades after the post, not candle highs). Selim decides.
2. **The headline number:** the critic warns the historical "X% of claims were false" figure may not hold. A candle can include trades after the post, and current holders or authority can't prove what was true at an old post time. **Change adopted:** the retro number is now conditional. Phase 4 first replays 20 untouched real posts and counts how many give an unambiguous mint plus evidence from at or before the post time. If coverage is weak, we drop the historical percentage and show only live verdicts, limited to claim types that are checkable at post time (price/mcap/liquidity via minute OHLCV with end time <= post time; holders via `holders_chart` snapshot <= post time).
3. **Solana use:** the critic says skip payments and make an RPC read decide a verdict live. The demo has someone post "mint renounced" with a mint address; the agent decodes the mint authority on mainnet and puts the observed slot in the reply. **Adopted** as the core Solana proof; Solana Pay subscription moves to "later".

## Check against our other entries (10 Dec ~09:10 TR, re-checked 09:35 TR)
- `../longtail-analytics/research/idea-candidates.md` (draft): Wrapped from wallet PnL, exit-liquidity ratio, xStock weekend oracle, wash-volume ranking, "Before the headline" (news front-running). No README yet. **No overlap with idea 1.** Ideas 13 and 17 above were dropped because of it.
- `../longtail-trading/research/idea-candidates.md`: provisional pick "Liquidity Withdrawal Replay" (`liquidity_events` + getTransaction), backup "Venue Fallback". No README yet. **No overlap with idea 1**; idea 14 was dropped because of it. Claim Check must not use `liquidity_events` for "LP pulled" claims, to keep the data apart.
- Re-check 09:35 TR: Trading's updated file dropped "mint fingerprint" and "Telegram KOL alerts" because this repo covers copycat mints and caller audits. Analytics unchanged. Neither entry has a research/README.md yet.

---

# Sprint 2 (10 Dec ~10:00-10:40 TR, after Claim Check was dropped)

Rules for this sprint (from Selim):
- Weight the lens heavily: the agent acts on its own, on public or our own data, not on access to other people's groups.
- Stricter collision checks: search single mechanism words, not phrases.
- Don't overlap the picks of our other entries: Analytics "Priced In" (Upbit listing notices vs Solana pool moves) and Trading "Settlement Currency Check" (one sell into two stablecoins).

## Mechanism-word scan of the 399 entrant repos
Python over `data/longtail-github-entrants.tsv`, name + description. Words with **0 entrants**: `team wallet`, `dev wallet`, `impersonat`, `brand`, `payroll`, `grant`, `vesting`, `unlock`, `oracle`, `escrow`, `insurance`, `proposal`, `realms`, `vote`, `recurring`, `vault`, `deployer`, `basket`, `community`. Busy words: `memo` 24, `launch` 24, `audit` 11, `alert` 6.

## Ideas (new + re-gated survivors)
| # | Idea | Result | First failed gate / note |
|---|---|---|---|
| S1 | **Unlock Radar**: an agent that reads Solana vesting/lock contracts (Streamflow; Jupiter Lock next) straight from the chain for long-tail tokens, sizes each upcoming unlock against **DEX liquidity and volume** from CoinGecko, alerts holders before it happens, then watches the recipient wallet afterwards and records what they did | **KEPT: PICK** | Passes 1-12 (see probe and collisions below) |
| S2 | **Proposal Impact Reviewer**: watches new Realms / Squads proposals that move or sell long-tail tokens and posts the market impact (size vs pool liquidity, price impact) before the vote closes | KEPT (weak) | 7: activity level not measured (Realms proposals per month with token transfers: not verified); 8: decoding instructions across governance programs is heavy for 1.5 days. Collision: `kirksgithub/realms-bot` (2022, Discord proposal alerts, no market data) |
| S3 | **Team Wallet Watch**: a team signs to declare its wallets; the agent posts every move with CoinGecko context to the team's own channel | KEPT (weak) | 4: GMGN-style "dev sold" labels, Unlock Pulse's on-chain team-wallet check; 11: only honest teams opt in. **Folded into S1** as the post-unlock tracking |
| S4 | Creator-fee buyback verifier (pump.fun creator fees -> buybacks) | Dropped | 2: people mainly read it (Analytics); 3: `pumpswap-fee-decoder`, `dao-buyback-dashboard` |
| S5 | Long-tail price oracle agent writing prices on chain | Dropped | 4: Switchboard on-demand feeds already pull from APIs |
| S6 | Recurring-order guardian (pause a Jupiter DCA when a token rugs) | Dropped | 3: `Gorustt/long-tail-rebalancer` (DCA + rug circuit breaker); 2: Trading |
| S7 | Deployer reputation (serial rugger detection) | Dropped | 4: Sunny, GMGN and Soul Scanner show creator history |
| S8 | Grant/bounty payout at fair value in a project's own token | Dropped | 7: no pain evidence found |
| 3 (sprint 1) | Promise Ledger | Dropped | 8: many check types; its strongest checkable promise (vesting/locks) is S1 |
| 5 (sprint 1) | Listing-readiness agent | Dropped | 7, 11 (unchanged) |

## Pain evidence for S1
- Keyrock's analysis of 16,000+ unlocks: ~90% create negative price pressure; bigger unlocks hit harder (2.4x); **team unlocks are the worst (-25%)**; pressure often starts ~30 days before ([Keyrock](https://keyrock.com/from-locked-to-liquidity-what-16000-token-unlocks-teach-us/), [CryptoSlate](https://cryptoslate.com/90-of-token-unlocks-drive-prices-down-declines-begin-a-month-ahead/)). Proprietary dataset, so not independently verified.
- Streamflow says its locks make "team commitments verifiable on Solscan and Solana Explorer" ([Streamflow](https://streamflow.finance/blog/token-unlock-report)). Visible on an explorer is not the same as anyone watching: no holder-facing alerts found in Streamflow's own material (search, 10 Dec).

## Probe (real data, via WARP, 10 Dec ~10:10-10:25 TR)
Commands: `python scripts/unlock_probe.py 2` -> [data/unlock-probe.json](data/unlock-probe.json); `node decode.js` (Streamflow SDK 13.5.0 `decodeStream` + `Contract.unlocked(t)`; source copied to `scripts/unlock_decode.js`) -> [data/unlock-decoded.json](data/unlock-decoded.json).

| Measure | Result |
|---|---|
| Sample | 200 CoinGecko `solana-ecosystem` tokens, market-cap ranks 259-1081 (`/coins/markets` pages 2-3 + `/coins/list?include_platform=true`) |
| Tokens with >= 1 Streamflow contract (`getProgramAccounts`, memcmp mint @177) | **34 / 200** (144 contracts), 0 RPC errors after backoff |
| Tokens with >= 1% of supply still locked | 5 (unitywallet-token 19.09%, pumpcade 10.01%, doge-head-coin 5.08%, bio-protocol 4.58%, claudia-2 1.00%) |
| Tokens with a material unlock in the next 30 days | 3 (unitywallet-token 2.18%, doge-head-coin 5.08%, claudia-2 0.85% of supply) |
| **unitywallet-token** | ~$1.31M unlocks within 30 days (17 contracts, 17 recipients) = **10.0x its total DEX liquidity** ($131k); 24h DEX volume $1,045 |
| **doge-head-coin** | 5.08% of supply (~$601k) unlocks in **one cliff on 25 Dec 2026** to one recipient = **1.44x DEX liquidity** ($418k); 24h volume $113 |
| Cost | CoinGecko: 3 calls for the 200-token sample + 1 pools call per flagged token; median latency 0.74 s (via WARP). Public RPC: `getProgramAccounts` works but rate-limits (429) at speed; median 0.78 s with 1.5 s spacing. `publicnode` and `drpc` refuse gPA on free plans. |
| Not covered by the probe | Jupiter Lock contracts; tokens below rank ~1081 and unlisted pump.fun tokens (`/onchain` pools only) |

Limits: one 200-token sample; "USD value" uses the CoinGecko price, which overstates what can really be sold in thin pools. That gap is the point of comparing with liquidity. Many Streamflow contracts are finished or tiny (e.g. fartcoin 8 contracts, 0 live).

## Collision evidence for S1
| Where | Search / source | Hits / finding |
|---|---|---|
| Long Tail entrants | 399-repo scan: `vesting`, `unlock` | **0** |
| GitHub | `gh api search/repositories`: "streamflow unlock" 0, "solana token unlock alert" 0, "vesting solana telegram bot" 0, "jupiter lock vesting" 1 (a lock *program*, not a tracker), "token unlock solana" 31 (vesting *programs*), "team wallet tracker token" 8 | Nearest: [`Billibo6/unlockpulse`](https://github.com/Billibo6/unlockpulse) (Oct 2026) |
| Unlock Pulse (nearest) | Read README + `data.json` (generated 2026-12-10 06:31 UTC) | Calendar + Telegram alerts ~24 h before unlocks >= 2% + on-chain check of team wallets. **But** schedules come from CoinMarketCap and DefiLlama: 209 events / 183 tokens, **none** of the 4 Streamflow tokens above, no "solana"/"streamflow" mentions. Rates by % of circulating supply, not vs DEX liquidity |
| Commercial | Tokenomist / CryptoRank / DefiLlama unlocks | Cover listed, mostly large tokens from published schedules (not verified per token) |
| Streamflow / Jupiter Lock UIs | Search of Streamflow material | Show contracts; no holder alerts or liquidity comparison found |
| Our other entries | Analytics "Priced In", Trading "Settlement Currency Check" | No overlap (different data and mechanism) |

**Gap:** an autonomous unlock watcher whose schedule comes **from the chain itself** (so it covers the long tail that unlock calendars miss), sizes each unlock **against DEX liquidity from CoinGecko**, and **closes the loop** by recording what the recipient did after the unlock.

## Top 3

| Idea | Pitch | Mechanism | CoinGecko | Solana | Number we'd show | Biggest risk | Overlap with our other entries |
|---|---|---|---|---|---|---|---|
| **S1 Unlock Radar (PICK)** | "The unlock calendar for tokens no calendar covers." | Daily: scan vesting/lock programs by mint -> decode the schedule -> price each unlock vs DEX liquidity and volume -> alert T-7d/T-1d (own Telegram channel + per-user watchlist from a connected wallet) -> after the unlock, follow the recipient wallet (trades, transfers) and record the outcome next to price (OHLCV) | `/coins/markets` (category), `/coins/list?include_platform`, `/onchain/.../tokens/{mint}/pools` (reserve, volume), `/tokens/{mint}/info`, pool `ohlcv`, wallet `trades`/`transfers` (Analyst) | `getProgramAccounts` on Streamflow (+ Jupiter Lock), `getTokenSupply`; wallet connect for a personal watchlist | "3 of 200 mid-tail Solana tokens unlock >= 0.85% of supply this month; one unlock = 10x its DEX liquidity" | Few events per week (low density), and public-RPC limits on `getProgramAccounts`. Fix: cache, a nightly scan and a free Helius key | None |
| S2 Proposal Impact Reviewer | "Know what a DAO vote does to the market before it passes." | Watch Realms/Squads proposals -> decode token transfers -> size vs liquidity -> post an impact note | pools, OHLCV | governance accounts | "% of proposals moving > 1x liquidity" | Activity unknown; decoding heavy | None |
| S3 Team Wallet Watch | "Proof of no-dump, signed by the team." | Signed wallet declaration -> 24/7 watch -> grounded posts | wallet trades, price | SIWS signature, wallet reads | "Team wallets that sold within 30 days of launch" | Only honest teams opt in; GMGN shows dev selling already | None |

**Pick: S1 Unlock Radar** (S3 folded in as the post-unlock recipient tracking). **Backup: S2**, but it's weak. If S1 dies in phase 4, I'd rather run another short sprint than build S2.

## Critic (sprint 2)
Critic: independent second-pass review, 10 Dec ~10:45 TR.

| Idea | Critic: strongest reason it loses |
|---|---|
| S1 Unlock Radar | Judges see a sparse unlock calendar with price tags (only 3 material events in 200 tokens / 30 days) |
| S2 Proposal Impact | The sprint goes into decoding governance instructions and there's no live proposal to demo |
| S3 Team Wallet Watch | Teams choose which wallets to disclose; a signature proves control, not completeness |

**Agreed:** pick S1, on condition of one replay. **Hidden risk:** treating "scheduled to unlock" as "withdrawn", and "recipient transferred" as "sold".
**Adopted as phase 4 kill test:** take one past material Streamflow cliff and trace the scheduled amount, the actual withdrawal and the first later token movement through confirmed transactions on the free RPC. Outcomes are explicit: unclaimed / transferred / verified swap, each with transaction links. If the trace fails, drop the "sold" claim and ship withdrawal monitoring only.
**Adopted (CoinGecko central):** CoinGecko pool data decides which alerts fire. Each unlock is ranked by estimated USD vs DEX liquidity and 24h volume, with the pool inputs and timestamps shown, labelled as market-risk indicators. The demo shows two unlocks of similar size getting different alert levels because their markets differ.
**Demo moment (adopted):** the scheduled agent posts a live warning for the doge-head-coin 25 Dec cliff (one recipient, ~$601k vs $418k liquidity, $113 24h volume, refreshed on demo day). Then it replays a clearly labelled historical event through the same monitor and opens the confirmed withdrawal transaction.
**Where I differ:** the density concern stands. Phase 4 must widen the sample (more ranks + Jupiter Lock + unlisted pump.fun tokens via `/onchain`) before calling the event rate acceptable. Gate to fix in phase 4: at least ~5 material unlocks per week across the scanned universe, or the product becomes a weekly digest rather than an alerting agent.

## Phase 4 correction

Vestream already reads both Solana vesting programs, compares unlocks with DEX reserves and volume, and sends token watchlist alerts. This supersedes the sprint's coverage and alert novelty claims. Unlock Radar advances only as a transaction-backed follow-up agent that revisits its warning after the cliff. See the [phase 4 report](unlock-radar-report.md).
