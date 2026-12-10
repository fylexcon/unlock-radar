"""Unlock Radar feasibility probe (sprint 2).

For a sample of long-tail Solana tokens listed on CoinGecko (solana-ecosystem, ranks beyond the
first pages), count Streamflow vesting/lock contracts per mint straight from the chain
(getProgramAccounts, memcmp on the mint field at offset 177, as in @streamflow/stream 13.5.0
STREAM_STRUCT_OFFSET_MINT). Records CoinGecko credits and latency. Never prints the API key.

Usage: python scripts/unlock_probe.py [pages=3]
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RPC = os.environ.get("SOLANA_RPC_URL", "https://api.mainnet-beta.solana.com")
STREAMFLOW = "strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m"
MINT_OFFSET = 177
KEY = next(l.split("=", 1)[1].strip().strip('"') for l in open(os.path.join(ROOT, ".env"), encoding="utf-8")
           if l.startswith("COINGECKO_API_KEY="))
calls, lat = 0, []


def cg(path):
    global calls
    calls += 1
    t = time.time()
    req = urllib.request.Request("https://pro-api.coingecko.com/api/v3" + path,
                                 headers={"x-cg-pro-api-key": KEY, "accept": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        body = r.read()
    lat.append(time.time() - t)
    return json.loads(body)


def rpc(method, params):
    data = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    req = urllib.request.Request(RPC, data=data, headers={"content-type": "application/json"})
    t = time.time()
    with urllib.request.urlopen(req, timeout=60) as r:
        out = json.loads(r.read())
    return out, round(time.time() - t, 2)


def streams_for(mint):
    for attempt in range(4):
        try:
            return _streams_for(mint)
        except urllib.error.HTTPError as e:
            if e.code != 429:
                return None, 0, f"HTTP {e.code}"
            time.sleep(4 * (attempt + 1))
        except (urllib.error.URLError, ConnectionError, TimeoutError) as e:
            time.sleep(4 * (attempt + 1))
            last = str(e)[:60]
    return None, 0, "failed after retries"


def _streams_for(mint):
    out, s = rpc("getProgramAccounts", [STREAMFLOW, {"encoding": "base64", "dataSlice": {"offset": 0, "length": 0},
                                                     "filters": [{"memcmp": {"offset": MINT_OFFSET, "bytes": mint}}]}])
    if "error" in out:
        return None, s, out["error"].get("message", "")[:80]
    return len(out["result"]), s, None


if __name__ == "__main__":
    pages = int(sys.argv[1]) if len(sys.argv) > 1 else 3
    platforms = {c["id"]: c.get("platforms", {}).get("solana") for c in cg("/coins/list?include_platform=true")}
    sample = []
    for page in range(2, 2 + pages):  # skip page 1 (top 100 of the category)
        for c in cg(f"/coins/markets?vs_currency=usd&category=solana-ecosystem&per_page=100&page={page}"):
            mint = platforms.get(c["id"])
            if mint:
                sample.append({"id": c["id"], "rank": c.get("market_cap_rank"), "mcap": c.get("market_cap"),
                               "mint": mint})
    rows, errs = [], 0
    for t in sample:
        n, s, err = streams_for(t["mint"])
        errs += bool(err)
        rows.append({**t, "streamflow_contracts": n, "rpc_s": s, "err": err})
        time.sleep(1.5)
    with_streams = [r for r in rows if r["streamflow_contracts"]]
    summary = {"tokens_sampled": len(rows), "rpc_errors": errs, "tokens_with_streamflow": len(with_streams),
               "contracts_total": sum(r["streamflow_contracts"] or 0 for r in rows),
               "cg_calls": calls, "cg_latency_median_s": round(sorted(lat)[len(lat) // 2], 2),
               "rpc_latency_median_s": sorted(r["rpc_s"] for r in rows)[len(rows) // 2] if rows else None,
               "top": sorted(with_streams, key=lambda r: -r["streamflow_contracts"])[:10]}
    os.makedirs(os.path.join(ROOT, "research", "data"), exist_ok=True)
    with open(os.path.join(ROOT, "research", "data", "unlock-probe.json"), "w", encoding="utf-8") as f:
        json.dump({"summary": summary, "rows": rows}, f, indent=1)
    print(json.dumps(summary, indent=1))
