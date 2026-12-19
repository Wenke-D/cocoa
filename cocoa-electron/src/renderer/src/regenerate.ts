// The depths a run's report can be regenerated at (§17.5): what the split
// `Regenerate` button offers, and why a depth cannot be taken now.

import type { CampaignRun, JobRun, World } from '@shared/world'
import { job_run } from '@shared/world'
import { rerun_report } from './commands'
import { request_regenerate_members } from './overlays.svelte'

/** One depth, as the button's menu lists it. The first is the button's face. */
export interface RegenerateChoice {
  label: string
  /** What taking it does, under the label. */
  line: string
  /** Why it cannot be taken now, shown in place of `line`; `null` when it can. */
  blocked: string | null
  take: () => void | Promise<void>
}

/**
 * A job run's depths (convention §7.9): its report alone, or its postprocess
 * first. `null` for a job with no `[postprocess]`, which keeps the plain
 * button, and while nothing can be regenerated.
 */
export function job_choices(run: JobRun): RegenerateChoice[] | null {
  if (run.postprocess === null || !run.postprocess.rerunnable) {
    return null
  }
  const target = { entity_id: run.job_id, run_id: run.id }
  return [
    {
      label: 'Report only',
      line: 'Run the report script again on the data the run has',
      blocked: run.report_rerunnable
        ? null
        : 'The run has no postprocess data; run its postprocess first',
      take: () => rerun_report(target)
    },
    {
      label: 'Postprocess and report',
      line: 'Run the postprocess again, then the report on its new data',
      blocked: null,
      take: () => rerun_report({ ...target, postprocess: true })
    }
  ]
}

/**
 * A campaign run's depths (convention §8.3): its own report, its members'
 * reports first, or — when a member's job has a `[postprocess]` — their
 * postprocess before that. `null` while nothing can be regenerated.
 */
export function campaign_choices(world: World, run: CampaignRun): RegenerateChoice[] | null {
  if (run.plan.steps.length === 0 || (!run.members_rerunnable && !run.report_rerunnable)) {
    return null
  }
  const members = run.plan.steps
    .map((step) => job_run(world, step.job_id, step.run_id))
    .filter((member): member is JobRun => member !== undefined)
  const total = run.plan.steps.length
  const locked = members.find((member) => member.report_locked)
  const locked_line =
    locked === undefined ? null : `The report of member run ${locked.id} is locked; unlock it first`
  const postprocessed = members.filter((member) => member.postprocess !== null)
  const without_data = postprocessed.find((member) => member.postprocess?.data_at === null)
  const target = { kind: 'campaign_run' as const, campaign_id: run.campaign_id, run_id: run.id }

  const choices: RegenerateChoice[] = [
    {
      label: 'Campaign only',
      line:
        run.plan.historical_runs.length > 0
          ? 'Read the current member and historical reports again'
          : "Re-run the campaign's report on the members' reports as they are",
      blocked: run.report_rerunnable
        ? null
        : "No campaign report until every member succeeds; regenerate the members' reports first",
      take: () => rerun_report({ entity_id: run.campaign_id, run_id: run.id })
    },
    {
      label: 'Member reports, then campaign…',
      line:
        total === 1
          ? "Re-run the member's report first, then the campaign's"
          : `Re-run all ${total} member reports first, then the campaign's`,
      blocked:
        locked_line ??
        (without_data === undefined
          ? null
          : `Member run ${without_data.id} has no postprocess data; run the members' postprocess first`),
      take: () => request_regenerate_members({ ...target, postprocess: false })
    }
  ]
  if (postprocessed.length > 0) {
    choices.push({
      label: 'Member postprocessing and reports, then campaign…',
      line:
        postprocessed.length === total
          ? "Re-run every member's postprocess and report first, then the campaign's"
          : `Re-run the postprocess of the ${postprocessed.length} of ${total} members that have ` +
            "one and every member's report first, then the campaign's",
      blocked: locked_line,
      take: () => request_regenerate_members({ ...target, postprocess: true })
    })
  }
  return choices
}
