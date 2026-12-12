// Reading a job run's record written before each status named its step
// (convention §9): `ERROR` and `ANALYZING` become the words that say which
// step the run was at.

import type { RunRecord } from './record'
import type { Status } from './status'

/** A status as an older cocoa may have written it. */
type WrittenStatus = Status | 'ERROR' | 'ANALYZING'

/**
 * Brings a record read from disk to today's vocabulary, in place. `ANALYZING`
 * was the report under way. `ERROR` was a step cocoa ran failing, and the
 * history before it says which: the report's once the cluster had said
 * `COMPLETED`, the deploy's straight after `DEPLOYING`, the launch's
 * otherwise. The report a `FAILED` run was once given is no longer part of
 * the record; its files stay where they are.
 */
export function upgrade_record(record: RunRecord): RunRecord {
  const history = record.history as { status: WrittenStatus; at: string }[]
  let completed = false
  let previous: WrittenStatus | null = null
  for (const change of history) {
    const written = change.status
    if (written === 'ANALYZING') {
      change.status = 'REPORTING'
    } else if (written === 'ERROR') {
      change.status = completed
        ? 'REPORT_FAILED'
        : previous === 'DEPLOYING'
          ? 'DEPLOY_FAILED'
          : 'LAUNCH_FAILED'
    }
    completed ||= written === 'COMPLETED'
    previous = written
  }
  const status = record.status as WrittenStatus
  if (status === 'ANALYZING') {
    record.status = 'REPORTING'
  } else if (status === 'ERROR') {
    const last = record.history[record.history.length - 1]
    record.status =
      previous === 'ERROR' ? last.status : completed ? 'REPORT_FAILED' : 'LAUNCH_FAILED'
  }
  delete (record as { report?: unknown }).report
  return record
}
