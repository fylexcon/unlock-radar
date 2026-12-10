import Link from "next/link";
import Image from "next/image";

export function Brand() {
  return <Link className="wordmark" href="/"><span className="radar-mark" aria-hidden="true"><i /></span>Unlock Radar</Link>;
}

export function CoinGeckoBadge() {
  return <a className="gecko-badge" href="https://www.coingecko.com/en/api">
    <Image src="/brand/coingecko.svg" width={22} height={22} alt="" unoptimized />
    Powered by <strong>CoinGecko</strong><span aria-hidden="true">↗</span>
  </a>;
}
