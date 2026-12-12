import Image from "next/image";

export function Brand() {
  return <a className="wordmark" href="/"><Image src="/icon.svg" width={32} height={32} alt="" unoptimized />Unlock Radar</a>;
}

export function CoinGeckoBadge() {
  return <a className="gecko-badge" href="https://www.coingecko.com/en/api">
    <Image src="/brand/coingecko.svg" width={22} height={22} alt="" unoptimized />
    Powered by <strong>CoinGecko</strong><span aria-hidden="true">↗</span>
  </a>;
}
