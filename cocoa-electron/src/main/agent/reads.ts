// The read routes' answers. Every caller is on this machine, so detail
// responses carry file *locations* rather than file contents.

import path from 'node:path'
import type { CampaignRun, Entity, JobRun, ReportState, RunMail, World } from '@shared/world'
import { campaign_run, job_run } from '@shared/world'
import { is_active } from '@shared/run_status'
import type { Maybe } from '@shared/maybe'
import { empty, some } from '@shared/maybe'
import { attachment_dir } from '../engine/attachments'
import { data_dir } from '../engine/data_dir'
import { report_path } from '../engine/report_paths'
import type { AgentResponse } from './answer'
import { failure, json } from './answer'

function run_ids_of(world: World, entity: Entity): string[] {
  const index = entity.kind === 'Job' ? world.runs_by_job : world.runs_by_campaign
  return index[entity.id] ?? []
}

export function list_entities(world: World, kind: 'Job' | 'Campaign'): AgentResponse {
  const items = world.entities
    .filter((entity) => entity.kind === kind)
    .map((entity) => {
      const ids = run_ids_of(world, entity)
      const active = ids.filter((id) => {
        const run =
          kind === 'Job' ? job_run(world, entity.id, id) : campaign_run(world, entity.id, id)
        return run !== undefined && is_active(run.status)
      }).length
      return {
        name: entity.name,
        folder: entity.id,
        manifest: entity.manifest,
        ...(kind === 'Job' ? { target_clusters: entity.target_clusters } : {}),
        parameters: entity.parameters,
        mailable: entity.mailable,
        runs: ids.length,
        active
      }
    })
  return json(200, items)
}

/** Where the report file is, when there is one to read. */
function report_location(folder: string, run_id: string, report: ReportState): Maybe<string> {
  if (typeof report === 'object' && 'Available' in report) {
    // The plain-text file when there is one, else the HTML (§7.3): the
    // files are listed plain text first.
    return some(report_path(folder, run_id, report.Available.files[0].format))
  }
  return empty()
}

/** Where the report's attachments are, when it attached any. */
function attachments_location(folder: string, run_id: string, attachments: number): string | null {
  return attachments > 0 ? attachment_dir(folder, run_id) : null
}

/**
 * A run's postprocess as an agent reads it, or `null` when its job has no
 * postprocess script: the last attempt, and when the data it can use were
 * written. `error` beside a `data_at` means the data are an earlier attempt's.
 */
function postprocess_of(run: JobRun): object | null {
  return run.postprocess === null
    ? null
    : { at: run.postprocess.at, error: run.postprocess.error, data_at: run.postprocess.data_at }
}

/** A run's mail as an agent reads it, or `null` when its experiment has no mail script. */
function mail_of(mail: RunMail | null): object | null {
  return mail === null
    ? null
    : { on: mail.on, sent_at: mail.sent_at, sent_to: mail.sent_to, error: mail.error }
}

function find_entity(world: World, name: string, kind: 'Job' | 'Campaign'): Entity | undefined {
  return world.entities.find((entity) => entity.name === name && entity.kind === kind)
}

/** A name that exists as the other kind deserves a pointer, not a flat no. */
function no_such_entity(world: World, name: string, asked: 'Job' | 'Campaign'): AgentResponse {
  const [this_, other] = asked === 'Job' ? ['job', 'campaigns'] : ['campaign', 'jobs']
  if (world.entities.some((entity) => entity.name === name)) {
    return failure(404, `${name} is not a ${this_}; ask /${other}/${name}`)
  }
  return failure(404, `No such ${this_}: ${name}`)
}

export function job_detail(world: World, name: string): AgentResponse {
  const entity = find_entity(world, name, 'Job')
  if (entity === undefined) {
    return no_such_entity(world, name, 'Job')
  }
  const folder = entity.id

  const runs = run_ids_of(world, entity)
    .map((id) => job_run(world, folder, id))
    .filter((run): run is JobRun => run !== undefined)
    .map((run) => {
      const run_dir = path.join(folder, 'runs', run.id)
      return {
        id: run.id,
        status: run.status,
        target_cluster: run.target_cluster,
        origin: run.origin,
        started_at: run.started_at,
        running_at: run.running_at,
        ended_at: run.ended_at,
        parameters: run.parameters,
        query_health: run.query_health,
        error: run.error,
        report_running: run.report === 'Generating',
        report_locked: run.report_locked,
        postprocess: postprocess_of(run),
        mail: mail_of(run.mail),
        deploy: run.deploy,
        location: {
          run_dir: run_dir,
          record: path.join(run_dir, 'run.json'),
          report: report_location(folder, run.id, run.report).or_null(),
          attachments: attachments_location(folder, run.id, run.attachments),
          data: (run.postprocess?.data_at ?? null) !== null ? data_dir(folder, run.id) : null
        }
      }
    })

  return json(200, {
    name: entity.name,
    kind: 'job',
    target_clusters: entity.target_clusters,
    folder,
    manifest: entity.manifest,
    parameters: entity.parameters,
    runs
  })
}

export function campaign_detail(world: World, name: string): AgentResponse {
  const entity = find_entity(world, name, 'Campaign')
  if (entity === undefined) {
    return no_such_entity(world, name, 'Campaign')
  }
  const folder = entity.id

  const name_of = (entity_id: string): string =>
    world.entities.find((candidate) => candidate.id === entity_id)?.name ?? entity_id

  const runs = run_ids_of(world, entity)
    .map((id) => campaign_run(world, folder, id))
    .filter((run): run is CampaignRun => run !== undefined)
    .map((run) => {
      const run_dir = path.join(folder, 'runs', run.id)
      return {
        id: run.id,
        status: run.status,
        by: run.by,
        started_at: run.started_at,
        running_at: run.running_at,
        ended_at: run.ended_at,
        parameters: run.parameters,
        query_health: run.query_health,
        error: run.error,
        report_running: run.report === 'Generating',
        report_locked: run.report_locked,
        mail: mail_of(run.mail),
        historical_runs: run.plan.historical_runs.map(({ job, run_id, problem }) => ({
          job,
          run_id,
          problem
        })),
        calls: run.plan.steps.map((step) => ({
          call: step.index,
          job: name_of(step.job_id),
          target_cluster: step.target_cluster,
          parameters: step.parameters,
          // Follow it under /jobs/{job}: the member is an ordinary job run,
          // and its id only means anything beside that job's name — ids are
          // per experiment (§10.1).
          run_id: step.run_id,
          // The call's earlier runs, oldest first, when a person ran it again
          // (convention §8.5): same job, same rule.
          attempts: step.attempts
        })),
        location: {
          run_dir: run_dir,
          record: path.join(run_dir, 'run.json'),
          members: path.join(run_dir, 'members.json'),
          report: report_location(folder, run.id, run.report).or_null(),
          attachments: attachments_location(folder, run.id, run.attachments)
        }
      }
    })

  return json(200, {
    name: entity.name,
    kind: 'campaign',
    folder,
    manifest: entity.manifest,
    parameters: entity.parameters,
    runs
  })
}
