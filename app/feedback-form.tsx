"use client";

import { useState } from "react";
import { formError } from "./form-response";

type Phase = "idle" | "sending" | "sent" | "error";

export function FeedbackForm({ enabled, page }: { enabled: boolean; page: string }) {
  const [rating, setRating] = useState(0);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [note, setNote] = useState("");

  if (!enabled) {
    return (
      <div className="feedback-card feedback-soon" role="status">
        <strong>Feedback opens soon.</strong>
        <p>The feedback inbox is not connected yet. Check back shortly.</p>
      </div>
    );
  }

  if (phase === "sent") {
    return (
      <div className="feedback-card" role="status" aria-live="polite">
        <strong>Thanks for the feedback.</strong>
        <p>It goes straight to the team by email.</p>
      </div>
    );
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (rating < 1) {
      setPhase("error");
      setNote("Choose a rating from 1 to 5.");
      return;
    }
    setPhase("sending");
    setNote("");
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, message, email, page, website }),
      });
      const body: { ok?: boolean; message?: string } = await response.json().catch(() => ({}));
      if (response.ok && body.ok) {
        setPhase("sent");
        return;
      }
      setPhase("error");
      setNote(formError(response, body.message, "Feedback could not be sent."));
    } catch {
      setPhase("error");
      setNote("Feedback could not be sent. Check your connection and try again.");
    }
  }

  return (
    <form className="feedback-card" onSubmit={submit} noValidate>
      <fieldset className="rating-group">
        <legend>How useful is Unlock Radar?</legend>
        <div className="rating-options">
          {[1, 2, 3, 4, 5].map((value) => (
            <label key={value} className={value <= rating ? "rating-on" : undefined}>
              <input type="radio" name="rating" value={value} checked={rating === value} onChange={() => setRating(value)} />
              <span aria-hidden="true">★</span>
              <span className="sr-only">{value} out of 5</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="feedback-label" htmlFor="feedback-message">Message</label>
      <textarea
        id="feedback-message"
        required
        minLength={3}
        maxLength={2000}
        rows={4}
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        placeholder="What worked, what was confusing, or which token should we watch?"
      />
      <label className="feedback-label" htmlFor="feedback-email">Email <span className="optional">(optional, only if you want a reply)</span></label>
      <input
        id="feedback-email"
        className="text-input"
        type="email"
        autoComplete="email"
        maxLength={254}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder="you@example.com"
      />
      <div className="honeypot" aria-hidden="true">
        <label htmlFor="feedback-website">Website</label>
        <input id="feedback-website" tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} />
      </div>
      <div className="feedback-actions">
        <button className="button button-small" type="submit" disabled={phase === "sending"}>
          {phase === "sending" ? "Sending…" : "Send feedback"}
        </button>
        <small>Your message is emailed to the team through Resend. Add an email only if you want a reply; it is used for nothing else.</small>
      </div>
      {phase === "error" && <p className="feedback-error" role="alert">{note}</p>}
    </form>
  );
}
