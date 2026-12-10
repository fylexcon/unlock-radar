# Platform Research: CoinGecko API (Analyst) + Solana Long-Tail Agent Stack

*Verified: 10 Dec 2026. Live URLs fetched from `docs.coingecko.com`, `api.github.com`, and web search. Unverified metrics are marked explicitly.*

---

## 1. CoinGecko API Overview (Analyst Plan)

| Property | Value | Source |
|---|---|---|
| Base URL (Pro/Paid) | `https://pro-api.coingecko.com/api/v3` | [Authentication (Pro API)](https://docs.coingecko.com/reference/authentication) |
| Auth Header (recommended) | `x-cg-pro-api-key: <YOUR_API_KEY>` (query fallback: `x_cg_pro_api_key`, avoid in prod) | [Authentication (Pro API)](https://docs.coingecko.com/reference/authentication) |
| Rate Limit (Analyst) | Not verified on pricing page (HTTP 403); search cites **500 req/min** (Demo is 100 req/min) | [Errors & Rate Limits](https://docs.coingecko.com/docs/errors-and-rate-limits) |
| Monthly Call Credits (Analyst) | Not verified on pricing page (HTTP 403); search cites **500,000 credits/month** | [API Usage `/key`](https://docs.coingecko.com/reference/api-usage) |
| REST Credit Cost | **1 credit per HTTP 200 response** (same for `/onchain` endpoints; no multi-credit REST endpoints documented). `4xx`/`5xx` cost 0 credits but count toward per-minute rate limit. Latency not verified. | [Authentication (Pro API)](https://docs.coingecko.com/reference/authentication) |
| WebSocket Credit Cost | **0.1 credit per response** pushed. Analyst+ gets **10 concurrent connections**, 100 subscriptions/channel/socket, and all 6 channels including `OnchainNewToken` (`G4`). | [WebSocket](https://docs.coingecko.com/websocket) |
| Webhooks | **Not included** in Long Tail hackathon access. | [Long Tail Builder Kit `KIT.md`](https://github.com/cg-growth/content/blob/main/hackathon-kits/long-tail-builder-kit/site/KIT.md) |
| Usage Monitoring | `GET /key` returns live plan, RPM limit, monthly total and remaining credits. | [API Usage `/key`](https://docs.coingecko.com/reference/api-usage) |

### Plan-Gated Endpoints Summary

Source: [Pro Endpoint Overview](https://docs.coingecko.com/reference/endpoint-overview) vs. [Demo Endpoint Overview](https://docs.coingecko.com/demo/reference/endpoint-overview).

| Tier | Count | Endpoints |
|---|---|---|
| **Basic+** (paid-only, not in Demo) | 3 REST + 5 WS | `/key`, `/rwas/{id}/tickers`, `/rwas/{id}/market_chart`; WebSocket channels `C1`, `G1`, `G2`, `G3`, `G5`. |
| **Analyst+** (available on our plan) | 31 REST + 1 WS | Coins: `/coins/list/new`, `/coins/top_gainers_losers`, `/coins/{id}/supply_breakdown`, `/coins/megafilter`, `/coins/{id}/ohlc/range`. Exchanges/Deriv: `/exchanges/{id}/volume_chart/range`, `/derivatives/underlyings`. NFTs: `/nfts/markets`, `/nfts/{id}/market_chart`, `/nfts/{asset_platform_id}/contract/{contract_address}/market_chart`, `/nfts/{id}/tickers`. News/Global: `/news`, `/insights`, `/global/market_cap_chart`, `/global/fear_and_greed_chart`. Onchain: `/onchain/pools/megafilter`, `/onchain/pools/trending_search`, `/onchain/networks/{network}/tokens/{token_address}/ohlcv/{timeframe}`, `/onchain/networks/{network}/pools/{pool_address}/trades/range`, `/onchain/networks/{network}/pools/{pool_address}/liquidity_events`, `/onchain/networks/{network}/tokens/{token_address}/trades`, `/onchain/networks/{network}/tokens/{token_address}/trades/range`, `/onchain/networks/{network}/tokens/{token_address}/top_traders`, `/onchain/wallets/{address}/balances`, `/onchain/networks/{network}/wallets/{address}/transfers`, `/onchain/networks/{network}/wallets/{address}/trades`, `/onchain/wallets/{address}/pnl`, `/onchain/networks/{network}/tokens/{address}/top_holders`, `/onchain/networks/{network}/tokens/{token_address}/holders_chart`, `/onchain/categories`, `/onchain/categories/{category_id}/pools`. WS: `OnchainNewToken` (`G4`). |
| **Enterprise-only** (not on Analyst) | 6 REST | `/coins/{id}/circulating_supply_chart`, `/coins/{id}/circulating_supply_chart/range`, `/coins/{id}/total_supply_chart`, `/coins/{id}/total_supply_chart/range`, `/onchain/simple/token_price/multi`, `/onchain/tokens/multi`. |

---

## 2. Onchain DEX (GeckoTerminal) Endpoints

All paths below are prefixed with `https://pro-api.coingecko.com/api/v3`. Cache/update intervals are rendered client-side on Mintlify docs and were **not verified** in raw markdown/HTML unless stated.

| Category | Path | Returns | Freshness | Plan | Docs |
|---|---|---|---|---|---|
| Networks | `/onchain/networks` | All GeckoTerminal network IDs + `coingecko_asset_platform_id` | Not verified | All | [Networks List](https://docs.coingecko.com/reference/networks-list) |
| DEXes | `/onchain/networks/{network}/dexes` | All supported DEX IDs on a network | Not verified | All | [DEXs List](https://docs.coingecko.com/reference/dexes-list) |
| Trending Pools | `/onchain/networks/trending_pools` & `/onchain/networks/{network}/trending_pools` | Trending pools globally or by network (`duration=5m,1h,6h,24h`) | Not verified | All (higher pages Analyst+) | [Trending Pools](https://docs.coingecko.com/reference/trending-pools-network) |
| Trending Search Pools | `/onchain/pools/trending_search` | Trending searched pools across networks | Not verified | **Analyst+** | [Trending Search Pools](https://docs.coingecko.com/reference/trending-search-pools) |
| New Pools | `/onchain/networks/new_pools` & `/onchain/networks/{network}/new_pools` | Newly created pools globally or by network | Not verified | All (higher pages Analyst+) | [New Pools](https://docs.coingecko.com/reference/latest-pools-network) |
| Top Pools | `/onchain/networks/{network}/pools`, `.../dexes/{dex}/pools`, `.../tokens/{token_address}/pools` | Top pools by network, DEX, or token contract | Not verified | All | [Top Pools](https://docs.coingecko.com/reference/top-pools-network) |
| Pool by Address | `/onchain/networks/{network}/pools/{address}` | Pool price, `reserve_in_usd`, volume, txns, price changes | Not verified | All | [Pool Data](https://docs.coingecko.com/reference/pool-address) |
| Multi Pools | `/onchain/networks/{network}/pools/multi/{addresses}` | Batch pool data on one network | Not verified | All (higher batch Analyst+) | [Multiple Pools](https://docs.coingecko.com/reference/pools-addresses) |
| Pool Tokens Info | `/onchain/networks/{network}/pools/{pool_address}/info` | Base/quote token metadata, socials, GT score | Not verified | All | [Pool Tokens Info](https://docs.coingecko.com/reference/pool-token-info-contract-address) |
| Token Data / Price | `/onchain/simple/networks/{network}/token_price/{addresses}` & `/onchain/networks/{network}/tokens/{address}` | Onchain price, `total_reserve_in_usd`, volume, `include=top_pools` | Not verified | All | [Token Data](https://docs.coingecko.com/reference/token-data-contract-address) |
| Token Info (Security) | `/onchain/networks/{network}/tokens/{address}/info` | Metadata, socials, `gt_score`, `gt_verified`, `mint_authority`, `freeze_authority`, `holders` (Beta), `launchpad_details`, `is_nsfw` | Not verified | All | [Token Info](https://docs.coingecko.com/reference/token-info-contract-address) |
| Top Holders | `/onchain/networks/{network}/tokens/{address}/top_holders` | Top holder addresses, balances, percentages | Not verified | **Analyst+** | [Top Holders](https://docs.coingecko.com/reference/top-token-holders-token-address) |
| Holders Chart | `/onchain/networks/{network}/tokens/{token_address}/holders_chart` | Historical holder count time series | Not verified | **Analyst+** | [Holders Chart](https://docs.coingecko.com/reference/token-holders-chart-token-address) |
| Top Traders | `/onchain/networks/{network}/tokens/{token_address}/top_traders` | Top profitable/volume wallets for a token (Beta) | Not verified | **Analyst+** | [Top Traders](https://docs.coingecko.com/reference/top-token-traders-token-address) |
| Pool OHLCV | `/onchain/networks/{network}/pools/{pool_address}/ohlcv/{timeframe}` | Candlesticks (`day`, `hour`, `minute` + `aggregate`); Basic = 6m, Analyst+ = deeper | Not verified | All (history depth by plan) | [Pool OHLCV](https://docs.coingecko.com/reference/pool-ohlcv-contract-address) |
| Token OHLCV | `/onchain/networks/{network}/tokens/{token_address}/ohlcv/{timeframe}` | Token-level OHLCV (Analyst+ back to Sep 2021) | Not verified | **Analyst+** | [Token OHLCV](https://docs.coingecko.com/reference/token-ohlcv-token-address) |
| Trades (Pool & Token) | `.../pools/{pool_address}/trades` (and `/range`), `.../tokens/{token_address}/trades` (and `/range`) | Recent or time-ranged swaps with USD volume, tx hash, maker | Not verified | Pool latest = All; `/range` & token trades = **Analyst+** | [Pool Trades](https://docs.coingecko.com/reference/pool-trades-contract-address) |
| Liquidity Events | `/onchain/networks/{network}/pools/{pool_address}/liquidity_events` | Cursor-paginated `add`/`remove` LP events (from May 2026+) | Not verified | **Analyst+** | [Liquidity Events](https://docs.coingecko.com/reference/pool-liquidity-events-contract-address) |
| Wallets | `/onchain/wallets/{address}/balances`, `/pnl`, `/onchain/networks/{network}/wallets/{address}/trades`, `/transfers` | Top 50 holdings (with USD value & pool liquidity), realized/unrealized PnL, trades, transfers | Not verified | **Analyst+** | [Wallet PnL](https://docs.coingecko.com/reference/wallet-pnl) |
| Megafilter / Search | `/onchain/pools/megafilter` & `/onchain/search/pools` | Filter pools by `networks`, `dexes`, liquidity, FDV, volume, age, `checks`, `quote_token_addresses`, `quote_token_preset` (`rwa_stock`) | Not verified | Search = All; Megafilter = **Analyst+** | [Megafilter for Pools](https://docs.coingecko.com/reference/pools-megafilter) |
| Pool Categories | `/onchain/categories` & `/onchain/categories/{category_id}/pools` | GeckoTerminal onchain categories and pools per category | Not verified | **Analyst+** | [Onchain Categories](https://docs.coingecko.com/reference/categories-list) |
| New Token WS (`G4`) | `wss://stream.coingecko.com/v1` (`OnchainNewToken`) | Real-time `launchpad_new`, `launchpad_graduated`, `dex_new` | Pushed on event | **Analyst+** | [OnchainNewToken](https://docs.coingecko.com/websocket/onchainnewtoken) |

### Solana Specifics
- **Network ID:** `solana` (note: GeckoTerminal network IDs differ from CoinGecko asset platform IDs on other chains, e.g. `eth` vs `ethereum`, though Solana is `solana` on both). Source: [Querying Onchain Data](https://docs.coingecko.com/docs/querying-onchain-data).
- **SOL addresses:** Wrapped SOL is `So11111111111111111111111111111111111111112`. Native SOL in `/onchain/wallets/{address}/balances` is `11111111111111111111111111111111`. A `null` `value_usd` means the token could not be valued (often spoof/look-alike tokens). Source: [`KIT.md`](https://github.com/cg-growth/content/blob/main/hackathon-kits/long-tail-builder-kit/site/KIT.md).
- **Holder distribution buckets:** Solana returns `top_10`, `11_20`, `21_40`, `rest` (other chains use `top_10`, `11_30`, `31_50`, `rest`). Source: [Token Info](https://docs.coingecko.com/reference/token-info-contract-address).
- **Megafilter caveat:** `checks=no_honeypot` is **not supported on Solana**; use `checks=good_gt_score` plus Token Info `mint_authority` / `freeze_authority`. Source: [Megafilter](https://docs.coingecko.com/reference/pools-megafilter).
- **Liquidity events:** Currently supports **Solana only**, specifically **PumpSwap** and **Meteora DAMM v2** (May 2026+ history). Other networks/DEXes return `400`. Source: [Liquidity Events](https://docs.coingecko.com/reference/pool-liquidity-events-contract-address).
- **Top traders caveat:** Only covers tokens created after **1 Sep 2023** and excludes stablecoins and wrapped native tokens. Source: [`KIT.md`](https://github.com/cg-growth/content/blob/main/hackathon-kits/long-tail-builder-kit/site/KIT.md).

---

## 3. Other CoinGecko Data Endpoints

Source: [Pro Endpoint Overview](https://docs.coingecko.com/reference/endpoint-overview).

| Domain | Endpoints | Returns | Plan | Docs |
|---|---|---|---|---|
| Coin Categories | `/coins/categories/list`, `/coins/categories` | Category IDs, aggregate market cap, 24h volume, top 3 coins | All | [Categories](https://docs.coingecko.com/reference/coins-categories) |
| Tokenized Stocks / RWAs | `/rwas/list`, `/rwas/markets`, `/rwas/{id}`, `/rwas/issuers/list`, `/rwas/issuers/{id}` | Aggregated onchain tokenized stocks, ETFs, commodities (`asset_type=stock\|commodity\|etf`), issuers (e.g. Backed/xStocks), `tokenized_market_data` | All | [RWA Markets](https://docs.coingecko.com/reference/rwas-markets) |
| RWA Tickers & Charts | `/rwas/{id}/tickers`, `/rwas/{id}/market_chart` | CEX/DEX tickers and historical chart for an RWA | **Basic+** | [RWA Overview](https://docs.coingecko.com/reference/rwa-overview) |
| Exchanges | `/exchanges/list`, `/exchanges`, `/exchanges/{id}`, `/exchanges/{id}/tickers`, `/exchanges/{id}/volume_chart` | CEX metadata, trust score, BTC volume, tickers | All (`volume_chart/range` = **Analyst+**) | [Exchanges](https://docs.coingecko.com/reference/exchanges-overview) |
| Derivatives | `/derivatives/exchanges/list`, `/derivatives`, `/derivatives/underlyings/list`, `/derivatives/exchanges`, `/derivatives/exchanges/{id}` | Perp/futures tickers, OI, funding rates | All (`/derivatives/underlyings` with data = **Analyst+**) | [Derivatives](https://docs.coingecko.com/reference/derivatives-overview) |
| Public Treasury | `/entities/list`, `/{entity}/public_treasury/{coin_id}`, `/public_treasury/{entity_id}`, `.../holding_chart`, `.../transaction_history` | Public company & government crypto holdings, FIGI, holding charts, tx history | All | [Public Treasury](https://docs.coingecko.com/reference/public-treasury-overview) |
| Historical / Charts | `/coins/{id}/market_chart`, `.../range`, `/coins/{id}/contract/{addr}/market_chart`, `/coins/{id}/ohlc` | Price, market cap, volume, OHLC | All (`/coins/{id}/ohlc/range` = **Analyst+**; supply charts = **Enterprise**) | [Coin Charts](https://docs.coingecko.com/reference/coin-charts-overview) |
| Global | `/global`, `/global/decentralized_finance_defi`, `/global/market_cap_chart`, `/global/fear_and_greed_chart` | Total market cap, dominance, DeFi cap, historical cap & Fear/Greed | Basic data = All; charts = **Analyst+** | [Global](https://docs.coingecko.com/reference/global-overview) |
| Trending Search | `/search/trending` | Top trending searched coins, NFTs, categories (24h) | All | [Trending Search](https://docs.coingecko.com/reference/trending-search) |
| Top Gainers / Losers | `/coins/top_gainers_losers` | Top 30 gainers & losers by timeframe | **Analyst+** | [Top Gainers & Losers](https://docs.coingecko.com/reference/coins-top-gainers-losers) |
| Recently Added Coins | `/coins/list/new` | Latest 200 coins listed on CoinGecko | **Analyst+** | [Recently Added Coins](https://docs.coingecko.com/reference/coins-list-new) |
| Coins Megafilter & Supply | `/coins/megafilter`, `/coins/{id}/supply_breakdown` | Filtered coin screener; non-circulating wallet labels + `anomaly` flags | **Analyst+** | [Supply Breakdown](https://docs.coingecko.com/reference/coins-id-supply-breakdown) |
| News & Insights | `/news`, `/insights` | Latest crypto news and AI-generated coin insights (`related_coin_ids`) | **Analyst+** | [News & Insights](https://docs.coingecko.com/reference/news-and-insights-overview) |
| NFTs | `/nfts/list`, `/nfts/{id}`, `/nfts/{platform}/contract/{addr}`, `/nfts/markets`, `.../market_chart`, `.../tickers` | Floor price, volume, marketplace tickers | List/ID/Contract = All; markets/charts/tickers = **Analyst+** | [NFTs](https://docs.coingecko.com/reference/nfts-overview) |

---

## 4. CoinGecko MCP, Agent Skill, SDKs, CLI & x402

| Tool | Details | Auth / Keyed Pro Support | Link |
|---|---|---|---|
| **Remote MCP (Free)** | `https://mcp.api.coingecko.com/mcp` (Streamable HTTP; `/sse` fallback). Shared limits. | Keyless | [CoinGecko MCP](https://docs.coingecko.com/ai-integration/mcp-server) |
| **Remote MCP (Pro)** | `https://mcp.pro-api.coingecko.com/mcp` (Streamable HTTP; `/sse` fallback). Full Analyst+ toolset. | Browser OAuth / API key entry on first connect; counts toward plan credits. | [CoinGecko MCP](https://docs.coingecko.com/ai-integration/mcp-server) |
| **Local MCP** | `npx -y @coingecko/coingecko-mcp` (Node.js). Best for headless agents without browser OAuth. | Env vars `COINGECKO_PRO_API_KEY` + `COINGECKO_ENVIRONMENT=pro` (or `demo`). | [npm `@coingecko/coingecko-mcp`](https://www.npmjs.com/package/@coingecko/coingecko-mcp) |
| **MCP Architecture & Tools** | Exposes **2 tools**: `search_docs` (looks up SDK signatures) and `execute` (runs sandboxed TypeScript against 90+ SDK methods in a single call). Also a separate **Docs MCP** at `https://docs.coingecko.com/mcp`. | Uses server's configured key | [MCP Tools](https://docs.coingecko.com/ai-integration/mcp-tools) |
| **Agent SKILL** | Installable knowledge package (`npx skills add coingecko/skills -g -y`) teaching Claude Code, Codex, Gemini CLI, and Claude Web exact endpoints, params, and workarounds. | N/A (knowledge pack; pairs with API key or MCP) | [Agent SKILL](https://docs.coingecko.com/ai-integration/agent-skill) / [`coingecko/skills`](https://github.com/coingecko/skills) |
| **TypeScript SDK** | `npm install @coingecko/coingecko-typescript`. `new Coingecko({ proAPIKey, environment: 'pro', maxRetries: 2 })`. | Pro or Demo key | [TypeScript SDK](https://docs.coingecko.com/docs/sdk-typescript) |
| **Python SDK** | `pip install coingecko_sdk`. Sync `Coingecko` and async `AsyncCoingecko`. | Pro or Demo key | [Python SDK](https://docs.coingecko.com/docs/sdk-python) |
| **CoinGecko CLI** | Official terminal tool with `-o json` and `cg watch` WebSocket streaming for shell agents. | Pro or Demo key | [CoinGecko CLI](https://docs.coingecko.com/ai-integration/cli) / [`coingecko/coingecko-cli`](https://github.com/coingecko/coingecko-cli) |
| **x402 Pay-Per-Call** | Experimental HTTP `402` pay-per-request via Coinbase x402 (`PAYMENT-SIGNATURE` header). **$0.005 USDC/req** on **Solana**, Base, or Polygon. 5 endpoints: `/x402/simple/price`, `/x402/onchain/simple/networks/{id}/token_price/{address}`, `/x402/onchain/search/pools`, `/x402/onchain/networks/{id}/trending_pools`, `/x402/onchain/networks/{network}/tokens/{address}`. | **No API key** (do not send `x-cg-pro-api-key`) | [Pay-Per-Use (x402)](https://docs.coingecko.com/ai-integration/x402) |

---

## 5. CoinGecko Builder Kit, Recipes & Templates (Do NOT Copy)

Official Long Tail Hackathon Builder Kit repo: [`cg-growth/content/hackathon-kits/long-tail-builder-kit`](https://github.com/cg-growth/content/tree/main/hackathon-kits/long-tail-builder-kit) (live demo: `https://faint-thicket-5vqq.here.now/`). Rule from `KIT.md`: **"Reskinned recipes aren't considered for prizes."**

| Source / Slug | Track / Type | One-Line Description | Link |
|---|---|---|---|
| `consumer-wallet` | Consumer Apps recipe | Paste Solana/EVM address or connect Phantom read-only; shows balances, allocation, per-token PnL, and safety badge (GT score, mint/freeze, top 10 holders). | [consumer-wallet](https://github.com/cg-growth/content/tree/main/hackathon-kits/long-tail-builder-kit/site/recipes/consumer-wallet) |
| `market-agent` | **AI Agents recipe** | 24/7 market agent matching CoinGecko `/news`, `/insights`, trending, and movers to a Solana wallet's holdings via `related_coin_ids` with cited tool logs and price-since-headline charts. | [market-agent](https://github.com/cg-growth/content/tree/main/hackathon-kits/long-tail-builder-kit/site/recipes/market-agent) |
| `trading-screener` | Trading recipe | Screens Solana tokens + xStocks (NVDAx, TSLAx) via Megafilter + token info + top holders + top traders' wallet PnL; outputs 0-100 score, Buy/Watch/Avoid decision log, and paper Telegram alert. | [trading-screener](https://github.com/cg-growth/content/tree/main/hackathon-kits/long-tail-builder-kit/site/recipes/trading-screener) |
| `rwa-analytics` | Analytics recipe | Tokenized stocks/ETFs/gold dashboard on Solana rebuilding RWAStats logic using `/coins/categories`, `/rwas/{id}`, `/rwas/issuers`, and Solana DEX pools. | [rwa-analytics](https://github.com/cg-growth/content/tree/main/hackathon-kits/long-tail-builder-kit/site/recipes/rwa-analytics) |
| AI Agents & LLM Apps Guide | Official docs template | Basic tool-calling wrapper over `/simple/price`, `/search`, `/search/trending`, `/coins/markets`, and onchain token/pool lookups. | [AI Agents & LLM Apps](https://docs.coingecko.com/docs/ai-agents-llm-apps) |
| Hackathon competitor pattern (observed on GitHub) | Community builds | Basic "token due-diligence / swap-guard" agents scoring mint/freeze authority + holder concentration into 0-100 ALLOW/WARN/BLOCK memos (e.g. `tegoons/longtail-due-diligence-agent`, `xgbtxy/coingecko-longtail-agent`). | [GitHub search] |

---

## 6. 10 Strange or Underused CoinGecko Data Points for a Solana Long-Tail Agent

Each item was checked via GitHub repository search (`api.github.com/search/repositories`, 10 Dec 2026).

| # | Strange / Underused Point | Why It Matters for a Solana Agent | Docs Link | Used by a Past Project? |
|---|---|---|---|---|
| 1 | **Solana-only LP Add/Remove Events** (`/onchain/networks/solana/pools/{pool}/liquidity_events`) | Only supports `solana` on **PumpSwap** and **Meteora DAMM v2** (May 2026+ history). Lets an agent detect silent rug-pulls / LP withdrawals before price crashes. | [Liquidity Events](https://docs.coingecko.com/reference/pool-liquidity-events-contract-address) | 1 hit in GH search `"liquidity_events coingecko"`: [`jeffrey-graham/tailproof-solana`](https://github.com/jeffrey-graham/tailproof-solana) |
| 2 | **Real-Time Launchpad Graduation Stream** (`OnchainNewToken` WS channel `G4`) | Pushes `launchpad_new` and `launchpad_graduated` (with both `fpa` launchpad pool and `pa` destination pool) at 0.1 credit/msg—no polling needed. | [OnchainNewToken](https://docs.coingecko.com/websocket/onchainnewtoken) | No hit found in GH search `"OnchainNewToken coingecko"` (0 repos) |
| 3 | **Megafilter `quote_token_preset=rwa_stock`** | Finds DEX pools where a long-tail token trades *against* a tokenized stock (e.g., `MEME / TSLAx`) in one API call. | [Megafilter for Pools](https://docs.coingecko.com/reference/pools-megafilter) | No hit found in GH search `"quote_token_preset rwa_stock"` (0 repos) |
| 4 | **Non-Circulating Wallet `anomaly` Flag** (`/coins/{id}/supply_breakdown`) | Lists labeled lock/treasury wallets and flags `anomaly: true` when a locked wallet's balance moves unexpectedly (potential unlock/dump signal). | [Supply Breakdown](https://docs.coingecko.com/reference/coins-id-supply-breakdown) | No hit found in GH search `"supply_breakdown coingecko"` (0 repos) |
| 5 | **Zombie / Inactive Pool Resurrection** (`include_inactive_source=true` + `last_trade_timestamp`) | Recovers last-known price and last swap timestamp for dead/thin long-tail tokens that dropped off active pool feeds. | [Querying Onchain Data](https://docs.coingecko.com/docs/querying-onchain-data) | No hit found in GH search `"include_inactive_source coingecko"` (0 repos) |
| 6 | **Token Info `launchpad_details` + `is_nsfw` + `gt_verified`** | Exposes bonding-curve graduation progress, NSFW filter flag, and verified-metadata gate in a single call before an agent ingests untrusted token text (prompt-injection defense). | [Token Info](https://docs.coingecko.com/reference/token-info-contract-address) | No hit found in GH search `"launchpad_details coingecko"` (0 repos) |
| 7 | **Solana Wallet PnL + Unvalued Spoof Detection** (`/onchain/wallets/{addr}/pnl` & `/balances`) | Cross-checks top-trader PnL on Solana AND surfaces `value_usd: null` on unvalued/look-alike scam tokens inside a wallet. | [Wallet PnL](https://docs.coingecko.com/reference/wallet-pnl) | No hit found in GH search `"onchain/wallets pnl coingecko"` (0 repos; used in CG `consumer-wallet` & `trading-screener` recipes) |
| 8 | **Historical Global Fear & Greed Chart** (`/global/fear_and_greed_chart`) | Daily Fear & Greed series (from Aug 14, 2024) directly from CoinGecko—lets an agent regime-condition small-cap risk alerts without external APIs. | [Fear & Greed Chart](https://docs.coingecko.com/reference/global-fear-and-greed-chart) | No hit found in GH search `"fear_and_greed_chart coingecko"` (0 repos) |
| 9 | **Public Treasury Transaction History** (`/public_treasury/{entity_id}/transaction_history`) | Individual buy/sell treasury transactions for public companies/governments (with FIGI IDs), not just static totals. | [Treasury Tx History](https://docs.coingecko.com/reference/public-treasury-transaction-history) | No hit found in GH search `"transaction_history public_treasury coingecko"` (0 repos) |
| 10 | **Coins Megafilter** (`/coins/megafilter`) | Server-side multi-metric screener (MCap, FDV, volume, category, exchange, asset platform) for listed coins, complementing `/onchain/pools/megafilter` for unlisted DEX pools. | [Coins Megafilter](https://docs.coingecko.com/reference/coins-megafilter) | No hit found in GH search `"coins/megafilter coingecko"` (0 repos) |

---

## 7. Solana Side: Cheap Agent Reads, Execution & Ecosystem Tools

| Component | Details & Limits | Link |
|---|---|---|
| **Cheap RPC Reads** | `getAccountInfo` (`encoding: "jsonParsed"`) reads SPL/Token-2022 `mintAuthority`, `freezeAuthority`, `decimals`, `supply`. `getTokenLargestAccounts` returns top 20 token accounts (often rate-limited on public RPC). `getSignaturesForAddress` returns up to 1,000 recent tx signatures. | [Solana HTTP RPC Docs](https://solana.com/docs/rpc/http) |
| **Public Mainnet RPC** | `https://api.mainnet-beta.solana.com` / `api.mainnet.solana.com`: **100 req/10s** per IP, **40 req/10s** per single method, 40 concurrent connections, 100 MB/30s. Dev/test only. | [Solana Clusters](https://solana.com/docs/references/clusters) |
| **Helius Free Tier** | **1,000,000 credits/month**, **10 req/s** standard RPC, **2 req/s** DAS/Enhanced APIs, **1 req/s** `sendTransaction`, **5 req/s** `getProgramAccounts` (10 credits/call). | [Helius Docs](https://docs.helius.dev/) |
| **Jupiter Swap & Quote API** | Production: `https://api.jup.ag/swap/v2/order` (`GET`, params `inputMint`, `outputMint`, `amount`, `slippageBps`, optional `taker`). Header `x-api-key` from `portal.jup.ag` (free keys available; `lite-api.jup.ag` exists for lightweight/free prototyping; unkeyed requests are heavily throttled). | [Jupiter Dev Portal](https://portal.jup.ag) / [Jupiter Docs](https://dev.jup.ag) |
| **Jupiter Recurring / Trigger V2** | Legacy DCA: `POST https://api.jup.ag/recurring/v1/createOrder`. Newer unified **Trigger V2** (`https://api.jup.ag/trigger/v2`) covers time-based recurring & conditional orders; requires `x-api-key` + user-signed JWT (`Authorization: Bearer`). | [Jupiter Docs](https://dev.jup.ag) |
| **Solana Actions & Blinks** | `GET` returns Action metadata/buttons; `POST` with user pubkey returns a serialized signable tx. Unfurls in wallets/X via Dialect (`dial.to`). Ideal for non-custodial agent trade execution without holding user keys. | [Solana Actions](https://solana.com/docs/advanced/actions) / [Dialect Docs](https://docs.dialect.to/) |
| **Sign-In With Solana (SIWS)** | Single-click `signIn` via Wallet Standard (supported by Phantom); wallet formats domain/nonce message and returns signature for backend verification. | [Phantom SIWS](https://github.com/phantom/sign-in-with-solana) |
| **Tokenized Stocks (xStocks by Backed)** | Token-2022 SPL tokens with `Xs...` mints (not available to US persons). Verified Solana mints: **NVDAx** `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh`, **TSLAx** `XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB`, **AAPLx** `XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp`, **SPYx** `XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W`. | [xStocks](https://xstocks.fi) / [Backed](https://backed.fi) |
| **Pyth Price Feeds (Hermes)** | `https://hermes.pyth.network/v2/updates/price/latest` (`@pythnetwork/hermes-client`). Note: Hermes endpoints increasingly require `Authorization: Bearer <PYTH_API_KEY>` from Pyth Terminal; free/unauthenticated real-time access may be restricted or delayed—verify before relying on it for $0 budget. | [Pyth Docs](https://docs.pyth.network) |
| **Solana Agent Kit** | Open-source TS/Python toolkit (`sendaifun/solana-agent-kit`) with V2 modular plugins (`plugin-token`, `plugin-defi`, `plugin-blinks`, etc.) + built-in CoinGecko Pro & Jupiter actions. | [`sendaifun/solana-agent-kit`](https://github.com/sendaifun/solana-agent-kit) |

---

## 8. Demo Traps & Mitigations

| Trap | Why It Breaks Demos | Mitigation |
|---|---|---|
| **Leaked API key in client code** | CoinGecko returns CORS errors AND **disqualifies** hackathon entries (`KIT.md`). | Proxy all CoinGecko calls through a server route (`/api/cg/...`) reading `COINGECKO_API_KEY` from `.env`; commit `env.example`. |
| **CoinGecko rate limits / error burn** | `4xx`/`5xx` responses still count toward your per-minute RPM; unbatched per-token loops trigger `429`. | Batch with `/multi/{addresses}` and comma-separated IDs; cache responses (15-60s TTL); use exponential backoff; monitor `/key`. |
| **Public Solana RPC `429`s** | `api.mainnet-beta.solana.com` caps at 40 req/10s per method and throttles `getTokenLargestAccounts`. | Use Helius free tier (1M credits/mo, 10 req/s) as primary RPC, with public RPC only as fallback. |
| **Devnet faucet limits & empty liquidity** | Devnet faucets aggressively rate-limit airdrops, and devnet has no real long-tail pools or xStocks liquidity. | Read live **mainnet** data (CoinGecko + Helius mainnet RPC); use simulation (`simulateTransaction`), paper-trade logs, or Mainnet Blinks for user-signed demos. |
| **Jupiter is Mainnet-only** | Jupiter routing/quotes do not work on Solana devnet. | Quote against mainnet mints (`api.jup.ag` with free portal key) and simulate or return unsigned Blinks/transactions rather than executing on devnet. |
| **`no_honeypot` fails on Solana** | Megafilter's `checks=no_honeypot` is unsupported on Solana. | Use `checks=good_gt_score` + `/tokens/{addr}/info` (`mint_authority`, `freeze_authority`, holder distribution) + direct RPC `getAccountInfo`. |
| **Untrusted token metadata (prompt injection)** | GeckoTerminal token names/descriptions are unvetted unless `gt_verified: true`. | Treat token metadata as untrusted data; strip/escape before LLM prompts; filter `is_nsfw: true`. |
| **Mixing VM families on Wallet endpoints** | Querying Solana + EVM in one `/onchain/wallets/{addr}/pnl` call returns `400`. | Query `networks=solana` separately from EVM networks. |
| **Assuming Webhooks work** | Webhooks are excluded from hackathon Analyst keys (`KIT.md`). | Use WebSocket `OnchainNewToken` (`G4`) or scheduled server-side polling instead. |
| **Missing CoinGecko attribution** | Required by hackathon rules (`brand.coingecko.com/resources/attribution-guide`); computed scores must be labeled as your own. | Add visible "Powered by CoinGecko API" badge + disclaimer on any agent risk/signal scores. |
