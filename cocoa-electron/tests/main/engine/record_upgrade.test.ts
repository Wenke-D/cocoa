// Records an older cocoa wrote, read into today's status vocabulary (§9).

import { afterEach, describe, expect, it } from 'vitest'
import type { RunRecord } from '../../../src/main/engine/record'
import { upgrade_record } from '../../../src/main/engine/record_upgrade'
import { build_world } from '../../../src/main/engine/world'
import { engine, refresh_to_rest, settle } from '../../support/engine'
import { hand_edit, read_text, write } from '../../support/files'
import { job_folder } from '../../support/fixtures'
import { record_path } from '../../support/run_paths'
import { cleanup_temp_dirs, temp_dir } from '../../support/temp_dir'

afterEach(cleanup_temp_dirs)

/** A record as an older cocoa wrote it: the statuses it went through, in its words. */
function written(statuses: string[], extra: object = {}): RunRecord {
  return {
    run_id: 0,
    submission_id: 'sub-0',
    render: {},
    launch: {},
    status: statuses[statuses.length - 1],
    history: statuses.map((status, index) => ({ status, at: `2026-01-01T00:00:0${index}.000Z` })),
    origin: { by: 'human' },
    ...extra
  } as unknown as RunRecord
}

function upgraded(statuses: string[], extra: object = {}): string[] {
  const record = upgrade_record(written(statuses, extra))
  expect(record.status).toBe(record.history[record.history.length - 1].status)
  return record.history.map((change) => change.status)
}

describe('upgrade_record', () => {
  it('reads ANALYZING as the report under way', () => {
    expect(upgraded(['STARTING', 'RUNNING', 'COMPLETED', 'ANALYZING'])).toEqual([
      'STARTING',
      'RUNNING',
      'COMPLETED',
      'REPORTING'
    ])
  })

  it('reads ERROR as the step that failed, by the history before it', () => {
    expect(upgraded(['DEPLOYING', 'ERROR'])).toEqual(['DEPLOYING', 'DEPLOY_FAILED'])
    expect(upgraded(['STARTING', 'ERROR'])).toEqual(['STARTING', 'LAUNCH_FAILED'])
    expect(upgraded(['DEPLOYING', 'STARTING', 'ERROR'])).toEqual([
      'DEPLOYING',
      'STARTING',
      'LAUNCH_FAILED'
    ])
    expect(upgraded(['STARTING', 'COMPLETED', 'ANALYZING', 'ERROR'])).toEqual([
      'STARTING',
      'COMPLETED',
      'REPORTING',
      'REPORT_FAILED'
    ])
  })

  it('reads every old word of a history a regenerate went through', () => {
    expect(
      upgraded(['STARTING', 'COMPLETED', 'ANALYZING', 'ERROR', 'ANALYZING', 'SUCCEEDED'])
    ).toEqual(['STARTING', 'COMPLETED', 'REPORTING', 'REPORT_FAILED', 'REPORTING', 'SUCCEEDED'])
  })

  it('drops the report a FAILED run was once given, and keeps its status', () => {
    const record = upgrade_record(
      written(['STARTING', 'FAILED'], { report: { attempted: true, at: 'then' } })
    )
    expect(record.status).toBe('FAILED')
    expect(record).not.toHaveProperty('report')
  })

  it('leaves a record in today’s words as it is', () => {
    const record = written(['STARTING', 'COMPLETED', 'POSTPROCESSING', 'POSTPROCESS_FAILED'], {
      error: 'broke'
    })
    expect(upgrade_record(structuredClone(record))).toEqual(record)
  })
})

describe('a workspace an older cocoa left', () => {
  it('opens with its runs in today’s words, and regenerates a report that had failed', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'carried-over')
    const cocoa = engine(dir)
    const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await settle(cocoa)
    write(job, 'poll-state', 'COMPLETED')
    await refresh_to_rest(cocoa)
    cocoa.close()

    const old = JSON.parse(read_text(record_path(job, run_id))) as {
      status: string
      target_cluster?: string
      error?: string
      history: { status: string; at: string }[]
    }
    delete old.target_cluster
    old.history = old.history.slice(0, -2)
    old.history.push({ status: 'ANALYZING', at: old.history[0].at })
    old.history.push({ status: 'ERROR', at: old.history[0].at })
    old.status = 'ERROR'
    old.error = 'report script exploded'
    hand_edit(record_path(job, run_id), JSON.stringify(old, null, 2))

    const reopened = engine(dir)
    expect(reopened.job(job).runs.record(run_id).status).toBe('REPORT_FAILED')
    const run = build_world(reopened, null).job_runs[job][String(run_id)]
    expect(run).toMatchObject({
      target_cluster: null,
      status: 'Report failed',
      error: 'report script exploded',
      report_rerunnable: true
    })

    reopened.request_report(job, run_id)
    await refresh_to_rest(reopened)
    expect(reopened.job(job).runs.record(run_id).status).toBe('SUCCEEDED')
    // Written again, the record is in today's words on disk too.
    expect(read_text(record_path(job, run_id))).not.toMatch(/ERROR|ANALYZING|target_cluster/)
  })
})
