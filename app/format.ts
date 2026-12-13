const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatUtcTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const day = pad2(date.getUTCDate());
  const month = MONTHS[date.getUTCMonth()];
  const year = date.getUTCFullYear();
  const hours = pad2(date.getUTCHours());
  const minutes = pad2(date.getUTCMinutes());
  const seconds = pad2(date.getUTCSeconds());
  return `${day} ${month} ${year}, ${hours}:${minutes}:${seconds} UTC`;
}

export function formatShortUtc(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const day = pad2(date.getUTCDate());
  const month = MONTHS[date.getUTCMonth()];
  const hours = pad2(date.getUTCHours());
  const minutes = pad2(date.getUTCMinutes());
  const seconds = pad2(date.getUTCSeconds());
  return `${day} ${month} · ${hours}:${minutes}:${seconds} UTC`;
}

export function formatDurationBetween(fromIso: string, toIso: string): string | null {
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);
  if (Number.isNaN(from) || Number.isNaN(to)) return null;
  const diffSec = Math.round((to - from) / 1000);
  const sign = diffSec < 0 ? "-" : "+";
  const abs = Math.abs(diffSec);
  if (abs < 60) return `${sign}${abs}s`;
  const days = Math.floor(abs / 86400);
  const hours = Math.floor((abs % 86400) / 3600);
  const minutes = Math.floor((abs % 3600) / 60);
  const seconds = abs % 60;
  if (days > 0) return `${sign}${days}d ${hours}h`;
  if (hours > 0) return `${sign}${hours}h ${minutes}m`;
  return `${sign}${minutes}m ${seconds}s`;
}

export function formatAge(iso: string, referenceIso: string): string {
  const target = Date.parse(iso);
  const ref = Date.parse(referenceIso);
  if (Number.isNaN(target) || Number.isNaN(ref)) return "unknown age";
  const diffSec = Math.round((ref - target) / 1000);
  if (diffSec < 0) {
    const ahead = Math.abs(diffSec);
    if (ahead < 60) return `in ${ahead}s`;
    const days = Math.floor(ahead / 86400);
    const hours = Math.floor((ahead % 86400) / 3600);
    const mins = Math.floor((ahead % 3600) / 60);
    if (days > 0) return `in ${days}d ${hours}h`;
    if (hours > 0) return `in ${hours}h ${mins}m`;
    return `in ${mins}m`;
  }
  if (diffSec < 60) return `${diffSec}s ago`;
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ago`;
  if (hours > 0) return `${hours}h ${mins}m ago`;
  return `${mins}m ago`;
}

export function formatTokenAmount(raw: string, precision = 4): string {
  const [whole, frac] = raw.split(".");
  const normalizedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (!frac) return normalizedWhole;
  const trimmedFrac = frac.length > precision ? frac.slice(0, precision).replace(/0+$/, "") : frac;
  return trimmedFrac ? `${normalizedWhole}.${trimmedFrac}` : normalizedWhole;
}

export function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return "$0.00";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    return `$${(value / 1_000_000).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}M`;
  }
  if (abs >= 1_000) {
    return `$${value.toLocaleString("en-US", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })}`;
  }
  if (abs >= 1) {
    return `$${value.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (abs >= 0.01) {
    return `$${value.toLocaleString("en-US", {
      minimumFractionDigits: 4,
      maximumFractionDigits: 4,
    })}`;
  }
  return `$${value.toPrecision(4)}`;
}

export function formatPriceUsd(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return "$0.00";
  if (Math.abs(value) >= 1) {
    return `$${value.toLocaleString("en-US", {
      minimumFractionDigits: 4,
      maximumFractionDigits: 4,
    })}`;
  }
  return `$${value.toPrecision(4)}`;
}

export function formatRatio(numerator: number, denominator: number): string | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null;
  }
  const ratio = numerator / denominator;
  if (ratio >= 100) {
    return `${Math.round(ratio).toLocaleString("en-US")}×`;
  }
  if (ratio >= 10) {
    return `${ratio.toFixed(1)}×`;
  }
  return `${ratio.toFixed(2)}×`;
}

export function formatPercentShare(part: string, total: string): string | null {
  const p = Number(part);
  const t = Number(total);
  if (!Number.isFinite(p) || !Number.isFinite(t) || t <= 0) return null;
  return `${((p / t) * 100).toFixed(2)}%`;
}

export function shortenAddress(address: string, head = 6, tail = 4): string {
  if (address.length <= head + tail + 3) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

export function solscanTxUrl(signature: string): string {
  return `https://solscan.io/tx/${encodeURIComponent(signature)}`;
}

export function solscanAccountUrl(address: string): string {
  return `https://solscan.io/account/${encodeURIComponent(address)}`;
}

export function solscanTokenUrl(mint: string): string {
  return `https://solscan.io/token/${encodeURIComponent(mint)}`;
}
