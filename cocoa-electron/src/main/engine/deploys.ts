// A job's deploy (convention §7.6). Like a launch (`in_flight.ts`), a deploy
// is spawned rather than waited for: its runs are recorded `DEPLOYING` at
// once, and the refresh tick collects the script's outcome.
//
// Each target cluster has its own deployment, so a deploy is of one job to one
// target. A job's deploys still run one at a time, whatever their targets:
// the deploy script works in the job's one folder. Those one start or one
// campaign start needs run as stages of one deploy, each spawned once the one
// before it has landed, and the job's gate is held until the last is done.

import { EngineError } from './errors'
import type { Engine } from './engine'
import * as invoke from './invoke'
import type { Invocation, Running } from './invoke'
import type { Job } from './job/job'
import type { JobManifest } from './manifest'
import type { Release } from './job_gates'
import { apply_status, now_stamp } from './record'
import { target_env } from './target'

/** A run waiting on its job's deploy: the launch it takes once that is done. */
export interface Waiting {
  run_id: number
  argv: string[]
  /** The launch command as the manifest spelled it, for its errors. */
  script: string
}

/** One target's deploy, and the runs on that target waiting for it. */
export interface DeployStage {
  target_cluster: string
  waiting: Waiting[]
}

/** A job's deploy under way: the stage whose script runs, and those still to come. */
interface DeployInFlight {
  /** The job's folder. */
  path: string
  /** The deploy command as the manifest spelled it, for its errors. */
  script: string
  words: string[]
  /** The stage whose script is running. */
  current: DeployStage
  running: Running
  /** The stages after it, in order. */
  next: DeployStage[]
  /** Lets the job's gate go once the last stage's runs are launched. */
  release: () => void
}

/** The deploys spawned and not yet collected (§7.6). */
export class Deploys {
  private readonly engine: Engine
  /** Deploys spawned and not yet collected by the refresh tick. */
  private deploying: DeployInFlight[] = []
  // There is one gate per job. Track its reservations until the gate opens,
  // including across awaits between a CURRENT launch and a STALE deploy,
  // or between two targets. A refresh must never take them for leftovers.
  private readonly reserved = new Map<string, Set<number>>()

  hold(path: string, ids: Set<number>, release: Release): Release {
    this.reserved.set(path, ids)
    return () => {
      this.reserved.delete(path)
      release()
    }
  }

  constructor(engine: Engine) {
    this.engine = engine
  }

  /**
   * Spawns the job's `deploy` (§7.6) for the first stage's target, for runs
   * already recorded `DEPLOYING`, and holds the gate until `harvest` has
   * launched the last stage's runs. A script that cannot be spawned at all
   * lets the gate go and throws; the caller drops the runs it reserved.
   */
  async begin(
    job: Job,
    manifest: JobManifest,
    stages: DeployStage[],
    release: Release
  ): Promise<void> {
    const [first, ...next] = stages
    if (first === undefined) {
      release()
      return
    }
    let running: Running
    try {
      running = await this.spawn(job.path, manifest.deploy.words, first.target_cluster)
    } catch (cause) {
      release()
      throw EngineError.io(job.path, cause)
    }
    this.deploying.push({
      path: job.path,
      script: manifest.deploy.display,
      words: [...manifest.deploy.words],
      current: first,
      running,
      next,
      release
    })
  }

  private spawn(path: string, words: string[], target: string): Promise<Running> {
    return invoke.spawn(path, [...words], this.engine.config.deploy_timeout, target_env(target))
  }

  count(): number {
    return this.deploying.length
  }

  /** Whether one run is waiting on a deploy this engine is holding. */
  holds(path: string, run_id: number): boolean {
    return this.reserved.get(path)?.has(run_id) ?? false
  }

  /** Whether a start or deployment holds the folder. */
  holds_any(path: string): boolean {
    return this.reserved.has(path)
  }

  /**
   * Collects the deploys that have finished since the last look (§7.6). A
   * deploy that exited 0 launches every run waiting on it, as a start would
   * have; one that failed moves them all to `DEPLOY_FAILED` with its output,
   * since none of them was ever launched. Either way the job's next stage is
   * deployed then, whatever the last one did — its target's deployment is its
   * own — and the gate opens once there is none left.
   */
  async harvest(): Promise<EngineError[]> {
    const errors: EngineError[] = []
    const done: [DeployInFlight, Invocation][] = []
    const still: DeployInFlight[] = []
    for (const deploy of this.deploying) {
      const invocation = deploy.running.try_finish()
      if (invocation === null) {
        still.push(deploy)
      } else {
        done.push([deploy, invocation])
      }
    }
    // Taken out before the awaits below, so a harvest that overlaps this
    // one never collects the same deploy twice.
    this.deploying = still

    for (const [deploy, invocation] of done) {
      let continued = false
      try {
        if (invoke.invocation_ok(invocation)) {
          errors.push(...(await this.launch_waiting(deploy)))
        } else {
          errors.push(this.fail_waiting(deploy, deploy.current, invocation))
        }
        continued = await this.continue_with_next(deploy, errors)
      } finally {
        if (!continued) {
          deploy.release()
        }
      }
    }
    return errors
  }

  /**
   * Spawns the deploy's next stage, if it has one. Answers whether one runs
   * now, still holding the gate. A stage whose script cannot be spawned ends
   * its runs `DEPLOY_FAILED`, and the stage after it is tried.
   */
  private async continue_with_next(
    deploy: DeployInFlight,
    errors: EngineError[]
  ): Promise<boolean> {
    while (deploy.next.length > 0 && !this.engine.closed) {
      const [stage, ...rest] = deploy.next
      deploy.next = rest
      try {
        const running = await this.spawn(deploy.path, deploy.words, stage.target_cluster)
        this.deploying.push({ ...deploy, current: stage, running, next: rest })
        return true
      } catch (cause) {
        const failure = EngineError.io(deploy.path, cause)
        for (const waiting of stage.waiting) {
          this.mark_failed(
            deploy.path,
            waiting.run_id,
            'DEPLOY_FAILED',
            `deploy failed: ${failure.message}`
          )
        }
        errors.push(failure)
      }
    }
    for (const stage of deploy.next) {
      for (const waiting of stage.waiting) {
        this.mark_failed(
          deploy.path,
          waiting.run_id,
          'DEPLOY_FAILED',
          'cocoa closed before the deploy started; the run was never launched'
        )
      }
    }
    return false
  }

  private async launch_waiting(deploy: DeployInFlight): Promise<EngineError[]> {
    const errors: EngineError[] = []
    const target = deploy.current.target_cluster
    for (const waiting of deploy.current.waiting) {
      let job: Job
      try {
        job = this.engine.job(deploy.path)
        const record = job.runs.record(waiting.run_id)
        apply_status(record, 'STARTING', now_stamp())
        if (record.deploy !== undefined) {
          record.deploy.at = now_stamp()
        }
        job.runs.write(record)
      } catch (cause) {
        errors.push(cause instanceof EngineError ? cause : EngineError.io(deploy.path, cause))
        continue
      }
      // From here on it is an ordinary launch (§7.1), the rest of whose life
      // `in_flight.ts` already knows.
      try {
        const running = await invoke.spawn(
          deploy.path,
          waiting.argv,
          this.engine.config.launch_timeout,
          target_env(target)
        )
        this.engine.in_flight.track(deploy.path, waiting.run_id, waiting.script, running)
      } catch (cause) {
        const failure = EngineError.io(deploy.path, cause)
        this.mark_failed(deploy.path, waiting.run_id, 'LAUNCH_FAILED', failure.message)
        errors.push(failure)
      }
    }
    return errors
  }

  private fail_waiting(
    deploy: DeployInFlight,
    stage: DeployStage,
    invocation: Invocation
  ): EngineError {
    const output = invoke.invocation_output(invocation)
    const failure = EngineError.invocation(
      deploy.script,
      invocation.exit,
      invocation.timed_out,
      output
    )
    for (const waiting of stage.waiting) {
      this.mark_failed(
        deploy.path,
        waiting.run_id,
        'DEPLOY_FAILED',
        `deploy failed: ${failure.message}`,
        output
      )
    }
    return failure
  }

  /** Ends a run that never launched at the step that failed it, saying why. */
  private mark_failed(
    path: string,
    run_id: number,
    status: 'DEPLOY_FAILED' | 'LAUNCH_FAILED',
    error: string,
    deploy_error?: string
  ): void {
    try {
      const runs = this.engine.job(path).runs
      const record = runs.record(run_id)
      apply_status(record, status, now_stamp())
      record.error = error
      if (record.deploy !== undefined) {
        record.deploy.at = now_stamp()
        if (deploy_error !== undefined) {
          record.deploy.error = deploy_error
        }
      }
      runs.write(record)
    } catch {
      // The job or its record is gone; the error still reaches the caller.
    }
  }

  /**
   * The way a closing cocoa leaves its deploys (§10): the close waits for
   * nothing. The script is killed and every run waiting on it, or on a stage
   * after it, marked `DEPLOY_FAILED` now — none of them was launched, and
   * nothing will launch them.
   */
  abandon(): void {
    for (const deploy of this.deploying) {
      deploy.running.kill()
      for (const stage of [deploy.current, ...deploy.next]) {
        for (const waiting of stage.waiting) {
          this.mark_failed(
            deploy.path,
            waiting.run_id,
            'DEPLOY_FAILED',
            'cocoa closed before the deploy finished; the run was never launched'
          )
        }
      }
      deploy.release()
    }
    this.deploying = []
  }
}
