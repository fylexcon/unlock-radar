import { isIP } from "node:net";

/** Use Vercel's platform IP header only on Vercel. */
export function clientAddress(request: Request, env: Record<string, string | undefined> = process.env): string | null {
  if (env.VERCEL !== "1") return null;
  const address = request.headers.get("x-vercel-forwarded-for")?.trim();
  if (!address) return null;
  const family = isIP(address);
  if (family === 4) return address;
  if (family === 6 && !address.includes("%")) return new URL(`http://[${address}]`).hostname.slice(1, -1);
  return null;
}
