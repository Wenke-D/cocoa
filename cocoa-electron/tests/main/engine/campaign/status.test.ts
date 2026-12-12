// The status a campaign run derives from its members (convention §9.1, §9.2).

import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Engine } from '../../../../src/main/engine/engine'
import { build_world } from '../../../../src/main/engine/world'
import { engine, refresh_to_rest, settle } from '../../../support/engine'
import { exists, write, write_script } from '../../../support/files'
import { campaign_folder, job_folder, postprocess_job_folder } from '../../../support/fixtures'
import { cleanup_temp_dirs, temp_dir } from '../../../support/temp_dir'

afterEach(cleanup_temp_dirs)

interface Pair {
  dir: string
  first: string
  second: string
  campaign: string
  cocoa: Engine
  run_id: number
}

/** A campaign over two jobs, both launched; `prepare` sets each job up first. */
async function pair(prepare: (first: string, second: string) => void = () => {}): Promise<Pair> {
  const dir = temp_dir()
  const first = postprocess_job_folder(dir, 'job-a')
  const second = job_folder(dir, 'job-b')
  const campaign = campaign_folder(dir, 'nightly', ['job-a', 'job-b'])
  prepare(first, second)
  const cocoa = engine(dir)
  const start = await cocoa.start_campaign(campaign, { mesh: 'fine' }, 'human')
  await settle(cocoa)
  return { dir, first, second, campaign, cocoa, run_id: start.run_id }
}

async function settled(p: Pair): Promise<string> {
  await refresh_to_rest(p.cocoa)
  await refresh_to_rest(p.cocoa)
  return p.cocoa.campaign_status(p.campaign, p.run_id).status
}

describe('a settled campaign run', () => {
  it('reads FAILED only when a member’s execution failed', async () => {
    const p = await pair()
    write(p.first, 'poll-state', 'COMPLETED')
    write(p.second, 'poll-state', 'FAILED diverged')
    expect(await settled(p)).toBe('FAILED')
    expect(p.cocoa.campaign_status(p.campaign, p.run_id)).toMatchObject({
      succeeded: 1,
      failed: 1,
      cancelled: 0,
      running: 0
    })
    expect(exists(p.campaign, 'report', `${p.run_id}.txt`)).toBe(false)
  })

  // A script cocoa ran failing in a member is that step's word, never FAILED.
  it('reads REPORT_FAILED when a member’s report failed', async () => {
    const p = await pair()
    write(p.first, 'poll-state', 'COMPLETED')
    write(p.second, 'poll-state', 'COMPLETED')
    write(p.second, 'report-state', 'fail')
    expect(await settled(p)).toBe('REPORT_FAILED')
  })

  it('reads POSTPROCESS_FAILED when a member’s postprocess failed', async () => {
    const p = await pair()
    write(p.first, 'poll-state', 'COMPLETED')
    write(p.first, 'postprocess-state', 'fail')
    write(p.second, 'poll-state', 'COMPLETED')
    expect(await settled(p)).toBe('POSTPROCESS_FAILED')
  })

  it('reads LAUNCH_FAILED when a member’s launch script failed', async () => {
    const p = await pair((_first, second) =>
      write_script(second, 'launch.sh', 'echo "no queue" >&2\nexit 1\n')
    )
    write(p.first, 'poll-state', 'COMPLETED')
    expect(await settled(p)).toBe('LAUNCH_FAILED')
    expect(p.cocoa.job(p.second).runs.record(0).status).toBe('LAUNCH_FAILED')
  })

  it('reads DEPLOY_FAILED when a member’s deploy failed', async () => {
    const p = await pair((_first, second) => {
      write(second, 'check-state', 'STALE')
      write(second, 'deploy-state', 'fail')
    })
    write(p.first, 'poll-state', 'COMPLETED')
    expect(await settled(p)).toBe('DEPLOY_FAILED')
  })

  it('reads the earliest step that failed when members failed at different ones', async () => {
    const p = await pair()
    write(p.first, 'poll-state', 'COMPLETED')
    write(p.first, 'postprocess-state', 'fail')
    write(p.second, 'poll-state', 'FAILED diverged')
    expect(await settled(p)).toBe('FAILED')
    expect(p.cocoa.campaign_status(p.campaign, p.run_id).failed).toBe(2)
  })

  it('puts any failed step before a cancelled member', async () => {
    const p = await pair()
    write(p.first, 'poll-state', 'CANCELLED')
    write(p.second, 'poll-state', 'COMPLETED')
    expect(await settled(p)).toBe('CANCELLED')

    write(p.second, 'report-state', 'fail')
    p.cocoa.request_report(p.second, 0)
    expect(p.cocoa.campaign_status(p.campaign, p.run_id).status).toBe('RUNNING')
    expect(await settled(p)).toBe('REPORT_FAILED')
  })

  it('reads its own report’s failure as REPORT_FAILED, and can regenerate it', async () => {
    const p = await pair()
    write_script(p.campaign, 'report.sh', 'echo "no table" >&2\nexit 1\n')
    write(p.first, 'poll-state', 'COMPLETED')
    write(p.second, 'poll-state', 'COMPLETED')
    expect(await settled(p)).toBe('REPORT_FAILED')
    const run = build_world(p.cocoa, null).campaign_runs[p.campaign][String(p.run_id)]
    expect(run.status).toBe('Report failed')
    expect(run.report_rerunnable).toBe(true)
  })
})

// §9.2: a member whose run cannot be found is a gap in the record, not a
// step that failed.
describe('a campaign run with a member cocoa cannot find', () => {
  it('reads MEMBER_MISSING, names the member, and can still be deleted', async () => {
    const p = await pair()
    write(p.first, 'poll-state', 'COMPLETED')
    write(p.second, 'poll-state', 'COMPLETED')
    expect(await settled(p)).toBe('SUCCEEDED')
    p.cocoa.close()
    fs.rmSync(path.join(p.second, 'runs', '0'), { recursive: true })

    const reopened = engine(p.dir)
    const status = reopened.campaign_status(p.campaign, p.run_id)
    expect(status.status).toBe('MEMBER_MISSING')
    expect(status.missing_members).toEqual(['job-b'])
    const run = build_world(reopened, null).campaign_runs[p.campaign][String(p.run_id)]
    expect(run.status).toBe('Member missing')
    expect(run.report_rerunnable).toBe(false)

    reopened.delete_campaign_run(p.campaign, p.run_id)
    expect(exists(p.campaign, 'runs', String(p.run_id))).toBe(false)
    expect(exists(p.first, 'runs', '0')).toBe(false)
  })
})
