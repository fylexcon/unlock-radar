import { createHmac, randomBytes, randomUUID } from "node:crypto";

const CLIENT_WINDOW_MS = 10 * 60 * 1000;
const DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_LOCAL_KEYS = 2048;

// Reserve both budgets in one Redis operation, using the same clock across instances.
const RESERVE = `
local clock = redis.call("TIME")
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local retry = 0
for i, key in ipairs(KEYS) do
  local max = tonumber(ARGV[i * 2])
  local window = tonumber(ARGV[i * 2 + 1])
  redis.call("ZREMRANGEBYSCORE", key, "-inf", now - window)
  local count = redis.call("ZCARD", key)
  if count >= max then
    local next = redis.call("ZRANGE", key, count - max, count - max, "WITHSCORES")
    retry = math.max(retry, tonumber(next[2]) + window - now)
  end
end
if retry > 0 then return math.ceil(retry / 1000) end
for i, key in ipairs(KEYS) do
  redis.call("ZADD", key, now, ARGV[1])
  redis.call("PEXPIRE", key, tonumber(ARGV[i * 2 + 1]))
end
return 0
`;

type Env = Record<string, string | undefined>;
type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
type Endpoint = "feedback" | "subscribe";
type Redis = { url: string; token: string };
type Budget = { key: string; max: number; windowMs: number };
type LocalHistory = { hits: number[]; expiresAt: number };
type LimiterOptions = { env?: Env; fetchImpl?: FetchLike; now?: () => number };

function redisConfig(env: Env): Redis | undefined {
  const pairs = [
    [env.KV_REST_API_URL, env.KV_REST_API_TOKEN],
    [env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN],
  ];
  let config: Redis | undefined;
  for (const [rawUrl, rawToken] of pairs) {
    const url = rawUrl?.trim();
    const token = rawToken?.trim();
    if (!url && !token) continue;
    if (!url || !token || !/^https:\/\//i.test(url) || !/^[A-Za-z0-9._~+/-]+=*$/.test(token)) {
      throw new Error("Invalid rate limiter credentials");
    }

    const endpoint = new URL(url);
    if (endpoint.href !== `${endpoint.origin}/`) throw new Error("Invalid rate limiter endpoint");
    config ??= { url: endpoint.origin, token };
  }
  return config;
}

function reserveLocally(history: Map<string, LocalHistory>, budgets: Budget[], now: number): number {
  const buckets = budgets.map(({ key, windowMs }) =>
    (history.get(key)?.hits ?? []).filter((hit) => hit > now - windowMs));
  let retry = 0;
  let newKeys = 0;
  for (const [i, { key, max, windowMs }] of budgets.entries()) {
    if (buckets[i].length >= max) retry = Math.max(retry, buckets[i][0] + windowMs - now);
    if (!history.has(key)) newKeys += 1;
  }
  if (retry > 0) return Math.ceil(retry / 1000);

  if (history.size + newKeys > MAX_LOCAL_KEYS) {
    for (const [key, { expiresAt }] of history) {
      if (expiresAt <= now && !budgets.some((budget) => budget.key === key)) history.delete(key);
    }
    if (history.size + newKeys > MAX_LOCAL_KEYS) return CLIENT_WINDOW_MS / 1000;
  }

  for (const [i, { key, windowMs }] of budgets.entries()) {
    history.set(key, { hits: [...buckets[i], now], expiresAt: now + windowMs });
  }
  return 0;
}

async function reserveInRedis(redis: Redis, budgets: Budget[], fetchImpl: FetchLike): Promise<number> {
  const command = [
    "EVAL", RESERVE, budgets.length, ...budgets.map(({ key }) => key), randomUUID(),
    ...budgets.flatMap(({ max, windowMs }) => [max, windowMs]),
  ];
  const response = await fetchImpl(redis.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    redirect: "error",
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    throw new Error("Rate limiter unavailable");
  }
  const data: { result?: unknown; error?: unknown } | null = await response.json();
  const result = data?.result;
  const maxRetry = Math.max(...budgets.map(({ windowMs }) => windowMs)) / 1000;
  if (!data || typeof data !== "object" || "error" in data || typeof result !== "number" ||
      !Number.isSafeInteger(result) || result < 0 || result > maxRetry) {
    throw new Error("Invalid rate limiter response");
  }
  return result;
}

/** Returns the wait in seconds, or zero when a submission has a reserved slot. */
export function createFormRateLimiter({ env = process.env, fetchImpl = fetch, now = Date.now }: LimiterOptions = {}) {
  const environment = env.VERCEL_TARGET_ENV || env.VERCEL_ENV || "local";
  let redis: Redis | undefined;
  try {
    redis = redisConfig(env);
    if (!redis && (env.VERCEL_ENV === "production" || env.VERCEL_ENV === "preview" ||
        environment === "production" || environment === "preview")) {
      throw new Error("Missing deployed rate limiter credentials");
    }
  } catch {
    return async (_endpoint: Endpoint, _address: string | null): Promise<number> => {
      throw new Error("Rate limiter unavailable");
    };
  }

  const hmacKey = redis?.token ?? randomBytes(32);
  const project = env.VERCEL_PROJECT_ID || "unlock-radar";
  // The hash tag keeps both keys for a feedback reservation in one Redis Cluster slot.
  const namespace = `{unlock-radar:forms:${encodeURIComponent(project)}:${encodeURIComponent(environment)}}`;
  const history = new Map<string, LocalHistory>();

  return async (endpoint: Endpoint, address: string | null): Promise<number> => {
    const client = createHmac("sha256", hmacKey).update(address ?? "unknown").digest("hex");
    const budgets = [{ key: `${namespace}:${endpoint}:${client}`, max: 5, windowMs: CLIENT_WINDOW_MS }];
    if (endpoint === "feedback") budgets.push({ key: `${namespace}:feedback:daily`, max: 50, windowMs: DAILY_WINDOW_MS });
    return redis ? reserveInRedis(redis, budgets, fetchImpl) : reserveLocally(history, budgets, now());
  };
}

export const reserveFormSubmission = createFormRateLimiter();
