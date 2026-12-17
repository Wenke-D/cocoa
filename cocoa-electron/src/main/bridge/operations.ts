// The operations the renderer can ask for, as plain functions over the
// engine. They live here rather than inside the `ipcMain.handle` calls so
// they can be exercised without an Electron app around them — the handlers
// in `ipc.ts` are wiring: call one of these, publish, answer.
//
// Every one of them answers rather than throws: a refusal is an outcome the
// user reads, not a crash.

import fs from 'node:fs'
import type {
  AttachmentsTarget,
  CancelResult,
  CancelTarget,
  DataTarget,
  ReplaceTarget,
  ReportResult,
  ReportTarget,
  StartResult,
  DeleteTarget,
  DeleteResult,
  LockReportResult,
  LockReportTarget,
  MailResult,
  MailSwitchTarget,
  RerunReportResult,
  RerunReportTarget,
  SaveReportResult,
  SaveReportTarget,
  SendMailTarget,
  VisualizeResult,
  VisualizeTarget
} from '@shared/protocol'
import { attachment_count, attachment_dir } from '../engine/attachments'
import { data_count, data_dir } from '../engine/data_dir'
import type { Engine } from '../engine/engine'
import type { EngineError } from '../engine/errors'
import { copy_report } from '../engine/report_copy'
import { extension_of, report_path } from '../engine/report_paths'

/** Reports larger than this are refused rather than sent over IPC whole. */
const MAX_REPORT_BYTES = 16 * 1024 * 1024

/** Starts a job or a campaign by entity name, splitting params as the manifest asks. */
/**
 * `trigger` is the whole difference between a click and an agent's call
 * (§43): same lookup, same validation, same queue — one word on the record,
 * which is what the history table reads back as "you" or "agent".
 *
 * `replaces`, for a job, names a campaign run's call the run takes the place
 * of (convention §8.5): the run then carries the campaign's origin instead.
 *
 * `mail` turns the new run's mail on (convention §7.8, §8.6), as the switch
 * on its page would at once: the run is started either way, and a refusal of
 * the mail alone is not a refusal of the start.
 */
export async function start_run(
  engine: Engine,
  name: string,
  parameters: Record<string, unknown>,
  target_cluster: unknown,
  trigger: 'human' | 'agent' = 'human',
  replaces?: ReplaceTarget,
  mail = false
): Promise<StartResult> {
  try {
    const job = engine.find_job_by_name(name)
    const campaign = engine.find_campaign_by_name(name)
    let run_id: number
    if (replaces !== undefined && job === null) {
      return { ok: false, message: `only a job's run takes a campaign call's place` }
    }
    if (job !== null) {
      const manifest = job.usable_manifest()
      const render_names = new Set(manifest.render_params.map((param) => param.name))
      const render: Record<string, unknown> = {}
      const launch: Record<string, unknown> = {}
      for (const [key, value] of Object.entries(parameters)) {
        if (render_names.has(key)) {
          render[key] = value
        } else {
          launch[key] = value
        }
      }
      if (replaces === undefined) {
        run_id = await engine.start_job(job.path, target_cluster, render, launch, trigger)
      } else if (!/^\d+$/.test(replaces.campaign_run_id) || !/^\d+$/.test(replaces.run_id)) {
        return { ok: false, message: 'a campaign call is named by run ids' }
      } else {
        run_id = await engine.replace_member(
          replaces.campaign_id,
          Number(replaces.campaign_run_id),
          Number(replaces.run_id),
          job.path,
          target_cluster,
          render,
          launch
        )
      }
    } else if (campaign !== null) {
      if (target_cluster != null) {
        return {
          ok: false,
          message: 'A campaign takes no target_cluster. Its plan sets one per call.'
        }
      }
      const start = await engine.start_campaign(campaign.path, parameters, trigger)
      run_id = start.run_id
    } else {
      return { ok: false, message: `no experiment named \`${name}\` in the open folder` }
    }
    if (mail) {
      try {
        engine.set_mail((job ?? campaign)?.path ?? '', run_id, true)
      } catch {
        // The run's page shows the switch off, which is the truth.
      }
    }
    return { ok: true, run_id: String(run_id) }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}

/**
 * Turns a run's mail on or off (convention §7.8, §8.6). Synchronous: the
 * record carries the switch, and the world says so on the next publish.
 */
export function set_mail(engine: Engine, target: MailSwitchTarget): MailResult {
  try {
    if (!/^\d+$/.test(target.run_id)) {
      return { ok: false, message: `\`${target.run_id}\` is not a run id` }
    }
    engine.set_mail(target.entity_id, Number(target.run_id), target.on)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}

/**
 * Writes and sends a run's mail by hand (convention §7.8, §8.6). Answered
 * once it was sent or was not; either way the run's record says the same.
 */
export async function send_mail(engine: Engine, target: SendMailTarget): Promise<MailResult> {
  try {
    if (!/^\d+$/.test(target.run_id)) {
      return { ok: false, message: `\`${target.run_id}\` is not a run id` }
    }
    await engine.send_mail(target.entity_id, Number(target.run_id))
    return { ok: true }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}

/**
 * Deletes a finished run for good (§16.4): everything it left on disk, and
 * nothing else. The engine refuses anything still moving; here that refusal
 * is answered, never thrown, like every other operation.
 */
export function delete_run(engine: Engine, target: DeleteTarget): DeleteResult {
  try {
    if (target.kind === 'job_run') {
      engine.delete_run(target.job_id, Number(target.run_id))
    } else {
      engine.delete_campaign_run(target.campaign_id, Number(target.run_id))
    }
    return { ok: true }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}

/**
 * Regenerates a job run's or a campaign run's report by hand (convention
 * §7.3.2, §8.3), or a campaign run's members' reports and then its own, each
 * with the postprocess first when the target asks for it (convention §7.9).
 * Accepted means the report is due — the run reads `Generating` — not that
 * it ran: the refresh tick runs it, and its outcome arrives the way an
 * automatic report's does.
 */
export function rerun_report(engine: Engine, target: RerunReportTarget): RerunReportResult {
  try {
    if (!/^\d+$/.test(target.run_id)) {
      return { ok: false, message: `\`${target.run_id}\` is not a run id` }
    }
    const postprocess = target.postprocess === true
    if (target.members === true) {
      engine.request_members_report(target.entity_id, Number(target.run_id), postprocess)
    } else {
      engine.request_report(target.entity_id, Number(target.run_id), postprocess)
    }
    return { ok: true }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}

/**
 * Locks or unlocks a job run's or a campaign run's report (convention
 * §7.3.3). Synchronous: the record carries the lock, and the world says so on
 * the next publish.
 */
export function lock_report(engine: Engine, target: LockReportTarget): LockReportResult {
  try {
    if (!/^\d+$/.test(target.run_id)) {
      return { ok: false, message: `\`${target.run_id}\` is not a run id` }
    }
    engine.set_report_lock(target.entity_id, Number(target.run_id), target.locked)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}

/**
 * Requests a cancellation (§16.3). Success means the request was accepted —
 * the run moves to `CANCELLING` and only the next poll can call it cancelled.
 *
 * A campaign cancels member by member, and members can disagree: this reports a
 * partial failure as a failure, naming what did not stop: a cancel that half
 * worked should not read as done.
 */
export async function cancel(engine: Engine, target: CancelTarget): Promise<CancelResult> {
  try {
    if (target.kind === 'job_run') {
      await engine.cancel_run(target.job_id, Number(target.run_id))
      return { ok: true }
    }
    const results = await engine.cancel_campaign(target.campaign_id, Number(target.run_id))
    const failures = results.filter((result) => !result.ok)
    if (failures.length === 0) {
      return { ok: true }
    }
    const first = failures[0]
    const rest = failures.length > 1 ? ` (and ${failures.length - 1} more member(s) refused)` : ''
    return {
      ok: false,
      message: `run ${first.run_id} of \`${first.job}\` was not cancelled: ${first.error}${rest}`
    }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}

/**
 * The directory a run's report attachments are in, to hand to the file
 * manager: refused when the run's report attached nothing.
 */
export function attachments_location(
  engine: Engine,
  target: AttachmentsTarget
): { ok: true; dir: string } | { ok: false; message: string } {
  if (!engine.has(target.entity_id)) {
    return { ok: false, message: `there is no experiment at ${target.entity_id}` }
  }
  if (!/^\d+$/.test(target.run_id)) {
    return { ok: false, message: `\`${target.run_id}\` is not a run id` }
  }
  if (attachment_count(target.entity_id, target.run_id) === 0) {
    return { ok: false, message: `run ${target.run_id} has no report attachments` }
  }
  return { ok: true, dir: attachment_dir(target.entity_id, target.run_id) }
}

/**
 * The directory a job run's postprocess data are in (convention §7.9), to
 * hand to the file manager: refused when the run has none.
 */
export function data_location(
  engine: Engine,
  target: DataTarget
): { ok: true; dir: string } | { ok: false; message: string } {
  if (!engine.has(target.entity_id)) {
    return { ok: false, message: `there is no experiment at ${target.entity_id}` }
  }
  if (!/^\d+$/.test(target.run_id)) {
    return { ok: false, message: `\`${target.run_id}\` is not a run id` }
  }
  if (data_count(target.entity_id, target.run_id) === 0) {
    return { ok: false, message: `run ${target.run_id} has no postprocess data` }
  }
  return { ok: true, dir: data_dir(target.entity_id, target.run_id) }
}

/**
 * Saves a copy of one run's report files under `destination`, the name the
 * person gave (`engine/report_copy.ts`).
 */
export function save_report(
  engine: Engine,
  target: SaveReportTarget,
  destination: string
): SaveReportResult {
  if (!engine.has(target.entity_id)) {
    return {
      ok: false,
      cancelled: false,
      message: `there is no experiment at ${target.entity_id}`
    }
  }
  if (!/^\d+$/.test(target.run_id)) {
    return { ok: false, cancelled: false, message: `\`${target.run_id}\` is not a run id` }
  }
  try {
    return { ok: true, paths: copy_report(target.entity_id, Number(target.run_id), destination) }
  } catch (error) {
    return { ok: false, cancelled: false, message: (error as Error).message }
  }
}

/**
 * Opens the experiment's `[visualize]` script on one reported run (convention
 * §7.7, §8.4). Answered once the script has started: a viewer is the
 * person's to close, and one that exits non-zero later is `on_failure`'s.
 */
export async function visualize(
  engine: Engine,
  target: VisualizeTarget,
  on_failure: (error: EngineError) => void
): Promise<VisualizeResult> {
  try {
    if (!/^\d+$/.test(target.run_id)) {
      return { ok: false, message: `\`${target.run_id}\` is not a run id` }
    }
    await engine.visualize(target.entity_id, Number(target.run_id), on_failure)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}

/**
 * Reads one report file of a run off disk (§20): the format the target names.
 * The world already says which files exist; this is the content behind one.
 */
export function read_report(engine: Engine, target: ReportTarget): ReportResult {
  if (!engine.has(target.entity_id)) {
    return { ok: false, message: `there is no experiment at ${target.entity_id}` }
  }
  if (!/^\d+$/.test(target.run_id)) {
    return { ok: false, message: `\`${target.run_id}\` is not a run id` }
  }

  const format = target.format
  if (format !== 'PlainText' && format !== 'Html') {
    return { ok: false, message: `\`${String(format)}\` is not a report format` }
  }
  const extension = extension_of(format)
  const file = report_path(target.entity_id, target.run_id, format)
  let stat: fs.Stats
  try {
    stat = fs.statSync(file)
  } catch {
    return { ok: false, message: `run ${target.run_id} has no ${extension} report` }
  }
  if (!stat.isFile()) {
    return { ok: false, message: `run ${target.run_id} has no ${extension} report` }
  }
  if (stat.size > MAX_REPORT_BYTES) {
    return {
      ok: false,
      message: `report is ${Math.round(stat.size / 1_000_000)} MB; too large to open in the app`
    }
  }
  try {
    return { ok: true, format, text: fs.readFileSync(file, 'utf8') }
  } catch (error) {
    return { ok: false, message: `report could not be read: ${(error as Error).message}` }
  }
}
