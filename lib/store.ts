import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Feed } from "./types";

const directory = path.join(process.cwd(), ".radar");
const filename = path.join(directory, "feed.json");

function supabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url && !key) return;
  if (!url || !key) throw new Error("Set both Supabase variables to use the hosted feed.");
  return {
    url: url.replace(/\/$/, ""),
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
  };
}

export async function storedFeed(): Promise<Feed | undefined> {
  const remote = supabase();
  if (remote) {
    const response = await fetch(
      `${remote.url}/rest/v1/radar_feed?id=eq.current&select=payload`,
      { headers: remote.headers, cache: "no-store", signal: AbortSignal.timeout(7000) },
    );
    if (!response.ok) throw new Error(`Feed storage read failed (HTTP ${response.status}).`);
    const rows: { payload: Feed }[] = await response.json();
    return rows[0]?.payload;
  }
  const publicFeedUrl = process.env.RADAR_FEED_URL;
  if (publicFeedUrl) {
    const token = process.env.RADAR_FEED_AUTH_TOKEN?.trim();
    const response = await fetch(publicFeedUrl, {
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) throw new Error(`Public feed returned HTTP ${response.status}.`);
    return await response.json() as Feed;
  }

  try {
    return JSON.parse(await readFile(filename, "utf8")) as Feed;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

export async function saveFeed(feed: Feed) {
  const remote = supabase();
  if (remote) {
    const response = await fetch(`${remote.url}/rest/v1/rpc/publish_radar_feed`, {
      method: "POST",
      headers: remote.headers,
      body: JSON.stringify({ snapshot: feed }),
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) throw new Error(`Feed storage write failed (HTTP ${response.status}).`);
    return;
  }

  await mkdir(directory, { recursive: true });
  const temporary = path.join(directory, `feed-${randomUUID()}.tmp`);
  await writeFile(temporary, JSON.stringify(feed, null, 2) + "\n", "utf8");
  await rename(temporary, filename);
}
