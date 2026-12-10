# Long Tail Hackathon — Event, Rules, Judging & Track Intelligence

> **Verified:** `2026-12-09T21:23:04Z` (UTC) via live HTTP requests against Superteam Earn (`superteam.fun`) and the Long Tail Builder Kit (`faint-thicket-5vqq.here.now`).
> **Note:** Every fact below is sourced directly from live page HTML (`__NEXT_DATA__`), Next.js page chunks, or Superteam Earn JSON API endpoints. Anything not published on those sources is explicitly marked **not verified**.

---

## 1. Data Sources & Retrieval Commands

The Superteam Earn pages are Next.js SSR + client-hydrated (`__NEXT_DATA__` + JSON API). Exact endpoints that returned `200 OK`:

- **Hackathon landing page:** `https://superteam.fun/earn/hackathon/long-tail` (`__NEXT_DATA__` + page chunk `/_next/static/immutable/chunks/3e7sxv1trpdpq.js`)
- **AI Agents track listing:** `https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data` (`__NEXT_DATA__` includes `dehydratedState` with `submissionCount`)
- **Hackathon public stats API:** `curl -s "https://superteam.fun/api/hackathon/public-stats/?slug=long-tail"`
- **Hackathon tracks list API:** `curl -s "https://superteam.fun/api/hackathon/long-tail"`
- **Per-track listing details API:** `curl -s "https://superteam.fun/api/listings/details/<slug>"`
- **Per-track submission count API:** `curl -s "https://superteam.fun/api/listings/<listingId>/submission-count/"`
- **Long Tail Builder Kit:** `https://faint-thicket-5vqq.here.now/` and AI Agents recipe `https://faint-thicket-5vqq.here.now/recipes/market-agent/`

---

## 2. Event Overview & Deadlines

Source: [Long Tail Hackathon Page](https://superteam.fun/earn/hackathon/long-tail), `GET /api/hackathon/public-stats/?slug=long-tail`, and [AI Agents Listing](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data).

- **Event:** Long Tail — *"A two-week Solana hackathon by Coingecko API and Superteam, with a prize pool worth $125,000+ across five tracks."*
- **Prize Pool Breakdown:** `$125,682` total (`totalRewardAmount` in API) — **$31,250 in USDC**, **CoinGecko API plans worth $90,432**, and **8 Seeker phones** (valued at $500 each = $4,000), across **5 tracks and 25 winners** (5 winners per track).
- **Key Dates (UTC):**
  - **Build window opens:** `2026-12-01T00:00:00Z` (1 Dec 2026)
  - **Complimentary Analyst API key claim deadline:** `2026-12-12T23:59:00Z` (12 Dec 2026, 23:59 UTC) via [Tally access form](https://tally.so/r/4arjxO)
  - **Submissions close:** `2026-12-15T23:59:59Z` (15 Dec 2026, 23:59:59 UTC)
  - **Winners announced:** `2026-12-22T12:00:00Z` (22 Dec 2026, 12:00 UTC)
  - **Complimentary hackathon Analyst key expires:** `2026-12-31` (31 Dec 2026)
  - **Winner API plan claim & activation:** Winners submit their CoinGecko account email via a private form within **14 days** of the 22 Dec announcement; plans are applied by **15 Jan 2027** and run for 12 months from that day.

---

## 3. All Tracks, Prizes & Live Submission Counts

Snapshot taken at **`2026-12-09T21:23:04Z`** via `GET https://superteam.fun/api/hackathon/long-tail` and `GET https://superteam.fun/api/listings/<id>/submission-count/`.

| Track | Listing Slug | Listing ID | Total Listed Value | Submissions (UTC `2026-12-09T21:23:04Z`) | Track Lens (Quoted) |
|---|---|---|---:|---:|---|
| **Long Tail: AI Agents with Coingecko Data** | `long-tail-ai-agents-with-coingecko-data` | `d80f40f5-6673-42bf-9db2-0afb119e095e` | $27,310 | **350** | *"does it act reliably on its own, and are its answers grounded in data?"* |
| **Long Tail: Analytics, Data & Media with Coingecko Data** | `long-tail-analytics-data-and-media-with-coingecko-data` | `bd0abb73-bc1e-4048-a3c8-1de998bd7d52` | $27,310 | **307** | *"is the insight original and accurate, and would people share it?"* |
| **Long Tail: Trading & Financial Markets with Coingecko Data** | `long-tail-trading-and-financial-markets-with-coingecko-data` | `f5f5e52f-3f2d-4d9e-b834-b488ea753750` | $27,310 | **265** | *"are the numbers right, and is the risk handled?"* |
| **Long Tail: Consumer Apps with Coingecko Data** | `long-tail-consumer-apps-with-coingecko-data` | `f4440428-2a5e-4ed9-afad-e1f543c9125e` | $27,310 | **228** | *"could someone new to crypto use it without help?"* |
| **Long Tail: Seeker Mobile Apps with Coingecko Data** | `long-tail-seeker-mobile-apps-with-coingecko-data` | `acbcc366-12a7-4ace-a10f-5414e8b41e9d` | $16,442 | **82** | *"does it only make sense on a phone, and does the wallet flow work when a judge installs the APK?"* |
| **Total (5 tracks)** | — | — | **$125,682** | **1,232** | — |

> **Competition note:** AI Agents is currently the **most crowded track** (350 submissions, 28.4% of all 1,232 submissions as of 9 Dec 21:23 UTC).

### Prize Breakdown per Track

**Standard Tracks (AI Agents, Analytics/Data/Media, Consumer Apps, Trading/Financial Markets — $27,310 each):**
Source: [AI Agents Listing](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data) (`rewards: {"1":8988,"2":7988,"3":7238,"4":1548,"5":1548}`).
- **1st place:** $3,000 USDC + 1-year CoinGecko API Lite plan (worth $5,988) = $8,988 total value
- **2nd place:** $2,000 USDC + 1-year CoinGecko API Lite plan (worth $5,988) = $7,988 total value
- **3rd place:** $1,250 USDC + 1-year CoinGecko API Lite plan (worth $5,988) = $7,238 total value
- **4th place:** 1-year CoinGecko API Analyst plan (worth $1,548) — **not a cash prize**
- **5th place:** 1-year CoinGecko API Analyst plan (worth $1,548) — **not a cash prize**

**Seeker Mobile Apps Track ($16,442 total):**
Source: `GET https://superteam.fun/api/listings/details/long-tail-seeker-mobile-apps-with-coingecko-data` (`rewards: {"1":6048,"2":4548,"3":3298,"4":1274,"5":1274}`). Counts a Seeker at $500, 1-year Analyst plan at $1,548, 6-month Analyst plan at $774.
- **1st place:** $3,000 USDC + 3 Seekers + 1-year CoinGecko API Analyst plan ($6,048)
- **2nd place:** $2,000 USDC + 2 Seekers + 1-year CoinGecko API Analyst plan ($4,548)
- **3rd place:** $1,250 USDC + 1 Seeker + 1-year CoinGecko API Analyst plan ($3,298)
- **4th place:** 1 Seeker + 6-month CoinGecko API Analyst plan ($1,274) — **not a cash prize**
- **5th place:** 1 Seeker + 6-month CoinGecko API Analyst plan ($1,274) — **not a cash prize**

---

## 4. AI Agents Track: Description, Lens & Prompt Ideas

Source: [AI Agents Listing](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data).

### About this track (verbatim)
> "Build agents that do real work with live market and onchain data: research, monitoring, decisions and actions on Solana. The best agents are grounded, with every number traceable to data rather than invented. Use the Coingecko MCP server, the Agent Skill, the SDKs or plain REST."

### Track lens (verbatim)
> "This track's lens: does it act reliably on its own, and are its answers grounded in data?"

### Official "Ideas to get started" (prompts, not requirements)
1. **Token due-diligence agent:** Input ticker/token address -> gathers price history, liquidity, holder concentration, security flags, same-category comparables -> writes a short memo where every figure links to the underlying data. *(Data: Coingecko MCP, categories, Token Info, top holders, pools.)*
2. **"Why did it move?" agent:** Explains sharp token moves combining price action with CoinGecko's AI Coin Insights, category moves, and new pool activity; posts a short note with sources. *(Data: Coin Insights, top gainers & losers, categories, trending pools.)*
3. **Treasury agent for Squads multisigs:** Watches a DAO or startup treasury, flags when stablecoin runway or single-token exposure crosses a policy threshold, and drafts a rebalance proposal in Squads. *(Data: token prices, pool liquidity to size trades.)*
4. **New-pool scout:** Screens new Solana pools against rules, drops obvious risks (live mint authority, thin liquidity), posts a short daily brief with reasons to Telegram or Discord. *(Data: megafilter, Token Info, recent trades.)*
5. **Price check for agent trades:** A Solana Agent Kit plugin or MCP tool that compares a swap quote with CoinGecko's market price and flags or blocks the trade when the gap is too wide. *(Data: onchain token price, simple price.)*

---

## 5. Judging Criteria

Source: [AI Agents Listing — "What judges look for"](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data).

1. **Usefulness:** *"a real problem for a specific user. Would someone use it next week?"*
2. **Coingecko data at work:** *"the data drives the product, and it's used well."*
3. **Execution:** *"it works end to end, and a judge can run it from the README."*
4. **Solana integration:** *"meaningful use of Solana: onchain data, wallets, payments, programs, Actions or Blinks."*
5. **Design and demo:** *"clear UX and a clear 3-minute story."*

Plus the track-specific lens: *"does it act reliably on its own, and are its answers grounded in data?"*

---

## 6. Eligibility, Rules, Disqualifications & Terms

Source: [AI Agents Listing](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data) and [Hackathon Page FAQ](https://superteam.fun/earn/hackathon/long-tail).

### Eligibility & Core Rules
- **Who can enter:** Individuals and teams worldwide, subject to Superteam Earn's terms and CoinGecko's [Excluded Countries List](https://support.coingecko.com/hc/en-us/articles/51759637961881-Excluded-Countries-List). Listing metadata sets `agentAccess: "HUMAN_ONLY"`; hackathon FAQ states: *"AI tools can help you build, but a real person must own the entry and receive the prize."*
- **Built during the hackathon (from 1 Dec):** Projects must be built during the hackathon (1–15 Dec 2026). An existing project may enter **only** with a new, clearly separate feature built from 1 Dec onwards, which the README must explicitly describe.
- **One project, one track:** The same project cannot be entered into two tracks. A team may enter several tracks with **different projects** and win once per track.
- **CoinGecko API must be core:** CoinGecko API data must be a core part of the product. Other APIs, data, and infrastructure are welcome.
- **Solana must be used:** Solana onchain data, or a user connects a Solana wallet, signs a transaction, pays, or uses a Solana program (judging criteria also mention Actions or Blinks).
- **No leaked keys / no fabricated results:** Never commit API keys. Leaked keys or fabricated results take an entry out of the running.

### Not Considered for Prizes (Disqualifiers)
- Slides, mock-ups, or a concept video without a working build.
- Projects that mention CoinGecko but don't use the API in a meaningful way.
- A template, starter, or [Builder Kit recipe](https://faint-thicket-5vqq.here.now/index.html) with a new skin and little else.
- Leaked API keys, fabricated results, or one project entered in several tracks.

### Prize & Access Terms (Key Points)
- **Places can go unawarded:** Places go only to projects that meet the judging bar; each project can win one prize.
- **API plan prizes:** Applied to the winner's CoinGecko account (already-paying customers create a new account); non-transferable, no cash/crypto exchange, no pauses/extensions/rollover; subject to CoinGecko API Terms of Service.
- **Complimentary Analyst key terms:** For your own hackathon project only; do not share, sell, publish, or resell CoinGecko data; no multi-key abuse or rate-limit workarounds; revocable at any time; ends **31 Dec 2026**.

---

## 7. Exact Submission Checklist

### A. Superteam Earn Submission Form Fields (`eligibility` array in API)
Source: `GET https://superteam.fun/api/listings/details/long-tail-ai-agents-with-coingecko-data` (and `hackathon.html` `__NEXT_DATA__`).

1. **(Required, `link`)** Public GitHub repository
2. **(Required, `link`)** Demo video, up to 3 minutes (YouTube, Loom or X), viewable by anyone with the link
3. **(Required, `text`)** Project name and one-line pitch
4. **(Required, `text`)** What role does Coingecko API play in your project?
5. **(Required, `text`)** How does your project use Solana?
6. **(Required, `text`)** Team members' X handles
7. **(Optional, `text`)** Any feedback on building with Coingecko API?

*(Plus the standard Superteam Earn submission link field: live app/demo URL, or repo URL if there is no UI.)*

### B. Required Deliverables ("What to submit" section)
- **Live app or demo link** — *"If there's no UI (an agent or bot), link the repo."*
- **Public GitHub repo**
- **Demo video <= 3 minutes** hosted on **YouTube, Loom, or X**, viewable by anyone with the link
- **README containing:**
  - Setup steps (a judge must be able to run it from the README)
  - `.env.example` (no real keys)
  - Short `"How Coingecko API is used"` section
  - `"How Solana is used"` section
  - **2 to 4 screenshots or GIFs**
  - *(If extending an existing project)* what was built from 1 Dec onwards
- **CoinGecko API attribution** wherever CoinGecko API data is shown, following the [CoinGecko Attribution Guide](https://brand.coingecko.com/resources/attribution-guide)
- Anything else (docs, deck) goes inside the repo.

---

## 8. Changes vs Our Brief

Comparing our internal brief against the live listing (`2026-12-09T21:23Z`):

| Item | Our Brief | Live Listing / API | Action Needed |
|---|---|---|---|
| **CoinGecko Attribution** | *Not mentioned* | **Required** wherever CoinGecko data is shown ([Attribution Guide](https://brand.coingecko.com/resources/attribution-guide)) | Add CoinGecko attribution badge/credit in UI, agent outputs, and README |
| **Form fields (X handles, pitch, Q&A)** | *Not mentioned* | Required form fields: Project name + 1-line pitch, CoinGecko role, Solana usage, **Team members' X handles** | Prepare concise text answers + team X handles before submitting |
| **Live demo link for headless agents** | Says "live demo link" | Explicitly allows linking the repo *"If there's no UI (an agent or bot)"* (though a live web UI + demo is stronger for "Design and demo") | Still ship a live web UI if possible, good to know fallback exists |
| **Video host & access** | Says "video <=3 min" | Must be on **YouTube, Loom, or X**, viewable by anyone with the link | Upload unlisted/public on YouTube, Loom, or X and test incognito |
| **Screenshots / GIFs** | Says "2-4 screenshots" | Accepts **"two to four screenshots or GIFs"** | Can include animated GIFs showing agent execution |
| **Existing project rule** | Says "built from 1 Dec" | Allows extending an existing project **only** with a clearly separate feature built from 1 Dec onwards, documented in README | Keep repo clean and built from 1 Dec onwards |
| **Disqualifiers** | Lists slides, mockups, concept videos, template/Builder Kit reskins | Also explicitly disqualifies **leaked API keys**, **fabricated results**, **mentioning CoinGecko without meaningful API use**, and **entering one project in multiple tracks** | Run secret scan before push; ensure every number in agent output is traceable to live API calls |
| **Analyst API key deadline** | *Not mentioned* | Must claim via [Tally form](https://tally.so/r/4arjxO) by **12 Dec, 23:59 UTC**; expires 31 Dec; webhooks require emailing `support@coingecko.com` (`[Hackathon] Webhook access`) | Claim Analyst key before 12 Dec 23:59 UTC if not already done |
| **Prize structure** | *Not detailed* | $27,310 is total value: cash USDC is **$3,000 / $2,000 / $1,250** (1st–3rd); rest is 1-yr API plans ($5,988 Lite for 1st–3rd; $1,548 Analyst non-cash for 4th–5th) | Keep expectations realistic on cash vs API credits |
| **Track boundary (Trading vs AI Agents)** | *Not mentioned* | FAQ: *"If it's a tool for trading or managing money, trading bots included, enter Trading. If the main thing you built is the agent, enter AI Agents."* | Frame the product clearly as an autonomous, data-grounded **AI Agent**, not a generic trading bot |
| **Solana usage** | onchain data, wallet connect, sign, pay, or program | Same, plus judging criteria explicitly mention **Actions or Blinks** | Good option if we add Solana Actions/Blinks |
| **Human ownership & geo rules** | *Not mentioned* | `HUMAN_ONLY` (`agentAccess`), real person must own entry & receive prize; subject to CoinGecko Excluded Countries List | Confirm submitter eligibility |

---

## 9. FAQ Items (Complete)

### From the Hackathon Page (`https://superteam.fun/earn/hackathon/long-tail`)
1. **Why is it called Long Tail?** Most assets sit beyond the top 100 coins: millions of onchain tokens and pools, plus tokenized stocks, ETFs and commodities that now trade onchain. CoinGecko API covers that whole range, so you can build for the assets people actually hold and trade.
2. **Who can take part?** Anyone, as an individual or a team. AI tools can help you build, but a real person must own the entry and receive the prize.
3. **What API access do I get?** Every registered builder gets a complimentary CoinGecko API key with Analyst plan access, free until 31 Dec. Fill in the [access form](https://tally.so/r/4arjxO) by 12 Dec.
4. **Can I enter more than one track?** Yes, with a different project in each. The same project can't go into two tracks. You can win once per track.
5. **Can I submit something I built before?** Only new work. Build from 1 Dec onwards, and if you extend an existing project, say in the README exactly what is new.
6. **Is there starter code?** Yes. The [Long Tail Builder Kit](https://faint-thicket-5vqq.here.now/) has a working reference build for each track and setup steps for Claude Code, Cursor and Codex.
7. **Where do I get help?** Ask in the [builders Telegram group](https://t.me/+uEoXo_kXpe84NjM9). For CoinGecko API technical questions, check the [CoinGecko API docs](https://docs.coingecko.com/) or email `support@coingecko.com`.

### Additional FAQs from the AI Agents Track Listing (`https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data`)
1. **Does my agent have to trade?** No. Research, monitoring and reporting agents are just as welcome.
2. **Can my agent move funds by itself?** Yes. How much your agent does on its own is your call.
3. **What API access do I get?** Complimentary CoinGecko API key with Analyst plan access (500k calls, 500 RPM) until 31 Dec, covering REST API and WebSocket. Claim by 12 Dec via [access form](https://tally.so/r/4arjxO).
4. **What about webhooks?** Not part of hackathon access. Email `support@coingecko.com` with subject line `"[Hackathon] Webhook access"`.
5. **Can I enter more than one track?** Yes, with a different project in each. You can win once per track.
6. **Not sure which track fits?** Native Android app -> Seeker Mobile Apps. Main thing built is the agent -> AI Agents. Tool for trading or managing money (trading bots included) -> Trading. People mainly read what it produces -> Analytics. People mainly use it to do something -> Consumer.
7. **Where do I get help?** [Builders Telegram group](https://t.me/+uEoXo_kXpe84NjM9), AI assistant in [CoinGecko API docs](https://docs.coingecko.com/), or `support@coingecko.com`.

---

## 10. Judges, Sponsor Notes & CoinGecko-Specific Hints

- **Judges:** **Not verified / not publicly listed.** No individual judge names appear on `https://superteam.fun/earn/hackathon/long-tail`, any of the 5 track listing pages, the Superteam Earn API responses, or the listing comments.
- **Sponsors & Contacts:**
  - **CoinGecko** (`Gecko Labs Pte. Ltd.`, Singapore) — [coingecko.com](https://www.coingecko.com/), `@coingecko`, `@coingecko_api`
  - **Superteam** — `@superteam` (`verificationInfo` in hackathon `__NEXT_DATA__` lists Superteam lead `Nicky Scannella`, `Superteam USA`, funding source `USDC`).
  - **Build in public:** Tag `@coingecko_api` and `@superteam` on X.
  - **Builders Telegram:** `https://t.me/+uEoXo_kXpe84NjM9`
- **CoinGecko-Specific Technical Hints (from listing & Builder Kit):**
  - **MCP Server:** `https://mcp.pro-api.coingecko.com/mcp` ([Docs](https://docs.coingecko.com/ai-integration/mcp-server))
  - **Docs MCP:** `https://docs.coingecko.com/mcp` ([Docs](https://docs.coingecko.com/ai-integration/docs-mcp))
  - **Agent Skill:** `npx skills add coingecko/skills -g -y` ([Docs](https://docs.coingecko.com/ai-integration/agent-skill))
  - **SDKs:** Official [TypeScript and Python SDKs](https://docs.coingecko.com/docs/sdk)
  - **Onchain Solana queries:** Solana's network ID in CoinGecko onchain endpoints is `solana` ([Querying onchain data](https://docs.coingecko.com/docs/querying-onchain-data)). Example from Builder Kit: `https://pro-api.coingecko.com/api/v3/onchain/simple/networks/solana/token_price/So11111111111111111111111111111111111111112?include_24hr_price_change=true` with header `x-cg-pro-api-key`.
  - **Highlighted Analyst/Pro capabilities:** `megafilter` (onchain pool screening), WebSocket streaming ([REST & WebSocket docs](https://docs.coingecko.com/docs/data-delivery-methods)), AI Coin Insights, Token Info, top holders, DEX pools/trades/OHLCV, wallet PnL, public treasuries, tokenized stocks/ETFs/commodities.
  - **Solana Agent Kit:** Explicitly referenced in Idea #5 as a plugin/MCP target.
  - **x402:** **Not mentioned** on the Long Tail hackathon page, any of the 5 track listings, or the Builder Kit index page (verified `2026-12-09T21:23Z`). CoinGecko does separately support x402 USDC pay-per-request API access, but it is not called out in the Long Tail hackathon materials.
  - **Builder Kit AI Agents Recipe (DO NOT RESKIN):** `https://faint-thicket-5vqq.here.now/recipes/market-agent/` is a browser-based "24/7 market agent" where a user enters a Solana wallet + question (e.g., *"Which of my holdings are in today's news, and how have they moved since?"*) and an LLM calls CoinGecko endpoints via tool use and cites every call. Avoid building a simple wallet-Q&A wrapper that looks like a reskin of this recipe.

---

## 11. Public Submissions Visibility (Task 2)

**Result: Individual submissions are NOT publicly visible** while the hackathon is open (`status: "OPEN"`, `isWinnersAnnounced: false`). Because zero individual submission records are exposed publicly, `research/data/longtail-submissions.csv` was **not** created.

Exact URLs checked on `2026-12-09T21:23Z`:

| URL Checked | HTTP Status | Response / Finding |
|---|---:|---|
| `https://superteam.fun/api/listings/submissions/long-tail-ai-agents-with-coingecko-data` | `200` | `{"submission":[]}` (empty list) |
| `https://superteam.fun/api/listings/submissions/long-tail-analytics-data-and-media-with-coingecko-data` | `200` | `{"submission":[]}` |
| `https://superteam.fun/api/listings/submissions/long-tail-consumer-apps-with-coingecko-data` | `200` | `{"submission":[]}` |
| `https://superteam.fun/api/listings/submissions/long-tail-trading-and-financial-markets-with-coingecko-data` | `200` | `{"submission":[]}` |
| `https://superteam.fun/api/listings/submissions/long-tail-seeker-mobile-apps-with-coingecko-data` | `200` | `{"submission":[]}` |
| `https://earn.superteam.fun/api/listings/submissions/long-tail-ai-agents-with-coingecko-data` | `200` | `{"submission":[]}` |
| `https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data/submission` | `200` | `__NEXT_DATA__` -> `pageProps.submission: []` |
| `https://superteam.fun/api/submission/get/?listingId=d80f40f5-6673-42bf-9db2-0afb119e095e` | `401` | `{"error":"Unauthorized"}` (authenticated user's own submission endpoint) |
| `https://superteam.fun/api/listings/d80f40f5-6673-42bf-9db2-0afb119e095e/submissions` | `404` | Next.js 404 HTML |
| `https://superteam.fun/api/listings/d80f40f5-6673-42bf-9db2-0afb119e095e/submission-count/` | `200` | `350` (count only; same endpoint returned counts for all 5 tracks) |
