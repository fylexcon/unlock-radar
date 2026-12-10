"""Claim Check feasibility probe (phase 4).

Step 1 (Telegram, works offline from crypto APIs): snowball public call channels from seeds via
https://t.me/s/<channel> previews, collect posts that contain exactly one Solana mint and at least
one checkable claim. Writes research/data/replay-posts.json.

Step 2 (CoinGecko + Solana RPC): for up to 20 posts, fetch evidence AT OR BEFORE the post time and
record credits, latency and coverage. Runs only if the ping succeeds; otherwise prints
"not run: network blocked". Never prints the API key.

Usage: python scripts/feasibility.py [--step1-only] [--export path/to/telegram-export.json]
"""
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "research", "data")
SEEDS = ["SIGNALCALLS", "flydex", "dexpumps", "pumpfun"]
MAX_CHANNELS = 60
UA = {"User-Agent": "Mozilla/5.0"}
CG_BASE = "https://pro-api.coingecko.com/api/v3"
RPC = os.environ.get("SOLANA_RPC_URL", "https://api.mainnet-beta.solana.com")

MINT_RE = re.compile(r"(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])")
NOT_MINTS = {"So11111111111111111111111111111111111111112", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
             "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"}
# claim type -> pattern. Kept deliberately simple; phase 6 uses an LLM with a strict schema.
CLAIMS = {
    "mcap": r"(?i)\b(mc|mcap|market\s?cap|fdv)\b\s*[:=]?\s*\$?\s*[\d.,]+\s*[kmb]?",
    "liquidity": r"(?i)\b(liq|liquidity|lp)\b\s*[:=]?\s*\$?\s*[\d.,]+\s*[kmb]?",
    "holders": r"(?i)[\d.,]+\s*[k]?\s*holders|holders\s*[:=]?\s*[\d.,]+",
    "mint_renounced": r"(?i)(mint|authority)\s*(is\s*)?(renounced|revoked|disabled)|renounced",
    "freeze": r"(?i)freeze\s*(authority)?\s*(revoked|renounced|disabled|off)",
    "lp_burned": r"(?i)(lp|liquidity)\s*(is\s*)?(burn(ed|t)?|lock(ed)?)",
    "pct_move": r"(?i)(up|pumped|\+)\s*[\d.,]+\s*(%|x)\b|\b\d+x\b",
    "top_holders": r"(?i)top\s*10\s*(holders?)?\s*[:=<>]?\s*[\d.,]+\s*%",
    "listed": r"(?i)(listed|listing)\s*(on)?\s*(coingecko|cg|cmc|coinmarketcap)",
    # Turkish forms (bonus audience)
    "tr_mcap": r"(?i)(piyasa\s*de[gğ]eri|market\s*de[gğ]eri)\s*[:=]?\s*\$?\s*[\d.,]+",
    "tr_liquidity": r"(?i)likidite\s*[:=]?\s*\$?\s*[\d.,]+|likidite\s*(kilitli|yak[iı]ld[iı])",
    "tr_safety": r"(?i)(kilitli|yak[iı]ld[iı]|renounce\s*edildi|mint\s*kapal[iı]|g[uü]venli)",
    "tr_holders": r"(?i)[\d.,]+\s*(holder|sahip)",
}


def fetch(url, headers=None, data=None, timeout=20):
    req = urllib.request.Request(url, headers={**UA, **(headers or {})}, data=data)
    t0 = time.time()
    with urllib.request.urlopen(req, timeout=timeout) as r:
        body = r.read()
    return body, round(time.time() - t0, 3)


def channel_posts(name):
    try:
        body, _ = fetch(f"https://t.me/s/{name}")
    except Exception as e:  # noqa: BLE001
        return [], [], str(e)[:80]
    page = body.decode("utf-8", "ignore")
    links = set(re.findall(r"https?://t\.me/([A-Za-z][A-Za-z0-9_]{4,31})(?:[/\"?]|$)", page))
    posts = []
    for block in page.split('class="tgme_widget_message_wrap')[1:]:
        dt = re.search(r'datetime="([^"]+)"', block)
        link = re.search(r'data-post="([^"]+)"', block)
        m = re.search(r'tgme_widget_message_text[^>]*>(.*?)</div>', block, re.S)
        if not (dt and m):
            continue
        raw = m.group(1)
        text = html.unescape(re.sub(r"<br\s*/?>", "\n", raw))
        text = re.sub(r"<[^>]+>", " ", text)
        mints = {x for x in MINT_RE.findall(raw + " " + text) if x not in NOT_MINTS and not x.isdigit()}
        claims = sorted(k for k, p in CLAIMS.items() if re.search(p, text))
        posts.append({"channel": name, "post": link.group(1) if link else None, "time": dt.group(1),
                      "mints": sorted(mints), "claims": claims, "text": text.strip()[:600]})
    return posts, sorted(links), None


def step1():
    seen, queue, all_posts, log = set(), list(SEEDS), [], []
    while queue and len(seen) < MAX_CHANNELS:
        ch = queue.pop(0)
        if ch.lower() in seen or ch.lower() in {"s", "share", "joinchat", "addstickers", "proxy", "iv"}:
            continue
        seen.add(ch.lower())
        posts, links, err = channel_posts(ch)
        single = [p for p in posts if len(p["mints"]) == 1]
        usable = [p for p in single if p["claims"]]
        log.append({"channel": ch, "posts": len(posts), "one_mint": len(single), "one_mint_and_claim": len(usable),
                    "error": err})
        all_posts += usable
        queue += [l for l in links if l.lower() not in seen]
        time.sleep(0.5)
    all_posts.sort(key=lambda p: p["time"], reverse=True)
    out = {"generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"), "seeds": SEEDS,
           "channels_scanned": log, "usable_posts": all_posts}
    with open(os.path.join(OUT_DIR, "replay-posts.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    return out


def load_key():
    for line in open(os.path.join(ROOT, ".env"), encoding="utf-8"):
        if line.startswith("COINGECKO_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"')
    raise SystemExit("COINGECKO_API_KEY missing in .env")


def ping():
    """Return (coingecko_ok, rpc_ok). CoinGecko checks can run without the RPC."""
    ok = []
    for url, data in (("https://api.coingecko.com/api/v3/ping", None),
                      (RPC, b'{"jsonrpc":"2.0","id":1,"method":"getSlot"}')):
        try:
            fetch(url, headers={"content-type": "application/json"} if data else None, data=data, timeout=10)
            ok.append(True)
        except Exception as e:  # noqa: BLE001
            print("ping failed:", url.split("/")[2], str(e)[:100])
            ok.append(False)
    return tuple(ok)


class CG:
    def __init__(self, key):
        self.key, self.calls, self.lat = key, 0, []

    def get(self, path):
        self.calls += 1
        try:
            body, s = fetch(CG_BASE + path, headers={"x-cg-pro-api-key": self.key, "accept": "application/json"})
            self.lat.append(s)
            return json.loads(body)
        except urllib.error.HTTPError as e:
            return {"_error": e.code}
        except Exception as e:  # noqa: BLE001
            return {"_error": str(e)[:80]}


def rpc_mint(mint):
    data = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "getAccountInfo",
                       "params": [mint, {"encoding": "jsonParsed"}]}).encode()
    body, s = fetch(RPC, headers={"content-type": "application/json"}, data=data)
    r = json.loads(body)["result"]
    info = (r.get("value") or {}).get("data", {}).get("parsed", {}).get("info", {})
    return {"slot": r["context"]["slot"], "mintAuthority": info.get("mintAuthority"),
            "freezeAuthority": info.get("freezeAuthority"), "supply": info.get("supply"),
            "decimals": info.get("decimals"), "latency_s": s}


def step2(posts, rpc_ok=True):
    cg = CG(load_key())
    rows = []
    for p in posts[:20]:
        mint = p["mints"][0]
        ts = int(datetime.fromisoformat(p["time"]).timestamp())
        before = cg.calls
        info = cg.get(f"/onchain/networks/solana/tokens/{mint}/info")
        pools = cg.get(f"/onchain/networks/solana/tokens/{mint}/pools?page=1")
        pool = ((pools.get("data") or [{}])[0].get("attributes") or {}).get("address")
        candle = None
        if pool:
            o = cg.get(f"/onchain/networks/solana/pools/{pool}/ohlcv/minute?aggregate=1"
                       f"&before_timestamp={ts}&limit=5&currency=usd")
            lst = (((o.get("data") or {}).get("attributes") or {}).get("ohlcv_list")) or []
            candle = max((c for c in lst if c[0] + 60 <= ts), key=lambda c: c[0], default=None)
        hc = cg.get(f"/onchain/networks/solana/tokens/{mint}/holders_chart?days=30")
        snaps = (((hc.get("data") or {}).get("attributes") or {}).get("token_holders_list")) or []
        snap = max((s for s in snaps if datetime.fromisoformat(s[0].replace("Z", "+00:00")).timestamp() <= ts),
                   key=lambda s: s[0], default=None)
        listed = cg.get(f"/coins/solana/contract/{mint}")
        chain = {"error": "rpc not run: network blocked"}
        if rpc_ok:
            try:
                chain = rpc_mint(mint)
            except Exception as e:  # noqa: BLE001
                chain = {"error": str(e)[:80]}
        rows.append({"post": p["post"], "time": p["time"], "mint": mint, "claims": p["claims"],
                     "token_found": "data" in info, "pool": pool,
                     "candle_closed_before_post": candle is not None, "candle": candle,
                     "holders_snapshot_before_post": snap, "listed_on_coingecko": "id" in listed,
                     "rpc": chain, "credits_this_post": cg.calls - before})
        time.sleep(0.2)
    n = len(rows) or 1
    summary = {
        "posts_checked": len(rows),
        "token_found": sum(r["token_found"] for r in rows),
        "price_evidence_at_or_before_post": sum(r["candle_closed_before_post"] for r in rows),
        "holders_evidence_at_or_before_post": sum(r["holders_snapshot_before_post"] is not None for r in rows),
        "rpc_ok": sum("slot" in r["rpc"] for r in rows),
        "credits_total": cg.calls, "credits_per_post": round(cg.calls / n, 1),
        "cg_latency_median_s": sorted(cg.lat)[len(cg.lat) // 2] if cg.lat else None,
    }
    with open(os.path.join(OUT_DIR, "replay-results.json"), "w", encoding="utf-8") as f:
        json.dump({"summary": summary, "rows": rows}, f, ensure_ascii=False, indent=1)
    return summary


def analyze_export(path):
    """Claim density in a Telegram Desktop JSON export of a group. Prints counts only, no message text."""
    import collections
    d = json.load(open(path, encoding="utf-8"))
    msgs = [m for m in d.get("messages", []) if m.get("type") == "message"]
    n = mint_posts = claim_posts = mint_and_claim = 0
    types = collections.Counter()
    for m in msgs:
        txt = m.get("text", "")
        if isinstance(txt, list):
            txt = "".join(x if isinstance(x, str) else x.get("text", "") for x in txt)
        if not txt.strip():
            continue
        n += 1
        mints = {x for x in MINT_RE.findall(txt) if x not in NOT_MINTS}
        claims = [k for k, p in CLAIMS.items() if re.search(p, txt)]
        types.update(claims)
        mint_posts += bool(mints)
        claim_posts += bool(claims)
        mint_and_claim += bool(mints and claims)
    first = msgs[0]["date"] if msgs else None
    last = msgs[-1]["date"] if msgs else None
    days = max((datetime.fromisoformat(last) - datetime.fromisoformat(first)).total_seconds() / 86400, 1) if msgs else 1
    share = mint_and_claim / n if n else 0
    gate = "KEEP" if share >= 0.02 and mint_and_claim / days >= 1 else ("DEAD" if share < 0.005 or mint_and_claim / days < 1 / 7 else "MARGINAL")
    print(json.dumps({"gate": gate, "share_mint_and_claim": round(share, 4),
                      "mint_and_claim_per_day": round(mint_and_claim / days, 2), "days": round(days, 1),
                      "text_messages": n, "from": first, "to": last, "with_mint": mint_posts,
                      "with_claim": claim_posts, "with_mint_and_claim": mint_and_claim,
                      "claim_types": types.most_common()}, indent=1))


if __name__ == "__main__":
    os.makedirs(OUT_DIR, exist_ok=True)
    if "--export" in sys.argv:
        analyze_export(sys.argv[sys.argv.index("--export") + 1])
        sys.exit(0)
    s1 = step1()
    print("step1 channels:", len(s1["channels_scanned"]), "usable posts:", len(s1["usable_posts"]))
    for c in s1["channels_scanned"]:
        if c["one_mint_and_claim"]:
            print("  ", c)
    if "--step1-only" in sys.argv:
        sys.exit(0)
    cg_ok, rpc_ok = ping()
    if not cg_ok:
        print("step2: not run: network blocked (CoinGecko)")
        sys.exit(0)
    print("step2:", json.dumps(step2(s1["usable_posts"], rpc_ok), indent=1))
