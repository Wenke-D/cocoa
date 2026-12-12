// The polls of the active runs (convention §7.2). The refresh tick starts
// them and does not wait for them: an answer lands on its record when the
// script returns. At most `poll_limit` polls are in flight at once, which
// bounds the connections cocoa holds to a cluster however many runs there
// are. Every tick fills the free places, the run that waited longest first.

import type { Engine } from './engine'
import { as_engine_error } from './errors'
import type { EngineError } from './errors'
import type { Job } from './job/job'
import { poll_run, pollable } from './job/poll'
import { Underway } from './underway'

interface Broken {
  folder: string
  run_id: number
  error: EngineError
}

function key_of(folder: string, run_id: number): string {
  return `${folder}\n${run_id}`
}

export class Polls {
  private readonly engine: Engine
  private readonly underway = new Underway()
  /** When each run's last poll ended, on the `performance.now()` clock. */
  private readonly answered = new Map<string, number>()
  /** The runs whose last poll was broken (§10), until their next one. */
  private readonly broken = new Map<string, Broken>()

  constructor(engine: Engine) {
    this.engine = engine
  }

  /**
   * Starts polls into the free places, the run whose last poll ended longest
   * ago first and a run never polled before any other. Answers how many.
   */
  start_due(): number {
    const waiting: { job: Job; run_id: number; since: number }[] = []
    for (const job of this.engine.jobs()) {
      if (job.manifest === null) {
        continue
      }
      for (const view of job.runs.all()) {
        if (
          view.record !== null &&
          pollable(view.record) &&
          !this.underway.holds(job.path, view.run_id)
        ) {
          const since = this.answered.get(key_of(job.path, view.run_id)) ?? -Infinity
          waiting.push({ job, run_id: view.run_id, since })
        }
      }
    }
    waiting.sort((a, b) => a.since - b.since)
    const free = Math.max(0, this.engine.config.poll_limit - this.underway.count())
    const taken = waiting.slice(0, free)
    for (const { job, run_id } of taken) {
      this.underway.start(job.path, run_id, () => this.poll(job, run_id))
    }
    return taken.length
  }

  /** Whether any run of the folder has its poll in flight. */
  holds_any(folder: string): boolean {
    return this.underway.holds_any(folder)
  }

  /** Waits until no poll is in flight. */
  async settle(): Promise<void> {
    await this.underway.settle()
  }

  /**
   * The failures that stand: the first of each job, as long as the run it
   * is about is still polled. A broken poll script fails for every run of
   * its job, and one sentence says so.
   */
  errors(): EngineError[] {
    const first_of_job = new Map<string, EngineError>()
    for (const [key, broken] of this.broken) {
      const job = this.engine.jobs().find((candidate) => candidate.path === broken.folder)
      const record = job?.runs.find(broken.run_id) ?? null
      if (record === null || !pollable(record)) {
        this.broken.delete(key)
      } else if (!first_of_job.has(broken.folder)) {
        first_of_job.set(broken.folder, broken.error)
      }
    }
    return [...first_of_job.values()]
  }

  private async poll(job: Job, run_id: number): Promise<void> {
    const key = key_of(job.path, run_id)
    try {
      const answer = await poll_run(this.engine, job, run_id)
      this.broken.delete(key)
      if (answer.changed !== null) {
        this.engine.findings.poll_changes.push([run_id, answer.changed])
      }
      this.engine.findings.poll_warnings.push(...answer.warnings)
    } catch (cause) {
      this.broken.set(key, {
        folder: job.path,
        run_id,
        error: as_engine_error(job.path, cause)
      })
    }
    const record = job.runs.find(run_id)
    if (record !== null && pollable(record)) {
      this.answered.set(key, performance.now())
    } else {
      this.answered.delete(key)
    }
  }
}
