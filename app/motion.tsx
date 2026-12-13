"use client";

import { useEffect } from "react";

// Motion is opt-in: the inline script in the root layout adds `motion` to <html>
// only when JavaScript runs and the visitor has not asked for reduced motion.
// Without it, every element below renders in its final state.
function motionAllowed(): boolean {
  if (typeof window === "undefined") return false;
  if (!document.documentElement.classList.contains("motion")) return false;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const REVEAL_SELECTORS = [
  ".stats-band .landing-stats > div",
  ".landing-section > h2",
  ".demo-grid > *",
  ".feedback-section > *",
  ".process-grid > li",
  ".proof-band",
  ".data-grid > article",
  ".faq-section details",
  ".footer-grid > *",
  ".footer-legal",
  ".radar-board .health-details",
  ".radar-board .replay-panel",
  ".radar-board .feed-title",
  ".radar-board .updates-panel",
  ".radar-board .policy-card",
  ".radar-board .footer-note",
  ".doc-page > :not(.status-grid, .changelog)",
  ".status-card",
  ".changelog > li",
].join(",");

const STAGGER_MS = 100;
const MAX_STAGGER_STEPS = 6;
const REVEAL_MS = 820;

function documentOrder(a: Element, b: Element): number {
  return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

/** Reveals sections and cards once as they scroll into view. */
export function MotionController() {
  useEffect(() => {
    if (!motionAllowed() || !("IntersectionObserver" in window)) return;

    const viewport = window.innerHeight;
    // Only hide what is still below the fold, so nothing already on screen
    // flickers. querySelectorAll is in document order, so a parent is marked
    // before its children and nested reveals are skipped.
    const pending: HTMLElement[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(REVEAL_SELECTORS)) {
      if (el.parentElement?.closest("[data-reveal]")) continue;
      if (el.getBoundingClientRect().top <= viewport * 0.94) continue;
      el.dataset.reveal = "hidden";
      pending.push(el);
    }
    if (pending.length === 0) return;

    const timers = new Set<number>();
    const finish = (el: HTMLElement) => {
      delete el.dataset.reveal;
      el.style.removeProperty("--reveal-delay");
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const entering = entries
          .filter((entry) => entry.isIntersecting)
          .map((entry) => entry.target as HTMLElement)
          .sort(documentOrder);
        entering.forEach((el, index) => {
          observer.unobserve(el);
          const delay = Math.min(index, MAX_STAGGER_STEPS) * STAGGER_MS;
          el.style.setProperty("--reveal-delay", `${delay}ms`);
          el.dataset.reveal = "shown";
          const timer = window.setTimeout(() => {
            timers.delete(timer);
            finish(el);
          }, delay + REVEAL_MS + 80);
          timers.add(timer);
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0 },
    );

    for (const el of pending) observer.observe(el);

    return () => {
      observer.disconnect();
      timers.forEach((timer) => window.clearTimeout(timer));
      pending.forEach(finish);
    };
  }, []);

  return null;
}
