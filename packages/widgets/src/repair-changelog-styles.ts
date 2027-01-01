import { SVG_HEIGHT, SVG_WIDTH } from "./efficiency-chart-series.ts";

export const GRIDLOCK_REPAIR_CHANGELOG_STYLESHEET = `@layer gridlock-widgets {
  :where(.gridlock-chart-frame) { display: flex; flex-direction: column; gap: 0.75rem; background-color: var(--gridlock-card); border-block: 1px solid var(--gridlock-border-strong); padding-block: 1.1rem 0.9rem; padding-inline: clamp(0.9rem, 2cqi, 1.35rem); }
  :where(.gridlock-chart-header) { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem 1.25rem; }
  :where(.gridlock-chart-title) { font-family: var(--gridlock-font-sans); font-size: 0.75rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--gridlock-muted); }
  :where(.gridlock-chart-legend) { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 1rem; font-family: var(--gridlock-font-mono); font-size: 0.75rem; color: var(--gridlock-ink); }
  :where(.gridlock-legend-item) { display: inline-flex; align-items: center; gap: 0.4rem; }
  :where(.gridlock-legend-swatch) { display: inline-block; inline-size: 0.9rem; block-size: 2px; background-color: var(--gridlock-ink); }
  :where(.gridlock-legend-swatch[data-swatch="actual"]) { background: repeating-linear-gradient(to right, var(--gridlock-accent-ink) 0 4px, transparent 4px 7px); }
  :where(.gridlock-chart-canvas) {
    display: flex;
    align-items: center;
    min-block-size: 8.5rem;
  }
  :where(.gridlock-chart-stage) {
    position: relative;
    inline-size: 100%;
  }
  :where(.gridlock-line-svg) {
    display: block;
    inline-size: 100%;
    block-size: auto;
    aspect-ratio: ${SVG_WIDTH} / ${SVG_HEIGHT};
    overflow: visible;
  }
  :where(.gridlock-chart-marker) {
    position: absolute;
    transform: translate(-50%, -50%);
    min-inline-size: 1.5rem;
    min-block-size: 1.5rem;
    padding: 0;
    border: 0;
    border-radius: var(--gridlock-ctrl-radius);
    background-color: transparent;
    cursor: pointer;
    touch-action: manipulation;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
  }
  :where(.gridlock-chart-axis) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem 0.75rem;
    font-family: var(--gridlock-font-mono);
    font-size: 0.75rem;
    color: var(--gridlock-muted);
  }
  :where(.gridlock-changelog-section) { margin-block-start: 2.25rem; padding-block-start: 1.5rem; border-block-start: 1px solid var(--gridlock-border); }
  :where(.gridlock-changelog-bar) { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; border-block-end: 1px solid var(--gridlock-border); padding-block-end: 0.5rem; }
  :where(.gridlock-section-heading) { font-family: var(--gridlock-font-label); font-size: 0.875rem; font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; color: var(--gridlock-ink); }
  :where(.gridlock-tab-list) {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0;
  }
  :where(.gridlock-version-tab) {
    position: relative;
    min-block-size: 2.35rem;
    min-inline-size: 1.5rem;
    padding-inline: 0.85rem;
    display: inline-flex;
    align-items: center;
    border: 0;
    border-radius: var(--gridlock-ctrl-radius);
    background-color: transparent;
    color: var(--gridlock-muted);
    font-family: var(--gridlock-font-mono);
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
    touch-action: manipulation;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    transition: color 320ms cubic-bezier(0.16, 1, 0.3, 1), background-color 320ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  @media (hover: hover) {
    :where(.gridlock-version-tab:hover) {
      color: var(--gridlock-ink);
      background-color: var(--gridlock-surface-hover);
    }
  }
  :where(.gridlock-version-tab[aria-selected="true"]) {
    color: var(--gridlock-ink);
    background-color: var(--gridlock-card);
  }
  :where(.gridlock-version-tab):active:not(:disabled) {
    transform: scale(var(--press-scale, 0.985));
  }
  :where(.gridlock-chart-marker):active:not(:disabled) {
    transform: translate(-50%, -50%) scale(var(--press-scale, 0.985));
  }
  :where(.gridlock-tab-indicator) {
    position: absolute;
    inset-inline: 0;
    inset-block-end: -0.55rem;
    block-size: 2px;
    background-color: var(--gridlock-accent-ink);
  }
  :where(.gridlock-empty-row) { display: flex; align-items: center; gap: 0.55rem; padding-block: 1.25rem 0.25rem; font-size: 0.9375rem; color: var(--gridlock-ink); }
  :where(.gridlock-specimen-panel) { display: flex; flex-direction: column; gap: 1rem; padding-block-start: 1.25rem; }
  :where(.gridlock-root-cause) { max-inline-size: 62ch; font-family: var(--gridlock-font-serif); font-size-adjust: from-font; font-size: clamp(1.15rem, 1.05rem + 0.35vw, 1.32rem); line-height: 1.62; color: var(--gridlock-ink); }
  :where(.gridlock-verified-inline) { display: inline-flex; align-items: center; gap: 0.35rem; color: var(--gridlock-ink); }
  @media (pointer: coarse) {
    :where(.gridlock-version-tab, .gridlock-chart-marker) {
      min-block-size: 2.75rem;
      min-inline-size: 2.75rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    :where(.gridlock-version-tab) { transition: none; }
    :where(.gridlock-version-tab):active:not(:disabled) {
      transform: none;
    }
    :where(.gridlock-chart-marker):active:not(:disabled) {
      transform: translate(-50%, -50%);
    }
  }
  :where(.gridlock-invariant-strip) { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem 1rem; padding-block: 0.65rem; padding-inline: 0.9rem; background-color: var(--gridlock-card); border: 1px solid var(--gridlock-border); font-size: 0.8125rem; }
  :where(.gridlock-provenance-meta) { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; font-family: var(--gridlock-font-mono); font-size: 0.75rem; color: var(--gridlock-muted); }
  :where(.gridlock-diff-scroll) { overflow: auto; max-inline-size: 100%; container-type: inline-size; border: 1px solid var(--gridlock-border); }
  :where(.gridlock-diff-table) { inline-size: 100%; border-collapse: separate; border-spacing: 0; --label-2: "Before"; --label-3: "After"; font-size: 0.8125rem; }
  :where(.gridlock-diff-table caption) { padding-block: 0.55rem; padding-inline: 0.9rem; text-align: start; font-family: var(--gridlock-font-mono); font-size: 0.75rem; color: var(--gridlock-muted); background-color: var(--gridlock-card); border-block-end: 1px solid var(--gridlock-border); }
  :where(.gridlock-diff-table thead) { position: sticky; inset-block-start: 0; z-index: 1; background-color: var(--gridlock-card); }
  :where(.gridlock-diff-table thead th) { font-family: var(--gridlock-font-sans); font-size: 0.75rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--gridlock-muted); }
  :where(.gridlock-diff-table tbody th) { position: sticky; inset-inline-start: 0; background-color: var(--gridlock-card); text-align: start; font-weight: 600; }
  :where(.gridlock-diff-table th, .gridlock-diff-table td) { padding-block: 0.55rem; padding-inline: 0.9rem; border-block-end: 1px solid var(--gridlock-border); text-align: start; vertical-align: top; }
  :where(.gridlock-diff-table tbody tr:last-child :is(th, td)) { border-block-end: 0; }
  :where(.gridlock-diff-before) { color: var(--gridlock-muted); background-color: var(--gridlock-paper); }
  :where(.gridlock-diff-after) { color: var(--gridlock-ink); background-color: var(--gridlock-card); }
  @container (width < 34em) {
    :where(.gridlock-diff-table, .gridlock-diff-table caption, .gridlock-diff-table tbody, .gridlock-diff-table tr, .gridlock-diff-table th, .gridlock-diff-table td) { display: block; inline-size: 100%; }
    :where(.gridlock-diff-table thead) { position: absolute; inline-size: 1px; block-size: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
    :where(.gridlock-diff-table tbody th) { position: sticky; inset-block-start: 0; z-index: 2; }
    :where(.gridlock-diff-table td:nth-child(2))::before { content: var(--label-2) ": "; font-family: var(--gridlock-font-sans); font-size: 0.75rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
    :where(.gridlock-diff-table td:nth-child(3))::before { content: var(--label-3) ": "; font-family: var(--gridlock-font-sans); font-size: 0.75rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
  }
}`;
