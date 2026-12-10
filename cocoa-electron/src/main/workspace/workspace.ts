import { NoticeGate } from '../bridge/notices'
import { Publisher } from '../bridge/publish'
import type { Send } from '../bridge/publish'
import { REFRESH_INTERVAL_MS, Refresher } from '../bridge/refresh'
import { Engine } from '../engine/engine'
import type { Mailer } from '../engine/mailer'

/**
 * One open directory (convention §5): its engine, the refresh loop that
 * follows its runs, and what its window is told.
 *
 * Operations call the engine directly — there is no queue. Synchronous work
 * is atomic on the event loop, and every write that follows an `await` guards
 * itself against the world having moved (architecture §26.2).
 */
export class Workspace {
  readonly engine: Engine
  readonly publisher: Publisher
  readonly refresher: Refresher
  readonly send: Send
  private clock: NodeJS.Timeout | undefined

  /** Throws when `directory` is not a readable directory. */
  constructor(directory: string, send: Send, mailer?: Mailer) {
    const notices = new NoticeGate()
    this.send = send
    this.engine = new Engine(directory, undefined, mailer)
    this.publisher = new Publisher(this.engine, notices, send)
    this.refresher = new Refresher(this.engine, this.publisher, notices, send)
  }

  /** The directory, canonical. */
  get root(): string {
    return this.engine.root
  }

  /** Starts following the runs: one refresh now, then one per tick. */
  start(): void {
    void this.refresher.refresh()
    this.clock = setInterval(() => void this.refresher.refresh(), REFRESH_INTERVAL_MS)
  }

  /** Stops following them, as quitting cocoa does (convention §5.3). */
  close(): void {
    clearInterval(this.clock)
    this.engine.close()
  }
}
