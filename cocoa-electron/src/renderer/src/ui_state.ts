// How the user had things arranged — the renderer's own domain, owned end to
// end: held in `state.svelte.ts` while the page runs, written to localStorage
// as the page unloads (`flush_ui`), read back at the next launch. The main
// process never sees any of it; the window's geometry is the main process's
// own record (`main/shell/session.ts`), and the two never meet in one
// object.
//
// Deliberately *not* here: where the user was. A launch always opens on the
// Explorer with nothing selected (§32) — a day later nobody remembers where
// they were, and the page that helps is the list of experiments, not
// yesterday's run. So the route, the sidebar's view and whether it was open
// are session state, gone at quit; what persists is the layout a hand tuned:
// widths, the divider, the report wrap.
//
// `sanitize` is what a stored state has to survive before it is trusted:
// values out of range fall back to their defaults.

import { from_nullable } from '@shared/maybe'

/** What the renderer arranges and remembers, and nobody else. */
export interface UiState {
  sidebar_width: number
  /** Where the Explorer's horizontal divider sits: CAMPAIGNS' share of the height (§8.3). */
  explorer_split: number
  /** Whether the report's plain-text view wraps long lines instead of scrolling. */
  report_wrap_lines: boolean
}

export const SIDEBAR_DEFAULT_WIDTH = 240
export const SIDEBAR_MIN_WIDTH = 180
export const SIDEBAR_MAX_WIDTH = 400

export const EXPLORER_DEFAULT_SPLIT = 0.35
export const EXPLORER_MIN_SPLIT = 0.15
export const EXPLORER_MAX_SPLIT = 0.85

export function default_ui_state(): UiState {
  return {
    sidebar_width: SIDEBAR_DEFAULT_WIDTH,
    explorer_split: EXPLORER_DEFAULT_SPLIT,
    report_wrap_lines: false
  }
}

/** Where earlier builds kept one arrangement for the whole application. */
const SHARED_KEY = 'ui-state'

/** Each directory's window keeps its own; the page's address names it (`main/shell/window.ts`). */
function storage_key(): string {
  const directory = new URLSearchParams(window.location.search).get('directory')
  return directory === null ? SHARED_KEY : `${SHARED_KEY}:${directory}`
}

/** The stored state, sanitized — or the defaults when there is nothing yet. */
export function load_ui_state(): UiState {
  try {
    const text = from_nullable(
      window.localStorage.getItem(storage_key()) ?? window.localStorage.getItem(SHARED_KEY)
    )
    if (text.is_empty()) {
      return default_ui_state()
    }
    return sanitize(JSON.parse(text.value) as Partial<UiState>)
  } catch {
    return default_ui_state()
  }
}

/** Writes the state. A failure costs the arrangement, never the session. */
export function store_ui_state(state: UiState): void {
  try {
    window.localStorage.setItem(storage_key(), JSON.stringify(state))
  } catch (error) {
    console.error('ui state:', error)
  }
}

function clamp(value: number, low: number, high: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback
  }
  return Math.min(high, Math.max(low, value))
}

/**
 * What a stored `UiState` becomes before it is used: values out of range
 * fall back to their defaults. An older file may carry fields this build no
 * longer keeps — a route, a sidebar view — and they are simply not read.
 */
export function sanitize(state: Partial<UiState> | null | undefined): UiState {
  const restored = { ...(state ?? {}) }
  return {
    sidebar_width: clamp(
      restored.sidebar_width ?? SIDEBAR_DEFAULT_WIDTH,
      SIDEBAR_MIN_WIDTH,
      SIDEBAR_MAX_WIDTH,
      SIDEBAR_DEFAULT_WIDTH
    ),
    explorer_split: clamp(
      restored.explorer_split ?? EXPLORER_DEFAULT_SPLIT,
      EXPLORER_MIN_SPLIT,
      EXPLORER_MAX_SPLIT,
      EXPLORER_DEFAULT_SPLIT
    ),
    report_wrap_lines: restored.report_wrap_lines === true
  }
}
