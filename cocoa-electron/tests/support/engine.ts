import { Engine } from '../../src/main/engine/engine'
import type { Config } from '../../src/main/engine/config'
import type { EngineError } from '../../src/main/engine/errors'
import { pollable } from '../../src/main/engine/job/poll'
import type { Mailer } from '../../src/main/engine/mailer'
import type { RefreshReport } from '../../src/main/engine/refresh'
import type { Status } from '../../src/main/engine/status'

/** An engine on the workspace `dir`: it finds the experiment folders made there. */
export function engine(dir: string, config?: Config, mailer?: Mailer): Engine {
  return new Engine(dir, config, mailer)
}

/**
 * Waits for every launch script to land, as the workbench's refresh tick
 * would collect them one by one. Tests assert on the settled record.
 */
export async function settle(cocoa: Engine): Promise<string[]> {
  const errors = await cocoa.settle_launches()
  return errors.map((error) => error.message)
}

/**
 * Polls every active run of the job, one after the other, and waits for the
 * answers. Throws the first broken poll once every run has been asked.
 */
export async function poll_job(
  cocoa: Engine,
  folder: string
): Promise<{ changed: [number, Status][]; warnings: string[] }> {
  const report: { changed: [number, Status][]; warnings: string[] } = { changed: [], warnings: [] }
  let broken: Error | null = null
  for (const view of cocoa.job(folder).runs.all()) {
    if (view.record === null || !pollable(view.record)) {
      continue
    }
    try {
      const answer = await cocoa.poll_run(folder, view.run_id)
      if (answer.changed !== null) {
        report.changed.push([view.run_id, answer.changed])
      }
      report.warnings.push(...answer.warnings)
    } catch (cause) {
      broken ??= cause as Error
    }
  }
  if (broken !== null) {
    throw broken
  }
  return report
}

/**
 * A refresh followed to the end of what it starts: the polls, the
 * postprocesses and then the reports of the runs whose polls said they
 * ended, their mails, and the campaign reports those reports make due.
 * Answers everything the ticks said.
 */
export async function refresh_to_rest(cocoa: Engine): Promise<RefreshReport> {
  const ticks = [await cocoa.refresh(true)]
  for (let round = 0; round < 3; round += 1) {
    await cocoa.postprocessing.settle()
    await cocoa.reporting.settle()
    ticks.push(await cocoa.refresh(true))
  }
  const errors = (pick: (tick: RefreshReport) => EngineError[]): EngineError[] =>
    ticks.flatMap(pick)
  return {
    polls: ticks.reduce((sum, tick) => sum + tick.polls, 0),
    poll_changes: ticks.flatMap((tick) => tick.poll_changes),
    poll_warnings: ticks.flatMap((tick) => tick.poll_warnings),
    poll_errors: ticks[ticks.length - 1].poll_errors,
    postprocesses_run: ticks.reduce((sum, tick) => sum + tick.postprocesses_run, 0),
    postprocess_errors: errors((tick) => tick.postprocess_errors),
    reports_run: ticks.reduce((sum, tick) => sum + tick.reports_run, 0),
    report_errors: errors((tick) => tick.report_errors),
    mail_errors: errors((tick) => tick.mail_errors),
    launch_errors: errors((tick) => tick.launch_errors)
  }
}
