// The refresh tick (§7.5, §10): what the engine does on every pass.

import { release_awaiting } from './campaign/report'
import type { Engine } from './engine'
import { as_engine_error } from './errors'
import type { EngineError } from './errors'
import { postprocess_due } from './job/postprocess'
import { report_due } from './job/report'
import { apply_status, now_stamp } from './record'
import { is_terminal } from './status'
import type { Status } from './status'

/**
 * What a tick has to say: what it did itself, and what the scripts it does
 * not wait for have done since the tick before.
 */
export interface RefreshReport {
  /** Polls this tick started. */
  polls: number
  poll_changes: [number, Status][]
  poll_warnings: string[]
  /** The poll failures that stand, the first of each job (§10). */
  poll_errors: EngineError[]
  /** Postprocesses this tick started (§7.9). */
  postprocesses_run: number
  postprocess_errors: EngineError[]
  /** Reports this tick started. */
  reports_run: number
  report_errors: EngineError[]
  /** Mails cocoa owed a run and could not send (§7.8). */
  mail_errors: EngineError[]
  /** Launches that failed, and deploys that failed the launches waiting on them. */
  launch_errors: EngineError[]
}

export function no_findings(): RefreshReport {
  return {
    polls: 0,
    poll_changes: [],
    poll_warnings: [],
    poll_errors: [],
    postprocesses_run: 0,
    postprocess_errors: [],
    reports_run: 0,
    report_errors: [],
    mail_errors: [],
    launch_errors: []
  }
}

/**
 * One refresh tick (§7.5, §10): harvest, reconcile disk → memory, start the
 * polls, the postprocesses and the reports that are due, release campaigns
 * waiting on their members, start the campaign reports. Deploys are harvested
 * before launches: a deploy that landed spawns the launches waiting on it.
 *
 * The tick waits for no poll, postprocess, report or mail script (architecture §27.3):
 * each lands on its record when it returns, and a later tick tells of it.
 * `wait_for_polls` is a person's refresh: the tick answers once the polls in
 * flight have, so the answer tells of them.
 */
export async function refresh(engine: Engine, wait_for_polls = false): Promise<RefreshReport> {
  const deploy_errors = await engine.deploys.harvest()
  engine.findings.launch_errors.push(...deploy_errors, ...engine.in_flight.harvest())

  // A workspace closed during an await here is another engine's to act on
  // by now (§5.3), so the pass stops where it is.
  if (engine.closed) {
    return take_findings(engine)
  }
  engine.reconcile()
  fail_leftovers(engine)

  engine.findings.polls += engine.polls.start_due()
  if (wait_for_polls) {
    await engine.polls.settle()
    if (engine.closed) {
      return take_findings(engine)
    }
  }

  start_job_postprocesses(engine)
  start_job_reports(engine)

  // A campaign waiting on its members' regenerated reports (§8.3) is due once
  // they have landed.
  engine.findings.report_errors.push(...release_awaiting(engine))
  start_campaign_reports(engine)
  return take_findings(engine)
}

/** What has landed since the last tick answered, with the poll failures that stand. */
function take_findings(engine: Engine): RefreshReport {
  const report = engine.findings
  engine.findings = no_findings()
  report.poll_errors = engine.polls.errors()
  return report
}

/**
 * A run still "launching" whose script this engine is not holding is a
 * previous session's leftover (§10): the stdout that carried its submission
 * id died with that process. One still deploying is the same, a stage
 * earlier: nothing will launch it now (§7.6).
 */
function fail_leftovers(engine: Engine): void {
  for (const job of engine.jobs()) {
    if (job.manifest === null) {
      continue
    }
    for (const run_view of job.runs.all()) {
      const record = run_view.record
      if (
        record === null ||
        record.submission_id !== '' ||
        is_terminal(record.status) ||
        engine.in_flight.holds(job.path, run_view.run_id) ||
        engine.deploys.holds(job.path, run_view.run_id)
      ) {
        continue
      }
      const deploying = record.status === 'DEPLOYING'
      apply_status(record, deploying ? 'DEPLOY_FAILED' : 'LAUNCH_FAILED', now_stamp())
      record.error = deploying
        ? 'cocoa closed while the deploy script was running; the run was never launched'
        : 'cocoa closed while the launch script was running; the submission id is lost'
      try {
        job.runs.write(record)
      } catch (cause) {
        engine.findings.report_errors.push(as_engine_error(job.path, cause))
      }
    }
  }
}

/**
 * Starts every due postprocess, as far as its own limit allows (§7.9). A
 * postprocess can run for an hour, so it holds no report's place; the run's
 * report is started by a later tick, once the postprocess has landed.
 */
function start_job_postprocesses(engine: Engine): void {
  for (const job of engine.jobs()) {
    if (job.manifest === null) {
      continue
    }
    for (const run_view of job.runs.all()) {
      if (engine.postprocessing.count() >= engine.config.postprocess_limit) {
        return
      }
      const record = run_view.record
      if (
        record === null ||
        !postprocess_due(job, record) ||
        engine.postprocessing.holds(job.path, run_view.run_id)
      ) {
        continue
      }
      engine.findings.postprocesses_run += 1
      engine.postprocessing.start(job.path, run_view.run_id, async () => {
        try {
          await engine.postprocess_run(job.path, run_view.run_id)
        } catch (cause) {
          engine.findings.postprocess_errors.push(as_engine_error(job.path, cause))
        }
      })
    }
  }
}

/**
 * Starts every due report, as far as the limit allows, whether the step
 * before it or a person (§7.3.2) made it due. A run whose postprocess is due
 * waits for it (§7.9). The run's mail follows its report (§7.8).
 */
function start_job_reports(engine: Engine): void {
  for (const job of engine.jobs()) {
    if (job.manifest === null) {
      continue
    }
    for (const run_view of job.runs.all()) {
      if (engine.reporting.count() >= engine.config.report_limit) {
        return
      }
      const record = run_view.record
      if (
        record === null ||
        !report_due(job, record) ||
        engine.reporting.holds(job.path, run_view.run_id)
      ) {
        continue
      }
      engine.findings.reports_run += 1
      engine.reporting.start(job.path, run_view.run_id, async () => {
        try {
          await engine.report_run(job.path, run_view.run_id)
        } catch (cause) {
          engine.findings.report_errors.push(as_engine_error(job.path, cause))
          return
        }
        await mail(engine, job.path, run_view.run_id)
      })
    }
  }
}

/** Starts the report of every campaign run whose members have all succeeded (§8.3). */
function start_campaign_reports(engine: Engine): void {
  for (const campaign of engine.campaigns()) {
    if (campaign.manifest === null) {
      continue
    }
    for (const run_view of campaign.runs.all()) {
      if (engine.reporting.count() >= engine.config.report_limit) {
        return
      }
      const record = run_view.record
      if (
        record === null ||
        record.report?.attempted === true ||
        engine.reporting.holds(campaign.path, run_view.run_id)
      ) {
        continue
      }
      try {
        if (engine.campaign_status(campaign.path, run_view.run_id).status !== 'REPORTING') {
          continue
        }
      } catch (cause) {
        engine.findings.report_errors.push(as_engine_error(campaign.path, cause))
        continue
      }
      engine.findings.reports_run += 1
      engine.reporting.start(campaign.path, run_view.run_id, async () => {
        try {
          await engine.campaign_report(campaign.path, run_view.run_id)
        } catch (cause) {
          engine.findings.report_errors.push(as_engine_error(campaign.path, cause))
          return
        }
        await mail(engine, campaign.path, run_view.run_id)
      })
    }
  }
}

/** Sends the mail of a run whose report has just landed, when cocoa owes it one (§7.8). */
async function mail(engine: Engine, folder: string, run_id: number): Promise<void> {
  if (engine.closed) {
    return
  }
  try {
    await engine.send_due_mail(folder, run_id)
  } catch (cause) {
    engine.findings.mail_errors.push(as_engine_error(folder, cause))
  }
}
