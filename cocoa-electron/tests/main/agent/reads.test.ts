import { describe, expect, it } from 'vitest'
import type { JobRun } from '@shared/world'
import { job_detail } from '../../../src/main/agent/reads'
import { CAMPAIGN_FOLDER, FOLDER, ask, world } from '../../support/agent'

describe('reads', () => {
  it('lists jobs with their tallies', async () => {
    const { json } = await ask('GET', '/jobs')
    expect(json).toEqual([
      {
        name: 'solver-gpu',
        folder: FOLDER,
        manifest: 'Valid',
        parameters: [
          { name: 'nodes', type: 'string', values: null, list: false, description: 'the nodes' },
          { name: 'gpu', type: 'string', values: null, list: false, description: 'the gpu' }
        ],
        target_clusters: ['local'],
        mailable: false,
        runs: 2,
        active: 1
      }
    ])
  })

  it('lists campaigns separately', async () => {
    const { json } = await ask('GET', '/campaigns')
    expect(json).toHaveLength(1)
    expect(json[0]).toMatchObject({ name: 'nightly', runs: 1, active: 1 })
  })

  // Every caller is on this machine, so a detail answers with locations.
  it('gives a job its runs and where to read them', async () => {
    const { json } = await ask('GET', '/jobs/solver-gpu')
    const detail = json as unknown as {
      kind: string
      runs: { id: string; location: { run_dir: string; record: string; report: string | null } }[]
    }
    expect(detail).toMatchObject({ kind: 'job', target_clusters: ['local'] })
    expect(detail.runs[0]).toMatchObject({ target_cluster: 'local' })
    expect(detail.runs.map((run) => run.id)).toEqual(['0', '1'])
    expect(detail.runs[0].location).toEqual({
      run_dir: `${FOLDER}/runs/0`,
      record: `${FOLDER}/runs/0/run.json`,
      report: null,
      attachments: null,
      data: null
    })
    expect(detail.runs[1].location.report).toBe(`${FOLDER}/report/1.txt`)
    // What a report re-run is followed by (§43.4), and whether it may be.
    expect(detail.runs[1]).not.toHaveProperty('stage')
    expect(detail.runs[1]).not.toHaveProperty('report_error')
    expect(detail.runs[1]).toMatchObject({
      report_running: false,
      report_locked: false,
      postprocess: null
    })
  })

  // §43.4: the status names the step a run is at; its postprocess says how
  // the last one went, and its location where its data are.
  it('gives a run of a job with a postprocess its step, its outcome and its data', () => {
    const at = '2026-08-20T11:04:00.000+02:00'
    const later = '2026-08-20T12:00:00.000+02:00'
    const read = (extra: Partial<JobRun>) => {
      const base = world()
      Object.assign(base.job_runs[FOLDER]['1'], extra)
      const detail = JSON.parse(job_detail(base, 'solver-gpu').body) as {
        runs: {
          status: string
          report_running: boolean
          postprocess: object | null
          location: { data: string | null }
        }[]
      }
      const run = detail.runs[1]
      return [run.status, run.report_running, run.postprocess, run.location.data]
    }
    const postprocess = { running: false, at, error: null, data_at: at, data_items: 2 }

    expect(read({ postprocess: { ...postprocess, rerunnable: true } })).toEqual([
      'Succeeded',
      false,
      { at, error: null, data_at: at },
      `${FOLDER}/runs/1/data`
    ])
    expect(
      read({
        status: 'Postprocessing',
        report: 'Generating',
        postprocess: { ...postprocess, running: true, rerunnable: false }
      })
    ).toEqual(['Postprocessing', true, { at, error: null, data_at: at }, `${FOLDER}/runs/1/data`])
    expect(
      read({
        status: 'Reporting',
        report: 'Generating',
        postprocess: { ...postprocess, rerunnable: false }
      })
    ).toEqual(['Reporting', true, { at, error: null, data_at: at }, `${FOLDER}/runs/1/data`])
    // A failed attempt beside the data of an earlier one, and one with none.
    expect(
      read({
        status: 'Postprocess failed',
        postprocess: { ...postprocess, at: later, error: 'broke', rerunnable: true }
      })
    ).toEqual([
      'Postprocess failed',
      false,
      { at: later, error: 'broke', data_at: at },
      `${FOLDER}/runs/1/data`
    ])
    expect(
      read({
        status: 'Postprocess failed',
        postprocess: {
          ...postprocess,
          error: 'broke',
          data_at: null,
          data_items: 0,
          rerunnable: true
        }
      })
    ).toEqual(['Postprocess failed', false, { at, error: 'broke', data_at: null }, null])
  })

  it('gives a campaign its calls and its members file', async () => {
    const { json } = await ask('GET', '/campaigns/nightly')
    const detail = json as unknown as {
      runs: {
        historical_runs: { job: string; run_id: string; problem: string | null }[]
        calls: { call: number; job: string; run_id: string }[]
        location: { members: string }
      }[]
    }
    expect(detail.runs[0].historical_runs).toEqual([
      { job: 'solver-gpu', run_id: '1', problem: null }
    ])
    expect(detail.runs[0].calls).toEqual([
      {
        call: 0,
        job: 'solver-gpu',
        target_cluster: 'local',
        parameters: '--nodes 4',
        run_id: '0',
        attempts: []
      }
    ])
    expect(detail.runs[0].location.members).toBe(`${CAMPAIGN_FOLDER}/runs/2/members.json`)
  })

  // A name that exists as the other kind deserves a pointer, not a flat no.
  it('points at the other kind rather than refusing flatly', async () => {
    const { status, json } = await ask('GET', '/jobs/nightly')
    expect(status).toBe(404)
    expect(json.error).toBe('nightly is not a job; ask /campaigns/nightly')
  })

  it('says plainly when there is no such thing', async () => {
    const { status, json } = await ask('GET', '/jobs/ghost')
    expect(status).toBe(404)
    expect(json.error).toBe('No such job: ghost')
  })
})
