// The history's row menu (§22.6): a run's parameters used again — at once,
// and as a draft on the Start page.

import fs from 'node:fs'
import path from 'node:path'

export async function run({ page, shot, log, wait_text, library }) {
  await wait_text('solver-gpu', 20_000)
  await page.locator('aside').getByText('solver-gpu').click()
  await page.locator('button.start').click()
  await page.locator('form').waitFor({ timeout: 10_000 })
  await page.locator('#param-nodes').fill('2')
  const target = page.locator('#target-cluster')
  const launch = page.locator('button[type="submit"]')
  if (!(await launch.isDisabled()) || !(await target.innerText()).includes('Choose')) {
    throw new Error('A job with two targets needs an explicit choice')
  }
  await target.click()
  await page.getByRole('option', { name: 'local', exact: true }).click()
  await page.locator('#param-gpu').fill('0')
  await page.locator('button[type="submit"]').click()
  await page.locator('button.cancel').waitFor({ timeout: 15_000 })

  // Back on the overview, the history carries the parameters, last and widest.
  await page.locator('aside').getByText('solver-gpu').click()
  await page.locator('table.runs').waitFor({ timeout: 5_000 })
  log('history:', (await page.locator('table.runs').innerText()).replace(/\n/g, ' | '))
  await shot('history')

  // Start again: a new row, the same parameters, the page does not move.
  await page.locator('table.runs tbody tr').first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Start over' }).click()
  await wait_text('Run 1 started', 15_000)
  await page.locator('table.runs tbody tr').nth(1).waitFor({ timeout: 5_000 })
  const rows = await page.locator('table.runs tbody tr').allInnerTexts()
  log('after start again:', rows.map((row) => row.replace(/\n/g, ' | ')).join(' // '))
  if (!rows.every((row) => row.includes('local') && row.includes('--gpu 0 --nodes 2'))) {
    throw new Error('the new run does not carry the same parameters')
  }
  await shot('started-again')

  // Start with…: the Start page, filled in.
  await page.locator('table.runs tbody tr').first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Refill', exact: true }).click()
  await page.locator('form').waitFor({ timeout: 5_000 })
  const nodes = await page.locator('#param-nodes').inputValue()
  const gpu = await page.locator('#param-gpu').inputValue()
  log('prefilled:', { nodes, gpu })
  if (nodes !== '2' || gpu !== '0') {
    throw new Error('the Start page was not filled from the run')
  }
  await wait_text('filled in', 5_000)
  await shot('prefilled')
  if (!(await target.innerText()).includes('local')) {
    throw new Error('Refill lost the run’s target')
  }

  // Removing the selected target must never silently route a draft or an
  // old run to the only remaining one.
  const manifest = path.join(library, 'jobs/solver-gpu/cocoa.toml')
  fs.writeFileSync(
    manifest,
    fs.readFileSync(manifest, 'utf8').replace('["local", "beta"]', '["beta"]')
  )
  await target.filter({ hasText: 'Choose' }).waitFor({ timeout: 15000 })
  if (!(await launch.isDisabled()) || (await page.locator('#param-nodes').inputValue()) !== '2') {
    throw new Error('A target change discarded the draft or silently switched it')
  }
  await page.locator('aside').getByText('solver-gpu').click()
  await page.locator('table.runs tbody tr').first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Start over' }).click()
  await target.filter({ hasText: 'Choose' }).waitFor({ timeout: 5000 })
  if (!(await launch.isDisabled())) {
    throw new Error('Start over must require a replacement target')
  }
  await target.click()
  await page.getByRole('option', { name: 'beta', exact: true }).click()
  if (!(await launch.isEnabled())) {
    throw new Error('Selecting a replacement target must enable Launch')
  }
  await page.locator('aside').getByText('solver-gpu').click()
  await page.locator('button.start').click()
  await target.filter({ hasText: 'beta' }).waitFor({ timeout: 5000 })
  log('Removed targets require a new choice. A fresh launch selects the sole target.')
}
