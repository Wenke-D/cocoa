import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CONFIG } from '../../../../src/main/engine/config'
import type { Engine } from '../../../../src/main/engine/engine'
import type { RunRecord } from '../../../../src/main/engine/record'
import { build_world } from '../../../../src/main/engine/world'
import { engine, refresh_to_rest, settle } from '../../../support/engine'
import { throws } from '../../../support/failure'
import { exists, read_text, write, write_script } from '../../../support/files'
import { job_folder, postprocess_job_folder, postprocesses } from '../../../support/fixtures'
import { record_path } from '../../../support/run_paths'
import { cleanup_temp_dirs, temp_dir } from '../../../support/temp_dir'

afterEach(cleanup_temp_dirs)

/** A run of the postprocess fixture that poll will answer `status` for; nothing has ticked yet. */
async function finished(
  name: string,
  status = 'COMPLETED',
  config = DEFAULT_CONFIG
): Promise<[string, Engine, number]> {
  const dir = temp_dir()
  const job = postprocess_job_folder(dir, name)
  const cocoa = engine(dir, config)
  const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
  await settle(cocoa)
  write(job, 'poll-state', status)
  return [job, cocoa, run_id]
}

/** The same, followed to the end: postprocessed and reported. */
async function succeeded(name: string): Promise<[string, Engine, number]> {
  const [job, cocoa, run_id] = await finished(name)
  await refresh_to_rest(cocoa)
  expect(cocoa.job(job).runs.record(run_id).status).toBe('SUCCEEDED')
  return [job, cocoa, run_id]
}

function data(job: string, run_id: number, file = 'residuals.csv'): string {
  return read_text(job, 'runs', String(run_id), 'data', file).trim()
}

/** The staging directories the run has, by name: one while an attempt runs, none after. */
function stagings(job: string, run_id: number): string[] {
  return fs
    .readdirSync(path.join(job, 'runs', String(run_id)))
    .filter((entry) => entry.startsWith('data.new'))
}

function report(job: string, run_id: number): string {
  return read_text(job, 'report', `${run_id}.txt`).trim()
}

function view(cocoa: Engine, job: string, run_id: number) {
  return build_world(cocoa, null).job_runs[job][String(run_id)]
}

async function held(cocoa: Engine, job: string, count: number): Promise<void> {
  await vi.waitFor(() => expect(postprocesses(job)).toHaveLength(count), { timeout: 10_000 })
}

describe('a job with no postprocess', () => {
  it('runs as it did, and is refused one', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'plain')
    const cocoa = engine(dir)
    const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await settle(cocoa)
    write(job, 'poll-state', 'COMPLETED')
    const tick = await refresh_to_rest(cocoa)

    expect(tick.postprocesses_run).toBe(0)
    const record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('SUCCEEDED')
    expect(record.postprocess).toBeUndefined()
    expect(exists(job, 'runs', String(run_id), 'data')).toBe(false)
    expect(view(cocoa, job, run_id).postprocess).toBeNull()
    expect(view(cocoa, job, run_id).report_rerunnable).toBe(true)
    expect(throws(() => cocoa.request_report(job, run_id, true))).toBe(
      '`plain` has no postprocess script'
    )
    expect(cocoa.job(job).runs.record(run_id).status).toBe('SUCCEEDED')
  })
})

describe('the first postprocess', () => {
  it('runs when the run completes, and the report after it, on its data', async () => {
    const [job, cocoa, run_id] = await finished('first')
    const tick = await refresh_to_rest(cocoa)

    expect(tick.postprocesses_run).toBe(1)
    expect(tick.reports_run).toBe(1)
    expect(tick.postprocess_errors).toEqual([])
    expect(postprocesses(job)).toEqual([String(run_id)])
    const record = cocoa.job(job).runs.record(run_id)
    expect(record.history.map((change) => change.status)).toEqual([
      'STARTING',
      'COMPLETED',
      'POSTPROCESSING',
      'REPORTING',
      'SUCCEEDED'
    ])
    expect(record.postprocess?.error).toBeUndefined()
    expect(record.postprocess?.data_at).toBe(record.postprocess?.at)
    expect(data(job, run_id)).toBe('residual 1')
    expect(report(job, run_id)).toBe(`run ${run_id}: residual 1`)
    expect(stagings(job, run_id)).toEqual([])

    const run = view(cocoa, job, run_id)
    expect(run.postprocess).toMatchObject({ running: false, error: null, data_items: 1 })
    expect(run.postprocess?.data_at).toBe(record.postprocess?.data_at)
    expect(run.report_rerunnable).toBe(true)
  })

  it('is given the staging directory, and its report the data directory', async () => {
    const [job, cocoa, run_id] = await finished('told')
    write_script(job, 'postprocess.sh', 'echo "$*" > postprocess-args\necho x > "$6/x"\n')
    write_script(job, 'report.sh', 'mkdir -p report\necho "$*" > "report/$2.txt"\n')
    await refresh_to_rest(cocoa)

    expect(read_text(job, 'postprocess-args').trim()).toMatch(
      new RegExp(
        `^--run ${run_id} --submission sub-${run_id} --data-dir runs/${run_id}/data\\.new\\.\\w+$`
      )
    )
    expect(report(job, run_id)).toBe(
      `--run ${run_id} --submission sub-${run_id} ` +
        `--attachment-dir runs/${run_id}/report/attachment --data-dir runs/${run_id}/data`
    )
  })

  it('ends the run POSTPROCESS_FAILED when it fails, with no report run on nothing', async () => {
    const [job, cocoa, run_id] = await finished('broken')
    write(job, 'postprocess-state', 'fail')
    const tick = await refresh_to_rest(cocoa)

    expect(tick.reports_run).toBe(0)
    expect(tick.postprocess_errors.map((error) => error.message)).toEqual([
      '`./postprocess.sh` exited 1: postprocess broke'
    ])
    const record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('POSTPROCESS_FAILED')
    expect(record.history.map((change) => change.status)).toEqual([
      'STARTING',
      'COMPLETED',
      'POSTPROCESSING',
      'POSTPROCESS_FAILED'
    ])
    expect(record.error).toBe('`./postprocess.sh` exited 1: postprocess broke')
    expect(record.postprocess).toMatchObject({ error: record.error })
    expect(view(cocoa, job, run_id).status).toBe('Postprocess failed')
    expect(record.postprocess?.data_at).toBeUndefined()
    // The half-made file never becomes the run's data.
    expect(exists(job, 'runs', String(run_id), 'data')).toBe(false)
    expect(stagings(job, run_id)).toEqual([])
    expect(exists(job, 'report', `${run_id}.txt`)).toBe(false)

    // Failed is failed: no tick tries again unasked.
    expect((await refresh_to_rest(cocoa)).postprocesses_run).toBe(0)
  })

  it('counts an exit 0 that delivered nothing as a failure', async () => {
    const [job, cocoa, run_id] = await finished('empty-handed')
    write_script(job, 'postprocess.sh', 'exit 0\n')
    await refresh_to_rest(cocoa)
    const record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('POSTPROCESS_FAILED')
    expect(record.error).toMatch(
      new RegExp(
        `^\`\\./postprocess\\.sh\` exited 0 but wrote nothing into runs/${run_id}/data\\.new\\.\\w+$`
      )
    )
  })

  it('times out on its own allowance, the manifest’s before cocoa’s', async () => {
    const [slow, cocoa, slow_id] = await finished('slow', 'COMPLETED', {
      ...DEFAULT_CONFIG,
      postprocess_timeout: 200
    })
    write_script(slow, 'postprocess.sh', 'sleep 5\n')
    await refresh_to_rest(cocoa)
    expect(cocoa.job(slow).runs.record(slow_id).error).toBe('`./postprocess.sh` timed out')

    const [own, other, own_id] = await finished('own-allowance')
    fs.appendFileSync(path.join(own, 'cocoa.toml'), 'timeout = 0.2\n')
    write_script(own, 'postprocess.sh', 'sleep 5\n')
    await refresh_to_rest(other)
    expect(other.job(own).runs.record(own_id).error).toBe('`./postprocess.sh` timed out')
  })
})

describe('regenerating', () => {
  it('re-runs the report alone, on the data the run has', async () => {
    const [job, cocoa, run_id] = await succeeded('report-only')
    const written = cocoa.job(job).runs.record(run_id).postprocess
    write(job, 'postprocess-value', '2')
    write_script(
      job,
      'report.sh',
      'mkdir -p report\necho "second $(cat "$8/residuals.csv")" > "report/$2.txt"\n'
    )

    cocoa.request_report(job, run_id)
    expect(cocoa.job(job).runs.record(run_id).status).toBe('REPORTING')
    expect(view(cocoa, job, run_id).postprocess?.running).toBe(false)
    const tick = await refresh_to_rest(cocoa)

    expect(tick.postprocesses_run).toBe(0)
    expect(tick.reports_run).toBe(1)
    expect(postprocesses(job)).toHaveLength(1)
    expect(cocoa.job(job).runs.record(run_id).postprocess).toEqual(written)
    expect(data(job, run_id)).toBe('residual 1')
    expect(report(job, run_id)).toBe('second residual 1')
    expect(cocoa.job(job).runs.record(run_id).status).toBe('SUCCEEDED')
  })

  it('re-runs the postprocess first when asked, and reports on its new data', async () => {
    const [job, cocoa, run_id] = await succeeded('both')
    const before = cocoa.job(job).runs.record(run_id).postprocess?.data_at
    const ended = view(cocoa, job, run_id).ended_at
    write(job, 'postprocess-value', '2')

    cocoa.request_report(job, run_id, true)
    expect(view(cocoa, job, run_id)).toMatchObject({
      status: 'Postprocessing',
      report: 'Generating',
      report_rerunnable: false
    })
    expect(view(cocoa, job, run_id).postprocess).toMatchObject({
      running: true,
      data_at: before,
      rerunnable: false
    })
    expect(throws(() => cocoa.request_report(job, run_id, true))).toBe(
      `the report of run ${run_id} is already running`
    )
    const tick = await refresh_to_rest(cocoa)

    expect(tick.postprocesses_run).toBe(1)
    expect(tick.reports_run).toBe(1)
    expect(postprocesses(job)).toHaveLength(2)
    expect(data(job, run_id)).toBe('residual 2')
    expect(report(job, run_id)).toBe(`run ${run_id}: residual 2`)
    const record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('SUCCEEDED')
    expect(record.postprocess?.data_at).not.toBe(before)
    // The run ended when it first succeeded; a regenerate does not move that.
    expect(view(cocoa, job, run_id).ended_at).toBe(ended)
  })

  it('keeps the data and the report it had when the new postprocess fails', async () => {
    const [job, cocoa, run_id] = await succeeded('kept')
    const before = cocoa.job(job).runs.record(run_id).postprocess?.data_at
    write(job, 'postprocess-state', 'fail')

    cocoa.request_report(job, run_id, true)
    const tick = await refresh_to_rest(cocoa)

    expect(tick.reports_run).toBe(0)
    const record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('POSTPROCESS_FAILED')
    expect(record.postprocess?.error).toContain('postprocess broke')
    expect(record.postprocess?.data_at).toBe(before)
    expect(data(job, run_id)).toBe('residual 1')
    expect(report(job, run_id)).toBe(`run ${run_id}: residual 1`)
    expect(stagings(job, run_id)).toEqual([])
    const run = view(cocoa, job, run_id)
    expect(run.postprocess).toMatchObject({ running: false, data_at: before, rerunnable: true })
    expect(run.postprocess?.error).toContain('postprocess broke')

    // The data an earlier attempt wrote are still good for a report alone.
    expect(run.report_rerunnable).toBe(true)
    cocoa.request_report(job, run_id)
    await refresh_to_rest(cocoa)
    expect(postprocesses(job)).toHaveLength(2)
    expect(cocoa.job(job).runs.record(run_id).status).toBe('SUCCEEDED')
    expect(cocoa.job(job).runs.record(run_id).postprocess?.error).toContain('postprocess broke')
  })

  it('never shows a half-made attempt as the run’s data', async () => {
    const [job, cocoa, run_id] = await succeeded('half-made')
    write(job, 'postprocess-hold', '')
    write(job, 'postprocess-value', '2')
    cocoa.request_report(job, run_id, true)
    await cocoa.refresh()
    await held(cocoa, job, 2)

    const [staging] = stagings(job, run_id)
    expect(read_text(job, 'runs', String(run_id), staging, 'residuals.csv').trim()).toBe(
      'half-made'
    )
    expect(data(job, run_id)).toBe('residual 1')
    // Held, it is started once: a tick meanwhile starts neither it nor the report.
    const meanwhile = await cocoa.refresh()
    expect(meanwhile.postprocesses_run).toBe(0)
    expect(meanwhile.reports_run).toBe(0)

    fs.rmSync(path.join(job, 'postprocess-hold'))
    await refresh_to_rest(cocoa)
    expect(data(job, run_id)).toBe('residual 2')
  })

  it('re-runs only the report after a report that failed', async () => {
    const [job, cocoa, run_id] = await finished('report-broke')
    write(job, 'report-state', 'fail')
    await refresh_to_rest(cocoa)
    let record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('REPORT_FAILED')
    expect(record.error).toContain('exploded')
    expect(record.postprocess?.error).toBeUndefined()
    expect(data(job, run_id)).toBe('residual 1')

    fs.rmSync(path.join(job, 'report-state'))
    cocoa.request_report(job, run_id)
    const tick = await refresh_to_rest(cocoa)
    expect(tick.postprocesses_run).toBe(0)
    expect(postprocesses(job)).toHaveLength(1)
    record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('SUCCEEDED')
    expect(report(job, run_id)).toBe(`run ${run_id}: residual 1`)
  })

  it('refuses a report alone on a run with no data, and starts no postprocess', async () => {
    const [job, cocoa, run_id] = await finished('no-data')
    write(job, 'postprocess-state', 'fail')
    await refresh_to_rest(cocoa)
    expect(view(cocoa, job, run_id).report_rerunnable).toBe(false)
    expect(view(cocoa, job, run_id).postprocess?.rerunnable).toBe(true)

    expect(throws(() => cocoa.request_report(job, run_id))).toBe(
      `run ${run_id} has no postprocess data; regenerate it with its postprocess`
    )
    expect(cocoa.job(job).runs.record(run_id).status).toBe('POSTPROCESS_FAILED')
    expect((await refresh_to_rest(cocoa)).postprocesses_run).toBe(0)
    expect(postprocesses(job)).toHaveLength(1)

    fs.rmSync(path.join(job, 'postprocess-state'))
    cocoa.request_report(job, run_id, true)
    await refresh_to_rest(cocoa)
    expect(cocoa.job(job).runs.record(run_id).status).toBe('SUCCEEDED')
    expect(report(job, run_id)).toBe(`run ${run_id}: residual 1`)
  })

  it('goes on to the report when the job dropped its postprocess while one was due', async () => {
    const [job, cocoa, run_id] = await succeeded('dropped-script')
    cocoa.request_report(job, run_id, true)
    const manifest = read_text(job, 'cocoa.toml')
    write(job, 'cocoa.toml', manifest.slice(0, manifest.indexOf('[postprocess]')))
    const tick = await refresh_to_rest(cocoa)
    expect(tick.postprocesses_run).toBe(0)
    expect(tick.reports_run).toBe(1)
    expect(postprocesses(job)).toHaveLength(1)
    expect(cocoa.job(job).runs.record(run_id).status).toBe('SUCCEEDED')
  })

  it('is held back by a locked report, in either depth', async () => {
    const [job, cocoa, run_id] = await succeeded('locked')
    cocoa.set_report_lock(job, run_id, true)
    for (const postprocess of [false, true]) {
      expect(throws(() => cocoa.request_report(job, run_id, postprocess))).toBe(
        `the report of run ${run_id} is locked; unlock it to regenerate it`
      )
    }
    expect(cocoa.job(job).runs.record(run_id).status).toBe('SUCCEEDED')

    cocoa.set_report_lock(job, run_id, false)
    cocoa.request_report(job, run_id, true)
    expect(throws(() => cocoa.set_report_lock(job, run_id, true))).toContain('is being generated')
  })
})

describe('a run whose execution failed', () => {
  it('is neither postprocessed nor reported, automatically or by hand', async () => {
    const [job, cocoa, run_id] = await finished('failed', 'FAILED diverged')
    const tick = await refresh_to_rest(cocoa)

    expect(tick.postprocesses_run).toBe(0)
    expect(tick.reports_run).toBe(0)
    expect(postprocesses(job)).toEqual([])
    const record = cocoa.job(job).runs.record(run_id)
    expect(record.status).toBe('FAILED')
    expect(record.history.map((change) => change.status)).toEqual(['STARTING', 'FAILED'])
    expect(record.postprocess).toBeUndefined()
    expect(exists(job, 'runs', String(run_id), 'data')).toBe(false)
    expect(exists(job, 'report', `${run_id}.txt`)).toBe(false)

    const run = view(cocoa, job, run_id)
    expect(run.report_rerunnable).toBe(false)
    expect(run.postprocess?.rerunnable).toBe(false)
    for (const postprocess of [false, true]) {
      expect(throws(() => cocoa.request_report(job, run_id, postprocess))).toBe(
        `run ${run_id} (FAILED) cannot be reported`
      )
    }
  })
})

describe('a close and a reopen', () => {
  it('runs only the report when the postprocess had landed', async () => {
    const [job, cocoa, run_id] = await finished('landed', 'COMPLETED', {
      ...DEFAULT_CONFIG,
      report_limit: 0
    })
    await refresh_to_rest(cocoa)
    expect(cocoa.job(job).runs.record(run_id).status).toBe('REPORTING')
    expect(postprocesses(job)).toHaveLength(1)
    cocoa.close()

    const reopened = engine(path.dirname(job))
    const tick = await refresh_to_rest(reopened)
    expect(tick.postprocesses_run).toBe(0)
    expect(tick.reports_run).toBe(1)
    expect(postprocesses(job)).toHaveLength(1)
    expect(reopened.job(job).runs.record(run_id).status).toBe('SUCCEEDED')
    expect(report(job, run_id)).toBe(`run ${run_id}: residual 1`)
  })

  it('runs the postprocess again when the close cut it short', async () => {
    const [job, cocoa, run_id] = await finished('cut-short')
    write(job, 'postprocess-hold', '')
    await cocoa.refresh(true)
    await cocoa.refresh()
    await held(cocoa, job, 1)
    cocoa.close()
    await cocoa.postprocessing.settle()

    const on_disk = JSON.parse(read_text(record_path(job, run_id))) as RunRecord
    expect(on_disk.status).toBe('POSTPROCESSING')
    expect(on_disk.postprocess).toBeUndefined()
    expect(stagings(job, run_id)).toHaveLength(1)
    expect(exists(job, 'runs', String(run_id), 'data')).toBe(false)

    fs.rmSync(path.join(job, 'postprocess-hold'))
    const reopened = engine(path.dirname(job))
    const tick = await refresh_to_rest(reopened)
    expect(tick.postprocesses_run).toBe(1)
    expect(postprocesses(job)).toHaveLength(2)
    expect(reopened.job(job).runs.record(run_id).status).toBe('SUCCEEDED')
    expect(data(job, run_id)).toBe('residual 1')
    expect(stagings(job, run_id)).toEqual([])
  })

  it('keeps a report asked for alone a report alone', async () => {
    const [job, cocoa, run_id] = await succeeded('asked-alone')
    cocoa.request_report(job, run_id)
    cocoa.close()

    const reopened = engine(path.dirname(job))
    const tick = await refresh_to_rest(reopened)
    expect(tick.postprocesses_run).toBe(0)
    expect(tick.reports_run).toBe(1)
    expect(postprocesses(job)).toHaveLength(1)
    expect(reopened.job(job).runs.record(run_id).status).toBe('SUCCEEDED')
  })

  it('reads a record written before postprocess existed', async () => {
    const [job, cocoa, run_id] = await succeeded('older')
    const old = { ...cocoa.job(job).runs.record(run_id) }
    delete old.postprocess
    cocoa.close()
    fs.writeFileSync(record_path(job, run_id), JSON.stringify(old, null, 2))
    fs.rmSync(path.join(job, 'runs', String(run_id), 'data'), { recursive: true })

    const reopened = engine(path.dirname(job))
    const tick = await refresh_to_rest(reopened)
    expect(tick.postprocesses_run).toBe(0)
    expect(tick.reports_run).toBe(0)
    const run = view(reopened, job, run_id)
    expect(run.status).toBe('Succeeded')
    expect(run.postprocess).toMatchObject({ running: false, at: null, data_at: null })
    expect(run.report_rerunnable).toBe(false)
    expect(run.postprocess?.rerunnable).toBe(true)
  })
})

describe('a long postprocess', () => {
  it('holds up neither the tick, nor another run, nor a report', async () => {
    const dir = temp_dir()
    const slow = postprocess_job_folder(dir, 'long')
    const quick = job_folder(dir, 'quick')
    const cocoa = engine(dir)
    const slow_id = await cocoa.start_job(slow, 'local', { size: '1' }, { gpu: '0' }, 'human')
    const quick_id = await cocoa.start_job(quick, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await settle(cocoa)
    write(slow, 'poll-state', 'COMPLETED')
    write(slow, 'postprocess-hold', '')

    await cocoa.refresh(true)
    await cocoa.refresh()
    await held(cocoa, slow, 1)
    expect(cocoa.job(slow).runs.record(slow_id).status).toBe('POSTPROCESSING')
    expect(cocoa.job(quick).runs.record(quick_id).status).toBe('RUNNING')

    // The other run is polled, completes and is reported while it runs.
    write(quick, 'poll-state', 'COMPLETED')
    const started = performance.now()
    await cocoa.refresh(true)
    await cocoa.refresh()
    await cocoa.reporting.settle()
    expect(performance.now() - started).toBeLessThan(5_000)
    expect(cocoa.job(quick).runs.record(quick_id).status).toBe('SUCCEEDED')
    expect(cocoa.postprocessing.holds(slow, slow_id)).toBe(true)
    expect(cocoa.job(slow).runs.record(slow_id).status).toBe('POSTPROCESSING')

    fs.rmSync(path.join(slow, 'postprocess-hold'))
    await refresh_to_rest(cocoa)
    expect(cocoa.job(slow).runs.record(slow_id).status).toBe('SUCCEEDED')
  })

  it('keeps no more postprocesses running than its own limit', async () => {
    const dir = temp_dir()
    const job = postprocess_job_folder(dir, 'queued')
    const cocoa = engine(dir, { ...DEFAULT_CONFIG, postprocess_limit: 1 })
    await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await cocoa.start_job(job, 'local', { size: '2' }, { gpu: '0' }, 'human')
    await settle(cocoa)
    write(job, 'poll-state', 'COMPLETED')
    write(job, 'postprocess-hold', '')

    expect((await cocoa.refresh(true)).postprocesses_run).toBe(1)
    expect((await cocoa.refresh()).postprocesses_run).toBe(0)
    expect(cocoa.postprocessing.count()).toBe(1)

    fs.rmSync(path.join(job, 'postprocess-hold'))
    await refresh_to_rest(cocoa)
    await refresh_to_rest(cocoa)
    expect(postprocesses(job)).toHaveLength(2)
    expect(
      cocoa
        .job(job)
        .runs.all()
        .map((run) => run.record?.status)
    ).toEqual(['SUCCEEDED', 'SUCCEEDED'])
  })
})

describe('deleting', () => {
  it('waits for a postprocess, then takes the data with the run', async () => {
    const [job, cocoa, run_id] = await succeeded('deleted')
    cocoa.request_report(job, run_id, true)
    expect(throws(() => cocoa.delete_run(job, run_id))).toContain('is not finished')
    await refresh_to_rest(cocoa)

    expect(exists(job, 'runs', String(run_id), 'data', 'residuals.csv')).toBe(true)
    cocoa.delete_run(job, run_id)
    expect(exists(job, 'runs', String(run_id))).toBe(false)
    expect(exists(job, 'report', `${run_id}.txt`)).toBe(false)
  })
})
