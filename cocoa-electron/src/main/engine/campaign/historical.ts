// Historical runs are read-only inputs to the aggregate. Keep them out of
// the member list, which drives cancellation, regeneration and deletion.
import type { Engine } from '../engine'
import type { HistoricalRun, RunRecord } from '../record'
import { started_at } from '../record'
import { report_on_disk } from '../report_paths'

type HistoricalInput =
  | { problem: null; job_path: string; record: RunRecord }
  | { problem: string; job_path: string | null }

/** On subsequent reads check the original start, since deleting the newest
 * run frees its id for reuse (§12.1). Never link to the replacement. */
export function historical_input(
  engine: Engine,
  input: { job: string; run_id: number; started_at?: string }
): HistoricalInput {
  const { job, run_id } = input
  const source = engine.find_job_by_name(job)
  const record = source?.runs.find(run_id) ?? null
  const name = `historical run \`${job}\` #${run_id}`
  if (
    source === null ||
    record === null ||
    (input.started_at !== undefined && started_at(record) !== input.started_at)
  ) {
    return { job_path: null, problem: `${name} cannot be resolved` }
  }
  if (record.status !== 'SUCCEEDED') {
    return {
      job_path: source.path,
      problem: `${name} must have succeeded (currently ${record.status})`
    }
  }
  if (!report_on_disk(source.path, run_id)) {
    return { job_path: source.path, problem: `${name} has no report` }
  }
  return { job_path: source.path, record, problem: null }
}

export function historical_problems(engine: Engine, runs: HistoricalRun[] = []): string[] {
  return runs.flatMap((run) => historical_input(engine, run).problem ?? [])
}
