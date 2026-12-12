import { describe, expect, it } from 'vitest'
import type { RerunReportTarget } from '@shared/protocol'
import { CAMPAIGN_FOLDER, FOLDER, ask } from '../../support/agent'

// A report re-run answers once the report is due, not done (§43.4): a script
// may run for the ten-minute report timeout.
describe('re-running a report', () => {
  it('accepts with 202, where the report will land, and where to follow it', async () => {
    let asked: RerunReportTarget | null = null
    const { status, json } = await ask(
      'POST',
      '/experiments/solver-gpu/runs/1/report',
      '',
      undefined,
      (target) => {
        asked = target
        return { ok: true }
      }
    )
    expect(status).toBe(202)
    expect(json).toEqual({
      run_id: '1',
      report_running: true,
      location: { report: `${FOLDER}/report/1.txt` },
      follow: '/jobs/solver-gpu'
    })
    expect(asked).toEqual({ entity_id: FOLDER, run_id: '1' })
  })

  it('regenerates a campaign run’s report, followed under /campaigns', async () => {
    let asked: RerunReportTarget | null = null
    const { status, json } = await ask(
      'POST',
      '/experiments/nightly/runs/2/report',
      '',
      undefined,
      (target) => {
        asked = target
        return { ok: true }
      }
    )
    expect(status).toBe(202)
    expect(json).toEqual({
      run_id: '2',
      report_running: true,
      location: { report: `${CAMPAIGN_FOLDER}/report/2.txt` },
      follow: '/campaigns/nightly'
    })
    expect(asked).toEqual({ entity_id: CAMPAIGN_FOLDER, run_id: '2' })
  })

  it('takes a campaign run’s members first with {"members": true}', async () => {
    let asked: RerunReportTarget | null = null
    const { status, json } = await ask(
      'POST',
      '/experiments/nightly/runs/2/report',
      '{"members": true}',
      undefined,
      (target) => {
        asked = target
        return { ok: true }
      }
    )
    expect(status).toBe(202)
    expect(json.follow).toBe('/campaigns/nightly')
    expect(asked).toEqual({ entity_id: CAMPAIGN_FOLDER, run_id: '2', members: true })

    await ask(
      'POST',
      '/experiments/nightly/runs/2/report',
      '{"members": false}',
      undefined,
      (t) => {
        asked = t
        return { ok: true }
      }
    )
    expect(asked).toEqual({ entity_id: CAMPAIGN_FOLDER, run_id: '2' })
  })

  it('asks for the postprocess first only with {"postprocess": true}', async () => {
    const asked: RerunReportTarget[] = []
    const rerun = (target: RerunReportTarget) => {
      asked.push(target)
      return { ok: true as const }
    }
    const route = '/experiments/solver-gpu/runs/1/report'
    for (const body of ['', '{}', '{"postprocess": false}', '{"postprocess": true}']) {
      expect((await ask('POST', route, body, undefined, rerun)).status).toBe(202)
    }
    const job = { entity_id: FOLDER, run_id: '1' }
    expect(asked).toEqual([job, job, job, { ...job, postprocess: true }])

    asked.length = 0
    await ask(
      'POST',
      '/experiments/nightly/runs/2/report',
      '{"members": true, "postprocess": true}',
      undefined,
      rerun
    )
    await ask(
      'POST',
      '/experiments/nightly/runs/2/report',
      '{"postprocess": true}',
      undefined,
      rerun
    )
    const campaign = { entity_id: CAMPAIGN_FOLDER, run_id: '2' }
    expect(asked).toEqual([
      { ...campaign, members: true, postprocess: true },
      { ...campaign, postprocess: true }
    ])
  })

  it('refuses a postprocess that is not a boolean, and passes on where it does not apply', async () => {
    const word = await ask('POST', '/experiments/solver-gpu/runs/1/report', '{"postprocess": 1}')
    expect(word.status).toBe(400)
    expect(word.json.error).toBe('`postprocess` is true or false')

    const refused = await ask(
      'POST',
      '/experiments/solver-gpu/runs/1/report',
      '{"postprocess": true}',
      undefined,
      () => ({ ok: false, message: '`solver-gpu` has no postprocess script' })
    )
    expect(refused.status).toBe(400)
    expect(refused.json.error).toBe('`solver-gpu` has no postprocess script')
  })

  it('refuses members on a job run, and a members that is not a boolean', async () => {
    const job = await ask('POST', '/experiments/solver-gpu/runs/1/report', '{"members": true}')
    expect(job.status).toBe(400)
    expect(job.json.error).toBe('solver-gpu is a Job; only a Campaign run has members')
    const word = await ask('POST', '/experiments/nightly/runs/2/report', '{"members": "yes"}')
    expect(word.status).toBe(400)
    expect(word.json.error).toBe('`members` is true or false')
    const broken = await ask('POST', '/experiments/nightly/runs/2/report', '{members')
    expect(broken.status).toBe(400)
  })

  it('is a 404 for an unknown experiment or run', async () => {
    const ghost = await ask('POST', '/experiments/ghost/runs/0/report')
    expect(ghost.status).toBe(404)
    expect(ghost.json.error).toBe('No such entity: ghost')
    const missing = await ask('POST', '/experiments/solver-gpu/runs/41/report')
    expect(missing.status).toBe(404)
    expect(missing.json.error).toBe('No such run: solver-gpu run 41')
    const no_campaign_run = await ask('POST', '/experiments/nightly/runs/9/report')
    expect(no_campaign_run.status).toBe(404)
    expect(no_campaign_run.json.error).toBe('No such run: nightly run 9')
  })

  it("passes the workbench's refusal through as a 400", async () => {
    const refused = await ask(
      'POST',
      '/experiments/solver-gpu/runs/0/report',
      '',
      undefined,
      () => ({ ok: false, message: 'run 0 (RUNNING) cannot be reported' })
    )
    expect(refused.status).toBe(400)
    expect(refused.json.error).toBe('run 0 (RUNNING) cannot be reported')
  })

  it('answers only POST', async () => {
    expect((await ask('GET', '/experiments/solver-gpu/runs/1/report')).status).toBe(405)
  })

  it('names the route in its help', async () => {
    const { json } = await ask('GET', '/help')
    const paths = (json as unknown as { endpoints: { path: string }[] }).endpoints.map(
      (e) => e.path
    )
    expect(paths).toContain('/experiments/{name}/runs/{run_id}/report')
  })
})
