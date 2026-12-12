import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { copy_report } from '../../../src/main/engine/report_copy'
import { throws } from '../../support/failure'
import { cleanup_temp_dirs, temp_dir } from '../../support/temp_dir'

afterEach(cleanup_temp_dirs)

/** An experiment folder holding run 3's report in both formats, one attachment, and another run's. */
function reported_folder(): string {
  const folder = temp_dir()
  fs.mkdirSync(path.join(folder, 'report'))
  fs.writeFileSync(path.join(folder, 'report', '3.txt'), 'converged\n')
  fs.writeFileSync(path.join(folder, 'report', '3.html'), '<h1>converged</h1>')
  fs.mkdirSync(path.join(folder, 'runs', '3', 'report', 'attachment'), { recursive: true })
  fs.writeFileSync(path.join(folder, 'runs', '3', 'report', 'attachment', 'timings.csv'), 'a,b\n')
  fs.writeFileSync(path.join(folder, 'runs', '3', 'run.json'), '{}')
  fs.writeFileSync(path.join(folder, 'report', '4.txt'), 'another run\n')
  return folder
}

describe('copy_report', () => {
  // A report is self-contained (§11.1): its files are the whole copy.
  it('copies the run’s report files under the name given, and nothing else', () => {
    const folder = reported_folder()
    const kept = temp_dir()
    const destination = path.join(kept, 'solver-run-3-report')

    expect(copy_report(folder, 3, destination)).toEqual([
      `${destination}.txt`,
      `${destination}.html`
    ])
    expect(fs.readdirSync(kept).sort()).toEqual([
      'solver-run-3-report.html',
      'solver-run-3-report.txt'
    ])
    expect(fs.readFileSync(`${destination}.txt`, 'utf8')).toBe('converged\n')
    expect(fs.readFileSync(`${destination}.html`, 'utf8')).toBe('<h1>converged</h1>')
  })

  it('copies the one format a report has, and takes a typed extension as the name’s end', () => {
    const folder = temp_dir()
    fs.mkdirSync(path.join(folder, 'report'))
    fs.writeFileSync(path.join(folder, 'report', '0.txt'), 'done\n')
    const kept = temp_dir()

    expect(copy_report(folder, 0, path.join(kept, 'plain'))).toEqual([path.join(kept, 'plain.txt')])
    expect(copy_report(folder, 0, path.join(kept, 'typed.txt'))).toEqual([
      path.join(kept, 'typed.txt')
    ])
    expect(copy_report(folder, 0, path.join(kept, 'other.HTML'))).toEqual([
      path.join(kept, 'other.txt')
    ])
    expect(fs.readdirSync(kept).sort()).toEqual(['other.txt', 'plain.txt', 'typed.txt'])
  })

  it('refuses a run with no report, and a name that is taken', () => {
    const folder = reported_folder()
    const kept = temp_dir()
    const destination = path.join(kept, 'copy')
    expect(throws(() => copy_report(folder, 9, destination))).toBe('run 9 has no report to save')
    expect(fs.readdirSync(kept)).toEqual([])

    // Taken by either format: neither file is written.
    fs.writeFileSync(`${destination}.html`, 'mine')
    expect(throws(() => copy_report(folder, 3, destination))).toBe(
      `${destination}.html already exists; save the report under a new name`
    )
    expect(fs.readdirSync(kept)).toEqual(['copy.html'])
    expect(fs.readFileSync(`${destination}.html`, 'utf8')).toBe('mine')
  })
})
