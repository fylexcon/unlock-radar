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
  withdrawal?: Withdrawal;
  movement?: Movement;
  evidenceState?: "awaiting" | "checked" | "unavailable";
};
export type Feed = { mode: "live" | "replay" | "cached"; checkedAt: string; events: RadarEvent[] };
