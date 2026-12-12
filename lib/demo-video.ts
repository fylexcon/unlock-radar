// Demo video slot. Accepts a YouTube, Loom or X link exactly as copied from the share button and
// returns what the page needs, or null so the slot stays hidden. Only https links on those hosts pass.

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "youtube-nocookie.com", "www.youtube-nocookie.com"]);
const LOOM_HOSTS = new Set(["loom.com", "www.loom.com"]);
const X_HOSTS = new Set(["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

/** "90", "90s", "1m30s" or "1h2m3s" to whole seconds; anything else to 0. */
function startSeconds(raw: string | null): number {
  if (!raw) return 0;
  if (/^\d+$/.test(raw)) return Number(raw);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw);
  if (!m || !m[0]) return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

export type DemoVideo = { provider: "YouTube" | "Loom" | "X"; embedUrl: string | null; watchUrl: string };

/**
 * Paste the YouTube, Loom or X link here, or set DEMO_VIDEO_URL in Vercel and redeploy (the
 * environment variable wins). The landing slot stays hidden until a valid link is set.
 */
export const DEMO_VIDEO_URL: string | null = null;

export function parseDemoVideo(raw: unknown): DemoVideo | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);

  if (YOUTUBE_HOSTS.has(host)) {
    let id: string | null | undefined = null;
    if (host === "youtu.be") id = parts[0];
    else if (parts[0] === "watch") id = url.searchParams.get("v");
    else if (["embed", "shorts", "live"].includes(parts[0])) id = parts[1];
    if (!id || !YOUTUBE_ID.test(id)) return null;
    const start = startSeconds(url.searchParams.get("t") ?? url.searchParams.get("start"));
    return {
      provider: "YouTube",
      embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0${start ? `&start=${start}` : ""}`,
      watchUrl: `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}s` : ""}`,
    };
  }

  if (LOOM_HOSTS.has(host)) {
    const [kind, id] = parts;
    if ((kind !== "share" && kind !== "embed") || !/^[A-Za-z0-9]{10,64}$/.test(id ?? "")) return null;
    return { provider: "Loom", embedUrl: `https://www.loom.com/embed/${id}`, watchUrl: `https://www.loom.com/share/${id}` };
  }

  if (X_HOSTS.has(host)) {
    const [user, kind, id] = parts;
    if (kind !== "status" || !/^[A-Za-z0-9_]{1,15}$/.test(user ?? "") || !/^\d{5,25}$/.test(id ?? "")) return null;
    // X needs its own script to embed a video, so the page links to the post instead.
    return { provider: "X", embedUrl: null, watchUrl: `https://x.com/${user}/status/${id}` };
  }

  return null;
}

/** The live link: the DEMO_VIDEO_URL environment variable wins over the value written in code. */
export function demoVideo(codeValue: string | null | undefined = DEMO_VIDEO_URL, env: Record<string, string | undefined> = process.env): DemoVideo | null {
  const fromEnv = typeof env.DEMO_VIDEO_URL === "string" ? env.DEMO_VIDEO_URL.trim() : "";
  return parseDemoVideo(fromEnv || codeValue);
}
