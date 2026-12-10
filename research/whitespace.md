# Whitespace map: AI Agents track (Long Tail)

Written 10 Dec 2026 ~01:15 TR by the orchestrator.

## Sources
- Past projects: [data/projects.csv](data/projects.csv) (86 rows, 68 confirmed winners; see [winners.md](winners.md)).
- **Direct competitors:** submissions on Superteam Earn are hidden while the listing is open (see [event-and-judging.md §11](event-and-judging.md)). However, many entrants push public repos that name the hackathon. [data/longtail-github-entrants.tsv](data/longtail-github-entrants.tsv) holds **399 unique repos created since 1 Dec 2026**, from these GitHub API searches (run 9 Dec ~21:40 UTC):
  `gh api -X GET search/repositories -f q="<query>" -f per_page=100`, with queries `coingecko solana`, `long tail hackathon`, `coingecko agent`, `geckoterminal`, `superteam coingecko`, `coingecko mcp`, each with `created:>=2026-12-01`.
  - Limits: GitHub returns at most 100 per query, so this is a sample, not the whole field. Some repos belong to other tracks. 350 AI Agents submissions exist ([API count](https://superteam.fun/api/listings/d80f40f5-6673-42bf-9db2-0afb119e095e/submission-count/)).
- Builder Kit recipes: `https://faint-thicket-5vqq.here.now/shared/recipes.js` (fetched 10 Dec). Official track "ideas to get started": listing page (see event-and-judging.md §4).

## Topic map (counts = entrant repos whose name/description matches; one repo can hit several topics)
Keyword rules are in the command log below. "Winners" = past winners with the same mechanism (from projects.csv / winners.md).

| # | Topic | Long Tail entrants (of 399) | Past winners with this mechanism | Status |
|---|---|---:|---|---|
| 1 | New-pool scout / radar / sentinel | 122 | — (official idea #4) | **Crowded** |
| 2 | Token due-diligence memo / safety check | 95 | CoinCub (CG MCP 2025) | **Crowded** (official idea #1) |
| 3 | MCP server wrapping CoinGecko for agents | 71 | Latinum, MCPay (payments, not data) | **Crowded** |
| 4 | "Zero-hallucination" receipts / hash-chained evidence | 69 | — | **Crowded** (it is now table stakes, not a differentiator) |
| 5 | Pre-trade swap guard / firewall / quote vs CG price | 37 | Sudont (Frontier) | **Crowded** (official idea #5) |
| 6 | Launch survival / graveyard study | 29 | — | Crowded (Analytics track mostly) |
| 7 | Daily brief / recap | 28 | — | Crowded |
| 8 | Treasury / Squads / DAO runway agent | 21 | — | Crowded (official idea #3) |
| 9 | Exit liquidity / slippage / exitability | 19 | — | Some |
| 10 | Wallet tracker / portfolio / PnL | 18 | Daiko (Breakout) | Some (also Builder Kit consumer-wallet recipe) |
| 11 | Survivorship-free backtester | 16 | — | Some (Trading track) |
| 12 | Narrative / sector rotation | 15 | — | Some (Analytics) |
| 13 | Blinks / Actions bolted on | 12 | — | Some |
| 14 | Payments / checkout priced by CG | 11 | CashDiff-like (ours, excluded) | Some (Consumer) |
| 15 | Why-did-it-move | 10 | — | Some (official idea #2; also Builder Kit market-agent) |
| 16 | Dead-token cleanup / rent reclaim | 6+ (`sol-cleanup`, `Haircut`, `jooskiii/longtail`, `tidy-solana-wallet-cleanup`, `bag-autopsy`, `gooplabb`) | — | Some |
| 17 | Pre-registered predictions / calibration on Solana | 6 (`Setae`, `hatchcast`, `kangaroo97/...`, `backtest-referee`) | — | Some |
| 18 | LP planner / IL | 8 | Cleopetra (AI hackathon) | Some (Trading) |
| 19 | Copycat ticker / mint identity | 5 (`lowtide`, `solana-ticker-audit`, `solana-ticker-join-audit`) | — | Thin |
| 20 | Fill quality / execution receipts | 4 (`fillcheck`, `slipcheck`, `solana-fill-check`) | — | Thin |
| 21 | Tax / unpriced trades / cost basis | 3 (`unpriced`, `last-call`, `vda-ledger`) | — | Thin |
| 22 | Tokenized-stock dislocation agent | 1-2 (`tangdino/sentinel`; xStocks radars) | — | Thin |
| 23 | Whale / smart-money / KOL wallets | 5 | Trenches.top (caller scoring, see projects.csv) | Thin in Long Tail; crowded outside (Kolscan, Kaizen) |
| 24 | Telegram bot surface | 2 in sample; 11 for `coingecko telegram bot` | CoinCub | Thin as a surface; all are "paste a mint -> memo" |
| 25 | Browser extension surface | 2 | Crypto Weather (CG MCP 2025) | Thin |
| 26 | KOL pre-campaign check | 1 (`before-i-shill`) | — | Thin |
| 27 | **Fact-checking claims other people post (chats, channels)** | ~~0~~ **Correction 10 Dec 09:50 TR:** at least 1 in this track ([`claims-cross-examiner`](https://github.com/whisper-web3/claims-cross-examiner), web form, top coins only) + Analytics price-claim checkers (`price-claim-replay`, `chartcheck-solana`); group guard [Sunny](https://github.com/jmgomezl/sunny) outside. Phrase queries missed them. See [claimcheck-report.md](claimcheck-report.md) | — | **Some** (narrow gap: unprompted, free text, long-tail mints, post-time evidence) |
| 28 | **Auditing public call channels' past claims/calls** | **0** in Long Tail sample (outside: Kaizen, Kolscan, MadeOnSol rank KOL *wallets*, not post text) | Trenches.top (callers) | **Open** in Long Tail |
| 29 | Liquidity-event (LP add/remove) watcher using `/liquidity_events` | 1 outside sample (`tailproof-solana`, per platform.md) | — | Open-ish |
| 30 | Supply-breakdown `anomaly` (locked wallet moved) watcher | 0 (platform.md GH search) | — | Open, but data covers listed coins only |

### Command log for the counts
Python keyword match over `data/longtail-github-entrants.tsv` (name + description, case-insensitive). Patterns, e.g. topic 1 `scout|radar|screen|new.?pool|sentinel|watchdog`; topic 2 `due.?diligence|\bdd\b|risk memo|token check|safety check|...`. Full script in this session's log; rerunnable. Topics 16, 17, 21, 26-28 come from the extra searches:
`gh api -X GET search/repositories -f q="<q> created:>=2026-12-01"` for `coingecko tax`, `dead tokens solana`, `xstocks`, `kol calls solana`, `fact check crypto telegram`, `shill coingecko`, `coingecko claims verify telegram`, `coingecko telegram bot`.

## The "obvious" ideas for this track (must add a clear new mechanism or be dropped)
1. Token due-diligence memo with cited numbers (official idea #1; 95 entrants).
2. Why-did-it-move explainer (official #2; Builder Kit `market-agent` is close).
3. Squads treasury runway / exposure agent (official #3; 21 entrants).
4. New-pool scout with daily Telegram brief (official #4; 122 entrants).
5. Swap quote vs CoinGecko price guard as Agent Kit plugin / MCP (official #5; 37 entrants).
6. Builder Kit recipes: `market-agent` (news + insights + wallet holdings, cited calls), `consumer-wallet`, `trading-screener` (megafilter + decision log), `rwa-analytics`.
7. "Zero-hallucination" + SHA-256 receipts + MCP server + Blinks bolted on: a combination many entrants already use (e.g. `geckoguard-*`, `solguard-*`, `veritail-*`).

## What this means
- The track is saturated by **user-asks-agent-about-a-token** products. Grounding/receipts alone won't stand out; ~70 repos already claim it.
- The open space is where the **agent acts without being asked, on text other people wrote**: checking claims made in chats and channels, and keeping score over time. No Long Tail repo in the sample does this.
- Thin but not empty: tax/unpriced trades, tokenized-stock dislocation, copycat tickers, dead-token cleanup. Each already has 1-6 entrants, so any of them needs a sharper mechanism.
