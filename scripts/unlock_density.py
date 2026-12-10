"""Join saved seven-day vesting snapshots to CoinGecko market data."""

import argparse
import json
import time
from decimal import Decimal
from pathlib import Path
from urllib.error import URLError

from unlock_probe import cg

DATA = Path(__file__).resolve().parents[1] / "research" / "data"
BATCH_SIZE = 30


def read_snapshot(name):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--combined", action="store_true", help="Include Jupiter Lock")
    args = parser.parse_args()

    streamflow = read_snapshot("streamflow-open.json")
    rows = {
        row["mint"]: {"amount": int(row["u7"]), "source": ["Streamflow"]}
        for row in streamflow["by_mint"]
        if int(row["u7"]) > 0
    }
    if args.combined:
        jupiter = read_snapshot("jupiter-lock-density.json")
        for mint, amount in jupiter["u7"].items():
            row = rows.setdefault(mint, {"amount": 0, "source": []})
            row["amount"] += amount
            row["source"].append("Jupiter Lock")

    mints = list(rows)
    markets = {}
    failed = 0
    calls = 0
    start = time.monotonic()
    for offset in range(0, len(mints), BATCH_SIZE):
        batch = mints[offset:offset + BATCH_SIZE]
        for attempt in range(3):
            try:
                calls += 1
                response = cg("/onchain/networks/solana/tokens/multi/" + ",".join(batch))
                for item in response["data"]:
                    token = item["attributes"]
                    markets[token["address"]] = token
                break
            except (URLError, TimeoutError, ConnectionError, ValueError) as error:
                if attempt == 2:
                    failed += len(batch)
                    print(offset, type(error).__name__, getattr(error, "code", None), flush=True)
                else:
                    time.sleep(1 + attempt)
        time.sleep(0.3)

    eligible = 0
    material = []
    for mint, token in markets.items():
        supply = Decimal(token.get("total_supply") or 0)
        price = Decimal(token.get("price_usd") or 0)
        volume = Decimal((token.get("volume_usd") or {}).get("h24") or 0)
        reserve = Decimal(token.get("total_reserve_in_usd") or 0)
        if min(supply, price, volume, reserve) <= 0 or token.get("decimals") is None:
            continue
        eligible += 1
        raw_amount = rows[mint]["amount"]
        fraction = Decimal(raw_amount) / supply
        value = Decimal(raw_amount).scaleb(-token["decimals"]) * price
        if fraction >= Decimal("0.0085") and value >= 1000:
            material.append({
                "mint": mint,
                "symbol": token["symbol"],
                "id": token.get("coingecko_coin_id"),
                "pump_suffix": mint.endswith("pump"),
                "value_usd": float(value),
                "pct": float(fraction * 100),
                "reserve": float(reserve),
                "volume": float(volume),
                "source": rows[mint]["source"],
            })

    summary = {
        "snapshot": streamflow["generated"],
        "requested": len(mints),
        "returned": len(markets),
        "eligible": eligible,
        "failed": failed,
        "calls": calls,
        "seconds": round(time.monotonic() - start, 2),
    }
    filename = "unlock-density-combined.json" if args.combined else "unlock-density.json"
    output = {**summary, "material": sorted(material, key=lambda row: -row["value_usd"])}
    (DATA / filename).write_text(json.dumps(output, indent=2) + "\n", encoding="utf-8")
    print(summary, "material", len(material), "unlisted", sum(not row["id"] for row in material))


if __name__ == "__main__":
    main()
