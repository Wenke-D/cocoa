// Postprocessing a job's run (convention §7.9): the optional `[postprocess]`
// script, which produces the run's data before its report reads them.

import { discard_staging, install_staging, prepare_staging, staging_count } from '../data_dir'
import type { Engine } from '../engine'
import { EngineError, as_engine_error } from '../errors'
import { run_env } from '../target'
import * as invoke from '../invoke'
import type { Invocation } from '../invoke'
import { apply_status, now_stamp } from '../record'
import type { RunRecord } from '../record'
import type { Job } from './job'

/** Whether the job has a `[postprocess]` script (§7.9), as its manifest was last read. */
export function has_postprocess(job: Job): boolean {
  return (job.manifest?.postprocess ?? null) !== null
}

/**
 * Whether the run's postprocess is the step to run now (§7.9): the job has
 * the script, and the run is `POSTPROCESSING`, or `COMPLETED` and so left
 * for it. The report waits for it.
 */
export function postprocess_due(job: Job, record: RunRecord): boolean {
  return (
    has_postprocess(job) && (record.status === 'COMPLETED' || record.status === 'POSTPROCESSING')
  )
}

/**
 * Runs the postprocess script for one run (§7.9). The script fills a staging
 * directory; only when it exits 0 and left something there does the staging
 * become the run's data, so the data a run has are always one whole attempt's.
 *
 * The run is `POSTPROCESSING` while the script runs — on disk too, so a
 * close in the middle leaves the step due and the next open runs it again.
 * It moves on to `REPORTING` when the attempt counts and ends
 * `POSTPROCESS_FAILED` when it does not: no report is run on data the
 * attempt did not produce. Throws the failure it recorded.
 */
export async function postprocess_run(engine: Engine, job: Job, run_id: number): Promise<void> {
  const manifest = job.usable_manifest()
  const command = manifest.postprocess
  if (command === null) {
    throw EngineError.validation(`\`${manifest.name}\` has no postprocess script`)
  }
  const record = job.runs.record(run_id)
  if (!postprocess_due(job, record)) {
    throw EngineError.validation(`run ${run_id} (${record.status}) cannot be postprocessed`)
  }
  if (record.status !== 'POSTPROCESSING') {
    apply_status(record, 'POSTPROCESSING', now_stamp())
    job.runs.write(record)
  }

  const staging = prepare_staging(job.path, run_id)
  const argv = [
    ...command.words,
    '--run',
    String(run_id),
    '--submission',
    record.submission_id,
    '--data-dir',
    staging
  ]
  let failure: EngineError | null
  try {
    const invocation = await invoke.run(
      job.path,
      argv,
      command.timeout ?? engine.config.postprocess_timeout,
      run_env(record),
      engine.closing.signal
    )
    failure = failure_of(command.display, invocation, job.path, staging)
  } catch (cause) {
    failure = EngineError.io(job.path, cause)
  }
  // Killed by the close, or the run deleted under it: nothing lands.
  if (engine.closed || job.runs.find(run_id) !== record) {
    return
  }

  if (failure === null) {
    try {
      install_staging(job.path, run_id, staging)
    } catch (cause) {
      failure = as_engine_error(job.path, cause)
    }
  }
  const now = now_stamp()
  if (failure === null) {
    record.postprocess = { at: now, data_at: now }
    apply_status(record, 'REPORTING', now)
  } else {
    discard_staging(job.path, staging)
    const data_at = record.postprocess?.data_at
    record.postprocess = {
      at: now,
      error: failure.message,
      ...(data_at !== undefined ? { data_at } : {})
    }
    apply_status(record, 'POSTPROCESS_FAILED', now)
    record.error = failure.message
  }
  job.runs.write(record)
  if (failure !== null) {
    throw failure
  }
}

/** Why the attempt does not count, or `null`: the script must exit 0 and deliver something. */
function failure_of(
  script: string,
  invocation: Invocation,
  folder: string,
  staging: string
): EngineError | null {
  if (!invoke.invocation_ok(invocation)) {
    return EngineError.invocation(
      script,
      invocation.exit,
      invocation.timed_out,
      invoke.invocation_output(invocation)
    )
  }
  if (staging_count(folder, staging) === 0) {
    return EngineError.validation(`\`${script}\` exited 0 but wrote nothing into ${staging}`)
  }
  return null
}
