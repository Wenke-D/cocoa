// The status a campaign run derives from its members (convention §9.1).

import type { Engine } from '../engine'
import { report_on_disk } from '../report_paths'
import type { CampaignRecord, RunRecord } from '../record'
import { is_failure, is_terminal } from '../status'
import type { Status } from '../status'
import type { Campaign } from './campaign'

export interface CampaignStatusView {
  status: Status
  /** The members whose run cocoa cannot find (§9.2). */
  missing_members: string[]
  succeeded: number
  /** Members a step of which failed, the execution's included. */
  failed: number
  cancelled: number
  running: number
}

/** Derives a campaign run's status (§9.1). Never stored, computed from memory. */
export function campaign_status(
  engine: Engine,
  campaign: Campaign,
  run_id: number
): CampaignStatusView {
  const record = campaign.runs.record(run_id)
  const resolved = engine.resolve_members(record)
  const missing = resolved.filter((member) => member.record === null).map((m) => m.job_name)
  const members = resolved
    .map((member) => member.record)
    .filter((record): record is RunRecord => record !== null)

  const status = derive_campaign_status(
    members,
    missing.length,
    record,
    report_on_disk(campaign.path, run_id)
  )

  const counts: CampaignStatusView = {
    status,
    missing_members: missing,
    succeeded: 0,
    failed: 0,
    cancelled: 0,
    running: 0
  }
  for (const member of members) {
    if (member.status === 'SUCCEEDED') {
      counts.succeeded += 1
    } else if (member.status === 'CANCELLED') {
      counts.cancelled += 1
    } else if (is_failure(member.status)) {
      counts.failed += 1
    } else {
      counts.running += 1
    }
  }
  return counts
}

/** The steps a member can fail at, in the order a run takes them (§9). */
const FAILURES: readonly Status[] = [
  'DEPLOY_FAILED',
  'LAUNCH_FAILED',
  'FAILED',
  'POSTPROCESS_FAILED',
  'REPORT_FAILED'
]

/**
 * The campaign status derivation (§9.1). A campaign run takes the steps its
 * members take, each passed once every member has passed it, and then its
 * own report. Settled, it reads the earliest step that failed in any member:
 * `FAILED` only when an execution failed, and the other words when a script
 * cocoa ran did. A plan instance that never became a run failed its launch.
 * `members` are the ones cocoa could find; `missing` counts the rest.
 */
function derive_campaign_status(
  members: RunRecord[],
  missing: number,
  campaign: CampaignRecord,
  report_exists: boolean
): Status {
  if (missing > 0) {
    return 'MEMBER_MISSING'
  }
  if (members.some((member) => member.status === 'CANCELLING')) {
    return 'CANCELLING'
  }
  if (members.some((member) => !is_terminal(member.status))) {
    // A member waiting on its job's deploy has not launched either.
    if (members.every((member) => member.status === 'STARTING' || member.status === 'DEPLOYING')) {
      return 'STARTING'
    }
    return 'RUNNING'
  }
  const failed = FAILURES.find(
    (status) =>
      members.some((member) => member.status === status) ||
      (status === 'LAUNCH_FAILED' && campaign.launch_failures.length > 0)
  )
  if (failed !== undefined) {
    return failed
  }
  if (members.some((member) => member.status === 'CANCELLED')) {
    return 'CANCELLED'
  }
  // Due again, by hand (§8.3): the report on disk is the one being replaced.
  if (campaign.report?.attempted === false) {
    return 'REPORTING'
  }
  if (
    campaign.report?.attempted === true &&
    (campaign.report.error !== undefined || !report_exists)
  ) {
    return 'REPORT_FAILED'
  }
  return report_exists ? 'SUCCEEDED' : 'REPORTING'
}
