import assert from "node:assert/strict";
import { test } from "node:test";
import { formError } from "../app/form-response";

test("form errors show the server retry window", () => {
  const response = new Response(null, { status: 429, headers: { "Retry-After": "61" } });
  assert.equal(formError(response, "Too many messages.", "Could not send."),
    "Too many messages. You can retry in about 2 minutes.");
  const dailyCap = new Response(null, { status: 429, headers: { "Retry-After": "86400" } });
  assert.equal(formError(dailyCap, undefined, "Could not send."), "Could not send. You can retry in about 24 hours.");
});

test("form errors preserve the supplied message or fallback when the retry window is invalid", () => {
  const response = new Response(null, { status: 503, headers: { "Retry-After": "unknown" } });
  assert.equal(formError(response, "Temporarily unavailable.", "Could not send."), "Temporarily unavailable.");
  assert.equal(formError(response, undefined, "Could not send."), "Could not send.");
});
