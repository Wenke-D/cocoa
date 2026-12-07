// The main process is the server side of the classic Electron shape: it owns
// one engine per open directory, runs the refresh loops that monitor jobs and
// campaigns, and emits changes to the UI and the AI. Each renderer bootstraps
// once, then receives typed events.
//
// This file is the process's lifetime and nothing else: what happens when the
// app is ready, and what has to finish before it may quit. Each piece of state
// lives with the module that owns it.

import { app } from 'electron'
import { agent_host } from './agent/host'
import { serve, socket_path } from './agent/serve'
import { message_of } from './bridge/publish'
import { register_ipc } from './bridge/ipc'
import { boot } from './boot'
import { build_menu } from './shell/menu'
import { focus_any_window, open_and_focus, open_launch_windows } from './shell/windows'
import { log_for } from './log'

const log = log_for('index')

/**
 * Starts the agent server and settles its whole fate here, both ways: once
 * serving, quitting cocoa closes it — the ending is registered on the success
 * path, where the server exists; a refusal is logged and exits the app.
 * Either way the caller has nothing to hold and nothing to clean up.
 */
function start_agent_server(): void {
  const socket_file = socket_path(boot.profile)
  serve(socket_file, agent_host).then(
    (server) => {
      log.info('agent interface listening on', socket_file)
      // Fire and forget: the process is leaving, and the close needs no
      // waiting to remove the socket file it owns.
      app.on('will-quit', () => void server.close())
    },
    (error: unknown) => {
      // If the agent interface fails to launch, cocoa crashes with it: an
      // internal error, not a state to keep running in. `serve` left nothing
      // behind — the file only appears once the bind succeeds.
      log.error('agent interface:', message_of(error))
      app.exit(1)
    }
  )
}

/** What a launch that finds cocoa running hands over to it. */
interface HandedOver {
  directories: string[]
}

/**
 * Whether this launch is the profile's one cocoa: the holder of the
 * single-instance lock.
 *
 * One process per profile, by design: two would each keep an engine on the
 * same directory (convention §5.3). The lock follows `userData`, which a named
 * profile moves (`boot.ts`). The directories go as additional data because
 * Chromium reorders the command line it forwards.
 */
const handed_over: HandedOver = { directories: boot.directories }
const is_first_one = app.requestSingleInstanceLock(handed_over)
if (is_first_one) {
  app.on('second-instance', (_event, _argv, _cwd, data) => {
    const { directories } = data as HandedOver
    log.info('a second cocoa launched and quit; it named', directories)
    if (directories.length === 0) {
      focus_any_window()
      return
    }
    void app.whenReady().then(() => open_and_focus(directories))
  })
} else {
  log.info('cocoa is already running; this launch quits')
  app.quit()
}

void app.whenReady().then(() => {
  // A launch that lost the lock has already called `quit()`, and on Linux
  // `ready` still reaches it: an early quit only posts the exit for after the
  // message loop's first pass, and `ready` is emitted before that pass,
  // unconditionally — without this guard the quitting instance would open a
  // window on its way out. On macOS `ready` never comes to it: a lost lock
  // pulls the launch Apple Event off the queue to forward it (Chromium's
  // process_singleton_mac.mm), and AppKit's did-finish-launching goes with
  // it. doc/spec/developing/decided.md, "Settled questions", has the trace.
  if (!is_first_one) {
    log.debug('ready fired on the quitting second launch; nothing to do')
    return
  }

  // also hide dock for mac
  if (boot.hide_window && boot.is_mac) {
    app.dock?.hide()
  }

  register_ipc()

  build_menu()

  open_launch_windows(boot.directories)

  start_agent_server()
})

/**
 * Quits when the last window closes. Cocoa has no reason to run behind the
 * scenes, so macOS's stay-in-the-dock convention means nothing here.
 */
app.on('window-all-closed', () => {
  app.quit()
})
