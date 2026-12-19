// Starting a campaign (convention §8.2): its start is job starts, one per
// planned call.

import { validate_target } from '../target'
import { check } from '../job/check'
import type { CheckAnswer } from '../job/check'
import type { Release } from '../job_gates'
import type { Engine } from '../engine'
import { EngineError } from '../errors'
import { dispatch, prepare_start } from '../job/start'
import type { PreparedStart } from '../job/start'
import { validate_params } from '../params'
import { now_stamp, sorted } from '../record'
import type {
  CampaignMember,
  CampaignRecord,
  HistoricalRun,
  LaunchFailure,
  Trigger
} from '../record'
import type { Campaign } from './campaign'
import { historical_problems } from './historical'
import { plan_campaign } from './plan'

export interface CampaignStart {
  run_id: number
  members: CampaignMember[]
  historical_runs: HistoricalRun[]
  launch_failures: LaunchFailure[]
}

/**
 * Starts a campaign: validates the plan, checks every job it calls, then
 * dispatches every instance (§8.2). Each job has one gate and one check per
 * target. A conflict anywhere refuses the whole start before dispatch.
 */
export async function start_campaign(
  engine: Engine,
  campaign: Campaign,
  params_given: Record<string, unknown>,
  by: Trigger
): Promise<CampaignStart> {
  const manifest = campaign.usable_manifest()
  const params = validate_params(manifest.plan_params, params_given, 'plan')
  const { calls: instances, historical_runs } = await plan_campaign(engine, campaign, params)

  // Gates are taken in one order — by folder — so two campaign starts calling
  // the same jobs can never each hold one the other waits on.
  const paths = [...new Set(instances.map((instance) => instance.job_path))].sort()
  const checked = new Map<string, { release: Release; answers: Map<string, CheckAnswer> }>()
  const problems: string[] = []
  const outcomes: (number | Error)[] = new Array<number | Error>(instances.length)
  let campaign_run_id: number
  try {
    for (const job_path of paths) {
      const job = engine.job(job_path)
      const release = await engine.gates.acquire(job_path)
      const answers = new Map<string, CheckAnswer>()
      checked.set(job_path, { release, answers })
      const job_manifest = job.usable_manifest()
      const targets = new Set(
        instances.filter((call) => call.job_path === job_path).map((call) => call.target_cluster)
      )
      for (const target of targets) {
        try {
          validate_target(job_manifest.name, job_manifest.target_clusters, target)
          answers.set(target, await check(engine, job, job_manifest, target))
        } catch (cause) {
          problems.push(
            `job \`${job_manifest.name}\` on \`${target}\`: ${(cause as Error).message}`
          )
        }
      }
    }
    // A source can disappear while the launch checks are running.
    problems.push(...historical_problems(engine, historical_runs))
    if (problems.length > 0) {
      throw EngineError.validation(
        `the campaign cannot start, nothing was dispatched: ${problems.join('; ')}`
      )
    }

    // A manifest may have changed while a later job was being checked.
    // Reject a removed target before reserving even the first member.
    for (const instance of instances) {
      const current = engine.job(instance.job_path).usable_manifest()
      validate_target(current.name, current.target_clusters, instance.target_cluster)
    }

    campaign_run_id = campaign.runs.next_id()
    for (const [job_path, gate] of checked) {
      const job = engine.job(job_path)
      const job_manifest = job.usable_manifest()
      const calls: number[] = []
      const starts: PreparedStart[] = []
      for (const [index, instance] of instances.entries()) {
        if (instance.job_path !== job_path) {
          continue
        }
        try {
          starts.push(
            prepare_start(
              job,
              job_manifest,
              instance.target_cluster,
              instance.render,
              instance.launch,
              {
                by: 'campaign',
                run_id: campaign_run_id,
                name: manifest.name,
                call: index + 1
              }
            )
          )
          calls.push(index)
        } catch (cause) {
          outcomes[index] = cause as Error
        }
      }
      const dispatched = await dispatch(
        engine,
        job,
        job_manifest,
        starts,
        gate.answers,
        gate.release
      )
      checked.delete(job_path) // dispatch owns the gate now.
      for (const [position, index] of calls.entries()) {
        outcomes[index] = dispatched[position]
      }
    }
  } finally {
    for (const gate of checked.values()) {
      gate.release()
    }
  }

  const members: CampaignMember[] = []
  const launch_failures: LaunchFailure[] = []
  for (const [index, instance] of instances.entries()) {
    const outcome = outcomes[index]
    if (typeof outcome === 'number') {
      members.push({ run_id: outcome, job: instance.job_name })
    } else {
      launch_failures.push({
        job: instance.job_name,
        target_cluster: instance.target_cluster,
        params: { ...instance.render, ...instance.launch },
        error: outcome.message
      })
    }
  }

  const record: CampaignRecord = {
    run_id: campaign_run_id,
    campaign: manifest.name,
    by,
    started_at: now_stamp(),
    params: sorted(params),
    planned: members.length + launch_failures.length,
    members,
    ...(historical_runs.length > 0 ? { historical_runs } : {}),
    launch_failures: launch_failures
  }
  campaign.runs.write(record)

  return { run_id: campaign_run_id, members, historical_runs, launch_failures }
}
