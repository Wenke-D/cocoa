// What a run's status means for what may be done with it.

import type { JobRun, RunStatus } from './world'

const TERMINAL: readonly RunStatus[] = [
  'Succeeded',
  'Failed',
  'Cancelled',
  'Deploy failed',
  'Launch failed',
  'Postprocess failed',
  'Report failed',
  'Member missing'
]

export function is_terminal(status: RunStatus): boolean {
  return TERMINAL.includes(status)
}

export function is_active(status: RunStatus): boolean {
  return !is_terminal(status)
}

/** Whether the run ended neither succeeded nor cancelled: a step of it failed (convention §9). */
export function is_failure(status: RunStatus): boolean {
  return is_terminal(status) && status !== 'Succeeded' && status !== 'Cancelled'
}

/**
 * Whether a job run can be deleted from its own page or row: finished, not
 * dispatched by a campaign (§16.4). A locked report is set aside here: the
 * page says why Delete is unavailable rather than hide it (convention §7.3.3).
 */
export function is_deletable(run: JobRun): boolean {
  return is_terminal(run.status) && typeof run.origin === 'string'
}

const CANCELLABLE: readonly RunStatus[] = ['Starting', 'Pending', 'Running']

/**
 * Whether a run is still the cluster's to stop. `Cancelling` is excluded: the
 * request is already in flight, and asking twice is not a second answer. An
 * unreachable run displays as `Running`, and is cancellable — not knowing its
 * status is no reason to be unable to stop it.
 */
export function is_cancellable(status: RunStatus): boolean {
  return CANCELLABLE.includes(status)
}
