// One window: making it, giving it a page, sending to it, its geometry. Which
// workspace it shows is `windows.ts`'s.

import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BrowserWindow } from 'electron'
import type { CocoaEvent } from '@shared/protocol'
import type { WindowState } from './window_state'
import { WINDOW_MIN_SIZE } from './window_state'
import { some } from '@shared/maybe'
import { env_var } from '../env'
import { boot } from '../boot'
// The app icon, bundled into `out/` so the window can carry it too. A packaged
// app gets its dock icon from the bundle (mac) or the installed `.desktop`
// (linux) — but a window only gets one in the task bar from `_NET_WM_ICON`,
// which is this option, and a raw AppImage run never installs a `.desktop`.
//
// 256 rather than the 1024: `_NET_WM_ICON` carries a single size, whatever is
// given, and a panel drawing it at 24px has less to throw away.
import icon from '../../../build/icons/256x256.png?asset'

export function create_window(state: WindowState): BrowserWindow {
  // in case position empty, leave OS to pick a place
  const position = state.position.or({})
  const opened = new BrowserWindow({
    show: !boot.hide_window,
    width: state.size.width,
    height: state.size.height,
    ...position,
    minWidth: WINDOW_MIN_SIZE.width,
    minHeight: WINDOW_MIN_SIZE.height,
    icon,
    backgroundColor: '#1f1f1f',
    webPreferences: {
      preload: join(__dirname, '../preload/index.mjs'),
      sandbox: false
    }
  })
  // Only the shell makes windows; the page may not conjure one
  // (`window.open`, a target="_blank" link). Report content is doubly
  // barred — its iframe sandbox grants scripts, not popups
  // (`ReportViewer.svelte`).
  opened.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  // The page's `<title>` would replace the directory's name in the title
  // bar, where windows side by side tell themselves apart.
  opened.on('page-title-updated', (event) => event.preventDefault())
  return opened
}

/**
 * Loads the workbench for `directory`, or with no workspace. The page reads
 * the directory off its own address: its layout is kept per directory, and is
 * wanted before the first answer from here (`renderer/src/ui_state.ts`).
 */
export function load_page(win: BrowserWindow, directory: string | null): void {
  const url = new URL(
    env_var('ELECTRON_RENDERER_URL').or(
      pathToFileURL(join(__dirname, '../renderer/index.html')).href
    )
  )
  if (directory !== null) {
    url.searchParams.set('directory', directory)
  }
  void win.loadURL(url.href)
}

export function send_to(win: BrowserWindow, events: CocoaEvent[]): void {
  if (events.length > 0 && !win.isDestroyed()) {
    win.webContents.send('cocoa:events', events)
  }
}

/**
 * Where the window would be if it were neither maximised, full-screen nor
 * minimised — which is the only geometry worth reopening at. `getBounds`
 * reports the screen for a maximised or full-screen window, which would then
 * open that way for ever after.
 */
export function bounds_of(win: BrowserWindow): WindowState {
  const bounds = win.getNormalBounds()
  return {
    size: { width: bounds.width, height: bounds.height },
    position: some({ x: bounds.x, y: bounds.y })
  }
}

/** Brings the window to the front, restoring it if it is minimised. */
export function focus(win: BrowserWindow): void {
  if (boot.hide_window) {
    return
  }
  if (win.isMinimized()) {
    win.restore()
  }
  win.focus()
}
