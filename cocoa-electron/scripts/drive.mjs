// Drives the built app with Playwright over Electron's own binary, so a
// change can be seen working rather than only compiling. Headless CI is not
// the point: this is the "click it and look" path.
//
//   npm run build
//   npm run drive scripts/scenarios/cancel.mjs
//
// A scenario is a module exporting `run({ page, app, shot, log, wait_text })`.
// The app opens a scratch copy of the bundled library, in a data directory of
// its own: a drive run must not reopen the user's folders, nor leave its own
// in their session.

import { _electron as electron } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const REPO_ROOT = path.resolve(APP_DIR, '..')
const RUN_DIR = process.env.DRIVE_DIR ?? path.join(APP_DIR, '.drive')
const SHOT_DIR = process.env.SCREENSHOT_DIR ?? path.join(RUN_DIR, 'shots')
const LIBRARY = path.join(RUN_DIR, 'examples')
// Everything the app keeps per-user — the session, the renderer's
// localStorage — also gets a scratch home: a drive run must not decide where
// the user's real app opens, nor start on whatever page a real session left.
const USER_DATA_DIR = process.env.COCOA_USER_DATA_DIR ?? path.join(RUN_DIR, 'user-data')
const SESSION_PATH = path.join(USER_DATA_DIR, 'session.json')
// Likewise the agent socket (§43): a drive run must not take the socket a real
// cocoa is answering on, nor leave its own behind in the real place.
const SOCKET_PATH = process.env.COCOA_SOCKET_PATH ?? path.join(RUN_DIR, 'cocoa.sock')

/**
 * A private copy of the bundled library, without what its folders generated:
 * a drive run starts real (mock) runs. With `folders` (relative to the
 * library) the copy holds those experiments only.
 */
function copy_library(folders) {
  const source = path.join(REPO_ROOT, 'examples')
  const generated = new Set(['runs', 'report', 'deployed'])
  fs.rmSync(LIBRARY, { recursive: true, force: true })
  fs.mkdirSync(LIBRARY, { recursive: true })
  for (const folder of folders ?? ['jobs', 'campaigns']) {
    fs.cpSync(path.join(source, folder), path.join(LIBRARY, folder), {
      recursive: true,
      filter: (file) => !generated.has(path.basename(file))
    })
  }
}

// `DRIVE_PACKAGED=1` drives the *packaged* app (`npm run package:dir`) rather
// than the dev binary: same scenarios, but against what a user would install,
// which is the only way to find out that something did not make it into the
// asar.
const PACKAGED = process.env.DRIVE_PACKAGED === '1'

const DEV_BIN =
  process.platform === 'darwin'
    ? path.join(APP_DIR, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron')
    : path.join(APP_DIR, 'node_modules/electron/dist/electron')

const PACKAGED_BIN =
  process.platform === 'darwin'
    ? path.join(APP_DIR, `release.noindex/mac-${process.arch}/cocoa.app/Contents/MacOS/cocoa`)
    : path.join(APP_DIR, `release.noindex/linux-unpacked/cocoa`)

const ELECTRON_BIN = PACKAGED ? PACKAGED_BIN : DEV_BIN

const scenario_path = process.argv[2]
if (scenario_path === undefined) {
  console.error('usage: node scripts/drive.mjs <scenario.mjs>')
  process.exit(2)
}

// Loaded before the app: a scenario may say what the launch finds.
// `folders` limits the library copy (`copy_library`), and `open` names the
// directories on the command line, relative to the library — the library
// itself without it.
const scenario = await import(pathToFileURL(path.resolve(scenario_path)).href)
const opened = (scenario.open ?? ['.']).map((folder) => path.join(LIBRARY, folder))

fs.mkdirSync(SHOT_DIR, { recursive: true })
fs.mkdirSync(RUN_DIR, { recursive: true })

const log = (...parts) => console.log('·', ...parts)

copy_library(scenario.folders)
// What a previous drive arranged is not this run's starting point.
fs.rmSync(USER_DATA_DIR, { recursive: true, force: true })
log('opening', opened.length === 0 ? 'no folder' : opened.join(', '))

// ELECTRON_RUN_AS_NODE leaks out of VSCode terminals and turns the Electron
// binary into a plain node, which never opens a window.
const env = {
  ...process.env,
  COCOA_USER_DATA_DIR: USER_DATA_DIR,
  COCOA_SOCKET_PATH: SOCKET_PATH,
  // `DRIVE_HEADLESS=1` runs the scenario without a window on screen — for
  // sweeping every scenario without eleven windows taking the focus in turn.
  // Screenshots still land in `.drive/shots/`: they come over CDP, not from
  // the compositor. Off by default, because watching it is the point.
  ...(process.env.DRIVE_HEADLESS === '1' ? { COCOA_HIDE_WINDOW: '1' } : {})
}
delete env.ELECTRON_RUN_AS_NODE

const failures = []

/** The app and its first window, replaced by `relaunch`. */
let app
let page

async function launch(directories) {
  app = await electron.launch({
    executablePath: ELECTRON_BIN,
    // A packaged app *is* its own entry point; only the dev binary is told
    // which project to run.
    args: [...(PACKAGED ? [] : [APP_DIR]), ...directories],
    env,
    timeout: 30_000
  })

  // The main process is the server here; its stderr is where a refused
  // operation or a crashed handler shows up.
  app.process().stdout?.on('data', (chunk) => process.stdout.write(`[main] ${chunk}`))
  app.process().stderr?.on('data', (chunk) => process.stdout.write(`[main] ${chunk}`))

  app.on('window', watch_errors)
  page = await app.firstWindow()
  app.windows().forEach(watch_errors)
  await page.waitForLoadState('domcontentloaded')
  return { app, page }
}

const watched = new WeakSet()

/** Collects a window's errors, once per window. */
function watch_errors(opened_page) {
  if (watched.has(opened_page)) {
    return
  }
  watched.add(opened_page)
  opened_page.on('console', (message) => {
    if (message.type() === 'error') {
      failures.push(`console error: ${message.text()}`)
    }
  })
  opened_page.on('pageerror', (error) => failures.push(`page error: ${error.message}`))
}

/** Quits the app: asks nicely, then insists. */
async function close() {
  const dying = app
  await Promise.race([
    dying.close().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 3_000))
  ])
  try {
    dying.process().kill('SIGKILL')
  } catch {
    // Already gone.
  }
}

/**
 * Quits and starts again on the same data directory, with nothing on the
 * command line unless `directories` says so — the only way to drive anything
 * that is supposed to survive a launch.
 * Returns the new `{ app, page }`; the scenario's own `page` is stale after
 * this, though `shot` and `wait_text` follow the new window on their own.
 */
async function relaunch(directories = []) {
  log('relaunching')
  await close()
  return launch(directories)
}

await launch(opened)

let shot_index = 0
async function shot(name, shown = page) {
  shot_index += 1
  const file = path.join(SHOT_DIR, `${String(shot_index).padStart(2, '0')}-${name}.png`)
  await shown.screenshot({ path: file })
  log('screenshot', file)
  return file
}

/** Waits for text to appear anywhere on the page. */
async function wait_text(text, timeout = 10_000) {
  await page.locator(`text=${text}`).first().waitFor({ timeout })
}

try {
  await scenario.run({
    app,
    page,
    shot,
    log,
    wait_text,
    relaunch,
    library: LIBRARY,
    session_path: SESSION_PATH,
    socket_path: SOCKET_PATH
  })
  console.log('\nscenario finished')
} catch (error) {
  console.error('\nSCENARIO FAILED:', error.message)
  await shot('failure').catch(() => {})
  process.exitCode = 1
} finally {
  // Always, and on the failure path especially: a renderer error is usually
  // the reason the scenario went wrong, and reporting it only on success
  // hides it exactly when it matters. Said before shutting down, so a slow
  // close cannot swallow it.
  if (failures.length > 0) {
    console.error('\nRENDERER ERRORS:')
    for (const failure of failures) {
      console.error('  ' + failure)
    }
    process.exitCode = 1
  } else {
    console.log('no renderer errors')
  }

  await close()
}
