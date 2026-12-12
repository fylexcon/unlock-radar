import { test } from "node:test";
import assert from "node:assert/strict";
import { demoVideo, parseDemoVideo } from "../lib/demo-video";

test("parseDemoVideo: hidden when unset, blank or not a link", () => {
  for (const raw of [undefined, null, "", "   ", "not a url", 42]) assert.equal(parseDemoVideo(raw), null);
});

test("parseDemoVideo: YouTube share, watch, shorts and embed links become a privacy-mode embed", () => {
  const expected = { provider: "YouTube", embedUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0", watchUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" };
  for (const raw of [
    "https://youtu.be/dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ?si=abc123",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://www.youtube.com/embed/dQw4w9WgXcQ",
    "  https://youtube.com/watch?v=dQw4w9WgXcQ  ",
  ]) assert.deepEqual(parseDemoVideo(raw), expected, raw);
});

test("parseDemoVideo: keeps a YouTube start time", () => {
  assert.equal(parseDemoVideo("https://youtu.be/dQw4w9WgXcQ?t=90")?.embedUrl, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&start=90");
  assert.equal(parseDemoVideo("https://youtu.be/dQw4w9WgXcQ?t=1m30s")?.watchUrl, "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s");
  assert.equal(parseDemoVideo("https://youtu.be/dQw4w9WgXcQ?t=junk")?.embedUrl, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0");
});

test("parseDemoVideo: Loom share and embed links", () => {
  const expected = { provider: "Loom", embedUrl: "https://www.loom.com/embed/0123456789abcdef0123456789abcdef", watchUrl: "https://www.loom.com/share/0123456789abcdef0123456789abcdef" };
  assert.deepEqual(parseDemoVideo("https://www.loom.com/share/0123456789abcdef0123456789abcdef?sid=x"), expected);
  assert.deepEqual(parseDemoVideo("https://loom.com/embed/0123456789abcdef0123456789abcdef"), expected);
  assert.equal(parseDemoVideo("https://www.loom.com/looms/videos"), null);
});

test("parseDemoVideo: X posts are linked, not embedded", () => {
  const expected = { provider: "X", embedUrl: null, watchUrl: "https://x.com/fylexcon/status/1866000000000000000" };
  assert.deepEqual(parseDemoVideo("https://x.com/fylexcon/status/1866000000000000000?s=20"), expected);
  assert.deepEqual(parseDemoVideo("https://twitter.com/fylexcon/status/1866000000000000000"), expected);
  assert.equal(parseDemoVideo("https://x.com/fylexcon"), null);
});

test("parseDemoVideo: rejects other hosts, http and malformed IDs", () => {
  for (const raw of [
    "http://youtu.be/dQw4w9WgXcQ",
    "https://youtu.be/short",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ%22onload",
    "https://evil.example/watch?v=dQw4w9WgXcQ",
    "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
    "https://user:pass@youtu.be/dQw4w9WgXcQ",
    "javascript:alert(1)",
    "https://vimeo.com/123456",
  ]) assert.equal(parseDemoVideo(raw), null, raw);
});

test("demoVideo: the DEMO_VIDEO_URL environment variable wins over the value in code", () => {
  assert.equal(demoVideo(null, {}), null);
  assert.equal(demoVideo("", { DEMO_VIDEO_URL: "  " }), null);
  assert.equal(demoVideo("https://youtu.be/dQw4w9WgXcQ", {})?.provider, "YouTube");
  assert.equal(demoVideo("https://youtu.be/dQw4w9WgXcQ", { DEMO_VIDEO_URL: "https://www.loom.com/share/0123456789abcdef0123456789abcdef" })?.provider, "Loom");
});
