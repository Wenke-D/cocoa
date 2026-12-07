// What a workspace's window is told, and when.
//
// The backend keeps its own model of the world, rebuilt from the engine every
// cycle, so knowing "what changed" means comparing against what it said last
// time. That comparison happens in `diff_worlds`, entry by entry; the renderer
// only ever hears its conclusions, as events.

import type { CocoaEvent } from '@shared/protocol'
import type { World } from '@shared/world'
import type { Engine } from '../engine/engine'
import { now_stamp } from '../engine/record'
import { build_world } from '../engine/world'
import { diff_worlds } from './sync'
import type { NoticeGate } from './notices'
import type { Maybe } from '@shared/maybe'
import { empty, some } from '@shared/maybe'
import { log_for } from '../log'

const log = log_for('publish')

/** Delivers a batch of events to the workspace's window. */
export type Send = (events: CocoaEvent[]) => void

export function message_of(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function announce(notice: Maybe<CocoaEvent>): CocoaEvent[] {
  return notice.is_empty() ? [] : [notice.value]
}

/** One workspace's model of the world, and the events its changes become. */
export class Publisher {
  /** The world as it was last published. */
  private world: Maybe<World> = empty()
  private last_refresh: Maybe<string> = empty()

  constructor(
    private readonly engine: Engine,
    private readonly notices: NoticeGate,
    private readonly send: Send
  ) {}

  /**
   * The world as the window renders it, built on demand. Answers the bootstrap
   * and the agent's reads, neither of which may wait on the engine.
   */
  current_world(): World {
    if (this.world.is_present()) {
      return this.world.value
    }
    const built = build_world(this.engine, this.last_refresh.or_null())
    this.world = some(built)
    return built
  }

  /**
   * One publish cycle: rebuild the model, turn the difference into events,
   * send them as one batch. The `refreshed` heartbeat rides along when a
   * refresh pass completed, so an idle engine sends heartbeats and nothing
   * else.
   */
  publish_cycle(refreshed_at: Maybe<string> = empty(), extra: CocoaEvent[] = []): void {
    let next: World
    try {
      next = build_world(this.engine, refreshed_at.or(this.last_refresh.or_null()))
    } catch (error) {
      log.error('world build failed:', error)
      // Nothing can be said about the world, but something must still be said
      // about the failure: a build that throws leaves the page showing a world
      // that has quietly stopped being updated.
      this.send([...extra, ...announce(this.notices.automatic(some(message_of(error))))])
      return
    }
    const events: CocoaEvent[] = this.world.is_empty() ? [] : diff_worlds(this.world.value, next)
    this.world = some(next)
    if (refreshed_at.is_present()) {
      events.push({ kind: 'refreshed', at: refreshed_at.value })
    }
    // The notice rides in the same batch as the changes it is about: one batch
    // per logical operation, so the page never shows the message before the
    // state it explains.
    events.push(...extra)
    this.send(events)
  }

  /** A cycle that also stamps the refresh. */
  publish_refreshed(extra: CocoaEvent[] = []): void {
    this.last_refresh = some(now_stamp())
    this.publish_cycle(this.last_refresh, extra)
  }
}
