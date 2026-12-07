import { createElement, Fragment } from "react";
import { DOSSIER_BASE_STYLESHEET_NODE } from "./dossier-styles.ts";

const GRIDLOCK_CONSOLE_WIDGET_STYLESHEET = `@layer gridlock-widgets {
  :where(.gridlock-console-widget) {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    min-inline-size: 0;
  }
  :where(.gridlock-console-widget) :where(.gridlock-repair-header) {
    margin-block-end: 0;
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-form) {
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    padding-block-end: 1.25rem;
    border-block-end: 1px solid var(--gridlock-border);
    min-inline-size: 0;
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-label) {
    font-family: var(--gridlock-font-sans);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--gridlock-muted);
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-input-row) {
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    gap: 0.55rem;
    min-inline-size: 0;
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-input) {
    flex: 1 1 14rem;
    min-inline-size: 0;
    inline-size: 100%;
    min-block-size: 2.35rem;
    padding-block: 0.45rem;
    padding-inline: 0.75rem;
    border: 1px solid var(--gridlock-border-strong);
    border-radius: var(--gridlock-radius);
    background-color: var(--gridlock-paper);
    color: var(--gridlock-ink);
    font-family: var(--gridlock-font-sans);
    font-size: 0.9375rem;
    line-height: 1.4;
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-input:disabled) {
    opacity: 0.56;
    cursor: not-allowed;
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-actions) {
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    gap: 0.5rem;
    min-inline-size: 0;
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-controls) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem 0.9rem;
    min-inline-size: 0;
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-counter) {
    font-family: var(--gridlock-font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 0.75rem;
    color: var(--gridlock-muted);
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-counter[data-over-limit="true"]) {
    color: var(--gridlock-accent-ink);
    font-weight: 700;
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-meta) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.65rem;
    min-inline-size: 0;
    font-family: var(--gridlock-font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 0.75rem;
    color: var(--gridlock-muted);
    overflow-wrap: anywhere;
  }
  :where(.gridlock-console-widget) :where(.gridlock-banner) {
    margin-block-end: 0;
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-starters) {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    min-inline-size: 0;
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-starters-heading) {
    font-family: var(--gridlock-font-sans);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--gridlock-muted);
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-starter-list) {
    display: flex;
    flex-wrap: wrap;
    gap: 0.55rem;
    min-inline-size: 0;
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-starter-chip) {
    display: inline-flex;
    align-items: center;
    min-block-size: 2rem;
    min-inline-size: 1.5rem;
    max-inline-size: 100%;
    padding-block: 0.35rem;
    padding-inline: 0.75rem;
    border: 1px solid var(--gridlock-border-strong);
    border-radius: var(--gridlock-radius);
    background-color: var(--gridlock-card);
    color: var(--gridlock-ink);
    font-family: var(--gridlock-font-sans);
    font-size: 0.8125rem;
    line-height: 1.35;
    text-align: start;
    cursor: pointer;
    overflow-wrap: anywhere;
    transition: border-color 280ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-starter-chip:hover:not(:disabled)) {
    border-color: var(--gridlock-accent-ink);
  }
  :where(.gridlock-console-widget) :where(.gridlock-console-starter-chip:disabled) {
    opacity: 0.48;
    cursor: not-allowed;
  }
  @media (pointer: coarse) {
    :where(.gridlock-console-widget) :where(.gridlock-console-input, .gridlock-console-starter-chip) {
      min-block-size: 2.75rem;
      min-inline-size: 2.75rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    :where(.gridlock-console-widget) :where(.gridlock-console-starter-chip) {
      transition: none;
    }
  }
}`;

export const CONSOLE_WIDGET_STYLESHEET_NODE = createElement(
  Fragment,
  null,
  DOSSIER_BASE_STYLESHEET_NODE,
  createElement(
    "style",
    { href: "gridlock-console-widget", precedence: "default" },
    GRIDLOCK_CONSOLE_WIDGET_STYLESHEET
  )
);
