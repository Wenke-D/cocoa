// Use the scratch library to compare a new run with a previous campaign's
// member, then aggregate the same history without dispatching anything.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

export async function run({ page, library, wait_text, shot }) {
  await wait_text('nightly-benchmark', 20_000)
  const campaign = path.join(library, 'campaigns/nightly-benchmark')
  fs.writeFileSync(
    path.join(library, 'jobs/solver-gpu/poll.py'),
    'print("COCOA_RETURN: COMPLETED")\n'
  )
  const history = { historical_run: { job: 'solver-gpu', run_id: 0 } }
  const call = { job: 'solver-gpu', target_cluster: 'local', params: { nodes: '64', gpu: '0' } }
  const historical = page.getByRole('table', { name: 'Historical Runs' })
  const regenerate = page.getByRole('button', { name: 'Regenerate', exact: true })
  async function start(label, entries) {
    fs.writeFileSync(
      path.join(campaign, 'plan.sh'),
      '#!/bin/sh\n' +
        entries.map((entry) => `echo 'COCOA_RETURN: ${JSON.stringify(entry)}'\n`).join('')
    )
    await page.locator('aside').getByText('nightly-benchmark').click()
    await page.locator('button.start').click()
    await page.locator('#param-sweep').fill(label)
    await page.locator('button[type="submit"]').click()
    await regenerate.waitFor({ timeout: 60_000 })
  }
  await start('original', [call])
  await start('comparison', [history, { ...call, params: { nodes: '128', gpu: '0' } }])
  const report = page.locator('pre.text')
  await report.filter({ hasText: 'Historical Runs' }).waitFor()
  assert.match(
    await report.innerText(),
    /run 1 +solver-gpu.*128[\s\S]*Historical Runs[\s\S]*run 0 +solver-gpu.*64/
  )
  assert.match(await historical.innerText(), /--nodes 64/)
  assert.match(await page.locator('header').first().innerText(), /1 \/ 1 finished/)
  await shot('mixed')
  await historical.locator('tbody tr').click()
  assert.match(await page.locator('header h1').innerText(), /^0$/)
  assert.match(await page.locator('aside .selected').first().innerText(), /solver-gpu/)
  await start('aggregate', [history])
  assert.equal(await page.locator('table').count(), 1)
  assert.equal(await page.getByRole('button', { name: 'Choose what to regenerate' }).count(), 0)
  await regenerate.click()
  await page
    .getByText(/being generated/)
    .first()
    .waitFor()
  await regenerate.waitFor({ timeout: 30_000 })
  await report.filter({ hasText: 'Historical Runs' }).waitFor()
  assert.doesNotMatch(await report.innerText(), /Members/)
  await shot('only-history')
  assert.deepEqual(fs.readdirSync(path.join(library, 'jobs/solver-gpu/runs')).sort(), ['0', '1'])
}
