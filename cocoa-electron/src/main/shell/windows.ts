// The windows and their workspaces: one directory, one window (convention
// §5.3). A window may have no workspace yet; the next directory opened takes
// it over.

import fs from 'node:fs'
import path from 'node:path'
import { BrowserWindow, app } from 'electron'
import type { WebContents } from 'electron'
import type { NoticeLevel } from '@shared/protocol'
import { some } from '@shared/maybe'
import { throw_cocoa } from '@shared/error'
import { boot } from '../boot'
import { message_of } from '../bridge/publish'
import { OpenSet } from '../workspace/open_set'
import { Workspace } from '../workspace/workspace'
import { Session } from './session'
import { app_mailer } from '../mail/app_mail'
import { bounds_of, create_window, focus, load_page, send_to } from './window'
import { default_window_state } from './window_state'
import type { WindowState } from './window_state'

export type OpenOutcome =
  /** `already`: the directory was open, or is inside `workspace`. */
  { ok: true; workspace: Workspace; already: boolean } | { ok: false; message: string }

/** How far a new window sits from the one it would otherwise cover. */
const CASCADE = 24

export const workspaces = new OpenSet<Workspace>()

const session = new Session(boot.user_data)
const workspace_by_window = new Map<BrowserWindow, Workspace>()

let quitting = false
app.on('before-quit', () => {
  quitting = true
})

/** The workspace of the window a page is in, or `null` when it has none. */
export function workspace_at(sender: WebContents): Workspace | null {
  const win = BrowserWindow.fromWebContents(sender)
  return win === null ? null : (workspace_by_window.get(win) ?? null)
}

/** Opens a directory, as convention §5.3's table says. */
export function open_directory(directory: string): OpenOutcome {
  let root: string
  let workspace: Workspace
  try {
    root = fs.realpathSync(directory)
    if (!fs.statSync(root).isDirectory()) {
      return { ok: false, message: `${directory} is not a folder` }
    }
    const placement = workspaces.place(root)
    if (placement.kind === 'contains') {
      return {
        ok: false,
        message:
          `${root} contains ${placement.workspace.root}, which is open in its own window. ` +
          'Close that window first.'
      }
    }
    if (placement.kind !== 'free') {
      return { ok: true, workspace: placement.workspace, already: true }
    }
    workspace = new Workspace(
      root,
      (events) => {
        const win = window_of(workspace)
        if (win !== undefined) {
          send_to(win, events)
        }
      },
      app_mailer
    )
  } catch (error) {
    return { ok: false, message: message_of(error) }
  }
  workspaces.add(workspace)
  show(workspace)
  workspace.start()
  return { ok: true, workspace, already: false }
}

/** Gives the workspace the window that has none, or a new one. */
function show(workspace: Workspace): void {
  const vacant = windows().find((win) => !workspace_by_window.has(win))
  const win = vacant ?? add_window(cascaded(session.window_of(workspace.root)))
  workspace_by_window.set(win, workspace)
  win.setTitle(title_of(path.basename(workspace.root) || workspace.root))
  load_page(win, workspace.root)
  session.opened(workspace.root, bounds_of(win))
}

function add_window(state: WindowState): BrowserWindow {
  const win = create_window(state)
  // `close` is the last moment the geometry can be read.
  win.on('close', () => {
    const workspace = workspace_by_window.get(win)
    if (workspace !== undefined) {
      // Closing the last window is quitting, which the next launch undoes.
      session.closed(workspace.root, bounds_of(win), quitting || windows().length === 1)
    }
  })
  win.on('closed', () => {
    const workspace = workspace_by_window.get(win)
    workspace_by_window.delete(win)
    if (workspace !== undefined) {
      workspaces.delete(workspace)
      workspace.close()
    }
  })
  return win
}

/**
 * The launch's windows (architecture §32): the last session's directories,
 * then the ones it was given, and one window without a workspace when none of
 * them opens.
 */
export function open_launch_windows(directories: string[]): void {
  const refusals: string[] = []
  for (const directory of session.last_open) {
    const outcome = open_directory(directory)
    if (!outcome.ok) {
      refusals.push(outcome.message)
    }
  }
  if (windows().length === 0 && directories.length === 0) {
    open_vacant_window()
  }
  open_and_focus(directories)
  if (refusals.length > 0) {
    say(refusals.join('\n'), 'error')
  }
}

/** Opens what a launch or a person named, and brings the result to the front. */
export function open_and_focus(directories: string[]): void {
  const refusals: string[] = []
  for (const directory of directories) {
    const outcome = open_directory(directory)
    if (!outcome.ok) {
      refusals.push(outcome.message)
      continue
    }
    bring_forward(outcome.workspace)
  }
  if (windows().length === 0) {
    open_vacant_window()
  }
  if (refusals.length > 0) {
    say(refusals.join('\n'), 'error')
  }
}

export function bring_forward(workspace: Workspace): void {
  const win = window_of(workspace)
  if (win !== undefined) {
    focus(win)
  }
}

/** Brings cocoa to the front. No window means it is quitting, and nothing to show. */
export function focus_any_window(): void {
  const win = windows()[0]
  if (win !== undefined) {
    focus(win)
  }
}

function open_vacant_window(): void {
  const win = add_window(default_window_state())
  win.setTitle(title_of(null))
  load_page(win, null)
}

/** Says something in the front window, once its page is there to hear it. */
function say(text: string, level: NoticeLevel): void {
  const win = BrowserWindow.getFocusedWindow() ?? windows()[0]
  if (win === undefined) {
    throw_cocoa('a notice with no window to show it')
  }
  const deliver = (): void => send_to(win, [{ kind: 'notice', level, text }])
  if (win.webContents.isLoading()) {
    win.webContents.once('did-finish-load', deliver)
  } else {
    deliver()
  }
}

function windows(): BrowserWindow[] {
  return BrowserWindow.getAllWindows().filter((win) => !win.isDestroyed())
}

function window_of(workspace: Workspace): BrowserWindow | undefined {
  return [...workspace_by_window].find(([, shown]) => shown === workspace)?.[0]
}

function title_of(name: string | null): string {
  const product = boot.profile.is_present() ? `cocoa (${boot.profile.value})` : 'cocoa'
  return name === null ? product : `${name} — ${product}`
}

/** A window the platform would centre, moved off the one already there. */
function cascaded(state: WindowState): WindowState {
  const below = BrowserWindow.getFocusedWindow() ?? windows()[0]
  if (state.position.is_present() || below === undefined) {
    return state
  }
  const { x, y } = below.getNormalBounds()
  return { ...state, position: some({ x: x + CASCADE, y: y + CASCADE }) }
}
