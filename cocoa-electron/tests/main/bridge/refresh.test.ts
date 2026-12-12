// The refresh gate: which requests run, which wait, which are dropped or
// ignored. The engine is a hand-resolved promise, so each test decides when
// a pass ends.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NoticeGate } from '../../../src/main/bridge/notices'
import { Refresher } from '../../../src/main/bridge/refresh'
import type { RefreshReport } from '../../../src/main/engine/refresh'

const mocks = {
  refresh: vi.fn<() => Promise<RefreshReport>>(),
  publish_refreshed: vi.fn()
}

let refresher: Refresher

function empty_report(): RefreshReport {
  return {
    polls: 0,
    poll_changes: [],
    poll_warnings: [],
    poll_errors: [],
    postprocesses_run: 0,
    postprocess_errors: [],
    reports_run: 0,
    report_errors: [],
    mail_errors: [],
    launch_errors: []
  }
}

/** A pass that ends when the test says so. */
function pass(): { promise: Promise<RefreshReport>; end: () => void } {
  let end!: () => void
  const promise = new Promise<RefreshReport>((resolve) => {
    end = () => resolve(empty_report())
  })
  return { promise, end }
}

/** Lets every continuation that is ready run. */
async function drain(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

beforeEach(() => {
  mocks.refresh.mockReset()
  mocks.publish_refreshed.mockReset()
  refresher = new Refresher(
    { refresh: mocks.refresh, closed: false },
    { publish_refreshed: mocks.publish_refreshed },
    new NoticeGate(),
    () => {}
  )
})

describe('the refresh gate', () => {
  it("drops the clock's tick while a pass is under way", async () => {
    const first = pass()
    mocks.refresh.mockReturnValueOnce(first.promise)

    const tick = refresher.refresh()
    await drain()
    await refresher.refresh()
    expect(mocks.refresh).toHaveBeenCalledTimes(1)

    first.end()
    await tick
    expect(mocks.publish_refreshed).toHaveBeenCalledTimes(1)
  })

  it('takes the next tick once idle again', async () => {
    mocks.refresh.mockResolvedValue(empty_report())
    await refresher.refresh()
    await refresher.refresh()
    expect(mocks.refresh).toHaveBeenCalledTimes(2)
  })

  it("runs a person's refresh after the pass under way, never alongside it", async () => {
    const first = pass()
    const second = pass()
    mocks.refresh.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)

    const tick = refresher.refresh()
    await drain()
    const manual = refresher.refresh(true)
    await drain()
    expect(mocks.refresh).toHaveBeenCalledTimes(1)

    first.end()
    await tick
    await drain()
    expect(mocks.refresh).toHaveBeenCalledTimes(2)

    second.end()
    await manual
    expect(mocks.publish_refreshed).toHaveBeenCalledTimes(2)
  })

  it("keeps the clock out while a person's refresh is queued", async () => {
    const first = pass()
    const second = pass()
    mocks.refresh.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)

    const tick = refresher.refresh()
    await drain()
    const manual = refresher.refresh(true)
    await drain()
    await refresher.refresh()
    first.end()
    await tick
    second.end()
    await manual
    expect(mocks.refresh).toHaveBeenCalledTimes(2)
  })

  it("ignores a second person's refresh while one is queued or running", async () => {
    const first = pass()
    const second = pass()
    mocks.refresh.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)

    const tick = refresher.refresh()
    await drain()
    const manual = refresher.refresh(true)
    await drain()
    await refresher.refresh(true)
    first.end()
    await tick
    await drain()
    await refresher.refresh(true)
    expect(mocks.refresh).toHaveBeenCalledTimes(2)

    second.end()
    await manual
    expect(mocks.refresh).toHaveBeenCalledTimes(2)
  })

  it("runs a person's refresh at once when idle, and the next one after it", async () => {
    mocks.refresh.mockResolvedValue(empty_report())
    await refresher.refresh(true)
    await refresher.refresh(true)
    expect(mocks.refresh).toHaveBeenCalledTimes(2)
  })
})
