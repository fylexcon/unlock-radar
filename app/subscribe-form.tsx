"use client";

import { useState } from "react";
import { formError } from "./form-response";

type Phase = "idle" | "sending" | "done" | "error";

export function SubscribeForm({ enabled }: { enabled: boolean }) {
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [note, setNote] = useState("");

  if (!enabled) {
    return (
      <div className="feedback-card feedback-soon" role="status">
        <strong>Email alerts open soon.</strong>
        <p>Until then, the live radar shows every warning as soon as the worker finds it.</p>
      </div>
    );
  }

  if (phase === "done") {
    return (
      <div className="feedback-card" role="status" aria-live="polite">
        <strong>Signup saved.</strong>
        <p>{note}</p>
      </div>
    );
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!consent) {
      setPhase("error");
      setNote("Tick the box to agree to receive emails.");
      return;
    }
    setPhase("sending");
    setNote("");
    try {
      const response = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, consent, website }),
      });
      const body: { ok?: boolean; message?: string } = await response.json().catch(() => ({}));
      if (response.ok && body.ok) {
        setNote(body.message ?? "Your signup is pending. No confirmation email was sent.");
        setPhase("done");
        return;
      }
      setPhase("error");
      setNote(formError(response, body.message, "Signup could not be saved."));
    } catch {
      setPhase("error");
      setNote("Signup could not be saved. Check your connection and try again.");
    }
  }

  return (
    <form className="feedback-card" onSubmit={submit} noValidate>
      <label className="feedback-label" htmlFor="subscribe-email">Email</label>
      <div className="subscribe-row">
        <input
          id="subscribe-email"
          className="text-input"
          type="email"
          required
          autoComplete="email"
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
        />
        <button className="button button-small" type="submit" disabled={phase === "sending"}>
          {phase === "sending" ? "Adding…" : "Join the list"}
        </button>
      </div>
      <label className="consent">
        <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
        <span>I agree to receive Unlock Radar alerts and product updates when available. My address is saved as pending with Resend.</span>
      </label>
      <div className="honeypot" aria-hidden="true">
        <label htmlFor="subscribe-website">Website</label>
        <input id="subscribe-website" tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} />
      </div>
      {phase === "error" && <p className="feedback-error" role="alert">{note}</p>}
    </form>
  );
}
