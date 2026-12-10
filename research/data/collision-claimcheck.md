# Collision Research: Claim Check & Copycat Guard

Live connectivity verified: `Invoke-WebRequest -Uri "https://github.com" -Method Head` -> `200 OK` (2026-12-10).
Local entrant index checked: `research/data/longtail-github-entrants.tsv` (399 repos).

---

## 1. Searches Log

| Query | Where | Hits |
|---|---|---|
| `"fact check" crypto telegram` | GitHub repos (`gh api search/repositories`) | 1 |
| `"claim verification" token` | GitHub repos (`gh api search/repositories`) | 14 |
| `"community notes" crypto` | GitHub repos (`gh api search/repositories`) | 0 |
| `"shill detector"` | GitHub repos (`gh api search/repositories`) | 2 |
| `"fake ticker" telegram bot` | GitHub repos (`gh api search/repositories`) | 0 |
| `"contract address" telegram bot solana scam` | GitHub repos (`gh api search/repositories`) | 0 |
| `"copycat token" bot` | GitHub repos (`gh api search/repositories`) | 0 |
| `coingecko telegram created:>=2026-12-01` | GitHub repos (`gh api search/repositories`) | 23 |
| `coingecko claim created:>=2026-12-01` | GitHub repos (`gh api search/repositories`) | 10 |
| `coingecko copycat created:>=2026-12-01` | GitHub repos (`gh api search/repositories`) | 3 |
| `coingecko "fact check" created:>=2026-12-01` | GitHub repos (`gh api search/repositories`) | 0 |
| `coingecko lookalike created:>=2026-12-01` | GitHub repos (`gh api search/repositories`) | 2 |
| `coingecko "fake ticker" created:>=2026-12-01` | GitHub repos (`gh api search/repositories`) | 0 |
| `solana "fact check" created:>=2026-12-01` | GitHub repos (`gh api search/repositories`) | 0 |
| `solana "claim" check created:>=2026-12-01` | GitHub repos (`gh api search/repositories`) | 3 |
| `telegram bot solana scam copycat OR lookalike OR impersonator` | GitHub repos (`gh api search/repositories`) | 6 |
| `telegram bot "fact check" crypto` | GitHub repos (`gh api search/repositories`) | 0 |
| `"claim" verification crypto telegram` | GitHub repos (`gh api search/repositories`) | 0 |
| `"fact check" crypto telegram` | GitHub code (`gh api search/code`) | 9,480 |
| `"claim verification" token` | GitHub code (`gh api search/code`) | 60,672 |
| `"community notes" crypto` | GitHub code (`gh api search/code`) | 3,616 |
| `"shill detector"` | GitHub code (`gh api search/code`) | 27 |
| `"fake ticker" telegram bot` | GitHub code (`gh api search/code`) | 47 |
| `"contract address" telegram bot solana scam` | GitHub code (`gh api search/code`) | 1,888 |
| `"copycat token" bot` | GitHub code (`gh api search/code`) | 246 |
| `research/data/longtail-github-entrants.tsv` (manual scan for claim/copycat/ticker/telegram) | Local repo file | 399 rows total (notable matches: `VladimirRadev/lowtide`, `braxtonmensah/solana-ticker-audit`, `xevansmithx-del/solana-ticker-join-audit`, `ywei-builds/receipts-solana-due-diligence-agent`, `agusher21/tail-scout`) |
| `"Rick Bot" OR "RickBurpBot" AND "Phanes" telegram bot solana features auto scan contract address group` | Web search | Summary returned (6 sources) |
| `"TTF Bot" "Soul Scanner" "SolSniffer" "Rugcheck" telegram bot solana group scanner features` | Web search | Summary returned (6 sources) |
| `"Safeguard" "Rose" "Shieldy" "Combot" telegram group bot crypto scam link contract address deletion` | Web search | Summary returned (1 source) |
| `"Maestro" "BonkBot" telegram bot solana group features auto token card` | Web search | Summary returned (6 sources) |
| `"scam CA" OR "fake CA" OR "copycat" telegram bot solana group detect delete` | Web search | Summary returned (1 source) |
| `"crypto fact check" OR "fact-check" OR "community notes" crypto token telegram OR twitter AI agent` | Web search | Summary returned (12 sources) |
| `"Bubblemaps" "Intel Desk" OR "Kaito" OR "@grok is this true" crypto token claim fact check` | Web search | Summary returned (10 sources) |
| `site:arena.colosseum.org "fact check" OR "shill" OR "claim" OR "copycat" OR "KOL" OR "fake ticker"` | Web search (`arena.colosseum.org`) | 0 indexed matches |
| `"arena.colosseum.org" solana hackathon projects "scam" OR "truth" OR "verify" OR "telegram"` | Web search | 0 matching projects surfaced |
| `site:earn.superteam.fun "fact check" OR "claim" OR "copycat" OR "shill" OR "telegram" coingecko` | Web search (`earn.superteam.fun`) | 0 direct matches (only general Long Tail hackathon listing + Telegram notification bounty) |
| `site:producthunt.com crypto "fact check" OR "scam detector" OR "shill" OR "claim" OR "copycat" token` | Web search (`producthunt.com`) | 5 sources (TrustCheck, BlockscopeChat, StopScam; no crypto claim-checker) |
| `site:chromewebstore.google.com crypto OR solana "fact check" OR "copycat" OR "fake ticker" OR "scam" token detector` | Web search (`chromewebstore.google.com`) | 8 sources (Scam Sniffer, Solana Token Sniffer/Checker extensions; no claim-vs-data verifier) |

---

## 2. Existing Solana Telegram Group Bots Audit

| Bot | Link | What it does in groups | Checks poster's CLAIMS vs data? |
|---|---|---|---|
| **Rick Bot** (`@RickBurpBot`) | https://t.me/rickburpbot | Auto-scans pasted CAs into a token info/security card (mcap, liquidity, mint/freeze, early buyers, ATH leaderboards, AI chat summaries). No copycat-ticker guard verified. | No |
| **Phanes Bot** (`@Phanes_bot`) | https://phanes.bot / https://docs.phanes.bot | Auto-scans CAs in group chats with token cards, charts, holder stats, and first-caller ROI leaderboards. | No |
| **Safeguard** (`@safeguardrobot`) | https://t.me/safeguardrobot / https://safeguard.net | Portal/CAPTCHA verification, antilink, antibot flood protection, new-user media/link restrictions. | No |
| **Miss Rose** (`@MissRose_bot`) | https://missrose.org/ | General group moderation: `/antilink`, keyword/regex filters, blacklists, bans. Does not query Solana or CoinGecko. | No |
| **Shieldy** (`@shieldy_bot`) | https://github.com/1inch/shieldy | Join CAPTCHA / anti-spam gatekeeper for Telegram groups. | No |
| **Combot** (`@ComBot`) | https://combot.org/ | Group moderation, anti-spam, analytics, link/word deletion. | No |
| **Maestro** | https://maestrobots.com | Group Buy Bot (posts buy cards with inline snipe buttons) and call-channel scraping/auto-buy. | No |
| **BONKbot** | https://t.me/bonkbot_bot (not verified via direct open; web search verified via CoinGecko/SolanaCompass) | Private-chat Solana trading bot; group presence is via referral/1-tap buy links on token cards, not group claim verification. | No |
| **RugCheck** | https://rugcheck.xyz | Web/API Solana token risk scorer (mint/freeze, LP burn/lock, bundled supply). Community Telegram bots wrap its API to post risk cards or delete `Danger` CAs. | No |
| **TTF Bot** (Track The Funds) | https://ttf.bot | Multi-chain token audit cards (taxes, LP, dev/marketing wallet balances) and live fund-movement alerts. | No |
| **SolSniffer** | https://solsniffer.com | 18+ indicator SPL token security audit (mint/freeze, holder clusters, hidden fees); web + community bot alerts. | No |
| **Soul Scanner** (`@soul_scanner_bot`) | https://t.me/soul_scanner_bot / https://soulterminal.ai | Fast Solana memecoin scanner card (LP, mcap, dev hold, "First 20" early buyers panel) linked to Soul Sniper. | No |
| **Sunny** (`@SunnySolBot`) | https://github.com/jmgomezl/sunny / https://t.me/SunnySolBot | Silent Telegram group guard that warns on phishing links, drainer Blinks, Solana look-alikes, and risky tokens (Jupiter/RugCheck). Explicitly runs no AI in groups. | No |
| **Gaurdian-Bot** | https://github.com/talharauf739739/Gaurdian-Bot | Open-source crypto group guard: Solana rug-risk checks, scam link filter, fake admin detection, project Q&A. | No |

*Other X/Web3 products checked:*
- **Grok (`@grok is this true`)** — On-demand (explicit `@grok` mention) X/web search reply; does not passively monitor Telegram groups or verify Solana RPC/CoinGecko onchain pool metrics deterministically.
- **X Community Notes / AI Note Writers** — Crowdsourced + experimental AI-drafted context notes on X posts; not Telegram, not Solana onchain/CoinGecko structured claim verification.
- **Kaito** (https://kaito.ai) — AI crypto search, mindshare, and KOL/Yapper leaderboards; does not fact-check individual token metric claims in chat.
- **Bubblemaps Intel Desk** (https://bubblemaps.io) — Community-bounty on-chain sleuthing for wallet clusters/insider rugs; human-driven investigations, not automated per-claim chat verification.
- **GPTZero X Fact-Check** — On-demand X reply triggered by "fact check" command for general web claims; not crypto on-chain or Telegram.

---

## 3. Nearest 10 Matches

| # | Name | Link | What it does | Same core mechanism? | Why |
|---|---|---|---|---|---|
| 1 | **The Claims Cross-Examiner** (`whisper-web3/claims-cross-examiner`) | https://github.com/whisper-web3/claims-cross-examiner | Long Tail Hackathon (AI Agents) web app that parses Solana token claims and rules `VERIFIED` / `CONTRADICTED` / `UNVERIFIABLE` against live CoinGecko `/api/v3` data with receipts. | **Partial** | Same claim-vs-CoinGecko verdict concept, but manual browser form for major coins (SOL/JUP/BONK/PYTH) only—no Telegram group passive listening, no onchain DEX pool/LP/mint-authority checks, no Copycat Guard. |
| 2 | **Pocket Checker** (`whisper-web3/pocket-checker`) | https://github.com/whisper-web3/pocket-checker | Long Tail Hackathon (Consumer Apps) web app where users paste a crypto claim from a group chat and get `TRUE` / `NOT TRUE` / `CAN'T VERIFY` from CoinGecko `/api/v3` + Solana supply. | **Partial** | Closest in UX framing ("paste the claim you heard in group chats"), but requires manual copy-paste into a web page, only checks basic market metrics via `/coins/markets`, and has no Telegram bot or Copycat Guard. |
| 3 | **Price Claim Replay** (`FSA-G/price-claim-replay`) | https://github.com/FSA-G/price-claim-replay | Long Tail Hackathon (Analytics) web workbench: enter a Solana mint, 60-min UTC window, and claimed USD price; verifies against 5-min GeckoTerminal/CoinGecko OHLCV across up to 3 pools. | **Partial** | Verifies a user-supplied token claim against CoinGecko onchain pool data + Solana mint check, but only structured historical price thresholds via manual web form—no NLP claim extraction or Telegram bot. |
| 4 | **ChartCheck** (`syedhassan-aifinpay/chartcheck-solana`) | https://github.com/syedhassan-aifinpay/chartcheck-solana | Long Tail Hackathon web app for reporters to verify a Solana daily percentage price-move claim against historical CoinGecko/GeckoTerminal pool candles. | **Partial** | Same "verify a published claim against CoinGecko pool data" goal, but restricted to manual form entry of daily % return claims; no Telegram group automation or Copycat Guard. |
| 5 | **Sunny** (`jmgomezl/sunny` / `@SunnySolBot`) | https://github.com/jmgomezl/sunny | Live Telegram group guard bot that stays silent until someone posts a phishing link, drainer Blink, Solana look-alike, or risky token, then warns the group. | **Partial** | Same passive Telegram group-guard trigger ("stays quiet until triggered") and checks Solana look-alikes, but explicitly runs no AI in groups and does not extract or verify numeric/textual claims made by posters. |
| 6 | **Lowtide** (`VladimirRadev/lowtide`) | https://github.com/VladimirRadev/lowtide | Long Tail Hackathon (Analytics) web radar answering "Is this the token I think it is?" with copycat-ticker collision counts, earliest pool, Jupiter exit cost, shared whales, and Token-2022 powers. | **Partial** (Mode 2) | Directly implements the Copycat Guard data logic (copycat tickers + which pool came first on CoinGecko onchain data + Solana RPC), but as a passive web radar rather than an active Telegram group bot or claim checker. |
| 7 | **Copycat** (`abdulhameedabdullahi/copycat`) | https://github.com/abdulhameedabdullahi/copycat | Long Tail Hackathon Next.js app that checks a Solana token's mint address against CoinGecko listings and onchain security checks to spot fake tokens. | **Partial** (Mode 2) | Targets fake/copycat Solana tokens using CoinGecko listings, but is a manual web lookup tool rather than a passive Telegram group guard or claim verifier. |
| 8 | **Solana Ticker Audit** (`braxtonmensah/solana-ticker-audit`) | https://github.com/braxtonmensah/solana-ticker-audit | Long Tail Hackathon static web tool listing CoinGecko Solana ticker collisions (multiple mints sharing one symbol) with mainnet RPC mint verification. | **Partial** (Mode 2) | Audits copycat/colliding Solana tickers via CoinGecko + Solana RPC, but as an offline/static registry explorer rather than a live Telegram bot. |
| 9 | **Receipts** (`ywei-builds/receipts-solana-due-diligence-agent`) | https://github.com/ywei-builds/receipts-solana-due-diligence-agent | Long Tail Hackathon DD agent that inspects a Solana mint via CoinGecko onchain data, cross-checks internal metric contradictions, and outputs a claim-by-claim receipt table. | **No** | Checks internal consistency of its *own* DD memo and onchain metrics, not claims extracted from *other people's* Telegram messages. |
| 10 | **Rick Bot / Phanes Bot** (`@RickBurpBot`, `@Phanes_bot`) | https://t.me/rickburpbot / https://phanes.bot | Dominant Solana Telegram group bots that auto-reply with token cards (mcap, LP, security, holders) whenever a CA is pasted in chat. | **No** | Triggered by CA paste to dump generic token stats; neither reads nor adjudicates what the human poster *claimed* about the token, nor flags lookalike ticker spoofing against real pools. |

*(Also noted in the same collision space: `xevansmithx-del/solana-ticker-join-audit` — static audit of ticker-vs-mint mismatches in CoinGecko/GeckoTerminal; `ethochain-rgb/tailsweep` — wallet triage that flags copycats; `VanGogo-max/crypto-content-automation` — fact-checks its own outbound educational Telegram posts, not third-party group posts.)*

---

## 4. Nearest 5 Read in Full (READMEs)

1. **`whisper-web3/claims-cross-examiner`** (https://github.com/whisper-web3/claims-cross-examiner)
   - Built for the exact same Superteam Earn × CoinGecko Long Tail Hackathon (AI Agents track, created 2026-12-09) as a zero-dependency static browser app.
   - Breaks a token claim into coin, metric, comparison, and threshold, fetches live CoinGecko `/api/v3` data, and returns `VERIFIED`, `CONTRADICTED`, or `UNVERIFIABLE` with endpoint/timestamp receipts.
   - Limited to manual web input (6 preloaded major-coin claims + structured dropdown checker); has no Telegram integration, no passive third-party post monitoring, no Solana onchain LP/mint-authority checks, and no Copycat Guard.

2. **`whisper-web3/pocket-checker`** (https://github.com/whisper-web3/pocket-checker)
   - Companion Long Tail Hackathon entry (Consumer Apps track, created 2026-12-09) framed explicitly around verifying token pitches heard in group chats and from influencers.
   - Lets a user pick a coin and paste a claim to get a `TRUE`, `NOT TRUE`, or `CAN'T VERIFY` verdict backed by CoinGecko `/coins/markets` and a Solana mainnet supply check.
   - Strictly a manual copy-paste web app with no Telegram bot, no automated extraction from multi-claim shill posts, no DEX pool/LP/holder checks, and no Copycat Guard.

3. **`jmgomezl/sunny`** (https://github.com/jmgomezl/sunny)
   - Live Telegram bot (`@SunnySolBot`), web app, and Solana Seeker app built to catch Solana scams in chats and groups before they reach a user's wallet.
   - Stays quiet in Telegram groups until someone posts a phishing link, drainer Blink, Solana look-alike, or risky token (checked via Jupiter, RugCheck, MetaMask/Phantom lists), then posts a warning.
   - Explicitly states "No AI runs in groups, so nobody can steer it"—it does not parse natural-language claims made by posters or output per-claim TRUE/FALSE verdicts against CoinGecko data.

4. **`FSA-G/price-claim-replay`** (https://github.com/FSA-G/price-claim-replay)
   - Long Tail Hackathon entry (Analytics track, created 2026-12-07) built for editors and analysts to verify intrahour Solana price claims before publishing.
   - User manually enters a Solana mint, a completed 60-minute UTC window, and a claimed USD price; the server verifies the SPL/Token-2022 mint on mainnet and checks 5-minute OHLCV candles across up to 3 CoinGecko onchain pools.
   - Outputs four evidence verdicts with source links, but handles only structured historical price-threshold forms—no free-text claim extraction, no Telegram group presence, and no Copycat Guard.

5. **`VladimirRadev/lowtide`** (https://github.com/VladimirRadev/lowtide)
   - Long Tail Hackathon entry (Analytics track, created 2026-12-03) that polls CoinGecko onchain Solana pools every 15 minutes and turns them into plain-English risk flags.
   - Explicitly detects copycat tickers ("how many other radar tokens use the same ticker, and which pool came first"—finding 40% ticker collisions on Dec 9) alongside Jupiter exit-cost quotes, shared whales, and live Token-2022 issuer powers.
   - Read-only web radar only: it does not monitor Telegram groups, does not reply to pasted mints in chat, and does not extract or fact-check claims in third-party posts.

---

## 5. Verdict

**"Verify claims in others' posts" (Claim Check) is NOT brand-new as a broad concept inside this hackathon, but its exact delivery mechanism—an unsolicited Telegram group/channel bot that extracts multiple free-text claims from third-party shill posts and cross-examines them against CoinGecko onchain + Solana RPC—IS genuinely unclaimed.** Outside the hackathon, mainstream Solana Telegram bots (Rick, Phanes, Soul Scanner, TTF, RugCheck wrappers) only dump generic token cards when a CA is pasted; none of them read what the poster *claimed* ("$300k mcap", "LP burned", "2k holders", "mint renounced") and adjudicate each claim TRUE/FALSE/UNVERIFIABLE. Inside the Long Tail hackathon itself, however, there is real conceptual crowding on web-based claim checkers: `whisper-web3/claims-cross-examiner` and `whisper-web3/pocket-checker` (both Dec 9) already do `TRUE/FALSE/UNVERIFIABLE` CoinGecko claim checking via manual web forms, and `FSA-G/price-claim-replay` + `syedhassan-aifinpay/chartcheck-solana` already verify historical Solana price claims via web forms. To avoid looking like a duplicate to judges, Claim Check's differentiation MUST center on **passive Telegram group/channel interception + multi-claim NLP extraction on long-tail DEX pools (LP, holders, mint/freeze, mcap, CoinGecko listing)**—the exact gap none of those web apps touch.

**Mode 2 ("Copycat Guard") is NOT new in data logic, and is partially covered in Telegram too, though the specific "show which pool the posted mint really trades in" UX in Telegram groups is still narrow.** Copycat-ticker detection on Solana using CoinGecko data already has at least four Long Tail hackathon web entrants (`VladimirRadev/lowtide`, `abdulhameedabdullahi/copycat`, `braxtonmensah/solana-ticker-audit`, `xevansmithx-del/solana-ticker-join-audit`), and `jmgomezl/sunny` (`@SunnySolBot`) already acts as a silent Telegram group guard that flags Solana look-alikes. Copycat Guard works best as a **supporting feature** inside the Telegram Claim Check bot (specifically catching `"this is the real $X"` claims by contrasting the posted mint's real pool against the canonical ticker's pool) rather than being pitched as a standalone novel invention.
