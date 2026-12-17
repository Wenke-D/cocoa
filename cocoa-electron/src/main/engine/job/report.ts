// Reporting a job's run (convention §7.3, §11), automatically or by hand.

import fs from 'node:fs'
import { attachment_arg, prepare_attachments, settle_attachments } from '../attachments'
import { data_args, data_available } from '../data_dir'
import type { Engine } from '../engine'
import { EngineError } from '../errors'
import { run_env } from '../target'
import * as invoke from '../invoke'
import type { Invocation } from '../invoke'
import { apply_status, mail_off, now_stamp } from '../record'
import type { RunRecord } from '../record'
import { report_dir, report_on_disk } from '../report_paths'
import { locked_refusal } from '../report_lock'
import type { Job } from './job'
import { has_postprocess } from './postprocess'

/**
 * Whether the run's report is the step to run now (§7.3): the run is
 * `REPORTING`, or the step before left it for the report — `COMPLETED`, in a
 * job with no postprocess. A run `POSTPROCESSING` in a job that has dropped
 * its script goes on to its report too.
 */
export function report_due(job: Job, record: RunRecord): boolean {
  if (record.status === 'REPORTING') {
    return true
  }
  return (
    (record.status === 'COMPLETED' || record.status === 'POSTPROCESSING') && !has_postprocess(job)
  )
}

/**
 * Whether the run's report is on its way: its execution completed and the
 * steps after it have not all ended. A report on disk meanwhile is the one
 * being replaced.
 */
export function report_in_flight(record: RunRecord): boolean {
  return (
    record.status === 'COMPLETED' ||
    record.status === 'POSTPROCESSING' ||
    record.status === 'REPORTING'
  )
}

/**
 * Whether the run's postprocess and report can be asked for again, by hand
 * (§7.3.2): its execution completed, and the steps after it ended, whichever
 * way. A run whose execution failed has nothing to process or report.
 */
export function regenerable(record: RunRecord): boolean {
  return (
    record.status === 'SUCCEEDED' ||
    record.status === 'REPORT_FAILED' ||
    record.status === 'POSTPROCESS_FAILED'
  )
}

/**
 * Whether a report asked for alone would find no data to read (§7.9): the
 * job has a `[postprocess]` and the run nothing from it.
 */
export function lacks_data(job: Job, record: RunRecord): boolean {
  return has_postprocess(job) && !data_available(job.path, record)
}

/**
 * Asks for a run's report again, by hand (§7.3.2). Nothing runs here: the
 * run moves to the step asked for — `REPORTING`, or `POSTPROCESSING` — as the
 * automatic path moves it, and the refresh tick takes it from there, so the
 * outcome lands the way an automatic one does and a step is never run twice
 * at once. Refuses a run that cannot be reported by hand, and one whose
 * report is already on its way.
 *
 * `postprocess` asks for the job's postprocess first (§7.9). Without it the
 * report runs on the data the run has, and a run with none is refused: a
 * postprocess is never started unasked.
 */
export function request_report(job: Job, run_id: number, postprocess = false): void {
  const manifest = job.usable_manifest()
  const record = job.runs.record(run_id)
  if (report_in_flight(record)) {
    throw EngineError.validation(`the report of run ${run_id} is already running`)
  }
  if (!regenerable(record)) {
    throw EngineError.validation(`run ${run_id} (${record.status}) cannot be reported`)
  }
  if (record.report_locked === true) {
    throw locked_refusal(`run ${run_id}`, 'regenerate it')
  }
  if (postprocess && manifest.postprocess === null) {
    throw EngineError.validation(`\`${manifest.name}\` has no postprocess script`)
  }
  if (!postprocess && lacks_data(job, record)) {
    throw EngineError.validation(
      `run ${run_id} has no postprocess data; regenerate it with its postprocess`
    )
  }
  apply_status(record, postprocess ? 'POSTPROCESSING' : 'REPORTING', now_stamp())
  // The last attempt's failure is not this one's; the outcome brings its own.
  delete record.error
  mail_off(record)
  job.runs.write(record)
}

/**
 * Runs the report script for one run (§7.3, §11): `REPORTING` while it runs,
 * then `SUCCEEDED`, or `REPORT_FAILED` with the script's output. Throws the
 * failure it recorded.
 */
export async function report_run(engine: Engine, job: Job, run_id: number): Promise<void> {
  const manifest = job.usable_manifest()
  const record = job.runs.record(run_id)

  if (!report_due(job, record)) {
    throw EngineError.validation(`run ${run_id} (${record.status}) cannot be reported`)
  }

  if (record.status !== 'REPORTING') {
    apply_status(record, 'REPORTING', now_stamp())
    job.runs.write(record)
  }

  const folder = report_dir(job.path)
  try {
    fs.mkdirSync(folder, { recursive: true })
  } catch (cause) {
    throw EngineError.io(folder, cause)
  }
  prepare_attachments(job.path, run_id)
  const argv = [
    ...manifest.report.words,
    '--run',
    String(run_id),
    '--submission',
    record.submission_id,
    '--attachment-dir',
    attachment_arg(run_id),
    ...data_args(manifest, run_id)
  ]
  let invocation: Invocation
  try {
    invocation = await invoke.run(
      job.path,
      argv,
      engine.config.report_timeout,
      run_env(record),
      engine.closing.signal
    )
  } catch (cause) {
    throw EngineError.io(job.path, cause)
  } finally {
    settle_attachments(job.path, run_id)
  }

  const ok = invoke.invocation_ok(invocation) && report_on_disk(job.path, run_id)
  const detail = ok
    ? undefined
    : invoke.invocation_ok(invocation)
      ? `report script exited 0 but produced neither report/${run_id}.txt nor report/${run_id}.html`
      : invoke.invocation_output(invocation)

  if (ok) {
    apply_status(record, 'SUCCEEDED', now_stamp())
    delete record.error
    job.runs.write(record)
  } else {
    apply_status(record, 'REPORT_FAILED', now_stamp())
    record.error = detail
    job.runs.write(record)
  }

  if (detail !== undefined) {
    throw EngineError.invocation(
      manifest.report.display,
      invocation.exit,
      invocation.timed_out,
      detail
    )
  }
}
