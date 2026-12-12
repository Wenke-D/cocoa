// The closed status vocabulary.

import { describe, expect, it } from 'vitest'
import {
  from_poll_word,
  is_active,
  is_cancellable,
  is_failure,
  is_terminal
} from '../../../src/main/engine/status'
import type { Status } from '../../../src/main/engine/status'

const ALL: Status[] = [
  'DEPLOYING',
  'DEPLOY_FAILED',
  'STARTING',
  'LAUNCH_FAILED',
  'PENDING',
  'RUNNING',
  'CANCELLING',
  'UNREACHABLE',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'POSTPROCESSING',
  'POSTPROCESS_FAILED',
  'REPORTING',
  'REPORT_FAILED',
  'SUCCEEDED'
]

describe('status', () => {
  it('makes terminal and active complements', () => {
    for (const status of ALL) {
      expect(is_active(status), status).toBe(!is_terminal(status))
    }
  })

  // Each step has the word it fails with, and a failed step ends the run (§9).
  it('ends a run at every failed step, and nowhere in between', () => {
    const failures: Status[] = [
      'DEPLOY_FAILED',
      'LAUNCH_FAILED',
      'FAILED',
      'POSTPROCESS_FAILED',
      'REPORT_FAILED'
    ]
    for (const status of ALL) {
      expect(is_failure(status), status).toBe(failures.includes(status))
    }
    expect(ALL.filter(is_terminal).sort()).toEqual([...failures, 'CANCELLED', 'SUCCEEDED'].sort())
  })

  it('cancels only what is still in the cluster', () => {
    for (const status of ['STARTING', 'PENDING', 'RUNNING', 'UNREACHABLE'] as Status[]) {
      expect(is_cancellable(status), status).toBe(true)
    }
    for (const status of [
      'DEPLOYING',
      'DEPLOY_FAILED',
      'LAUNCH_FAILED',
      'COMPLETED',
      'POSTPROCESSING',
      'POSTPROCESS_FAILED',
      'REPORTING',
      'REPORT_FAILED',
      'SUCCEEDED',
      'FAILED',
      'CANCELLING',
      'CANCELLED'
    ] as Status[]) {
      expect(is_cancellable(status), status).toBe(false)
    }
  })

  it('parses the poll vocabulary and nothing else', () => {
    for (const word of ['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED']) {
      expect(from_poll_word(word)).toBe(word)
    }
    // The cluster never says SUCCEEDED: that is cocoa's word, said after the
    // report lands (§9).
    expect(from_poll_word('SUCCEEDED')).toBeNull()
    expect(from_poll_word('DONE')).toBeNull()
    expect(from_poll_word('')).toBeNull()
  })
})
