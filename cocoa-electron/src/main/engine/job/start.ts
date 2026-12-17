// Starting a job (convention §7.1, §7.5): validate, render, check, launch.

import fs from 'node:fs'
import path from 'node:path'
import type { DeployStage, Waiting } from '../deploys'
import type { Release } from '../job_gates'
import { check } from './check'
import type { CheckAnswer } from './check'
import type { Engine } from '../engine'
import { EngineError } from '../errors'
import * as invoke from '../invoke'
import type { Running } from '../invoke'
import type { JobManifest } from '../manifest'
import type { Params } from '@shared/params'
import { argv_of } from '@shared/params'
import { validate_params } from '../params'
import { new_run_record, now_stamp, sorted } from '../record'
import type { RunDeploy, RunOrigin } from '../record'
import { target_env, validate_target } from '../target'
import * as template from '../template'
import type { Job } from './job'

/** A start checked and rendered, not yet written anywhere (§2.1, §6.1). */
export interface PreparedStart {
  /** The target cluster the run is bound to, one the manifest offers (§2). */
  target_cluster: string
  render: Params
  launch: Params
  rendered: string
  origin: RunOrigin
}

/**
 * Validates a start's target and values and renders its template —
 * everything about a start that can be refused without running a script or
 * writing a file. The target is bound first, on its own: it is not a
 * parameter, and no parameter stands in for it.
 */
export function prepare_start(
  job: Job,
  manifest: JobManifest,
  target_given: unknown,
  render_given: Record<string, unknown>,
  launch_given: Record<string, unknown>,
  origin: RunOrigin
): PreparedStart {
  const target_cluster = validate_target(manifest.name, manifest.target_clusters, target_given)
  const render: Params = validate_params(manifest.render_params, render_given, 'render')
  const launch: Params = validate_params(manifest.launch_params, launch_given, 'launch')

  // The template is read from disk at the moment of use — it is authored
  // content, not engine state, and must be as fresh as the start.
  const template_path = path.join(job.path, manifest.template)
  let source: string
  try {
    source = fs.readFileSync(template_path, 'utf8')
  } catch (cause) {
    throw EngineError.io(template_path, cause)
  }
  try {
    template.analyze(
      source,
      manifest.render_params.map((param) => param.name)
    )
  } catch (cause) {
    throw EngineError.template(template_path, (cause as Error).message)
  }
  let rendered: string
  try {
    rendered = template.render(source, render)
  } catch (cause) {
    throw EngineError.template(template_path, (cause as Error).message)
  }
  return { target_cluster, render, launch, rendered, origin }
}

/**
 * Starts a job (§7.1, §7.5): binds the run to its target cluster, checks
 * that target under the job's gate, then launches — at once when it is
 * current, after its deploy when it is stale. A start means "launched", not
 * waited-for: the run is recorded before its script answers. `origin` says
 * who asked: a person, an agent, or a campaign's call.
 */
export async function start_job(
  engine: Engine,
  job: Job,
  target_given: unknown,
  render_given: Record<string, unknown>,
  launch_given: Record<string, unknown>,
  origin: RunOrigin
): Promise<number> {
  const manifest = job.usable_manifest()
  const prepared = prepare_start(job, manifest, target_given, render_given, launch_given, origin)
  const release = await engine.gates.acquire(job.path)
  let answer: CheckAnswer
  try {
    // A previous deploy can keep this start waiting through a manifest refresh.
    validate_target(manifest.name, job.usable_manifest().target_clusters, prepared.target_cluster)
    answer = await check(engine, job, manifest, prepared.target_cluster)
    validate_target(manifest.name, job.usable_manifest().target_clusters, prepared.target_cluster)
  } catch (cause) {
    release()
    throw cause
  }
  const answers = new Map([[prepared.target_cluster, answer]])
  const [outcome] = await dispatch(engine, job, manifest, [prepared], answers, release)
  if (outcome instanceof Error) {
    throw outcome
  }
  return outcome
}

function deploy_of(answer: CheckAnswer): RunDeploy {
  return answer.reason !== undefined
    ? { check: answer.word, reason: answer.reason }
    : { check: answer.word }
}

/**
 * Launches prepared starts of one job whose `check` has answered for each of
 * their targets, under the gate `release` lets go (§7.5). A start on a
 * `CURRENT` target launches now. A start on a `STALE` one is recorded
 * `DEPLOYING` and waits on its target's deploy (§7.6), which every start on
 * that target shares; the job's deploys then run one after the other, in the
 * order their targets first appear, holding the gate until the last one's
 * runs are launched. With nothing to deploy the gate opens at once.
 *
 * Answers, per start and in order, its run id or why it did not start; a
 * start that did not start leaves no run behind.
 */
export async function dispatch(
  engine: Engine,
  job: Job,
  manifest: JobManifest,
  starts: PreparedStart[],
  answers: Map<string, CheckAnswer>,
  release: Release
): Promise<(number | Error)[]> {
  const outcomes: (number | Error)[] = []
  const stages = new Map<string, Waiting[]>()
  const reserved_ids = new Set<number>()
  const finish = engine.deploys.hold(job.path, reserved_ids, release)
  for (const start of starts) {
    const answer = answers.get(start.target_cluster)
    if (answer === undefined) {
      outcomes.push(
        EngineError.validation(`target cluster \`${start.target_cluster}\` was not checked`)
      )
      continue
    }
    try {
      const reserved = reserve(job, manifest, start, deploy_of(answer))
      reserved_ids.add(reserved.run_id)
      if (answer.word === 'CURRENT') {
        await launch(engine, job, manifest, reserved, start.target_cluster)
      } else {
        const waiting = stages.get(start.target_cluster) ?? []
        waiting.push({
          run_id: reserved.run_id,
          argv: reserved.argv,
          script: manifest.launch.display
        })
        stages.set(start.target_cluster, waiting)
      }
      outcomes.push(reserved.run_id)
    } catch (cause) {
      outcomes.push(cause as Error)
    }
  }
  if (stages.size === 0) {
    finish()
    return outcomes
  }
  const staged: DeployStage[] = [...stages].map(([target_cluster, waiting]) => ({
    target_cluster,
    waiting
  }))
  try {
    await engine.deploys.begin(job, manifest, staged, finish)
  } catch (cause) {
    // A deploy that cannot be spawned at all refuses every start that waited
    // on one, as a launch that cannot be spawned refuses its own: the job's
    // deploy command is the same whatever the target.
    const dropped = new Set<number>()
    for (const stage of staged) {
      for (const run of stage.waiting) {
        job.runs.drop(run.run_id)
        dropped.add(run.run_id)
      }
    }
    return outcomes.map((outcome) =>
      typeof outcome === 'number' && dropped.has(outcome) ? (cause as Error) : outcome
    )
  }
  return outcomes
}

interface Reserved {
  run_id: number
  argv: string[]
}

/**
 * Takes a run id and writes what a start leaves on disk before its script
 * runs: the run directory, the rendered artifact, and the record.
 */
function reserve(
  job: Job,
  manifest: JobManifest,
  start: PreparedStart,
  deploy: RunDeploy
): Reserved {
  const run_id = job.runs.next_id()
  const run_dir = path.join(job.path, 'runs', String(run_id))
  try {
    fs.mkdirSync(run_dir, { recursive: true })
  } catch (cause) {
    throw EngineError.io(run_dir, cause)
  }

  const artifact = artifact_name(manifest.template)
  try {
    fs.writeFileSync(path.join(run_dir, artifact), start.rendered)
  } catch (cause) {
    throw EngineError.io(path.join(run_dir, artifact), cause)
  }

  const argv = [...manifest.launch.words]
  argv.push('--script', `runs/${run_id}/${artifact}`)
  argv.push('--run', String(run_id))
  for (const name of Object.keys(start.launch).sort()) {
    argv.push(...argv_of(name, start.launch[name]))
  }

  // The record is written in the same synchronous stretch the id was picked
  // in: a concurrent start must find it taken rather than pick it too.
  const record = new_run_record(
    run_id,
    start.target_cluster,
    '',
    sorted(start.render),
    sorted(start.launch),
    start.origin,
    now_stamp(),
    deploy
  )
  job.runs.write(record)
  return { run_id, argv }
}

/**
 * Spawns a reserved run's `launch`. Only a script that cannot be started at
 * all refuses the start itself: that is a folder problem the submitter can
 * act on now, and it leaves no run behind — the reservation is dropped.
 */
async function launch(
  engine: Engine,
  job: Job,
  manifest: JobManifest,
  reserved: Reserved,
  target: string
): Promise<void> {
  let running: Running
  try {
    running = await invoke.spawn(
      job.path,
      reserved.argv,
      engine.config.launch_timeout,
      target_env(target)
    )
  } catch (cause) {
    job.runs.drop(reserved.run_id)
    throw EngineError.io(job.path, cause)
  }
  engine.in_flight.track(job.path, reserved.run_id, manifest.launch.display, running)
}

/** Strips a trailing `.tmpl` from the template's file name (§6.1). */
function artifact_name(template_rel: string): string {
  const name = path.basename(template_rel)
  if (name.endsWith('.tmpl') && name !== '.tmpl') {
    return name.slice(0, -'.tmpl'.length)
  }
  return name
}
