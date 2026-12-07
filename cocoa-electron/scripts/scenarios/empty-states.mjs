// The empty page's states (§12), photographed. Launched with
// COCOA_BOOTSTRAP_DELAY_MS so the Starting state exists long enough to see;
// then the daily state over the library; then an opened folder that holds no
// experiment.

import fs from 'node:fs'
import path from 'node:path'

export async function run({ page, shot, log, wait_text, relaunch, library }) {
  // 1. Starting: the bootstrap answer is held by the delay.
  await page.getByText('Reading the experiment folders').waitFor({ timeout: 10_000 })
  await shot('empty-1-starting')
  log('starting state captured')

  // 2. The daily state: experiments listed, none selected.
  await wait_text('solver-gpu', 20_000)
  await page.getByText('Select an experiment in the Explorer').waitFor({ timeout: 10_000 })
  await shot('empty-3-experiments')
  log('daily state captured:', await page.locator('.glance').innerText())

  // 3. A folder without experiments.
  const bare = path.join(path.dirname(library), 'bare')
  fs.mkdirSync(bare, { recursive: true })
  const { app } = await relaunch([bare])
  // The library's window came back too; the folder just given has the other one.
  while (app.windows().length < 2) {
    await app.waitForEvent('window')
  }
  const empty = app.windows().find((window) => window.url().includes('bare'))
  await empty.getByText('No experiments in').waitFor({ timeout: 20_000 })
  await shot('empty-2-no-experiments', empty)
  log('no-experiments state captured')
}
