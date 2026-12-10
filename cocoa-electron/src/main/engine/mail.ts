// Mailing a run's report (convention §7.8, §8.6): the optional `[mail]`
// script writes the mail, and the engine's mailer sends it. A mail is a way
// for a report to travel: a run with no report has no mail.

import fs from 'node:fs'
import path from 'node:path'
import { attachment_arg } from './attachments'
import type { Campaign } from './campaign/campaign'
import type { Engine } from './engine'
import { EngineError } from './errors'
import * as invoke from './invoke'
import type { Invocation } from './invoke'
import { Job } from './job/job'
import { report_in_flight } from './job/report'
import { parse_mail } from './mail_text'
import type { Mail } from './mailer'
import type { Command } from './manifest'
import { now_stamp } from './record'
import type { CampaignRecord, RunMail, RunRecord } from './record'
import { report_on_disk } from './report_paths'

/** Where a run's `[mail]` script writes its mail, relative to the folder. */
export function mail_arg(run_id: number): string {
  return `runs/${run_id}/mail.txt`
}

function key_of(folder: string, run_id: number): string {
  return `${folder}\n${run_id}`
}

function record_of(entity: Job | Campaign, run_id: number): RunRecord | CampaignRecord {
  return entity.runs.record(run_id)
}

function write(entity: Job | Campaign, record: RunRecord | CampaignRecord): void {
  if (entity instanceof Job) {
    entity.runs.write(record as RunRecord)
  } else {
    entity.runs.write(record as CampaignRecord)
  }
}

/** Whether the run has a report that is not being written: something to mail. */
function report_landed(entity: Job | Campaign, record: RunRecord | CampaignRecord): boolean {
  const in_flight =
    entity instanceof Job
      ? report_in_flight(record as RunRecord)
      : (record as CampaignRecord).report?.attempted !== true
  return !in_flight && report_on_disk(entity.path, record.run_id)
}

/** Whether the run's mail can be sent by hand now (§7.8). */
export function mail_sendable(engine: Engine, entity: Job | Campaign, run_id: number): boolean {
  const record = entity.runs.find(run_id)
  return (
    (entity.manifest?.mail ?? null) !== null &&
    record !== null &&
    !engine.mailing.has(key_of(entity.path, run_id)) &&
    report_landed(entity, record)
  )
}

/** Whether the run's mail is being written or sent now. */
export function mail_in_flight(engine: Engine, entity: Job | Campaign, run_id: number): boolean {
  return engine.mailing.has(key_of(entity.path, run_id))
}

/**
 * Whether the run's mail switch can be turned now (§7.8): until the run has
 * a report. From then on the mail is sent by hand.
 */
export function mail_switchable(entity: Job | Campaign, run_id: number): boolean {
  return (entity.manifest?.mail ?? null) !== null && !report_on_disk(entity.path, run_id)
}

/**
 * Turns a run's mail on or off (§7.8). On, the first report that lands is
 * mailed. Refused for an experiment with no `[mail]` script, and once the
 * run has a report.
 */
export function set_mail(entity: Job | Campaign, run_id: number, on: boolean): void {
  const manifest = entity.usable_manifest()
  if (manifest.mail === null) {
    throw EngineError.validation(`\`${manifest.name}\` has no mail script`)
  }
  const record = record_of(entity, run_id)
  if ((record.mail?.on ?? false) === on) {
    return
  }
  if (!mail_switchable(entity, run_id)) {
    throw EngineError.validation(`run ${run_id} already has a report; send its mail by hand`)
  }
  record.mail = { ...record.mail, on }
  write(entity, record)
}

/** Whether cocoa owes the run its mail: asked for, and never yet attempted (§7.8). */
export function mail_due(record: { mail?: RunMail }): boolean {
  const mail = record.mail
  return mail?.on === true && mail.sent === undefined && mail.error === undefined
}

/**
 * Writes and sends one run's mail (§7.8, §8.6), and records how it went on
 * the run. A mail that fails changes nothing else about the run. Throws what
 * it recorded.
 */
export async function send_mail(
  engine: Engine,
  entity: Job | Campaign,
  run_id: number
): Promise<void> {
  const manifest = entity.usable_manifest()
  if (manifest.mail === null) {
    throw EngineError.validation(`\`${manifest.name}\` has no mail script`)
  }
  const record = record_of(entity, run_id)
  const key = key_of(entity.path, run_id)
  if (engine.mailing.has(key)) {
    throw EngineError.validation(`the mail of run ${run_id} is already being sent`)
  }
  if (!report_landed(entity, record)) {
    throw EngineError.validation(`run ${run_id} has no report to mail`)
  }

  engine.mailing.add(key)
  let outcome: Pick<RunMail, 'sent' | 'error'>
  let failure: EngineError | null = null
  try {
    const mail = await compose(engine, entity, manifest.mail, record)
    const to = await engine.mailer.send(entity.path, mail)
    outcome = { sent: { at: now_stamp(), to } }
  } catch (cause) {
    failure =
      cause instanceof EngineError ? cause : EngineError.validation((cause as Error).message)
    outcome = {
      ...(record.mail?.sent !== undefined ? { sent: record.mail.sent } : {}),
      error: failure.message
    }
  } finally {
    engine.mailing.delete(key)
  }

  // The run may have been deleted while its mail was on its way.
  if (!engine.closed && entity.runs.find(run_id) === record) {
    record.mail = { on: record.mail?.on ?? false, ...outcome }
    write(entity, record)
  }
  if (failure !== null) {
    throw failure
  }
}

/** Runs the `[mail]` script for one run and reads the mail it wrote. */
async function compose(
  engine: Engine,
  entity: Job | Campaign,
  command: Command,
  record: RunRecord | CampaignRecord
): Promise<Mail> {
  const run_id = record.run_id
  const out = path.join(entity.path, mail_arg(run_id))
  try {
    fs.rmSync(out, { force: true })
  } catch (cause) {
    throw EngineError.io(out, cause)
  }
  const source =
    entity instanceof Job
      ? ['--submission', (record as RunRecord).submission_id]
      : ['--members', `runs/${run_id}/members.json`]
  const argv = [
    ...command.words,
    '--run',
    String(run_id),
    ...source,
    '--report-dir',
    'report',
    '--attachment-dir',
    attachment_arg(run_id),
    '--out',
    mail_arg(run_id)
  ]
  // The cluster's outcome, as the report script got it (§7.3.1).
  const env: invoke.Env =
    entity instanceof Job
      ? { COCOA_RUN_STATUS: (record as RunRecord).status === 'FAILED' ? 'FAILED' : 'COMPLETED' }
      : {}
  let invocation: Invocation
  try {
    invocation = await invoke.run(
      entity.path,
      argv,
      engine.config.mail_timeout,
      env,
      engine.closing.signal
    )
  } catch (cause) {
    throw EngineError.io(entity.path, cause)
  }
  if (!invoke.invocation_ok(invocation)) {
    throw EngineError.invocation(
      command.display,
      invocation.exit,
      invocation.timed_out,
      invoke.invocation_output(invocation)
    )
  }
  let text: string
  try {
    text = fs.readFileSync(out, 'utf8')
  } catch {
    throw EngineError.validation(
      `\`${command.display}\` exited 0 but did not write ${mail_arg(run_id)}`
    )
  }
  try {
    return parse_mail(text)
  } catch (cause) {
    throw EngineError.validation(`${mail_arg(run_id)}: ${(cause as Error).message}`)
  }
}
