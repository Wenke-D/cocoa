// The view model the main process sends the renderer. Enums are externally
// tagged: a unit variant is a bare string, a struct variant is
// `{ VariantName: { ...fields } }`.

import type { ParamSpec, Params } from './params'

export type EntityKind = 'Job' | 'Campaign'

export type ManifestState = 'Valid' | 'Missing' | { Invalid: { message: string } }

/**
 * A run's status, as it is shown (convention §9). A run is a sequence of
 * steps, and each has the words it is under way in and the word it fails
 * with: deploy, launch, the execution on the cluster (`Failed`), postprocess,
 * report. A failed step ends the run. A campaign run reads the earliest step
 * that failed in any of its members (convention §9.1).
 */
export type RunStatus =
  | 'Deploying'
  | 'Deploy failed'
  | 'Starting'
  | 'Launch failed'
  | 'Pending'
  | 'Running'
  | 'Cancelling'
  | 'Completed'
  | 'Failed'
  | 'Cancelled'
  | 'Postprocessing'
  | 'Postprocess failed'
  | 'Reporting'
  | 'Report failed'
  | 'Succeeded'
  /** A campaign run only: a member's run cannot be found (convention §9.2). */
  | 'Member missing'

export type QueryHealth = 'Healthy' | 'Delayed' | { Unavailable: { message: string } }

export type Trigger = 'Human' | 'Agent'

export type RunOrigin =
  | 'Human'
  | 'Agent'
  | {
      Campaign: {
        name: string
        campaign_id: string | null
        campaign_run_id: string
        call: number
      }
    }

export type ReportFormat = 'PlainText' | 'Html'

/** One report file of a run: `report/<run>.txt` or `report/<run>.html`. */
export interface ReportFile {
  format: ReportFormat
  text_bytes: number
}

export type ReportState =
  | 'Unavailable'
  | 'Generating'
  | 'Missing'
  /** Every report file the run wrote, one or both, plain text first. */
  | { Available: { files: ReportFile[] } }
  | { ReadError: { message: string } }

/** A job or campaign, as the Explorer lists it. */
export interface Entity {
  /** The canonical folder path. */
  id: string
  kind: EntityKind
  name: string
  /** The manifest's `description`, or `null` when it gives none. */
  description: string | null
  /** The folder path as shown, with the home directory abbreviated. */
  path: string
  manifest: ManifestState
  /** What a start must supply, in the order the form shows them (§17.3). */
  parameters: ParamSpec[]
  /** In manifest order. Empty for campaigns and invalid manifests. */
  target_clusters: string[]
  /** Whether the experiment has a `[mail]` script: its runs' reports can be
   * mailed (convention §7.8, §8.6). */
  mailable: boolean
}

/** The mail that carries a run's report (convention §7.8, §8.6). */
export interface RunMail {
  /** Whether cocoa mails the run's first report when it lands. */
  on: boolean
  /** Whether `on` can be changed now: until the run has a report. */
  switchable: boolean
  /** Whether the mail can be sent by hand now: the run has a report, not
   * `Generating`, and no mail of it is on its way. */
  sendable: boolean
  /** Whether the mail is being written or sent now. */
  sending: boolean
  /** When the last mail went out, and to whom; `null` and empty before any did. */
  sent_at: string | null
  sent_to: string[]
  /** Why the last send failed. */
  error: string | null
}

/** One run in a job's history. */
export interface JobRun {
  /** The run id, unique only within its job. */
  id: string
  job_id: string
  target_cluster: string | null
  origin: RunOrigin
  started_at: string
  /** When the run's work began, the wait for its deploy, its launch and the
   * scheduler behind it; `null` while it waits, and for a run that ended
   * without running. */
  running_at: string | null
  /** When the run reached a terminal status, or `null` while it has not. */
  ended_at: string | null
  /** Render and launch params together, written out as `--name value`. */
  parameters: string
  /** The same, as given: what a new run from this one would be started with. */
  params: Params
  status: RunStatus
  query_health: QueryHealth
  /** Stamped on every rebuild, so it is left out of the run's identity. */
  last_successful_query: string
  report: ReportState
  /** Whether the report can be re-run by hand now, lock aside: the engine
   * would take the run (convention §7.3.2), its report is not already
   * `Generating`, and a job with a `[postprocess]` has data for it to read
   * (convention §7.9). A locked report is refused until it is unlocked. */
  report_rerunnable: boolean
  /** The report is locked: it is not regenerated, and the run is not deleted
   * (convention §7.3.3). */
  report_locked: boolean
  /** How many entries the report attached in its attachment directory
   * (convention §7.3); 0 when it attached nothing, and while it runs. */
  attachments: number
  /** Whether the job's `[visualize]` script can be opened on this run now: it
   * has one, and the run has a report that is not `Generating` (§7.7). */
  visualizable: boolean
  /** The run's postprocess and the data it left (convention §7.9); `null`
   * when the job has no `[postprocess]` script. */
  postprocess: RunPostprocess | null
  /** How the job was made ready before this run launched (convention §7.5,
   * §7.6); `null` for a run recorded before deploys existed. */
  deploy: RunDeploy | null
  /** The run's mail; `null` when the job has no `[mail]` script. */
  mail: RunMail | null
  /** Why the run ended without success: what the step cocoa ran said — its
   * deploy, launch, postprocess or report — or, for a `Failed` run, the
   * reason its poll gave. `null` when nothing was said. */
  error: string | null
}

/** A run's postprocess, and the data in `runs/<id>/data/` (convention §7.9). */
export interface RunPostprocess {
  /** Whether the run is `Postprocessing`. Its report reads `Generating`
   * meanwhile, and runs after it. */
  running: boolean
  /** When the last attempt ended; `null` before any has. */
  at: string | null
  /** Why the last attempt failed; `null` when it succeeded. The data an
   * earlier attempt wrote stay usable. */
  error: string | null
  /** When the run's data were written; `null` while it has none. */
  data_at: string | null
  /** How many entries the data directory holds at its top; 0 without data. */
  data_items: number
  /** Whether the postprocess can be re-run by hand now, the report after it,
   * lock aside: the same runs a report can be regenerated for. */
  rerunnable: boolean
}

/** A run's record of its start's check, and the deploy a `STALE` one ran. */
export interface RunDeploy {
  check: 'CURRENT' | 'STALE'
  reason: string | null
  /** When the deploy finished; `null` while it runs, and for `CURRENT`. */
  at: string | null
  /** The deploy script's output, when it failed. */
  error: string | null
}

export interface CampaignPlanStep {
  index: number
  job_id: string
  target_cluster: string | null
  parameters: string
  /** The call's current run. */
  run_id: string
  /** Earlier runs of the call, oldest first, each replaced by the next
   * (convention §8.5); empty for a call that ran once. */
  attempts: string[]
}

export interface CampaignRun {
  id: string
  campaign_id: string
  by: Trigger
  started_at: string
  /** When the first member began its work, or the campaign start for a
   * historical-only plan. Null while every member is waiting. */
  running_at: string | null
  ended_at: string | null
  parameters: string
  params: Params
  plan: {
    steps: CampaignPlanStep[]
    historical_runs: {
      job: string
      job_id: string | null
      run_id: string
      problem: string | null
    }[]
  }
  status: RunStatus
  query_health: QueryHealth
  last_successful_query: string
  report: ReportState
  /** Whether the campaign's report can be regenerated by hand now, lock
   * aside: it has had one, every member succeeded, and it is not already
   * `Generating` (convention §8.3). */
  report_rerunnable: boolean
  /** Whether every member's report, then the campaign's, can be regenerated
   * by hand now, locks aside: each member finished on the path that ends
   * `Succeeded`, and the campaign's report not `Generating` (convention §8.3). */
  members_rerunnable: boolean
  /** While the members' reports are regenerated before the campaign's
   * (convention §8.3): how many have landed, of how many; `null` otherwise.
   * The run reads `Reporting` and its report `Generating` meanwhile. */
  members_regenerating: { done: number; total: number } | null
  /** The campaign's report is locked, as a job run's can be (convention §7.3.3). */
  report_locked: boolean
  /** How many entries the campaign's report attached (convention §8.3). */
  attachments: number
  /** Whether the campaign's `[visualize]` script can be opened on this run
   * now: it has one, and the run has a report (convention §8.4). */
  visualizable: boolean
  /** The campaign run's mail; `null` when the campaign has no `[mail]` script. */
  mail: RunMail | null
  error: string | null
}

/**
 * Runs, by the experiment they belong to and then by their id.
 *
 * Nested because a run id is only unique *within* its experiment (§10.1): it
 * is allocated as one past the highest that experiment already has, so two
 * experiments both have a run `1`. A flat map keyed by id would collide, and
 * would be claiming a global uniqueness nothing guarantees.
 *
 * This is also the shape the engine already holds internally
 * (`jobRecords: Map<folder, Map<run_id, ...>>`); the flat view was the odd one
 * out.
 */
export type RunsByEntity<T> = Record<string, Record<string, T>>

export interface World {
  entities: Entity[]
  job_runs: RunsByEntity<JobRun>
  campaign_runs: RunsByEntity<CampaignRun>
  /** Each experiment's run ids, oldest first — the index carries the order. */
  runs_by_job: Record<string, string[]>
  runs_by_campaign: Record<string, string[]>
  last_refresh: string | null
}

/** One job run, or `undefined`. The pair is the address; neither half alone. */
export function job_run(world: World, job_id: string, run_id: string): JobRun | undefined {
  return world.job_runs[job_id]?.[run_id]
}

export function campaign_run(
  world: World,
  campaign_id: string,
  run_id: string
): CampaignRun | undefined {
  return world.campaign_runs[campaign_id]?.[run_id]
}

export function empty_world(): World {
  return {
    entities: [],
    job_runs: {},
    campaign_runs: {},
    runs_by_job: {},
    runs_by_campaign: {},
    last_refresh: null
  }
}
