// A window's geometry: how big it was and where it sat. `session.ts` keeps one
// per directory, and `sanitize_window_state` repairs a record on the way in,
// never on the way out.

import type { Maybe } from '@shared/maybe'
import { None, Some, empty, some } from '@shared/maybe'

/** How big the window was. */
export interface WindowSize {
  width: number
  height: number
}

/** Where the window sat. */
export interface WindowPosition {
  x: number
  y: number
}

/**
 * Size and position of the window. A position is a pair or nothing — never
 * half of one — and nothing leaves the platform to place the window.
 */
export interface WindowState {
  size: WindowSize
  position: Maybe<WindowPosition>
}

/** The window the first launch gets, and the floor a restored one is held to. */
export const WINDOW_DEFAULT_SIZE = { width: 1280, height: 820 }
export const WINDOW_MIN_SIZE = { width: 900, height: 600 }

/** The window a first launch gets: default size, placed by the platform. */
export function default_window_state(): WindowState {
  return { size: { ...WINDOW_DEFAULT_SIZE }, position: empty() }
}

export function sanitize_window_state(state: Partial<WindowState> | null | undefined): WindowState {
  if (state === null || state === undefined || typeof state !== 'object') {
    return default_window_state()
  }
  return { size: sanitize_size(state.size), position: sanitize_position(state.position) }
}

function sanitize_size(size: WindowSize | null | undefined): WindowSize {
  if (size === null || size === undefined || typeof size !== 'object') {
    return { ...WINDOW_DEFAULT_SIZE }
  }
  return {
    width: clamp(size.width, WINDOW_MIN_SIZE.width, WINDOW_DEFAULT_SIZE.width),
    height: clamp(size.height, WINDOW_MIN_SIZE.height, WINDOW_DEFAULT_SIZE.height)
  }
}

function clamp(value: number, low: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback
  }
  return Math.max(low, value)
}

// A position is restored only as a pair of real numbers; anything else is
// nothing, and the platform places the window. Both sides of the boundary
// pass through here: a live `Some`/`None` is unwrapped and rebuilt, a file's
// plain `{x, y} | null` is revived.
function sanitize_position(position: unknown): Maybe<WindowPosition> {
  if (position instanceof Some) {
    return sanitize_position(position.value)
  }
  if (position instanceof None || position === null || position === undefined) {
    return empty()
  }
  if (typeof position !== 'object') {
    return empty()
  }
  const pair = position as Partial<WindowPosition>
  if (
    typeof pair.x !== 'number' ||
    !Number.isFinite(pair.x) ||
    typeof pair.y !== 'number' ||
    !Number.isFinite(pair.y)
  ) {
    return empty()
  }
  return some({ x: pair.x, y: pair.y })
}
