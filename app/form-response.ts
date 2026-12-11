export function formError(response: Response, message: string | undefined, fallback: string): string {
  const retryAfter = response.headers.get("Retry-After");
  if (!retryAfter || !/^\d+$/.test(retryAfter)) return message ?? fallback;
  const seconds = Number(retryAfter);
  if (!Number.isSafeInteger(seconds) || seconds < 1) return message ?? fallback;
  const unit = seconds >= 3600 ? "hour" : seconds >= 60 ? "minute" : "second";
  const amount = Math.ceil(seconds / { hour: 3600, minute: 60, second: 1 }[unit]);
  const delay = `${amount} ${unit}${amount === 1 ? "" : "s"}`;
  return `${message ?? fallback} You can retry in about ${delay}.`;
}
