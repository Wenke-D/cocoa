// What this launch is: the facts settled before anything runs, read from the
// command line, the environment and the platform once, here, and asked for by
// name from then on. The socket override is not here — it is read where it is
// used, because that module's tests set it per case.
//
// Settled at import rather than by a call from `index.ts`: imports evaluate
// before that file's body, and modules read `boot` during them.

import { app } from 'electron'
import type { Maybe } from '@shared/maybe'
import { env_var } from './env'
import { log_for } from './log'
import { in_profile, profile_of } from './profile'
import { directory_args } from './workspace/directory_args'

const log = log_for('boot')

// A mistyped profile must not open the default one: that is the cocoa the
// person was trying to stay out of.
function read_profile(): Maybe<string> {
  try {
    return profile_of(process.argv)
  } catch (error) {
    log.error((error as Error).message)
    process.exit(2)
  }
}

const profile = read_profile()

// A drive run redirects everything the app keeps per-user — the session, the
// renderer's localStorage — so it never touches the real profile
// (`scripts/drive.mjs`); a named profile moves it beside the default one, so
// the single-instance lock, which follows it, lets the two run at once.
// Before ready, or the default directory is already open.
const user_data_override = env_var('COCOA_USER_DATA_DIR')
if (user_data_override.is_present()) {
  app.setPath('userData', user_data_override.value)
} else if (profile.is_present()) {
  app.setPath('userData', in_profile(app.getPath('userData'), profile))
}

export const boot = Object.freeze({
  /** `--profile <name>`, or empty for the default profile (`profile.ts`). */
  profile,

  /** The directories named on the command line, absolute. */
  directories: directory_args(process.argv, process.cwd(), process.defaultApp === true),

  /**
   * The per-user directory: the session and the renderer's localStorage.
   * Electron's default, `<default>-<profile>` for a named profile, unless
   * `COCOA_USER_DATA_DIR` moved it.
   */
  user_data: app.getPath('userData'),

  /**
   * `COCOA_HIDE_WINDOW=1` opens the window without showing it.
   *
   * For a drive run that is only there to be *checked*, not watched: Playwright
   * drives the page over CDP and screenshots it the same way, neither of which
   * needs the window on screen — but eleven scenarios in a row each stealing
   * focus makes the machine unusable while they run. Never set in normal use;
   * `npm run drive` still opens a window you can watch, which is its whole point.
   */
  hide_window: env_var('COCOA_HIDE_WINDOW').or('') === '1',

  /**
   * `COCOA_BOOTSTRAP_DELAY_MS=<n>` holds the bootstrap answer for n ms.
   *
   * The renderer's Starting state (§12) lives only until that answer lands —
   * well under a second on any real machine — so without this there is no way
   * to look at it, screenshot it, or drive it. Never set in normal use.
   */
  bootstrap_delay_ms: Number(env_var('COCOA_BOOTSTRAP_DELAY_MS').or('0')) || 0,

  /** macOS: the platform with a dock, and a menu bar of its own. */
  is_mac: process.platform === 'darwin'
})
