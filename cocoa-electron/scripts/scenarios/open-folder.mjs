// Opening folders (convention §5.3): the Open Folder button, one window per
// directory, the folder inside an open one, the one around it, and what the
// next launch reopens.
//
// The picker is a native modal, which Playwright cannot drive. It is stubbed
// in the *main process* instead — the product code keeps its real dialog and
// has no test-only path through it.

import fs from 'node:fs'
import path from 'node:path'

/** Makes the next folder pick answer with `folder`, or cancel if null. */
async function pick(app, folder) {
  await app.evaluate(async ({ dialog }, chosen) => {
    dialog.showOpenDialog = async () =>
      chosen === null ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [chosen] }
  }, folder)
}

function expect(condition, message) {
  if (!condition) {
    throw new Error(message)
  }
}

/** Nothing open at launch: this scenario opens the folders itself. */
export const open = []

export async function run({ app, page, shot, log, wait_text, relaunch, library, session_path }) {
  const jobs = path.join(library, 'jobs')
  await wait_text('No folder is open', 20_000)
  await shot('no-folder')

  // Cancelling the picker does nothing at all.
  await pick(app, null)
  await page.locator('main').getByRole('button', { name: 'Open Folder' }).click()
  await page.waitForTimeout(500)
  expect(await page.getByText('No folder is open').isVisible(), 'a cancelled pick did something')

  // The window without a folder takes the first one over.
  await pick(app, jobs)
  await page.locator('main').getByRole('button', { name: 'Open Folder' }).click()
  await page.locator('aside').getByText('solver-gpu').waitFor({ timeout: 10_000 })
  expect(app.windows().length === 1, 'the first folder did not take over the empty window')
  log('first window:', (await page.locator('aside').innerText()).replace(/\n/g, ' | '))
  await shot('jobs-open')

  // A run lights its experiment's dot. The dot and the status bar count come
  // from different places — the run index and the run map. When only one of
  // them lights up, the index has stopped notifying, which no state test in
  // this repo can see.
  await page.locator('aside').getByText('solver-gpu').click()
  await page.locator('button.start').click()
  await page.locator('#param-nodes').fill('2')
  await page.locator('#target-cluster').click()
  await page.getByRole('option', { name: 'local', exact: true }).click()
  await page.locator('#param-gpu').fill('0')
  await page.locator('button[type="submit"]').click()
  await page.locator('button.cancel').waitFor({ timeout: 15_000 })
  const dots = await page.locator('aside .active-dot').count()
  expect(dots === 1, `expected the Explorer to show one active run, saw ${dots}`)

  // A second folder gets a window of its own, with its own experiments.
  await pick(app, path.join(library, 'campaigns'))
  const opening = app.waitForEvent('window')
  await page.locator('aside button.open').click()
  const second = await opening
  await second.locator('aside').getByText('nightly-benchmark').waitFor({ timeout: 10_000 })
  expect(
    (await second.locator('aside').getByText('solver-gpu').count()) === 0,
    "the second window lists the first one's jobs"
  )
  await shot('campaigns-open', second)

  // A folder inside an open one is that window's; one around it is refused.
  await pick(app, path.join(jobs, 'solver-gpu'))
  await page.locator('aside button.open').click()
  await page.waitForTimeout(500)
  expect(app.windows().length === 2, 'a folder inside an open one got a window')
  await pick(app, library)
  await page.locator('aside button.open').click()
  await wait_text('open in its own window', 10_000)
  log('around an open folder:', await page.locator('.notice').innerText())
  expect(app.windows().length === 2, 'a folder around an open one got a window')
  await shot('refused')

  // An experiment folder made while the window is open is found by the tick.
  fs.cpSync(path.join(library, 'jobs/flaky-solver'), path.join(jobs, 'new/copied'), {
    recursive: true
  })
  const manifest = path.join(jobs, 'new/copied/cocoa.toml')
  fs.writeFileSync(
    manifest,
    fs.readFileSync(manifest, 'utf8').replace('"flaky-solver"', '"copied-solver"')
  )
  await page.locator('aside').getByText('copied-solver').waitFor({ timeout: 15_000 })
  fs.rmSync(path.join(jobs, 'new'), { recursive: true })
  await page
    .locator('aside')
    .getByText('copied-solver')
    .waitFor({ state: 'detached', timeout: 15_000 })

  // Both come back at the next launch; a window closed beside another does not.
  const both = [fs.realpathSync(jobs), fs.realpathSync(path.join(library, 'campaigns'))]
  const reopened = await relaunch()
  while (reopened.app.windows().length < 2) {
    await reopened.app.waitForEvent('window')
  }
  let kept = JSON.parse(fs.readFileSync(session_path, 'utf8')).open
  log('reopened:', kept.join(', '))
  expect(JSON.stringify(kept) === JSON.stringify(both), `the session reopened ${kept}`)

  await reopened.app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()
      .find((win) => win.getTitle().startsWith('campaigns'))
      .close()
  })
  await reopened.page.waitForTimeout(500)
  const last = await relaunch()
  await last.page.locator('aside').getByText('solver-gpu').waitFor({ timeout: 20_000 })
  kept = JSON.parse(fs.readFileSync(session_path, 'utf8')).open
  log('after closing one:', kept.join(', '))
  expect(JSON.stringify(kept) === JSON.stringify([both[0]]), `the session reopened ${kept}`)
}
