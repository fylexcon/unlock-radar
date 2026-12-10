import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Feed } from "./types";

const directory = path.join(process.cwd(), ".radar");
const filename = path.join(directory, "feed.json");

export type FeedRequest = {
  url: string;
  headers?: Record<string, string>;
};

const ALLOWED_FEED_HOSTS = new Set(["raw.githubusercontent.com", "api.github.com"]);
const RAW_GITHUB_PATH_RE = /^\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/;
const API_GITHUB_CONTENTS_PATH_RE = /^\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/;

function extractRawPath(trimmedUrl: string): string {
  if (!/^https:\/\//i.test(trimmedUrl)) {
    throw new Error("RADAR_FEED_URL must use https://.");
  }
  const withoutScheme = trimmedUrl.slice("https://".length);
  const pathStart = withoutScheme.search(/[/\\?#]/);
  if (pathStart === -1) return "";
  const ch = withoutScheme[pathStart];
  if (ch === "?" || ch === "#") return "";
  return withoutScheme.slice(pathStart).split(/[?#]/, 1)[0];
}

function assertSafePath(rawPath: string, normalizedPathname: string): void {
  for (const candidate of [rawPath, normalizedPathname]) {
    const segments = candidate.split(/[/\\]/);
    for (const seg of segments) {
      if (seg === "." || seg === "..") {
        throw new Error("RADAR_FEED_URL must not contain path traversal segments.");
      }
      let decoded: string;
      try {
        decoded = decodeURIComponent(seg);
      } catch {
        throw new Error("RADAR_FEED_URL contains malformed percent-encoding.");
      }
      if (
        decoded === "." ||
        decoded === ".." ||
        decoded.includes("/") ||
        decoded.includes("\\")
      ) {
        throw new Error("RADAR_FEED_URL must not contain path traversal segments.");
      }
    }
  }
}

export function resolveFeedRequest(rawUrl: string, token?: string): FeedRequest {
  const trimmedUrl = rawUrl.trim();
  const trimmedToken = token?.trim() ?? "";

  let parsed: URL;
  try {
    parsed = new URL(trimmedUrl);
  } catch {
    throw new Error("RADAR_FEED_URL must be a valid URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("RADAR_FEED_URL must use https:.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("RADAR_FEED_URL must not include embedded credentials.");
  }
  if (parsed.port) {
    throw new Error("RADAR_FEED_URL must not specify an explicit port.");
  }
  if (!ALLOWED_FEED_HOSTS.has(parsed.hostname)) {
    throw new Error(`RADAR_FEED_URL host "${parsed.hostname}" is not allowed.`);
  }

  const rawPath = extractRawPath(trimmedUrl);
  assertSafePath(rawPath, parsed.pathname);

  if (parsed.hostname === "raw.githubusercontent.com") {
    if (parsed.search || parsed.hash) {
      throw new Error(
        "raw.githubusercontent.com feed URL must not include query parameters or fragments.",
      );
    }
    const rawMatch = parsed.pathname.match(RAW_GITHUB_PATH_RE);
    if (!rawMatch) {
      throw new Error(
        "raw.githubusercontent.com feed URL must match /<owner>/<repo>/<ref>/<path>.",
      );
    }
    const [, owner, repo, ref, filePath] = rawMatch;
    const fileSegments = filePath.split("/");
    if (fileSegments.some((segment) => segment.length === 0)) {
      throw new Error(
        "raw.githubusercontent.com feed URL contains an invalid empty path segment.",
      );
    }

    if (trimmedToken) {
      const cleanPath = fileSegments
        .map((segment) => encodeURIComponent(decodeURIComponent(segment)))
        .join("/");
      return {
        url: `https://api.github.com/repos/${encodeURIComponent(decodeURIComponent(owner))}/${encodeURIComponent(decodeURIComponent(repo))}/contents/${cleanPath}?ref=${encodeURIComponent(decodeURIComponent(ref))}`,
        headers: {
          Authorization: `Bearer ${trimmedToken}`,
          Accept: "application/vnd.github.raw+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "unlock-radar",
        },
      };
    }

    return { url: parsed.toString() };
  }

  if (parsed.hash) {
    throw new Error("api.github.com feed URL must not include a URL fragment.");
  }
  const contentsMatch = parsed.pathname.match(API_GITHUB_CONTENTS_PATH_RE);
  if (!contentsMatch) {
    throw new Error(
      "api.github.com feed URL must target the /repos/<owner>/<repo>/contents/<path> endpoint.",
    );
  }
  if (contentsMatch[3].split("/").some((segment) => segment.length === 0)) {
    throw new Error("api.github.com feed URL contains an invalid empty path segment.");
  }

  return {
    url: parsed.toString(),
    headers: {
      Accept: "application/vnd.github.raw+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "unlock-radar",
      ...(trimmedToken ? { Authorization: `Bearer ${trimmedToken}` } : {}),
    },
  };
}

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

export async function storedFeed(
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<Feed | undefined> {
  const remote = supabase();
  if (remote) {
    const response = await fetchImpl(
      `${remote.url}/rest/v1/radar_feed?id=eq.current&select=payload`,
      { headers: remote.headers, cache: "no-store", signal: AbortSignal.timeout(7000) },
    );
    if (!response.ok) throw new Error(`Feed storage read failed (HTTP ${response.status}).`);
    const rows: { payload: Feed }[] = await response.json();
    return rows[0]?.payload;
  }

  const publicFeedUrl = process.env.RADAR_FEED_URL;
  if (publicFeedUrl) {
    const request = resolveFeedRequest(publicFeedUrl, process.env.RADAR_FEED_AUTH_TOKEN);
    const response = await fetchImpl(request.url, {
      ...(request.headers ? { headers: request.headers } : {}),
      redirect: "manual",
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(7000),
    });
    if (response.status >= 300 && response.status < 400) {
      throw new Error(`Public feed rejected redirect (HTTP ${response.status}).`);
    }
    if (!response.ok) throw new Error(`Public feed returned HTTP ${response.status}.`);
    return (await response.json()) as Feed;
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
