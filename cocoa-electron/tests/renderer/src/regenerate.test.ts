import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RunPostprocess } from '@shared/world'
import { campaign_choices, job_choices } from '../../../src/renderer/src/regenerate'
import { app } from '../../../src/renderer/src/state.svelte'
import { campaign_run, entity, job_run, reset, send } from '../support/app'

afterEach(reset)

const AT = '2026-08-19T10:30:00.000+02:00'

function postprocess(extra: Partial<RunPostprocess> = {}): RunPostprocess {
  return {
    running: false,
    at: AT,
    error: null,
    data_at: AT,
    data_items: 2,
    rerunnable: true,
    ...extra
  }
}

const rerun_report = vi.fn<(target: unknown) => Promise<unknown>>()

beforeEach(() => {
  rerun_report.mockReset()
  rerun_report.mockResolvedValue({ ok: true })
  vi.stubGlobal('window', { cocoa: { rerun_report } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

// §17.5: a job with no postprocess keeps the plain button.
describe('job_choices', () => {
  it('offers nothing for a job with no postprocess, or while nothing can be regenerated', () => {
    expect(job_choices(job_run('1', 'solver', { report_rerunnable: true }))).toBeNull()
    expect(
      job_choices(job_run('1', 'solver', { postprocess: postprocess({ rerunnable: false }) }))
    ).toBeNull()
  })

  it('offers the report alone first, and the postprocess only when it is picked', async () => {
    const run = job_run('1', 'solver', { report_rerunnable: true, postprocess: postprocess() })
    const choices = job_choices(run) ?? []
    expect(choices.map((choice) => [choice.label, choice.blocked])).toEqual([
      ['Report only', null],
      ['Postprocess and report', null]
    ])

    await choices[0].take()
    expect(rerun_report).toHaveBeenLastCalledWith({ entity_id: 'solver', run_id: '1' })
    await choices[1].take()
    expect(rerun_report).toHaveBeenLastCalledWith({
      entity_id: 'solver',
      run_id: '1',
      postprocess: true
    })
  })

  it('says why the report alone cannot be taken on a run with no data', () => {
    const run = job_run('1', 'solver', {
      report_rerunnable: false,
      postprocess: postprocess({ error: 'broke', data_at: null, data_items: 0 })
    })
    const choices = job_choices(run) ?? []
    expect(choices[0].blocked).toBe('The run has no postprocess data; run its postprocess first')
    expect(choices[1].blocked).toBeNull()
  })
})

describe('campaign_choices', () => {
  function sweep(members: Parameters<typeof job_run>[2][]) {
    send({ kind: 'entity-upserted', entity: entity('solver') })
    members.forEach((extra, index) =>
      send({ kind: 'job-run-upserted', run: job_run(String(index), 'solver', extra) })
    )
    const run = campaign_run(
      '5',
      'nightly',
      members.map((_, index) => ({
        index,
        job_id: 'solver',
        target_cluster: 'local',
        parameters: '',
        run_id: String(index),
        attempts: []
      }))
    )
    return { ...run, report_rerunnable: true, members_rerunnable: true }
  }

  it('offers nothing while nothing can be regenerated', () => {
    const run = { ...sweep([{}]), report_rerunnable: false, members_rerunnable: false }
    expect(campaign_choices(app.world, run)).toBeNull()
  })

  it('keeps the two depths it had when no member has a postprocess', () => {
    const choices = campaign_choices(app.world, sweep([{}, {}])) ?? []
    expect(choices.map((choice) => choice.label)).toEqual([
      'Campaign only',
      'Member reports, then campaign…'
    ])
  })

  it('adds the members’ postprocessing when a member has one, and asks before either', async () => {
    const run = sweep([{ postprocess: postprocess() }, {}])
    const choices = campaign_choices(app.world, run) ?? []
    expect(choices.map((choice) => [choice.label, choice.blocked])).toEqual([
      ['Campaign only', null],
      ['Member reports, then campaign…', null],
      ['Member postprocessing and reports, then campaign…', null]
    ])
    expect(choices[2].line).toContain('1 of 2 members')

    await choices[0].take()
    expect(rerun_report).toHaveBeenCalledWith({ entity_id: 'nightly', run_id: '5' })
    const target = { kind: 'campaign_run', campaign_id: 'nightly', run_id: '5' }
    await choices[1].take()
    expect(app.overlay).toMatchObject({
      kind: 'confirm_regenerate',
      target: { ...target, postprocess: false }
    })
    await choices[2].take()
    expect(app.overlay).toMatchObject({
      kind: 'confirm_regenerate',
      target: { ...target, postprocess: true }
    })
    expect(rerun_report).toHaveBeenCalledTimes(1)
  })

  it('says why a depth cannot be taken: a member with no data, or a locked report', () => {
    const no_data = sweep([{ postprocess: postprocess({ error: 'broke', data_at: null }) }])
    const blocked = campaign_choices(app.world, no_data) ?? []
    expect(blocked[1].blocked).toBe(
      "Member run 0 has no postprocess data; run the members' postprocess first"
    )
    expect(blocked[2].blocked).toBeNull()

    reset()
    const locked = sweep([{ postprocess: postprocess(), report_locked: true }])
    const refused = campaign_choices(app.world, locked) ?? []
    expect(refused[0].blocked).toBeNull()
    expect(refused[1].blocked).toBe('The report of member run 0 is locked; unlock it first')
    expect(refused[2].blocked).toBe('The report of member run 0 is locked; unlock it first')
  })
})
