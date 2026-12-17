// The moments read off a run's history (convention §9).

import { describe, expect, it } from 'vitest'
import { apply_status, new_run_record, running_at } from '../../../src/main/engine/record'
import type { RunRecord } from '../../../src/main/engine/record'
import type { Status } from '../../../src/main/engine/status'

const at = (minute: number): string => `2026-08-23T10:0${minute}:00.000+02:00`

function record_through(...statuses: Status[]): RunRecord {
  const record = new_run_record(0, 'local', 'sub-0', {}, {}, { by: 'human' }, at(0))
  statuses.forEach((status, index) => apply_status(record, status, at(index + 1)))
  return record
}

describe('running_at', () => {
  it('is null while the run waits', () => {
    expect(running_at(record_through())).toBeNull()
    expect(running_at(record_through('PENDING'))).toBeNull()
    expect(running_at(record_through('PENDING', 'UNREACHABLE'))).toBeNull()
  })

  it('is the first change to RUNNING, whatever follows', () => {
    const record = record_through('PENDING', 'RUNNING', 'UNREACHABLE', 'RUNNING', 'COMPLETED')
    expect(running_at(record)).toBe(at(2))
  })

  it('is the end of the work when no poll saw the run RUNNING', () => {
    expect(running_at(record_through('PENDING', 'COMPLETED', 'REPORTING'))).toBe(at(2))
    expect(running_at(record_through('PENDING', 'FAILED'))).toBe(at(2))
  })

  it('is null for a run that ended without running', () => {
    expect(running_at(record_through('PENDING', 'CANCELLING', 'CANCELLED'))).toBeNull()
    expect(running_at(record_through('LAUNCH_FAILED'))).toBeNull()
  })
})
