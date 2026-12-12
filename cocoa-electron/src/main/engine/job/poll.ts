// Polling one active run (convention §7.2, §10).

import type { Engine } from '../engine'
import { EngineError } from '../errors'
import * as invoke from '../invoke'
import type { Invocation } from '../invoke'
import { apply_status, now_stamp } from '../record'
import type { RunRecord } from '../record'
import { from_poll_word, is_terminal } from '../status'
import type { Status } from '../status'
import type { Job } from './job'

/** What one poll did to its run. */
export interface PollAnswer {
  /** The status the run moved to, or `null` when it stayed where it was. */
  changed: Status | null
  /** What the script said that was ignored. */
  warnings: string[]
}

/**
 * Whether the run is polled (§7.2): the cluster has not said its last word
 * about it. A run whose launch script has not returned yet has no submission
 * id to poll by; it is the launch's business until harvest collects it. Once
 * a poll has said `COMPLETED` the run is the report's: a poll that ran beside
 * the report would write `COMPLETED` back over `ANALYZING`.
 */
export function pollable(record: RunRecord): boolean {
  return (
    !is_terminal(record.status) &&
    record.status !== 'COMPLETED' &&
    record.status !== 'ANALYZING' &&
    record.submission_id !== ''
  )
}

/**
 * Polls one run with one `poll` script call (§7.2, §10): the answer needs no
 * submission prefix, and one run's slow or broken poll never speaks for
 * another's. Throws for a script that is broken, after it marks the run
 * `UNREACHABLE`.
 */
export async function poll_run(engine: Engine, job: Job, run_id: number): Promise<PollAnswer> {
  const manifest = job.usable_manifest()
  const record = job.runs.record(run_id)
  const answer: PollAnswer = { changed: null, warnings: [] }
  if (!pollable(record)) {
    return answer
  }
  // Another operation may land while the script runs — there is no queue.
  // The history length is the record's version: a cancel during the poll
  // moves it, and an answer formed before that move is stale and must not
  // land: it would write the pre-cancel status back over CANCELLING.
  const seen = record.history.length

  const argv = [...manifest.poll.words, '--submission', record.submission_id]
  let invocation: Invocation
  try {
    invocation = await invoke.run(
      job.path,
      argv,
      engine.config.poll_timeout,
      {},
      engine.closing.signal
    )
  } catch (cause) {
    throw EngineError.io(job.path, cause)
  }
  const now = now_stamp()
  if (engine.closed || record.history.length !== seen) {
    return answer
  }

  const lines = invoke.cocoa_return_lines(invocation.stdout)
  if (!invoke.invocation_ok(invocation) || lines.length === 0) {
    // Broken code rather than an unreachable scheduler — a poll answers
    // exactly one line, always (§7.2) — but cocoa cannot see the run
    // either way (§10). Mark it, and raise the failure loudly.
    const detail =
      lines.length === 0 && invoke.invocation_ok(invocation)
        ? 'poll script answered nothing'
        : invoke.invocation_output(invocation)
    if (record.status !== 'UNREACHABLE') {
      apply_status(record, 'UNREACHABLE', now, `poll script failed: ${detail}`)
      job.runs.write(record)
    }
    throw EngineError.invocation(
      manifest.poll.display,
      invocation.exit,
      invocation.timed_out,
      detail
    )
  }

  if (lines.length > 1) {
    answer.warnings.push(`run ${run_id}: extra poll lines ignored`)
  }
  const match = lines[0].match(/^(\S+)(?:\s+(.*))?$/)
  if (match === null) {
    answer.warnings.push(`malformed poll line ignored: \`${lines[0]}\``)
    return answer
  }
  const [, word, rest] = match
  const reason = rest?.trim() !== '' ? rest?.trim() : undefined
  const status = word === 'UNREACHABLE' ? 'UNREACHABLE' : from_poll_word(word)
  if (status === null) {
    answer.warnings.push(`unknown status \`${word}\` for run ${run_id} ignored`)
    return answer
  }
  if (record.status !== status) {
    apply_status(record, status, now, reason)
    // The report a failed run owes is written with the verdict, in one
    // write: a close before the script lands leaves it owed, and the next
    // session takes it like an ANALYZING run's (§7.3.1).
    if (status === 'FAILED') {
      record.report = { attempted: false }
    }
    job.runs.write(record)
    answer.changed = status
  }
  return answer
}
