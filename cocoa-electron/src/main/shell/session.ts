// What cocoa remembers of its windows between launches (architecture §32):
// `session.json` in Electron's `userData`. The write is plain, not atomic: a
// torn file parses as nothing, and costs one session's arrangement.

import fs from 'node:fs'
import path from 'node:path'
import { log_for } from '../log'
import { default_window_state, sanitize_window_state } from './window_state'
import type { WindowState } from './window_state'

const log = log_for('session')

export class Session {
  private readonly file: string
  /** The directories with a window, oldest first. */
  private readonly open = new Set<string>()
  /** How each directory's window was last left. */
  private readonly windows = new Map<string, WindowState>()
  /** The directories that were open when the last session ended. */
  readonly last_open: string[]

  constructor(user_data_dir: string) {
    this.file = path.join(user_data_dir, 'session.json')
    const kept = read(this.file)
    this.last_open = Array.isArray(kept.open)
      ? kept.open.filter((entry) => typeof entry === 'string')
      : []
    if (typeof kept.windows === 'object' && kept.windows !== null) {
      for (const [directory, state] of Object.entries(kept.windows)) {
        this.windows.set(directory, sanitize_window_state(state as Partial<WindowState>))
      }
    }
  }

  window_of(directory: string): WindowState {
    return this.windows.get(directory) ?? default_window_state()
  }

  /** A window opened on the directory, or took it over. */
  opened(directory: string, state: WindowState): void {
    this.open.add(directory)
    this.windows.set(directory, state)
    this.write()
  }

  /** Its window closed; `reopen` keeps it for the next launch. */
  closed(directory: string, state: WindowState, reopen: boolean): void {
    if (!reopen) {
      this.open.delete(directory)
    }
    this.windows.set(directory, state)
    this.write()
  }

  private write(): void {
    const kept = { open: [...this.open], windows: Object.fromEntries(this.windows) }
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      fs.writeFileSync(this.file, JSON.stringify(kept, null, 2))
    } catch (error) {
      log.error('could not write', this.file, error)
    }
  }
}

function read(file: string): { open?: unknown; windows?: unknown } {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'))
    return typeof parsed === 'object' && parsed !== null ? parsed : {}
  } catch {
    return {}
  }
}
