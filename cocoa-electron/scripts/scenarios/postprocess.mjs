import fs from 'node:fs'
import path from 'node:path'

// A job with a postprocess (convention §7.9, §17.5): the run's page gains a
// `Data` row, and `Regenerate` becomes a split button — the report alone, or
// the postprocess first. The library's solver has no postprocess; its copy
// here is given a stand-in that takes a few seconds and can be made to fail.

export const folders = ['jobs/solver-gpu']

const POSTPROCESS = `#!/bin/sh
dir=""
while [ $# -gt 0 ]; do
  case "$1" in
    --data-dir) dir="$2"; shift 2 ;;
    *) shift ;;
  esac
done
echo "half-made" > "$dir/residuals.csv"
sleep 4
[ -f postprocess-fail ] && { echo "the reduction ran out of scratch space" >&2; exit 1; }
printf 'step,residual\\n1,2.1e-07\\n' > "$dir/residuals.csv"
echo "reduced on $(date)" > "$dir/summary.txt"
`

export async function run({ page, shot, log, wait_text, library }) {
  const solver = path.join(library, 'jobs/solver-gpu')
  fs.writeFileSync(path.join(solver, 'postprocess.sh'), POSTPROCESS, { mode: 0o755 })
  fs.appendFileSync(
    path.join(solver, 'cocoa.toml'),
    '\n[postprocess]\ncommand = "./postprocess.sh"\n'
  )
  // The next refresh tick reloads the manifest.
  await new Promise((resolve) => setTimeout(resolve, 5_000))

  await wait_text('solver-gpu', 20_000)
  await page.locator('aside').getByText('solver-gpu').click()
  await page.locator('button.start').click()
  await page.locator('form').waitFor({ timeout: 10_000 })
  await page.locator('#param-nodes').fill('8')
  await page.locator('#target-cluster').click()
  await page.getByRole('option', { name: 'local', exact: true }).click()
  await page.locator('#param-gpu').fill('0')
  await page.locator('button[type="submit"]').click()

  const data_row = page.locator('.fact', { has: page.locator('dt', { hasText: /^Data$/ }) })
  const row_text = async () => (await data_row.innerText()).replace(/\n/g, ' | ')
  const data = path.join(solver, 'runs/0/data')

  // The first completion: the postprocess, then the report.
  await wait_text('Postprocess is running.', 40_000)
  log('while postprocessing:', await row_text())
  log('report row:', await page.getByText('The report follows it.').innerText())
  if (fs.existsSync(data)) {
    throw new Error('the run has data before its postprocess has ended')
  }
  await shot('postprocessing')

  await wait_text('Succeeded', 40_000)
  const face = page.getByRole('button', { name: 'Regenerate', exact: true })
  await face.waitFor({ timeout: 10_000 })
  log('data row:', await row_text())
  log('data:', fs.readdirSync(data).join(', '))
  log('open:', await data_row.getByRole('button', { name: 'Open' }).getAttribute('title'))
  await shot('succeeded')

  // The two depths, the report alone first.
  const chevron = page.getByRole('button', { name: 'Choose what to regenerate' })
  await chevron.click()
  const menu = page.getByRole('menu')
  await menu.waitFor({ timeout: 5_000 })
  log('menu:', (await menu.innerText()).replace(/\n/g, ' | '))
  await shot('menu')

  // A postprocess that fails keeps the data and the report the run had.
  const written = fs.statSync(path.join(data, 'residuals.csv')).mtimeMs
  fs.writeFileSync(path.join(solver, 'postprocess-fail'), '')
  await page.getByRole('menuitem', { name: /Postprocess and report/ }).click()
  await wait_text('Postprocess is running.', 10_000)
  await wait_text('Postprocess failed', 30_000)
  log('after a failed postprocess:', await row_text())
  log('header:', (await page.locator('header').first().innerText()).replace(/\n/g, ' '))
  if (fs.statSync(path.join(data, 'residuals.csv')).mtimeMs !== written) {
    throw new Error('a failed postprocess changed the data')
  }
  if (fs.readFileSync(path.join(data, 'residuals.csv'), 'utf8').includes('half-made')) {
    throw new Error('a half-made attempt became the data')
  }
  await shot('postprocess-failed')

  // The report alone, on the data that are still there: no postprocess runs.
  fs.rmSync(path.join(solver, 'postprocess-fail'))
  await face.click()
  await wait_text('Succeeded', 30_000)
  await face.waitFor({ timeout: 10_000 })
  if (fs.statSync(path.join(data, 'residuals.csv')).mtimeMs !== written) {
    throw new Error('regenerating the report alone ran the postprocess')
  }
  log('after the report alone:', await row_text())
  await shot('report-only')

  // The postprocess again: new data, then the report.
  await chevron.click()
  await page.getByRole('menuitem', { name: /Postprocess and report/ }).click()
  await wait_text('Postprocess is running.', 10_000)
  await wait_text('Succeeded', 40_000)
  await face.waitFor({ timeout: 10_000 })
  if (fs.statSync(path.join(data, 'residuals.csv')).mtimeMs === written) {
    throw new Error('regenerating with the postprocess left the old data')
  }
  log('after the postprocess again:', await row_text())
  await shot('postprocess-again')
}
