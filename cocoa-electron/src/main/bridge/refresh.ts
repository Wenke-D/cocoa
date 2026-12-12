// A workspace's refresh loop: one tick, and what the user hears about it.

import { empty, some } from '@shared/maybe'
import type { Maybe } from '@shared/maybe'
import type { Engine } from '../engine/engine'
import { refresh_summary } from './notices'
import type { NoticeGate } from './notices'
import { announce, message_of } from './publish'
import type { Publisher, Send } from './publish'
import { log_for } from '../log'

const log = log_for('refresh')

/** How often the engine refreshes: harvests, and starts the polls, postprocesses and reports that are due (§7.5). */
export const REFRESH_INTERVAL_MS = 3_000

/**
 * Refreshes one workspace. Passes never overlap. The clock's pass waits for no
 * poll, postprocess or report script, so it is short; a person's waits for the polls it
 * starts. The clock's tick is dropped while a pass is under way. A person's refresh is queued behind it instead, and there is at most
 * one of those: the status bar holds its button down until the answer comes,
 * so a second one can only be a stray, and a stray is ignored.
 */
export class Refresher {
  /** The pass under way, if any. */
  private current: Maybe<Promise<void>> = empty()
  /** Whether a person's refresh is queued or running. */
  private manual_pending = false

  constructor(
    private readonly engine: Pick<Engine, 'refresh' | 'closed'>,
    private readonly publisher: Pick<Publisher, 'publish_refreshed'>,
    private readonly notices: NoticeGate,
    private readonly send: Send
  ) {}

  /**
   * One refresh. `manual` is the difference between the clock asking and a
   * person asking: the clock's is dropped while a pass is under way; a
   * person's waits for it and then runs, and always answers — unless one is
   * already pending, in which case this one is ignored.
   */
  async refresh(manual = false): Promise<void> {
    if (!manual) {
      if (this.current.is_present()) {
        return
      }
      await this.hold(this.one_refresh(false))
      return
    }
    if (this.manual_pending) {
      return
    }
    this.manual_pending = true
    try {
      // Queued behind whatever is under way. `current` is never empty in
      // between, so no tick slips in ahead of it.
      await this.hold(this.current.or(Promise.resolve()).then(() => this.one_refresh(true)))
    } finally {
      this.manual_pending = false
    }
  }

  /** Keeps `current` for the length of one pass, however it ends. */
  private async hold(pass: Promise<void>): Promise<void> {
    const done = pass.then(
      () => undefined,
      () => undefined
    )
    this.current = some(done)
    try {
      await pass
    } finally {
      if (this.current.contains(done)) {
        this.current = empty()
      }
    }
  }

  private async one_refresh(manual: boolean): Promise<void> {
    if (this.engine.closed) {
      return
    }
    try {
      const report = await this.engine.refresh(manual)
      // What a pass the close cut short has to say is the close itself.
      if (this.engine.closed) {
        return
      }
      const summary = refresh_summary(report)
      for (const error of [
        ...report.launch_errors,
        ...report.poll_errors,
        ...report.postprocess_errors,
        ...report.report_errors,
        ...report.mail_errors
      ]) {
        log.error(error.message)
      }
      const notice = manual ? some(this.notices.manual(summary)) : this.notices.automatic(summary)
      this.publisher.publish_refreshed(announce(notice))
    } catch (error) {
      // The refresh itself came apart — no report, and so nothing to publish.
      // The gate still decides whether this is news.
      log.error('failed:', error)
      const message = some(message_of(error))
      this.send(
        announce(manual ? some(this.notices.manual(message)) : this.notices.automatic(message))
      )
    }
  }
}
