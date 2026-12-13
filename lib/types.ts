export type MarketState = "fresh" | "stale" | "missing";

export type EventStateKey = "scheduled" | "warning" | "withdrawn" | "new_lock" | "transfer" | "canceled";

export type MarketLegStatus = "triggered" | "clear" | "missing" | "zero_denominator";
export type MarketWarningStatus = "triggered" | "clear" | "indeterminate";

export type Market = {
  at: string;
  priceUsd: number;
  reserveUsd: number | null;
  volumeUsd: number | null;
  estimatedUsd: number;
  warning: boolean;
  warningStatus?: MarketWarningStatus;
  reserveLeg?: MarketLegStatus;
  volumeLeg?: MarketLegStatus;
  thinPool?: boolean;
  // Present when 2+ verified releases for the same mint share an unlock timestamp.
  groupCount?: number;
  groupEstimatedUsd?: number;
};

type Receipt = { signature: string; at: string; amount: string };
export type Withdrawal = Receipt & { tokenAccount: string };
export type Movement = Receipt & {
  kind: "new_lock" | "transfer";
  destination: string;
  additionalTransfers?: { amount: string; destination: string }[];
};

export type RadarEvent = {
  id: string;
  symbol: string;
  mint: string;
  escrow: string;
  scheduledAt: string;
  amount: string;
  rank?: number;
  // Stored once per truncated mint, on its largest published escrow.
  omitted?: { count: number; estimatedUsd: number; earliestAt: string };
  scheduleState?: "verified" | "canceled" | "unavailable";
  scheduleVerifiedAt?: string;
  scheduleSource?: "solana_rpc" | "watchlist_fallback" | "recorded_fixture";
  canceledAt?: string;
  market?: Market;
  marketState?: MarketState;
  withdrawal?: Withdrawal;
  movement?: Movement;
  evidenceState?: "awaiting" | "checked" | "incomplete_history" | "unavailable";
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

export type RefreshTrigger = "scheduler" | "github-schedule" | "manual";

export type DecisionWarningItem = {
  symbol: string;
  mint: string;
  scheduledAt: string;
  releaseCount: number;
  combinedEstimatedUsd: number;
  thinPool: boolean;
  reason: string;
};

export type DecisionFollowUpItem = {
  symbol: string;
  escrow: string;
  scheduledAt: string;
  stage: "awaiting_claim" | "awaiting_movement" | "retry_history";
};

export type RunDecisions = {
  candidatesFound?: number;
  pricedCandidates?: number;
  pricedTokens?: number;
  cliffGroupsEvaluated: number;
  simultaneousGroups: number;
  unpricedCandidates?: number;
  unpricedWatches: number;
  belowRankCutoffTokens?: number;
  belowThresholdGroups: number;
  withinMarketLimitsGroups: number;
  indeterminateGroups: number;
  thinPoolGroups: number;
  thinPoolBelowThresholdGroups: number;
  canceledSchedules: number;
  omittedEscrows: number;
  warningsActive: number;
  warned: DecisionWarningItem[];
  nextUpcomingAt?: string;
  nextUpcomingSymbol?: string;
  pendingFollowUps: {
    awaitingClaim: number;
    awaitingMovement: number;
    retryHistory: number;
    items: DecisionFollowUpItem[];
  };
};

export type RunRecordDecisions = {
  candidatesFound?: number;
  unpricedCandidates?: number;
  cliffGroupsEvaluated: number;
  belowThresholdGroups: number;
  withinMarketLimitsGroups: number;
  indeterminateGroups: number;
  thinPoolGroups: number;
  warningsActive: number;
  warnedSymbols: string[];
  /** The agent's written reason for each warning, in the same order as the run's warned list. */
  warnedReasons?: string[];
  pendingFollowUps: number;
  /** Where the cliffs closest to a liquidity line stood this run, so later runs can show the trend. */
  lines?: LinePosition[];
};

export type LinePosition = {
  key: string;
  symbol: string;
  verdict: "alert" | "hold" | "skip";
  /** Strongest liquidity ratio over its line (1 = on the line), rounded to 2 decimals. */
  pressure: number;
};

export type RunRecord = {
  at: string;
  trigger: RefreshTrigger;
  status: "healthy" | "partial" | "failed";
  newUpdates: number;
  suppressedDuplicates: number;
  decisions?: RunRecordDecisions;
};

export type RunSummary = {
  trigger?: RefreshTrigger;
  runNumber: number;
  checkedAt: string;
  newUpdates: number;
  suppressedDuplicates: number;
  watchlistTotal: number;
  schedulesLoaded: number;
  upcomingPriced: number;
  ranking?: {
    complete: boolean;
    candidates: number;
    priced: number;
    pricedTokens?: number;
    ranked: number;
    rankedEscrows?: number;
    omittedEscrows?: number;
    marketCalls: number;
  };
  // Receipt checks for cliffs that have passed. They never change the health label.
  followUps?: {
    total: number;
    awaiting: number;
    incomplete: number;
    error?: string;
  };
  decisions?: RunDecisions;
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
  runHistory?: RunRecord[];
};
