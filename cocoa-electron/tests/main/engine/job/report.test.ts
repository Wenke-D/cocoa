import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Engine } from '../../../../src/main/engine/engine'
import { build_world } from '../../../../src/main/engine/world'
import type { RunRecord } from '../../../../src/main/engine/record'
import { engine, poll_job, refresh_to_rest, settle } from '../../../support/engine'
import { failure, throws } from '../../../support/failure'
import { exists, is_file, read_text, write, write_script } from '../../../support/files'
import { campaign_folder, job_folder } from '../../../support/fixtures'
import { record_path } from '../../../support/run_paths'
import { cleanup_temp_dirs, temp_dir } from '../../../support/temp_dir'

afterEach(cleanup_temp_dirs)

describe('reports', () => {
  it('heals a failed auto report when asked again by hand', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'flaky-report')
    const cocoa = engine(dir)
    const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await settle(cocoa)
    write(job, 'poll-state', 'COMPLETED')
    await poll_job(cocoa, job)

    write(job, 'report-state', 'fail')
    expect(await failure(cocoa.report_run(job, run_id))).toContain('exploded')
    const record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('REPORT_FAILED')
    expect(record.error).toContain('exploded')
    expect(record.history.map((change) => change.status)).toEqual([
      'STARTING',
      'COMPLETED',
      'REPORTING',
      'REPORT_FAILED'
    ])

    fs.rmSync(path.join(job, 'report-state'))
    cocoa.request_report(job, run_id)
    await refresh_to_rest(cocoa)
    expect(cocoa.job(job).runs.record(run_id).status).toBe('SUCCEEDED')
    expect(is_file(job, 'report', `${run_id}.txt`)).toBe(true)
  })

  /** A completed run whose report script is `script`, reported by one tick. */
  async function completed_with(name: string, script: string): Promise<[string, Engine, number]> {
    const dir = temp_dir()
    const job = job_folder(dir, name)
    write_script(job, 'report.sh', script)
    const cocoa = engine(dir)
    const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await settle(cocoa)
    write(job, 'poll-state', 'COMPLETED')
    await refresh_to_rest(cocoa)
    return [job, cocoa, run_id]
  }

  it('takes an HTML-only report as one that landed (§11)', async () => {
    const [job, cocoa, run_id] = await completed_with(
      'html-only',
      'mkdir -p report\necho "<p>the long read</p>" > "report/$2.html"\n'
    )
    expect(cocoa.job(job).runs.record(run_id).status).toBe('SUCCEEDED')
    expect(build_world(cocoa, null).job_runs[job][String(run_id)].report).toMatchObject({
      Available: { files: [{ format: 'Html' }] }
    })
  })

  it('takes a report that wrote neither file as a failed report, naming both', async () => {
    const [job, cocoa, run_id] = await completed_with('no-report', 'exit 0\n')
    const record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('REPORT_FAILED')
    expect(record.error).toContain(`neither report/${run_id}.txt nor report/${run_id}.html`)
  })
})

/** Swaps in a report script that writes its argv as the report, so a test can read it back. */
function telling_report(job: string): void {
  write_script(job, 'report.sh', 'mkdir -p report\necho "$*" > "report/$2.txt"\n')
}

// A step that fails ends the run (§9): a run whose execution failed has
// nothing to process or report, so no later step runs for it.
describe('a run whose execution did not complete', () => {
  it('ends a failed run there, with no report, automatic or by hand', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'cfd-solver')
    const cocoa = engine(dir)
    const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await settle(cocoa)

    write(job, 'poll-state', 'FAILED mesh stage diverged')
    const tick = await refresh_to_rest(cocoa)
    expect(tick.reports_run).toBe(0)
    expect(tick.report_errors).toEqual([])

    const record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('FAILED')
    expect(record.reason).toBe('mesh stage diverged')
    expect(record.error).toBeUndefined()
    expect(record.history.map((change) => change.status)).toEqual(['STARTING', 'FAILED'])
    expect(exists(job, 'report', `${run_id}.txt`)).toBe(false)

    expect(throws(() => cocoa.request_report(job, run_id))).toContain('cannot be reported')
    expect(await failure(cocoa.report_run(job, run_id))).toContain('cannot be reported')
    const run = build_world(cocoa, null).job_runs[job][String(run_id)]
    expect(run).toMatchObject({ status: 'Failed', report: 'Missing', report_rerunnable: false })

    // Terminal: no more polls, and still no report.
    write(job, 'poll-state', 'COMPLETED')
    expect((await refresh_to_rest(cocoa)).reports_run).toBe(0)
    expect((await poll_job(cocoa, job)).changed).toEqual([])
    expect(cocoa.job(job).runs.record(run_id).status).toBe('FAILED')
  })

  it('writes nothing more on a failed run after a close and a reopen', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'closed-after-failure')
    const cocoa = engine(dir)
    const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await settle(cocoa)
    write(job, 'poll-state', 'FAILED')
    await poll_job(cocoa, job)
    const on_disk = JSON.parse(read_text(record_path(job, run_id))) as RunRecord
    expect(on_disk.status).toBe('FAILED')

    const reopened = engine(dir)
    expect((await refresh_to_rest(reopened)).reports_run).toBe(0)
    expect(reopened.job(job).runs.record(run_id).status).toBe('FAILED')
    expect(exists(job, 'report', `${run_id}.txt`)).toBe(false)
  })

  it('deletes a failed run at once', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'failed-and-gone')
    const cocoa = engine(dir)
    const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await settle(cocoa)
    write(job, 'poll-state', 'FAILED')
    await poll_job(cocoa, job)

    cocoa.delete_run(job, run_id)
    expect(exists(job, 'runs', String(run_id))).toBe(false)
  })

  it('gives a CANCELLED run no report, automatic or by hand', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'stopped')
    const cocoa = engine(dir)
    const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await settle(cocoa)

    write(job, 'poll-state', 'CANCELLED')
    const tick = await refresh_to_rest(cocoa)
    expect(tick.reports_run).toBe(0)
    const record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('CANCELLED')
    expect(await failure(cocoa.report_run(job, run_id))).toContain('cannot be reported')
    expect(exists(job, 'report', `${run_id}.txt`)).toBe(false)
  })

  // The campaign's execution is its members' runs (§9.1): one that failed
  // leaves the campaign FAILED, with no report of its own (§8.3).
  it("leaves a campaign FAILED and without a report when a member's execution failed", async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'member-job')
    const campaign = campaign_folder(dir, 'nightly', ['member-job'])
    const cocoa = engine(dir)
    const start = await cocoa.start_campaign(campaign, { mesh: 'fine' }, 'human')
    await settle(cocoa)
    const member = start.members[0].run_id

    write(job, 'poll-state', 'FAILED no convergence')
    await refresh_to_rest(cocoa)
    await refresh_to_rest(cocoa)

    expect(cocoa.job(job).runs.record(member).status).toBe('FAILED')
    expect(exists(job, 'report', `${member}.txt`)).toBe(false)

    expect(cocoa.campaign_status(campaign, start.run_id).status).toBe('FAILED')
    expect(cocoa.campaign(campaign).runs.record(start.run_id).report).toBeUndefined()
    expect(exists(campaign, 'report', `${start.run_id}.txt`)).toBe(false)
    expect(await failure(cocoa.campaign_report(campaign, start.run_id))).toContain(
      'no campaign report'
    )
  })
})

// A re-run by hand moves the run to `REPORTING`, as the step before it does, and the refresh tick
// runs it: one path for the outcome, and never two scripts at once (§7.3.2).
describe('re-running a report by hand', () => {
  async function at(status: string, name: string): Promise<[string, Engine, number]> {
    const dir = temp_dir()
    const job = job_folder(dir, name)
    telling_report(job)
    const cocoa = engine(dir)
    const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await settle(cocoa)
    write(job, 'poll-state', status)
    await refresh_to_rest(cocoa)
    return [job, cocoa, run_id]
  }

  it('re-runs a succeeded run through REPORTING, overwriting its report', async () => {
    const [job, cocoa, run_id] = await at('COMPLETED', 'rerun-ok')
    write_script(job, 'report.sh', 'mkdir -p report\necho "second" > "report/$2.txt"\n')

    cocoa.request_report(job, run_id)
    let record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('REPORTING')
    let run = build_world(cocoa, null).job_runs[job][String(run_id)]
    expect(run).toMatchObject({ report: 'Generating', report_rerunnable: false })
    expect(throws(() => cocoa.request_report(job, run_id))).toContain('already running')

    expect((await refresh_to_rest(cocoa)).reports_run).toBe(1)
    record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('SUCCEEDED')
    expect(read_text(job, 'report', `${run_id}.txt`)).toBe('second\n')
    run = build_world(cocoa, null).job_runs[job][String(run_id)]
    expect(run.report_rerunnable).toBe(true)
    // The run ended when it first succeeded; a re-run does not move that.
    const first = record.history.find((change) => change.status === 'SUCCEEDED')
    expect(record.history.filter((change) => change.status === 'SUCCEEDED')).toHaveLength(2)
    expect(run.ended_at).toBe(first?.at)
  })

  it('takes a failed re-run as the automatic path does: REPORT_FAILED, healable again', async () => {
    const [job, cocoa, run_id] = await at('COMPLETED', 'rerun-breaks')
    write_script(job, 'report.sh', 'echo "new script broke" >&2\nexit 1\n')

    cocoa.request_report(job, run_id)
    const tick = await refresh_to_rest(cocoa)
    expect(tick.report_errors.map((error) => error.message).join()).toContain('new script broke')
    let record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('REPORT_FAILED')
    expect(record.error).toContain('new script broke')

    telling_report(job)
    cocoa.request_report(job, run_id)
    expect(cocoa.job(job).runs.record(run_id).error).toBeUndefined()
    await refresh_to_rest(cocoa)
    record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('SUCCEEDED')
    expect(read_text(job, 'report', `${run_id}.txt`)).toMatch(/^--run /)
  })

  it('refuses what the engine would not report by hand', async () => {
    const [job, cocoa, run_id] = await at('RUNNING', 'rerun-refused')
    expect(throws(() => cocoa.request_report(job, run_id))).toContain('cannot be reported')
    expect(build_world(cocoa, null).job_runs[job][String(run_id)].report_rerunnable).toBe(false)

    write(job, 'poll-state', 'CANCELLED')
    await refresh_to_rest(cocoa)
    expect(throws(() => cocoa.request_report(job, run_id))).toContain('cannot be reported')

    write(job, 'poll-state', 'FAILED')
    const failed = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await settle(cocoa)
    await refresh_to_rest(cocoa)
    expect(cocoa.job(job).runs.record(failed).status).toBe('FAILED')
    expect(throws(() => cocoa.request_report(job, failed))).toContain('cannot be reported')

    // A launch that failed has nothing to report on either.
    const orphan = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    cocoa.close()
    await refresh_to_rest(cocoa)
    expect(cocoa.job(job).runs.record(orphan).status).toBe('LAUNCH_FAILED')
    expect(throws(() => cocoa.request_report(job, orphan))).toContain('cannot be reported')
  })
})
