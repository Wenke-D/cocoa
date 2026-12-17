import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Engine } from '../../../src/main/engine/engine'
import type { Mail, Mailer } from '../../../src/main/engine/mailer'
import { build_world } from '../../../src/main/engine/world'
import { engine, refresh_to_rest, settle } from '../../support/engine'
import { exists, read_text, write, write_script } from '../../support/files'
import { campaign_folder, job_folder, postprocess_job_folder } from '../../support/fixtures'
import { cleanup_temp_dirs, temp_dir } from '../../support/temp_dir'

afterEach(cleanup_temp_dirs)

const TO = ['ada@example.org']

/**
 * Gives the folder a `[mail]` script that writes its arguments to `mailed`,
 * then the mail `mail-text` holds (a good one without it).
 */
function with_mail(folder: string): void {
  fs.appendFileSync(path.join(folder, 'cocoa.toml'), '\n[mail]\ncommand = "./mail.sh"\n')
  write_script(
    folder,
    'mail.sh',
    [
      'echo "$COCOA_TARGET_CLUSTER" > mailed-cluster',
      'echo "$@" > mailed',
      'out=""',
      'while [ $# -gt 0 ]; do case "$1" in --out) out="$2"; shift 2 ;; *) shift ;; esac; done',
      '[ -f mail-exit ] && { echo "no table to mail" >&2; exit 1; }',
      '[ -f mail-silent ] && exit 0',
      'if [ -f mail-text ]; then cat mail-text > "$out"; else printf "Subject: it ran\\n\\nall good\\n" > "$out"; fi',
      ''
    ].join('\n')
  )
}

/** A mailer that keeps what it was asked to send, and fails with `refusal` when it is set. */
class Outbox implements Mailer {
  readonly sent: { folder: string; mail: Mail }[] = []
  refusal: string | null = null

  send(folder: string, mail: Mail): Promise<string[]> {
    if (this.refusal !== null) {
      return Promise.reject(new Error(this.refusal))
    }
    this.sent.push({ folder, mail })
    return Promise.resolve(TO)
  }
}

async function started_run(cocoa: Engine, job: string): Promise<number> {
  const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
  await settle(cocoa)
  return run_id
}

function mail_of(cocoa: Engine, job: string, run_id: number) {
  return build_world(cocoa, null).job_runs[job][String(run_id)].mail
}

describe('a run’s mail', () => {
  it('is offered only by an experiment with a mail script', async () => {
    const dir = temp_dir()
    const plain = job_folder(dir, 'plain')
    const mailed = job_folder(dir, 'mailed')
    with_mail(mailed)
    const cocoa = engine(dir, undefined, new Outbox())
    const run_id = await started_run(cocoa, plain)

    const entities = build_world(cocoa, null).entities
    expect(entities.find((entity) => entity.name === 'plain')?.mailable).toBe(false)
    expect(entities.find((entity) => entity.name === 'mailed')?.mailable).toBe(true)
    expect(mail_of(cocoa, plain, run_id)).toBeNull()
    expect(() => cocoa.set_mail(plain, run_id, true)).toThrow('`plain` has no mail script')
    await expect(cocoa.send_mail(plain, run_id)).rejects.toThrow('`plain` has no mail script')
  })

  it('goes out once, when the first report lands with the switch on', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'solver')
    with_mail(job)
    const outbox = new Outbox()
    const cocoa = engine(dir, undefined, outbox)
    const run_id = await started_run(cocoa, job)

    expect(mail_of(cocoa, job, run_id)).toMatchObject({ on: false, switchable: true })
    cocoa.set_mail(job, run_id, true)
    write(job, 'poll-state', 'COMPLETED')
    const report = await refresh_to_rest(cocoa)

    expect(report.mail_errors).toEqual([])
    expect(outbox.sent).toEqual([{ folder: job, mail: { subject: 'it ran', text: 'all good\n' } }])
    expect(read_text(job, 'mailed').trim()).toBe(
      `--run ${run_id} --submission ${cocoa.job(job).runs.record(run_id).submission_id} ` +
        `--report-dir report --attachment-dir runs/${run_id}/report/attachment ` +
        `--out runs/${run_id}/mail.txt`
    )
    expect(mail_of(cocoa, job, run_id)).toMatchObject({
      on: true,
      switchable: false,
      sendable: true,
      sent_to: TO,
      error: null
    })

    // A regenerate is not a first report: nothing more is sent unasked.
    cocoa.request_report(job, run_id)
    await refresh_to_rest(cocoa)
    expect(read_text(job, 'mailed-cluster').trim()).toBe('local')
    expect(outbox.sent).toHaveLength(1)
  })

  it('follows a postprocess and its report once, and no regenerate of either sends another', async () => {
    const dir = temp_dir()
    const job = postprocess_job_folder(dir, 'reduced')
    with_mail(job)
    const outbox = new Outbox()
    const cocoa = engine(dir, undefined, outbox)
    const run_id = await started_run(cocoa, job)
    cocoa.set_mail(job, run_id, true)
    write(job, 'poll-state', 'COMPLETED')
    const report = await refresh_to_rest(cocoa)

    expect(report.postprocesses_run).toBe(1)
    expect(report.mail_errors).toEqual([])
    expect(outbox.sent).toHaveLength(1)
    // The mail script reads the same data as the report (§7.9).
    expect(read_text(job, 'mailed').trim()).toBe(
      `--run ${run_id} --submission ${cocoa.job(job).runs.record(run_id).submission_id} ` +
        `--report-dir report --attachment-dir runs/${run_id}/report/attachment ` +
        `--data-dir runs/${run_id}/data --out runs/${run_id}/mail.txt`
    )

    cocoa.request_report(job, run_id, true)
    const again = await refresh_to_rest(cocoa)
    expect(again.postprocesses_run).toBe(1)
    expect(again.reports_run).toBe(1)
    expect(outbox.sent).toHaveLength(1)
  })

  it('is switched off by a regenerate that asks for the postprocess, as by any other', async () => {
    const dir = temp_dir()
    const job = postprocess_job_folder(dir, 'reduced')
    with_mail(job)
    const outbox = new Outbox()
    const cocoa = engine(dir, undefined, outbox)
    const run_id = await started_run(cocoa, job)
    write(job, 'postprocess-state', 'fail')
    cocoa.set_mail(job, run_id, true)
    write(job, 'poll-state', 'COMPLETED')
    await refresh_to_rest(cocoa)
    expect(cocoa.job(job).runs.record(run_id).status).toBe('POSTPROCESS_FAILED')
    expect(outbox.sent).toEqual([])
    expect(mail_of(cocoa, job, run_id)?.on).toBe(true)

    // The first report that lands comes from a regenerate: it is not mailed unasked.
    fs.rmSync(path.join(job, 'postprocess-state'))
    cocoa.request_report(job, run_id, true)
    expect(mail_of(cocoa, job, run_id)?.on).toBe(false)
    await refresh_to_rest(cocoa)
    expect(cocoa.job(job).runs.record(run_id).status).toBe('SUCCEEDED')
    expect(outbox.sent).toEqual([])
  })

  it('is not sent for a run whose execution failed: it has no report to carry', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'solver')
    with_mail(job)
    const outbox = new Outbox()
    const cocoa = engine(dir, undefined, outbox)
    const run_id = await started_run(cocoa, job)
    cocoa.set_mail(job, run_id, true)
    write(job, 'poll-state', 'FAILED node fell over')
    await refresh_to_rest(cocoa)

    expect(cocoa.job(job).runs.record(run_id).status).toBe('FAILED')
    expect(outbox.sent).toEqual([])
    expect(exists(job, 'mailed')).toBe(false)
    expect(mail_of(cocoa, job, run_id)).toMatchObject({ sendable: false, sent_at: null })
    await expect(cocoa.send_mail(job, run_id)).rejects.toThrow()
  })

  it('is not sent with the switch off, nor for a run without a report', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'solver')
    with_mail(job)
    const outbox = new Outbox()
    const cocoa = engine(dir, undefined, outbox)
    const off = await started_run(cocoa, job)
    const unreported = await started_run(cocoa, job)
    cocoa.set_mail(job, unreported, true)
    write(job, 'report-state', 'fail')
    write(job, 'poll-state', 'COMPLETED')
    await refresh_to_rest(cocoa)

    expect(outbox.sent).toEqual([])
    expect(mail_of(cocoa, job, unreported)).toMatchObject({ on: true, sent_at: null, error: null })
    await expect(cocoa.send_mail(job, unreported)).rejects.toThrow(
      `run ${unreported} has no report to mail`
    )

    // Whoever regenerates is there to read the report: the switch goes off.
    fs.rmSync(path.join(job, 'report-state'))
    cocoa.request_report(job, unreported)
    expect(mail_of(cocoa, job, unreported)).toMatchObject({ on: false, switchable: true })
    await refresh_to_rest(cocoa)
    expect(outbox.sent).toEqual([])
    expect(mail_of(cocoa, job, off)).toMatchObject({ on: false, sent_at: null })
    expect(mail_of(cocoa, job, unreported)).toMatchObject({ on: false, sendable: true })
  })

  it('is not sent for a campaign that reported only after a call was run again', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'member')
    const campaign = campaign_folder(dir, 'nightly', ['member'])
    with_mail(campaign)
    const outbox = new Outbox()
    const cocoa = engine(dir, undefined, outbox)
    const start = await cocoa.start_campaign(campaign, { mesh: 'fine' }, 'human')
    await settle(cocoa)
    cocoa.set_mail(campaign, start.run_id, true)
    write(job, 'poll-state', 'CANCELLED')
    await refresh_to_rest(cocoa)

    await cocoa.replace_member(
      campaign,
      start.run_id,
      start.members[0].run_id,
      job,
      'local',
      { size: '256' },
      { gpu: '0' }
    )
    await settle(cocoa)
    write(job, 'poll-state', 'COMPLETED')
    await refresh_to_rest(cocoa)
    await refresh_to_rest(cocoa)

    const run = build_world(cocoa, null).campaign_runs[campaign][String(start.run_id)]
    expect(run.status).toBe('Succeeded')
    expect(run.mail).toMatchObject({ on: false, sent_at: null, sendable: true })
    expect(outbox.sent).toEqual([])
  })

  it('is sent by hand for any reported run, and the switch then stays as it was', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'solver')
    with_mail(job)
    const outbox = new Outbox()
    const cocoa = engine(dir, undefined, outbox)
    const run_id = await started_run(cocoa, job)
    write(job, 'poll-state', 'COMPLETED')
    await refresh_to_rest(cocoa)
    expect(outbox.sent).toEqual([])

    expect(() => cocoa.set_mail(job, run_id, true)).toThrow(
      `run ${run_id} already has a report; send its mail by hand`
    )
    await cocoa.send_mail(job, run_id)
    await cocoa.send_mail(job, run_id)
    expect(outbox.sent).toHaveLength(2)
    expect(cocoa.job(job).runs.record(run_id).mail).toMatchObject({ on: false, sent: { to: TO } })
  })

  it('records a failure beside the run, whose status it leaves alone', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'solver')
    with_mail(job)
    const outbox = new Outbox()
    outbox.refusal = 'the mail was not sent: Resend answered 403: domain not verified'
    const cocoa = engine(dir, undefined, outbox)
    const run_id = await started_run(cocoa, job)
    cocoa.set_mail(job, run_id, true)
    write(job, 'poll-state', 'COMPLETED')
    const report = await refresh_to_rest(cocoa)

    expect(report.mail_errors.map((error) => error.message)).toEqual([outbox.refusal])
    expect(report.report_errors).toEqual([])
    expect(cocoa.job(job).runs.record(run_id).status).toBe('SUCCEEDED')
    expect(mail_of(cocoa, job, run_id)).toMatchObject({ sent_at: null, error: outbox.refusal })

    // Not tried again unasked; a send by hand that works clears the error.
    await refresh_to_rest(cocoa)
    outbox.refusal = null
    expect(outbox.sent).toEqual([])
    await cocoa.send_mail(job, run_id)
    expect(mail_of(cocoa, job, run_id)).toMatchObject({ sent_to: TO, error: null })
  })

  it('says what the script did wrong', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'solver')
    with_mail(job)
    const outbox = new Outbox()
    const cocoa = engine(dir, undefined, outbox)
    const run_id = await started_run(cocoa, job)
    write(job, 'poll-state', 'COMPLETED')
    await refresh_to_rest(cocoa)

    write(job, 'mail-text', 'no subject here\n')
    await expect(cocoa.send_mail(job, run_id)).rejects.toThrow(
      `runs/${run_id}/mail.txt: the first line must be \`Subject: <subject>\``
    )
    write(job, 'mail-silent', '')
    await expect(cocoa.send_mail(job, run_id)).rejects.toThrow(
      `\`./mail.sh\` exited 0 but did not write runs/${run_id}/mail.txt`
    )
    write(job, 'mail-exit', '')
    await expect(cocoa.send_mail(job, run_id)).rejects.toThrow(
      '`./mail.sh` exited 1: no table to mail'
    )
    expect(outbox.sent).toEqual([])
  })

  it('carries a campaign’s own report, with its members file', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'member')
    const campaign = campaign_folder(dir, 'nightly', ['member'])
    with_mail(campaign)
    const outbox = new Outbox()
    const cocoa = engine(dir, undefined, outbox)
    const start = await cocoa.start_campaign(campaign, { mesh: 'fine' }, 'human')
    await settle(cocoa)
    cocoa.set_mail(campaign, start.run_id, true)
    write(job, 'poll-state', 'COMPLETED')
    await refresh_to_rest(cocoa)

    expect(outbox.sent.map((sent) => sent.folder)).toEqual([campaign])
    expect(read_text(campaign, 'mailed').trim()).toBe(
      `--run ${start.run_id} --members runs/${start.run_id}/members.json --report-dir report ` +
        `--attachment-dir runs/${start.run_id}/report/attachment --out runs/${start.run_id}/mail.txt`
    )
    expect(
      build_world(cocoa, null).campaign_runs[campaign][String(start.run_id)].mail
    ).toMatchObject({ on: true, sent_to: TO, sendable: true })
  })
})
