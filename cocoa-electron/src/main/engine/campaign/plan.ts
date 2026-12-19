// Planning a campaign (convention §8.1): run `plan`, check every call.

import type { Engine } from '../engine'
import { EngineError } from '../errors'
import * as invoke from '../invoke'
import type { Invocation } from '../invoke'
import type { Params } from '@shared/params'
import { argv_of } from '@shared/params'
import { param_problems, validate_params } from '../params'
import { target_problem } from '../target'
import { started_at, type HistoricalRun } from '../record'
import { historical_input } from './historical'
import type { Campaign } from './campaign'

export interface PlanInstance {
  job_path: string
  job_name: string
  target_cluster: string
  render: Params
  launch: Params
}

export interface CampaignPlan {
  calls: PlanInstance[]
  historical_runs: HistoricalRun[]
}

interface PlanCall {
  job: string
  target_cluster: unknown
  /** As the plan wrote them: JSON values, checked against the job's manifest below. */
  params: Record<string, unknown>
}

/** Runs `plan` and validates every instance before anything is submitted (§8.1). */
export async function plan_campaign(
  engine: Engine,
  campaign: Campaign,
  params_given: Record<string, unknown>
): Promise<CampaignPlan> {
  const manifest = campaign.usable_manifest()
  const params = validate_params(manifest.plan_params, params_given, 'plan')

  const argv = [...manifest.plan.words]
  for (const name of Object.keys(params).sort()) {
    argv.push(...argv_of(name, params[name]))
  }
  let invocation: Invocation
  try {
    invocation = await invoke.run(campaign.path, argv, engine.config.plan_timeout)
  } catch (cause) {
    throw EngineError.io(campaign.path, cause)
  }
  if (!invoke.invocation_ok(invocation)) {
    throw EngineError.invocation(
      manifest.plan.display,
      invocation.exit,
      invocation.timed_out,
      invoke.invocation_output(invocation)
    )
  }

  const lines = invoke.cocoa_return_lines(invocation.stdout)
  if (lines.length === 0) {
    throw EngineError.validation('plan must produce at least one call or historical run')
  }

  // Every call is checked, not just up to the first bad one (§8.1).
  const instances: PlanInstance[] = []
  const historical_runs: HistoricalRun[] = []
  const problems: string[] = []
  let call = 0
  for (const [index, line] of lines.entries()) {
    const line_number = index + 1
    let planned: PlanLine
    try {
      planned = parse_plan_line(line)
    } catch (cause) {
      problems.push(`line ${line_number}: ${(cause as Error).message}`)
      continue
    }
    if ('run_id' in planned) {
      const resolved = historical_input(engine, planned)
      if (resolved.problem !== null) {
        problems.push(`line ${line_number}: ${resolved.problem}`)
      } else {
        historical_runs.push({ ...planned, started_at: started_at(resolved.record) })
      }
      continue
    }
    call += 1
    const job = engine.find_job_by_name(planned.job)
    if (job === null) {
      problems.push(`call ${call}: \`${planned.job}\` is not a job in the open folder`)
      continue
    }
    const job_manifest = job.usable_manifest()
    const wrong = param_problems(
      [...job_manifest.render_params, ...job_manifest.launch_params],
      planned.params
    )
    const problem = target_problem(job_manifest.target_clusters, planned.target_cluster)
    if (problem !== null) {
      wrong.push(problem)
    }
    if (wrong.length > 0) {
      problems.push(`call ${call}: job \`${planned.job}\` — ${wrong.join('; ')}`)
      continue
    }
    const render: Params = {}
    const launch: Params = {}
    const render_names = new Set(job_manifest.render_params.map((param) => param.name))
    for (const [name, value] of Object.entries(planned.params as Params)) {
      if (render_names.has(name)) {
        render[name] = value
      } else {
        launch[name] = value
      }
    }
    instances.push({
      job_path: job.path,
      job_name: job_manifest.name,
      target_cluster: planned.target_cluster as string,
      render,
      launch
    })
  }

  if (problems.length > 0) {
    throw EngineError.invalid_plan(lines.length, problems)
  }
  return { calls: instances, historical_runs }
}

type PlanLine = PlanCall | Pick<HistoricalRun, 'job' | 'run_id'>

function parse_plan_line(line: string): PlanLine {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch (cause) {
    throw new Error(`not a JSON object: ${(cause as Error).message}`, { cause })
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('must be a JSON object')
  }
  const object = value as Record<string, unknown>
  if ('historical_run' in object) {
    const input = object.historical_run
    if (
      Object.keys(object).length !== 1 ||
      typeof input !== 'object' ||
      input === null ||
      Array.isArray(input)
    ) {
      throw new Error('expected a standalone `historical_run` object with job and run_id')
    }
    const { job, run_id } = input as Record<string, unknown>
    if (
      Object.keys(input).length !== 2 ||
      typeof job !== 'string' ||
      typeof run_id !== 'number' ||
      !Number.isSafeInteger(run_id) ||
      run_id < 0
    ) {
      throw new Error('historical_run requires only a job name and a non-negative integer run_id')
    }
    return { job, run_id }
  }
  const job = object.job
  if (typeof job !== 'string') {
    throw new Error('missing string field `job`')
  }
  const raw_params = object.params
  if (typeof raw_params !== 'object' || raw_params === null || Array.isArray(raw_params)) {
    throw new Error('missing object field `params`')
  }
  // The values are checked against the job's manifest by the caller, which
  // knows their shapes; here only what no shape allows is refused.
  const params: Record<string, unknown> = {}
  for (const [name, param_value] of Object.entries(raw_params as Record<string, unknown>)) {
    if (typeof param_value !== 'string' && !Array.isArray(param_value)) {
      throw new Error(`param \`${name}\` must be a string or a list of strings`)
    }
    params[name] = param_value
  }
  return { job, target_cluster: object.target_cluster, params }
}
