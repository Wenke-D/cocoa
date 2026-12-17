// A job run's target cluster (convention §2): one of the names the job's
// manifest offers, bound at the start and kept for the run's whole life.
// cocoa knows a target by its name alone and hands it to every script of the
// run as `COCOA_TARGET_CLUSTER`; what the name means is the scripts' business.

import { EngineError } from './errors'
import type { Env } from './invoke'

/** The variable a job script reads its run's target cluster from (§6). */
export const TARGET_ENV = 'COCOA_TARGET_CLUSTER'

function listing(offered: string[]): string {
  return offered.map((name) => `\`${name}\``).join(', ')
}

/** Why `given` is not one of the targets `offered`, or `null` when it is. */
export function target_problem(offered: string[], given: unknown): string | null {
  if (given === undefined || given === null) {
    return `needs a target cluster: one of ${listing(offered)}`
  }
  if (typeof given !== 'string' || given.trim() === '') {
    return `needs a target cluster named by one of ${listing(offered)}`
  }
  if (!offered.includes(given)) {
    return `does not offer the target cluster \`${given}\`; it offers ${listing(offered)}`
  }
  return null
}

/**
 * Refuses a start's target unless the job's manifest offers it as it is now;
 * answers it. `job` is the job's name, for the refusal.
 */
export function validate_target(job: string, offered: string[], given: unknown): string {
  const problem = target_problem(offered, given)
  if (problem !== null) {
    throw EngineError.validation(`\`${job}\` ${problem}`)
  }
  return given as string
}

/**
 * The target a run's record carries, or `null` for one recorded before
 * targets existed — or edited by hand into something that names none.
 */
export function recorded_target(record: { target_cluster?: unknown }): string | null {
  const target = record.target_cluster
  return typeof target === 'string' && target.trim() !== '' && !target.includes('\0')
    ? target
    : null
}

/**
 * The variables a job script is started with for a run on `target`. A run
 * recorded before targets existed has none, and its scripts get none: cocoa
 * never guesses where such a run went.
 */
export function target_env(target: string | null): Env {
  return target === null ? {} : { [TARGET_ENV]: target }
}

/** The variables every script of a recorded job run is started with. */
export function run_env(record: { target_cluster?: unknown }): Env {
  return target_env(recorded_target(record))
}
