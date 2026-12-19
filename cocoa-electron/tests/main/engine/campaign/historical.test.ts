import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { CampaignMembersFile } from '../../../../src/main/engine/record'
import { build_world } from '../../../../src/main/engine/world'
import { engine, refresh_to_rest, settle } from '../../../support/engine'
import { failure } from '../../../support/failure'
import { read_text, write, write_script } from '../../../support/files'
import {
  campaign_folder,
  job_folder,
  plan_lines,
  postprocess_job_folder,
  postprocesses
} from '../../../support/fixtures'
import { cleanup_temp_dirs, temp_dir } from '../../../support/temp_dir'

afterEach(cleanup_temp_dirs)

const params = { mesh: 'fine' }
const historical = '{"historical_run":{"job":"solver","run_id":0}}'
const call = '{"job":"solver","target_cluster":"local","params":{"size":"512","gpu":"1"}}'

async function workspace() {
  const dir = temp_dir()
  const job = postprocess_job_folder(dir, 'solver')
  const campaign = campaign_folder(dir, 'comparison', [])
  const cocoa = engine(dir)
  write(job, 'poll-state', 'COMPLETED')
  await cocoa.start_job(job, 'local', { size: '256' }, { gpu: '0' }, 'human')
  await settle(cocoa)
  await refresh_to_rest(cocoa)
  expect(cocoa.job(job).runs.record(0).status).toBe('SUCCEEDED')
  return { dir, job, campaign, cocoa }
}

describe('historical runs', () => {
  it('passes both groups to the report, managing only the new call even for the same job', async () => {
    const { dir, job, campaign, cocoa } = await workspace()
    const attachments = path.join(job, 'runs/0/report/attachment')
    fs.mkdirSync(attachments, { recursive: true })
    write(attachments, 'measurements.csv', '42')
    cocoa.set_report_lock(job, 0, true)
    const original = read_text(job, 'runs/0/run.json')
    plan_lines(campaign, [historical, call])
    write_script(
      campaign,
      'report.sh',
      'cp "$4" members-seen.json\necho compared > "report/$2.txt"\n'
    )
    const start = await cocoa.start_campaign(campaign, params, 'agent')
    expect(start.members).toEqual([{ job: 'solver', run_id: 1 }])
    expect(cocoa.campaign(campaign).runs.record(0).planned).toBe(1)
    expect(cocoa.job(job).runs.record(1).origin).toMatchObject({ by: 'campaign', call: 1 })
    await settle(cocoa)
    await refresh_to_rest(cocoa)
    expect(cocoa.campaign_status(campaign, 0)).toMatchObject({ status: 'SUCCEEDED', succeeded: 1 })
    const seen = JSON.parse(read_text(campaign, 'members-seen.json')) as CampaignMembersFile
    expect(seen.members.map((m) => m.run_id)).toEqual([1])
    expect(seen.historical_runs).toEqual([
      {
        job: 'solver',
        run_id: 0,
        target_cluster: 'local',
        params: { size: '256', gpu: '0' },
        submission_id: 'sub-0',
        report: path.join(job, 'report/0.txt'),
        attachments,
        data: path.join(job, 'runs/0/data')
      }
    ])

    const reopened = engine(dir)
    const run = build_world(reopened, null).campaign_runs[campaign]['0']
    expect(run.plan.historical_runs).toEqual([
      { job: 'solver', job_id: job, run_id: '0', problem: null }
    ])
    reopened.request_members_report(campaign, 0, true)
    await refresh_to_rest(reopened)
    expect(postprocesses(job)).toEqual(['0', '1', '1'])
    expect(reopened.campaign_status(campaign, 0).status).toBe('SUCCEEDED')
    reopened.delete_campaign_run(campaign, 0)
    expect(reopened.job(job).runs.find(1)).toBeNull()
    expect(read_text(job, 'runs/0/run.json')).toBe(original)
    expect(read_text(attachments, 'measurements.csv')).toBe('42')
  })

  it('can aggregate only historical runs, including a member of another campaign', async () => {
    const { job, campaign, cocoa } = await workspace()
    plan_lines(campaign, [call])
    await cocoa.start_campaign(campaign, params, 'human')
    await settle(cocoa)
    await refresh_to_rest(cocoa)
    write_script(job, 'check.sh', 'exit 1\n')
    plan_lines(campaign, ['{"historical_run":{"job":"solver","run_id":1}}', historical])
    const start = await cocoa.start_campaign(campaign, params, 'human')
    expect(start.members).toEqual([])
    expect(cocoa.campaign_status(campaign, 1).status).toBe('REPORTING')
    expect((await refresh_to_rest(cocoa)).reports_run).toBe(1)
    const run = build_world(cocoa, null).campaign_runs[campaign]['1']
    expect(run.running_at).toBe(run.started_at)
    expect(run).toMatchObject({
      status: 'Succeeded',
      report_rerunnable: true,
      members_rerunnable: false
    })
    expect(() => cocoa.request_members_report(campaign, 1)).toThrow('only historical runs')
    cocoa.request_report(campaign, 1)
    await refresh_to_rest(cocoa)
    const file = JSON.parse(read_text(campaign, 'runs/1/members.json')) as CampaignMembersFile
    expect(file.members).toEqual([])
    expect(file.historical_runs.map((m) => m.run_id)).toEqual([1, 0])
    cocoa.delete_campaign_run(campaign, 1)
    expect(cocoa.job(job).runs.record(1).origin).toMatchObject({ by: 'campaign', run_id: 0 })
  })

  it('keeps new work cancellable when a historical source disappears', async () => {
    const { job, campaign, cocoa } = await workspace()
    plan_lines(campaign, [historical, call])
    await cocoa.start_campaign(campaign, params, 'human')
    await settle(cocoa)
    cocoa.delete_run(job, 0)
    expect(await cocoa.cancel_campaign(campaign, 0)).toEqual([
      { job: 'solver', run_id: 1, ok: true }
    ])
    expect(cocoa.job(job).runs.record(1).status).toBe('CANCELLING')
  })

  it('rejects invalid entries together before dispatching any work', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'solver')
    const campaign = campaign_folder(dir, 'comparison', [])
    const cocoa = engine(dir)
    await cocoa.start_job(job, 'local', { size: '256' }, { gpu: '0' }, 'human')
    await settle(cocoa)
    plan_lines(campaign, [
      call,
      historical,
      '{"historical_run":{"job":"missing","run_id":0}}',
      '{"historical_run":{"job":"solver","run_id":-1}}',
      '{"historical_run":{"job":"solver","run_id":"0"}}',
      '{"historical_run":{"job":"solver","run_id":0},"params":{}}',
      '{"historical_run":{"job":"solver","run_id":0,"target_cluster":"local"}}'
    ])
    const message = await failure(cocoa.start_campaign(campaign, params, 'agent'))
    expect(message).toContain('6 of 7')
    expect(message).toContain('must have succeeded')
    expect(message).toContain('cannot be resolved')
    expect(message).toContain('non-negative integer')
    expect(message).toContain('standalone')
    expect(cocoa.campaign(campaign).runs.all()).toEqual([])
    expect(cocoa.job(job).runs.all()).toHaveLength(1)
  })

  it('settles a missing report once and permits regeneration after recovery', async () => {
    const { job, campaign, cocoa } = await workspace()
    plan_lines(campaign, [historical])
    await cocoa.start_campaign(campaign, params, 'agent')
    fs.unlinkSync(path.join(job, 'report/0.txt'))
    await expect(cocoa.start_campaign(campaign, params, 'agent')).rejects.toThrow('has no report')
    const tick = await refresh_to_rest(cocoa)
    expect(tick.report_errors).toHaveLength(1)
    expect(cocoa.campaign_status(campaign, 0).status).toBe('REPORT_FAILED')
    expect(build_world(cocoa, null).campaign_runs[campaign]['0'].error).toContain('has no report')
    expect((await refresh_to_rest(cocoa)).reports_run).toBe(0)
    expect(() => cocoa.request_report(campaign, 0)).toThrow('has no report')
    write(job, 'report/0.html', 'recovered')
    cocoa.request_report(campaign, 0)
    await refresh_to_rest(cocoa)
    expect(cocoa.campaign_status(campaign, 0).status).toBe('SUCCEEDED')
    expect(read_text(campaign, 'runs/0/members.json')).toContain('report/0.html')
  })

  it('never follows a reused id or loses the completed aggregate when the source goes away', async () => {
    const { job, campaign, cocoa } = await workspace()
    plan_lines(campaign, [historical])
    await cocoa.start_campaign(campaign, params, 'human')
    await refresh_to_rest(cocoa)
    cocoa.delete_run(job, 0)
    expect(await cocoa.start_job(job, 'local', { size: '512' }, { gpu: '1' }, 'agent')).toBe(0)
    await settle(cocoa)
    await refresh_to_rest(cocoa)
    expect(cocoa.job(job).runs.record(0).status).toBe('SUCCEEDED')
    const run = build_world(cocoa, null).campaign_runs[campaign]['0']
    expect(run.status).toBe('Succeeded')
    expect(run.plan.historical_runs[0].job_id).toBeNull()
    expect(run.report_rerunnable).toBe(false)
    expect(() => cocoa.request_report(campaign, 0)).toThrow('cannot be resolved')
  })
})
