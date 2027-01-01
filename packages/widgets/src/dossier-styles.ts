import { createElement } from "react";

const GRIDLOCK_DOSSIER_BASE_STYLESHEET = `@layer base, gridlock-widgets;
@layer gridlock-widgets {
  :where(.gridlock-dossier-surface, .gridlock-timeline-stage:not(.gridlock-dossier-surface *)) {
    --gridlock-paper: var(--paper, var(--background, var(--atlas-paper, #f4efe6)));
    --gridlock-ink: var(--ink, var(--foreground, var(--atlas-ink, #22272d)));
    --gridlock-card: color-mix(in oklab, var(--gridlock-paper) 92%, var(--gridlock-ink));
    --gridlock-surface-hover: color-mix(in oklab, var(--gridlock-paper) 86%, var(--gridlock-ink));
    --gridlock-muted: color-mix(in oklab, var(--gridlock-ink) 68%, var(--gridlock-paper));
    --gridlock-border: color-mix(in oklab, var(--gridlock-ink) 11%, transparent);
    --gridlock-border-strong: color-mix(in oklab, var(--gridlock-ink) 52%, transparent);
    --gridlock-accent: var(--brand-signal, var(--signal-coral, #e06d53));
    --gridlock-accent-ink: var(--accent-ink, light-dark(#a63a1f, var(--brand-signal, var(--signal-coral, #e06d53))));
    --gridlock-hover-ink: var(--primary-hover-foreground, var(--atlas-ink, #22272d));
    --gridlock-radius: var(--plate-radius, 0px);
    --gridlock-ctrl-radius: var(--ctrl-radius, 2px);
    --gridlock-ctrl-h: var(--ctrl-h, 2.125rem);
    --gridlock-overlay-surface: var(--overlay-surface, rgb(244 239 230 / 96%));
    --gridlock-overlay-edge: var(--overlay-edge, rgb(34 39 45 / 16%));
    --gridlock-overlay-shadow: var(--overlay-shadow, 0 20px 44px -14px rgb(30 37 45 / 16%), 0 2px 6px rgb(30 37 45 / 6%));
    --gridlock-overlay-backdrop: var(--overlay-backdrop, rgb(30 37 45 / 34%));
    --gridlock-font-display: var(--font-display, "Tinos", Georgia, serif);
    --gridlock-font-serif: var(--font-serif, "Tinos", Georgia, serif);
    --gridlock-font-sans: var(--font-sans, "Inter", ui-sans-serif, system-ui, sans-serif);
    --gridlock-font-label: var(--font-label, "IBM Plex Mono", ui-monospace, SFMono-Regular, monospace);
    --gridlock-font-mono: var(--font-mono, "IBM Plex Mono", ui-monospace, SFMono-Regular, monospace);
    color: var(--gridlock-ink); font-family: var(--gridlock-font-sans); font-size-adjust: from-font; line-height: 1.5; container-type: inline-size;
  }
  :where(.gridlock-dossier-surface) {
    background-color: var(--gridlock-paper); border: 1px solid var(--gridlock-border-strong); border-radius: var(--gridlock-radius); box-shadow: none;
    padding: clamp(1.25rem, 1rem + 1.5cqi, 2rem); accent-color: var(--gridlock-accent); caret-color: var(--gridlock-accent); scrollbar-color: var(--gridlock-muted) transparent;
  }
  :where(.gridlock-dossier-surface[data-gridlock-density="compact"]) {
    padding: clamp(0.95rem, 0.85rem + 1cqi, 1.35rem);
  }
  .gridlock-dossier-surface[data-gridlock-theme="diurnal"] {
    color-scheme: only light;
    --paper: var(--atlas-paper, #f4efe6);
    --ink: var(--atlas-ink, #22272d);
    --gridlock-paper: var(--paper);
    --gridlock-ink: var(--ink);
    --gridlock-card: var(--atlas-paper-recessed, var(--muted, #ece7dd));
    --gridlock-surface-hover: var(--atlas-mist, #e8e5dc);
    --gridlock-muted: var(--atlas-charcoal, var(--atlas-muted-ink, #4e555c));
    --gridlock-border: rgb(34 39 45 / 11%);
    --gridlock-border-strong: rgb(34 39 45 / 52%);
    --gridlock-accent-ink: #a63a1f;
    --gridlock-hover-ink: var(--primary-hover-foreground, var(--atlas-ink, #22272d));
    --gridlock-overlay-surface: var(--overlay-surface, rgb(244 239 230 / 96%));
    --gridlock-overlay-edge: var(--overlay-edge, rgb(34 39 45 / 16%));
    --gridlock-overlay-shadow: var(--overlay-shadow, 0 20px 44px -14px rgb(30 37 45 / 16%), 0 2px 6px rgb(30 37 45 / 6%));
    --gridlock-overlay-backdrop: var(--overlay-backdrop, rgb(30 37 45 / 34%));
    --relief-sky-mid: #6e7c87;
    --relief-coral-mid: #e06d53;
    background-color: var(--gridlock-paper);
    color: var(--gridlock-ink);
    accent-color: var(--gridlock-accent);
    caret-color: var(--gridlock-accent);
  }
  .gridlock-dossier-surface[data-gridlock-theme="nocturnal"] {
    color-scheme: only dark;
  }
  .gridlock-dossier-surface[data-gridlock-theme="nocturnal"],
  :where(.dark) :where(.gridlock-dossier-surface[data-gridlock-theme="inherit"]) {
    --paper: var(--background, var(--estuary-deep, #1e252d));
    --ink: var(--atlas-paper, #f4efe6);
    --gridlock-paper: var(--paper);
    --gridlock-ink: var(--ink);
    --gridlock-card: var(--card, var(--estuary-base, #242c35));
    --gridlock-surface-hover: var(--estuary-elevated, #35404d);
    --gridlock-muted: var(--muted-foreground, #aeb6be);
    --gridlock-border: rgb(244 239 230 / 11%);
    --gridlock-border-strong: rgb(244 239 230 / 45%);
    --gridlock-accent-ink: var(--gridlock-accent);
    --gridlock-hover-ink: var(--primary-hover-foreground, var(--estuary-deep, #1e252d));
    --gridlock-overlay-surface: var(--overlay-surface, rgb(44 53 64 / 96%));
    --gridlock-overlay-edge: var(--overlay-edge, rgb(244 239 230 / 18%));
    --gridlock-overlay-shadow: var(--overlay-shadow, 0 24px 56px -12px rgb(12 17 23 / 56%), 0 2px 8px rgb(12 17 23 / 28%));
    --gridlock-overlay-backdrop: var(--overlay-backdrop, rgb(16 22 29 / 60%));
    --relief-sky-mid: #6e88a1;
    --relief-coral-mid: #e06d53;
    background-color: var(--gridlock-paper);
    color: var(--gridlock-ink);
    accent-color: var(--gridlock-accent);
    caret-color: var(--gridlock-accent);
  }
  :where([data-surface-mode="operate"]) :where(.gridlock-dossier-surface),
  :where(.gridlock-dossier-surface[data-surface-mode="operate"]) {
    --gridlock-radius: var(--plate-radius, 6px);
    --gridlock-ctrl-radius: var(--ctrl-radius, 4px);
    --gridlock-ctrl-h: var(--ctrl-h, 2rem);
  }
  [data-surface-mode="operate"] .gridlock-dossier-surface[data-gridlock-theme="nocturnal"],
  .gridlock-dossier-surface[data-surface-mode="operate"][data-gridlock-theme="nocturnal"],
  :where(.dark) :where([data-surface-mode="operate"]) :where(.gridlock-dossier-surface[data-gridlock-theme="inherit"]),
  :where([data-surface-mode="operate"]) :where(.dark) :where(.gridlock-dossier-surface[data-gridlock-theme="inherit"]),
  :where(.dark) :where(.gridlock-dossier-surface[data-surface-mode="operate"][data-gridlock-theme="inherit"]) {
    --paper: var(--card, var(--estuary-base, #242c35));
    --gridlock-paper: var(--paper);
    --gridlock-card: var(--estuary-ridge, #2c3540);
    --gridlock-surface-hover: var(--estuary-elevated, #35404d);
  }
  :where(.gridlock-dossier-surface) ::selection { background-color: var(--gridlock-ink); color: var(--gridlock-paper); }
  :where(.gridlock-dossier-surface :is(h2, h3, h4, p, dl, dd, ol, figure)) { margin: 0; }
  :where(.gridlock-dossier-surface :is(h2, h3)) { font-family: var(--gridlock-font-display); font-weight: 400; font-synthesis-weight: none; font-size-adjust: cap-height from-font; }
  :where(.gridlock-dossier-surface h4) { font-family: var(--gridlock-font-sans); font-weight: 600; }
  :where(:is(.gridlock-dossier-surface, .gridlock-timeline-stage) code) { font-family: var(--gridlock-font-mono); font-size-adjust: from-font; font-variant-numeric: tabular-nums; font-size: max(0.75rem, 0.875em); }
  :where(.gridlock-dossier-surface a) { text-underline-offset: 0.2em; }
  :where(.gridlock-repair-header) { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 1rem; padding-block-end: 1.35rem; margin-block-end: 1.75rem; border-block-end: 1px solid var(--gridlock-border); }
  :where(.gridlock-title-block) { display: flex; flex-direction: column; gap: 0.5rem; min-inline-size: 0; max-inline-size: 100%; }
  :where(.gridlock-dossier-title) { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; font-family: var(--gridlock-font-display); font-size: clamp(1.35rem, 1.15rem + 0.55cqi, 1.65rem); font-weight: 400; letter-spacing: -0.01em; line-height: 1.18; font-synthesis-weight: none; overflow-wrap: anywhere; }
  :where([data-surface-mode="operate"]) :where(.gridlock-dossier-surface) :is(h2, h3, .gridlock-dossier-title),
  :where(.gridlock-dossier-surface[data-surface-mode="operate"]) :is(h2, h3, .gridlock-dossier-title) {
    font-family: var(--gridlock-font-sans);
    font-weight: 500;
    letter-spacing: -0.015em;
    line-height: 1.25;
    font-size: clamp(0.875rem, 0.875rem + 0.15cqi, 0.9375rem);
    font-size-adjust: from-font;
  }
  :where(.gridlock-connector-chip) { display: inline-flex; align-items: center; max-inline-size: 100%; padding-block: 0.2rem; padding-inline: 0.5rem; border: 1px solid var(--gridlock-border-strong); border-radius: var(--gridlock-ctrl-radius); background-color: var(--gridlock-card); font-size: 0.75rem; font-weight: 600; letter-spacing: 0.02em; overflow-wrap: anywhere; }
  :where(.gridlock-title-rule) { block-size: 2px; inline-size: 2.75rem; background-color: var(--gridlock-ink); }
  :where(.gridlock-header-controls) { display: flex; flex-wrap: wrap; align-items: center; gap: 0.625rem; }
  :where(.gridlock-scorecard-section) { display: flex; flex-direction: column; gap: 1.75rem; }
  :where(.gridlock-headline-stats) { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); gap: 1.25rem 2rem; }
  :where(.gridlock-headline-stat) { display: flex; flex-direction: column; gap: 0.35rem; min-inline-size: 0; }
  @container (width >= 42em) {
    :where(.gridlock-headline-stat + .gridlock-headline-stat) { padding-inline-start: 1.75rem; border-inline-start: 1px solid var(--gridlock-border); }
  }
  :where(.gridlock-headline-stat dt) { font-family: var(--gridlock-font-label); font-size: 0.75rem; font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; color: var(--gridlock-muted); }
  :where(.gridlock-kpi-value) { display: block; contain: layout style; font-family: var(--gridlock-font-sans); font-size-adjust: cap-height from-font; font-size: clamp(2rem, 1.65rem + 1.1vw, 2.75rem); font-weight: 600; letter-spacing: -0.02em; line-height: 1.08; font-variant-numeric: tabular-nums; color: var(--gridlock-ink); }
  :where(.gridlock-dossier-surface[data-gridlock-density="compact"], .gridlock-dossier-surface .gridlock-dossier-surface:not([data-gridlock-density="comfortable"])) :where(.gridlock-kpi-value) {
    font-size: clamp(1.375rem, 1.2rem + 0.65vw, 1.75rem);
    line-height: 1.08;
  }
  :where(.gridlock-kpi-sub) { display: block; margin-block-start: 0.25rem; font-family: var(--gridlock-font-mono); font-size: 0.75rem; color: var(--gridlock-muted); overflow-wrap: anywhere; }
  :where(.gridlock-inline-meta) { display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem 0.65rem; min-inline-size: 0; max-inline-size: 100%; font-family: var(--gridlock-font-mono); font-variant-numeric: tabular-nums; font-size: 0.75rem; color: var(--gridlock-muted); overflow-wrap: anywhere; }
  :where(.gridlock-citations-row) { display: flex; flex-wrap: wrap; align-items: center; gap: 0.55rem 0.9rem; padding-block-start: 0.15rem; }
  :where(.gridlock-citation-item) { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; max-inline-size: 100%; }
  :where(.gridlock-citation-link) {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    min-block-size: 1.875rem;
    min-inline-size: 1.5rem;
    font-family: var(--gridlock-font-mono);
    font-size: 0.75rem;
    color: var(--gridlock-ink);
    text-decoration: underline;
    text-decoration-color: var(--gridlock-border-strong);
    transition: color 240ms cubic-bezier(0.16, 1, 0.3, 1), text-decoration-color 240ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  @media (hover: hover) {
    :where(.gridlock-citation-link:hover) {
      color: var(--gridlock-accent-ink);
      text-decoration-color: var(--gridlock-accent-ink);
    }
  }
  :where(.gridlock-patch-disclosure, .gridlock-timeline-disclosure) { margin-block-start: 0.25rem; border-block-start: 1px solid var(--gridlock-border); }
  :where(.gridlock-patch-summary, .gridlock-timeline-disclosure-summary) {
    list-style: none;
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-block-size: 2.5rem;
    min-inline-size: 1.5rem;
    cursor: pointer;
    font-family: var(--gridlock-font-sans);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--gridlock-muted);
    transition: color 300ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  :where(.gridlock-patch-summary, .gridlock-timeline-disclosure-summary)::-webkit-details-marker { display: none; }
  :where(.gridlock-patch-summary, .gridlock-timeline-disclosure-summary)::before {
    content: "+";
    font-family: var(--gridlock-font-mono);
    font-size: 0.875rem;
    color: var(--gridlock-accent-ink);
  }
  :where(.gridlock-patch-disclosure[open] > .gridlock-patch-summary, .gridlock-timeline-disclosure[open] > .gridlock-timeline-disclosure-summary)::before { content: "−"; }
  @media (hover: hover) {
    :where(.gridlock-patch-summary:hover, .gridlock-timeline-disclosure-summary:hover) {
      color: var(--gridlock-ink);
    }
  }
  @keyframes gridlock-disclosure-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: translateY(0); } }
  :where(.gridlock-patch-body, .gridlock-timeline-disclosure-body) { display: flex; flex-direction: column; gap: 0.75rem; padding-block: 0.5rem 0.25rem; min-inline-size: 0; }
  :where(.gridlock-patch-disclosure[open] > .gridlock-patch-body, .gridlock-timeline-disclosure[open] > .gridlock-timeline-disclosure-body) { animation: gridlock-disclosure-in 480ms cubic-bezier(0.16, 1, 0.3, 1); }
  :where(.gridlock-status-badge) { display: inline-flex; align-items: center; gap: 0.45rem; min-block-size: 2.25rem; padding-inline: 0.75rem; border: 1px solid transparent; border-radius: var(--gridlock-ctrl-radius); background-color: var(--gridlock-ink); color: var(--gridlock-paper); font-family: var(--gridlock-font-mono); font-size: 0.75rem; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; }
  :where(.gridlock-status-badge[data-tone="alert"]) {
    background-color: var(--gridlock-card);
    color: var(--gridlock-ink);
    border-color: var(--gridlock-accent-ink);
  }
  :where(.gridlock-status-badge[data-tone="alert"] svg) {
    color: var(--gridlock-accent-ink);
  }
  :where(.gridlock-status-badge[data-tone="milestone"]) {
    background-color: var(--gridlock-card);
    color: var(--gridlock-ink);
    border-color: var(--gridlock-border-strong);
  }
  :where(.gridlock-status-badge[data-tone="milestone"] svg) {
    color: var(--gridlock-accent-ink);
  }
  :where(.gridlock-banner) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.875rem;
    border: 1px solid var(--gridlock-accent-ink);
    border-radius: var(--gridlock-radius);
    background-color: var(--gridlock-card);
    padding-block: 0.875rem;
    padding-inline: 1.1rem;
    margin-block-end: 1.5rem;
    font-size: 0.875rem;
  }
  :where(.gridlock-banner-copy) { display: flex; align-items: flex-start; gap: 0.6rem; }
  :where(.gridlock-banner-icon) {
    flex-shrink: 0;
    color: var(--gridlock-accent-ink);
    margin-block-start: 0.15rem;
  }
  :where(.gridlock-action-btn, .gridlock-md-link) {
    position: relative;
    overflow: hidden;
    min-block-size: max(1.5rem, var(--gridlock-ctrl-h));
    min-inline-size: 1.5rem;
    padding-inline: 0.85rem;
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    border: 1px solid var(--gridlock-ink);
    border-radius: var(--gridlock-ctrl-radius);
    background-color: var(--gridlock-paper);
    color: var(--gridlock-ink);
    font-family: var(--gridlock-font-sans);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    text-decoration: none;
    cursor: pointer;
    touch-action: manipulation;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    isolation: isolate;
    transition: color 360ms cubic-bezier(0.16, 1, 0.3, 1), border-color 360ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  :where(.gridlock-action-btn, .gridlock-md-link)::before { content: ""; position: absolute; inset: 0; z-index: -1; background-color: var(--gridlock-accent); transform: scaleX(0); transform-origin: left center; transition: transform 420ms cubic-bezier(0.16, 1, 0.3, 1); }
  @media (hover: hover) {
    :where(.gridlock-action-btn:hover:not(:disabled), .gridlock-md-link:hover) {
      color: var(--gridlock-hover-ink);
      border-color: var(--gridlock-accent);
    }
    :where(.gridlock-action-btn:hover:not(:disabled), .gridlock-md-link:hover)::before {
      transform: scaleX(1);
    }
  }
  :where(.gridlock-action-btn:focus-visible, .gridlock-md-link:focus-visible) {
    color: var(--gridlock-hover-ink);
    border-color: var(--gridlock-accent);
  }
  :where(.gridlock-action-btn:focus-visible, .gridlock-md-link:focus-visible)::before {
    transform: scaleX(1);
  }
  :where(.gridlock-action-btn:disabled) {
    opacity: 0.48;
    cursor: not-allowed;
  }
  :where(.gridlock-copy-chip) {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-block-size: 1.875rem;
    min-inline-size: 1.5rem;
    padding-block: 0.2rem;
    padding-inline: 0.55rem;
    border: 1px solid var(--gridlock-border-strong);
    border-radius: var(--gridlock-ctrl-radius);
    background-color: var(--gridlock-paper);
    color: var(--gridlock-ink);
    font-family: var(--gridlock-font-mono);
    font-size: 0.75rem;
    line-height: 1.2;
    cursor: pointer;
    touch-action: manipulation;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    transition: border-color 320ms cubic-bezier(0.16, 1, 0.3, 1), background-color 320ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  @media (hover: hover) {
    :where(.gridlock-copy-chip:hover) {
      border-color: var(--gridlock-accent-ink);
      background-color: var(--gridlock-surface-hover);
    }
  }
  :where(.gridlock-copy-chip[data-copied="true"]) {
    border-color: var(--gridlock-accent-ink);
    background-color: var(--gridlock-card);
  }
  :where(.gridlock-copy-chip[data-copied="true"] .gridlock-copy-icon) { color: var(--gridlock-accent-ink); }
  :where(.gridlock-action-btn, .gridlock-md-link, .gridlock-copy-chip):active:not(:disabled) {
    transform: scale(var(--press-scale, 0.985));
  }
  :where(:is(.gridlock-dossier-surface, .gridlock-timeline-stage) :is(button, a, input, textarea, select, [role="button"], [tabindex="0"], summary)):focus-visible {
    outline: 2px solid var(--gridlock-ink);
    outline-offset: 2px;
  }
  @keyframes gridlock-opacity-pulse { 0%, 100% { opacity: 0.84; } 50% { opacity: 0.44; } }
  :where(.gridlock-loading-placeholder) { display: grid; gap: 1.75rem; min-block-size: 36rem; align-content: start; animation: gridlock-opacity-pulse 2.6s cubic-bezier(0.16, 1, 0.3, 1) infinite; }
  :where(.gridlock-loading-stats) { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); gap: 1.25rem 2rem; }
  :where(.gridlock-loading-stat) { min-block-size: 5rem; background-color: var(--gridlock-card); border-inline-start: 1px solid var(--gridlock-border); }
  :where(.gridlock-loading-chart) { min-block-size: 13.5rem; background-color: var(--gridlock-card); border-block: 1px solid var(--gridlock-border-strong); }
  :where(.gridlock-loading-sheet) { min-block-size: 13rem; background-color: var(--gridlock-card); border-block-start: 1px solid var(--gridlock-border); }
  @media (pointer: coarse) {
    :where(.gridlock-action-btn, .gridlock-md-link, .gridlock-copy-chip, .gridlock-citation-link, .gridlock-patch-summary, .gridlock-timeline-disclosure-summary) {
      min-block-size: 2.75rem;
      min-inline-size: 2.75rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    :where(.gridlock-loading-placeholder, .gridlock-patch-disclosure[open] > .gridlock-patch-body, .gridlock-timeline-disclosure[open] > .gridlock-timeline-disclosure-body) { animation: none; }
    :where(.gridlock-action-btn, .gridlock-md-link, .gridlock-copy-chip, .gridlock-citation-link, .gridlock-patch-summary, .gridlock-timeline-disclosure-summary), :where(.gridlock-action-btn, .gridlock-md-link)::before { transition: none; }
    :where(.gridlock-action-btn, .gridlock-md-link, .gridlock-copy-chip):active:not(:disabled) {
      transform: none;
    }
  }
  @media (forced-colors: active) {
    :where(.gridlock-status-badge, .gridlock-copy-chip, .gridlock-banner) { border: 1px solid CanvasText; }
  }
}`;

export const DOSSIER_BASE_STYLESHEET_NODE = createElement(
  "style",
  { href: "gridlock-dossier-base", precedence: "default" },
  GRIDLOCK_DOSSIER_BASE_STYLESHEET
);

