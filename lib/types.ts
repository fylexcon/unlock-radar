export type MarketState = "fresh" | "stale" | "missing";

export type EventStateKey = "scheduled" | "warning" | "withdrawn" | "new_lock" | "transfer";

export type Market = {
  at: string;
  priceUsd: number;
  reserveUsd: number;
  volumeUsd: number;
  estimatedUsd: number;
  warning: boolean;
};

type Receipt = { signature: string; at: string; amount: string };
export type Withdrawal = Receipt & { tokenAccount: string };
export type Movement = Receipt & { kind: "new_lock" | "transfer"; destination: string };

export type RadarEvent = {
  id: string;
  symbol: string;
  mint: string;
  escrow: string;
  scheduledAt: string;
  amount: string;
  market?: Market;
  marketState?: MarketState;
  withdrawal?: Withdrawal;
  movement?: Movement;
  evidenceState?: "awaiting" | "checked" | "unavailable";
};

export type RadarUpdate = {
  id: string;
  eventId: string;
  symbol: string;
  state: EventStateKey;
  at: string;
  recordedAt: string;
  summary: string;
  txSignature?: string;
};

export type SourceHealth = {
  status: "ok" | "partial" | "error" | "skipped";
  lastOkAt?: string;
  lastCheckedAt: string;
  error?: string;
};

export type RunSummary = {
  runNumber: number;
  checkedAt: string;
  newUpdates: number;
  suppressedDuplicates: number;
  watchlistTotal: number;
  schedulesLoaded: number;
  upcomingPriced: number;
  solana: SourceHealth;
  coingecko: SourceHealth;
};

export type Feed = {
  mode: "live" | "replay" | "cached";
  checkedAt: string;
  lastAttemptAt?: string;
  events: RadarEvent[];
  updates?: RadarUpdate[];
  run?: RunSummary;
};
