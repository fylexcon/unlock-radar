# Claim Check: phase 4 report: DROPPED

> **DROPPED 10 Dec 2026 (Selim, option B via HEAD).** Reasons: (1) the density test failed: 0 safety claims in 475 public-channel posts, numeric claims come from accurate bot feeds, and no group export was coming; (2) collisions with [Sunny](https://github.com/jmgomezl/sunny) (Telegram group guard) and [`claims-cross-examiner`](https://github.com/whisper-web3/claims-cross-examiner) (claim verdicts in this track); (3) its autonomous mode depends on access to other people's groups. Replaced by an idea sprint (see idea-candidates.md, "Sprint 2").

Updated 10 Dec 2026 ~09:50 TR. Pick: Claim Check (main), with Copycat Guard as a mode (Selim, via HEAD).
**Verdict so far: WEAKENED, one test pending.** Phase 4 stopped here and phase 5 is not started, pending Selim's decision.

## 1. Kill-test results

| Test | Result | Evidence |
|---|---|---|
| Do public call channels contain checkable claims made by people? | **Mostly no.** 26 readable public channels (snowballed from 4 seeds; last ~20 posts each = 475 posts): 113 posts with an mcap number, 21 liquidity, 21 "% / Nx" moves, **0** safety claims ("renounced", "LP burned/locked", "holders", "top 10 %", "listed on CG"). Most posts with numbers are **bot feeds** (`pumpfun_tracker`, `tracker_solana`, `GemsmineEth`, `SpyDefiLive`), which print data rather than claim it. Human-written shill text exists (`memelottery2024`, `MineGems` "Already 3x+ From pv group"), but it's rare. Limits: English-only regex; only the last ~20 posts per channel; channels found by link-snowball, not a random sample. | `python scripts/feasibility.py` -> [data/replay-posts.json](data/replay-posts.json) (96 posts with 1 mint + claim, from 9 of 26 readable channels); recount script in session log |
| Are bot-feed numbers accurate? | **Not verified**: step 2 (CoinGecko) could not run | network block, see §4 |
| Group chats (where the bot can actually reply) | **Not measured.** Groups can't be read without membership. | Needs a Telegram Desktop JSON export of one active group (see §6) |
| Is "verify claims in others' posts" new? | **Partly.** Same verdict idea in this track: [`whisper-web3/claims-cross-examiner`](https://github.com/whisper-web3/claims-cross-examiner) (AI Agents, created 9 Dec): a web form where the user picks a CoinGecko coin id + metric + threshold; one `/coins/markets` call; top coins only (SOL, JUP, BONK, PYTH examples); no Telegram, no unprompted mode, no long-tail mints, no post-time evidence. Its sibling [`pocket-checker`](https://github.com/whisper-web3/pocket-checker) is in Consumer. Price-claim checkers in Analytics: [`price-claim-replay`](https://github.com/FSA-G/price-claim-replay), [`chartcheck-solana`](https://github.com/syedhassan-aifinpay/chartcheck-solana). | READMEs read via `gh api repos/<r>/readme`; full search log in [data/collision-claimcheck.md](data/collision-claimcheck.md) |
| Is a Telegram group guard new? | **No.** [Sunny (@SunnySolBot)](https://github.com/jmgomezl/sunny) (Oct 2026, not a Long Tail entry) guards groups: it stays quiet until a phishing link, drainer Blink or risky token is posted, and states "No AI runs in groups". Group bots Rick, Phanes, Soul Scanner post token cards on a contract address paste; none compares the poster's claims with data (Gemini audit, not verified bot-by-bot). | [collision-claimcheck.md §2](data/collision-claimcheck.md) |
| Copycat Guard mode new? | **No.** Ticker audits (`lowtide`, `abdulhameedabdullahi/copycat`, `solana-ticker-audit`, `solana-ticker-join-audit`) plus Sunny's lookalike check. Only useful as a sub-check of a "this is the real $X" claim. | same |

**Correction:** whitespace.md row 27 and idea-candidates.md said "0 entrants" for claim fact-checking. That was wrong: phrase queries and the 100-per-query cap missed `claims-cross-examiner`. Future collision checks must also search single mechanism words (`claim`, `verdict`).


## 1b. Step 2 results: CoinGecko + Solana RPC on 20 real posts (10 Dec ~10:30 TR, latency measured via WARP)
Command: `python scripts/feasibility.py` -> [data/replay-results.json](data/replay-results.json). The 20 most recent usable posts (8 channels).

| Measure | Result |
|---|---|
| Mint resolved on CoinGecko onchain (`/tokens/{mint}/info`) | 17 / 20 |
| Price candle that **closed before** the post (`/pools/{pool}/ohlcv/minute?before_timestamp=`) | 17 / 20 (median candle 65-120 s before the post) |
| Holder count snapshot before the post (`/holders_chart`) | **0 / 20** (fresh tokens have no history yet) |
| Mainnet RPC `getAccountInfo` mint read, with slot | 17 / 17 attempted (slots ~479,707,882-479,708,324) |
| Mint authority / freeze authority | `null` / `null` on **all 17** (pump.fun-style mints have both revoked at launch) |
| CoinGecko credits | 97 total = **4.8 per post** (info, pools, OHLCV, holders_chart, contract lookup) |
| CoinGecko latency (median) | **0.51 s**, measured via WARP |
| Claimed mcap vs data mcap (candle close x supply) | 13 posts comparable: 10 within 0.77-0.98x of the claim; 3 at ~7x off, all with a **stale pool** (last candle 90 min old), i.e. our pool choice was wrong, not the claim |

What this means:
1. **The plumbing works.** ~5 credits and ~0.5 s per check; 500,000 credits/month covers ~100k checks.
2. **There is little to catch in public feeds.** Bot-feed mcap figures matched the data within ~10-25% (the price moves within a minute). No false claims found in this sample.
3. **"Mint renounced" is trivially true for pump.fun tokens** (authority revoked at launch), so the flagship Solana safety check finds nothing on most long-tail memecoins.
4. **Holder claims can't be checked at post time for fresh tokens.**
5. **Wrong-pool risk is real.** Picking the first pool gave 3 of 13 wildly wrong numbers. A production version must pick the most liquid *active* pool and refuse stale candles.

## 2. Where Claim Check would really run (HEAD's question)
From Telegram's docs ([Bot features: privacy mode](https://core.telegram.org/bots/features#privacy-mode), [Bot FAQ](https://core.telegram.org/bots/faq)):
- A bot sees all group messages only if it is a group **admin** or has **privacy mode off** (then it must be re-added). By default it sees only commands and replies to itself.
- Bots **never see messages from other bots**. Call channels and groups where bots post the calls are invisible to it, and bot feeds are most of the claim volume we found.
- Channel posts reach a bot only if it is an admin of that channel.
- Group send limit: **20 messages/minute**. Fine for replies, but a busy group needs batching.

So the real reach is:
1. **Groups whose admins add it:** neutral trading/discussion groups and education communities (e.g. Superteam TR, Turkish crypto groups Selim can reach). Not project groups: a project admin has no reason to add a bot that may call their own shill false. Only Copycat checks align with project admins.
2. **Forward-to-check (DM) and inline mode:** any user forwards a post from any chat to the bot, or types `@bot <claim>`. No admin needed; works everywhere. But it is user-initiated, which weakens the "acts on its own" story.
3. **Public channels:** read-only via the `t.me/s/<channel>` web preview. It can't reply there; results would go to our own channel or web page.

**The demo must not depend on other people's groups.** It would use our own demo group (bot as admin, two test accounts), forward-to-check from a real public post, and a cached replay.

## 3. Solana checks
- `getAccountInfo` (jsonParsed) on the mint -> `mintAuthority`, `freezeAuthority`, supply, `context.slot`: **ran via WARP, 17/17 OK** (see §1b).

## 4. Network block (affects ANY idea, not just this one)
From this PC on 10 Dec ~09:30-09:45 TR, `curl` exit 35 (TLS connection reset) for: `api.coingecko.com`, `pro-api.coingecko.com`, `docs.coingecko.com`, `api.mainnet-beta.solana.com`, `api.devnet.solana.com`, `solana-rpc.publicnode.com`, `rpc.ankr.com/solana`, `solana.drpc.org`, `api.jup.ag`. Reachable: `example.com`, `google.com`, `github.com`, `api.telegram.org`, `t.me`, `superteam.fun`. CoinGecko **did** work from this PC at ~00:45 TR (`/key`, `/supply_breakdown`, `/holders_chart` calls in idea-candidates.md).
Impact: phase 4 data checks, phase 6 local dev against live APIs, and the final "fresh clone, follow README" check can't run here until this is fixed. No proxy or workaround used.

## 5. Feasibility script status
- `python scripts/feasibility.py`: step 1 (Telegram) **ran**; step 2 **ran via WARP on 10 Dec ~10:30 TR** (see §1b). `ping()` now checks CoinGecko and RPC separately, so CoinGecko checks can run alone.
- `python scripts/feasibility.py --export <file.json>` counts claim density in a Telegram Desktop group export (counts only, no text printed; English + Turkish patterns). Exports go in `exports/`, which is git-ignored.

## 6. What decides keep vs kill
**One test:** claim density in a real active group. If people almost never post checkable claims next to a mint, the idea is dead. If, say, a few percent of messages carry a mint plus a checkable claim, it lives as a narrowed product (groups + forward-to-check).

### Density gate (fixed 10 Dec ~10:10 TR, before seeing any export)
Measured on one active crypto group export (Selim's choice), counting text messages with **a Solana mint and at least one checkable claim** (English + Turkish patterns):
- **KEEP:** >= 2% of text messages **and** >= 1 such message per day.
- **DEAD:** < 0.5% of text messages **or** < 1 per week.
- **MARGINAL** (in between): treat as dead for this hackathon unless the claim types are the high-value ones (safety claims).
Selim chose option A (keep, narrowed, gated by this test) via HEAD on 10 Dec. The backup is "Copycat Guard as a Claim Check mode"; Call Auditor was dropped (overlaps Analytics' "Priced In").

## 7. Sections not yet done (blocked on the decision)
3-minute demo plan, product path / first 10 users, scoring against the five criteria, the lighter backup check, and the GPT review. These wait for Selim's keep/reopen decision, so we don't spend time on a dead idea.
