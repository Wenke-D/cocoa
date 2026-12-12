// The shared formatting helpers (src/shared/world.ts): a duration is a clock
// while the run is live and a length once it has ended; a moment is said
// relative to now, in the largest unit that fits (§22.2).

import { describe, expect, it } from 'vitest'
import {
  data_summary,
  format_duration,
  format_relative,
  format_run_duration,
  format_waited,
  report_summary
} from '../../../src/renderer/src/format'

const STARTED = '2026-08-23T10:00:00Z'
const at = (seconds: number): string => new Date(Date.parse(STARTED) + seconds * 1000).toISOString()

describe('format_duration', () => {
  it('ticks as a clock while the run is live', () => {
    expect(format_duration(STARTED, null, Date.parse(at(0)))).toBe('00:00:00')
    expect(format_duration(STARTED, null, Date.parse(at(5)))).toBe('00:00:05')
    expect(format_duration(STARTED, null, Date.parse(at(3600 + 120 + 3)))).toBe('01:02:03')
    expect(format_duration(STARTED, null, Date.parse(at(100 * 3600)))).toBe('100:00:00')
  })

  it('is a length once the run has ended, with empty leading units dropped', () => {
    expect(format_duration(STARTED, at(0), 0)).toBe('0s')
    expect(format_duration(STARTED, at(5), 0)).toBe('5s')
    expect(format_duration(STARTED, at(120), 0)).toBe('2m 0s')
    expect(format_duration(STARTED, at(3600 + 120 + 3), 0)).toBe('1h 2m 3s')
    expect(format_duration(STARTED, at(2 * 3600 + 7), 0)).toBe('2h 0m 7s')
    expect(format_duration(STARTED, at(100 * 3600), 0)).toBe('100h 0m 0s')
  })

  it('never runs backwards', () => {
    expect(format_duration(STARTED, null, Date.parse(at(-30)))).toBe('00:00:00')
    expect(format_duration(STARTED, at(-30), 0)).toBe('0s')
  })
})

// A run's wait ends where its work begins: the two never count the same second.
describe('format_waited and format_run_duration', () => {
  const now = Date.parse(at(600))

  it('ticks the wait, and has no duration, while the run waits', () => {
    const run = { started_at: STARTED, running_at: null, ended_at: null }
    expect(format_waited(run, now)).toBe('00:10:00')
    expect(format_run_duration(run, now)).toBe('—')
  })

  it('fixes the wait, and ticks the duration, once the work began', () => {
    const run = { started_at: STARTED, running_at: at(120), ended_at: null }
    expect(format_waited(run, now)).toBe('2m 0s')
    expect(format_run_duration(run, now)).toBe('00:08:00')
  })

  it('counts an ended run from where its work began', () => {
    const run = { started_at: STARTED, running_at: at(120), ended_at: at(3720) }
    expect(format_waited(run, now)).toBe('2m 0s')
    expect(format_run_duration(run, now)).toBe('1h 0m 0s')
  })

  it('counts a run that ended without running as all wait', () => {
    const run = { started_at: STARTED, running_at: null, ended_at: at(45) }
    expect(format_waited(run, now)).toBe('45s')
    expect(format_run_duration(run, now)).toBe('—')
  })
})

describe('format_relative', () => {
  const since = (seconds: number): string => format_relative(STARTED, Date.parse(at(seconds)))

  it('names the largest unit that fits, singular when it is one', () => {
    expect(since(0)).toBe('just now')
    expect(since(1)).toBe('1 second ago')
    expect(since(59)).toBe('59 seconds ago')
    expect(since(60)).toBe('1 minute ago')
    expect(since(119)).toBe('1 minute ago')
    expect(since(3599)).toBe('59 minutes ago')
    expect(since(3600)).toBe('1 hour ago')
    expect(since(86399)).toBe('23 hours ago')
    expect(since(86400)).toBe('1 day ago')
    expect(since(2 * 86400)).toBe('2 days ago')
    expect(since(29 * 86400)).toBe('29 days ago')
    expect(since(30 * 86400)).toBe('1 month ago')
    expect(since(364 * 86400)).toBe('12 months ago')
    expect(since(365 * 86400)).toBe('1 year ago')
    expect(since(3 * 365 * 86400)).toBe('3 years ago')
  })

  it('never runs ahead of now', () => {
    expect(since(-30)).toBe('just now')
  })
})

describe('data_summary', () => {
  const none = { running: false, at: null, error: null, data_at: null, data_items: 0 }

  it('says when the data were written and how much there is, or that there are none', () => {
    expect(data_summary({ ...none, rerunnable: false })).toBe('No data yet.')
    expect(data_summary({ ...none, at: STARTED, error: 'broke', rerunnable: true })).toBe(
      'No data.'
    )
    const one = data_summary({
      ...none,
      at: STARTED,
      data_at: STARTED,
      data_items: 1,
      rerunnable: true
    })
    expect(one).toMatch(/^Written .+ · 1 item$/)
    // A later attempt that failed leaves the data, and the line, as they were.
    const kept = data_summary({
      ...none,
      at: at(60),
      error: 'broke',
      data_at: STARTED,
      data_items: 3,
      rerunnable: true
    })
    expect(kept).toBe(one.replace('1 item', '3 items'))
  })
})

describe('report_summary', () => {
  // A run a step ended early is not due a report: the row says so, and why,
  // where "missing" would read as a report that was lost.
  it('says why a run that ended early has no report', () => {
    expect(report_summary('Missing', 'Failed')).toBe('No report: the execution failed.')
    expect(report_summary('Missing', 'Cancelled')).toBe('No report: the run was cancelled.')
    expect(report_summary('Missing', 'Deploy failed')).toBe('No report: the deploy failed.')
    expect(report_summary('Missing', 'Launch failed')).toBe('No report: the launch failed.')
    expect(report_summary('Missing', 'Postprocess failed')).toBe(
      'No report: the postprocess failed.'
    )
    expect(report_summary('Missing', 'Report failed')).toBe('No report: the report script failed.')
    expect(report_summary('Missing', 'Member missing')).toBe('No report: a member run is missing.')
  })

  it('calls a report missing only where the run is due one', () => {
    expect(report_summary('Missing', 'Succeeded')).toBe('Report is missing.')
  })

  it('describes a report on its way or on disk whatever the status', () => {
    expect(report_summary('Unavailable', 'Running')).toBe('Report is not yet available.')
    expect(report_summary('Generating', 'Reporting')).toBe('Report is being generated.')
    expect(
      report_summary(
        { Available: { files: [{ format: 'PlainText', text_bytes: 1 }] } },
        'Postprocess failed'
      )
    ).toBe('Plain text report is available.')
  })
})
