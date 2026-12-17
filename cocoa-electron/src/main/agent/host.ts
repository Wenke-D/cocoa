// The agent socket's view of the running app: the open workspaces, and the
// way to open another.

import fs from 'node:fs'
import type { Maybe } from '@shared/maybe'
import { some } from '@shared/maybe'
import * as operations from '../bridge/operations'
import { open_directory, workspaces } from '../shell/windows'
import type { Workspace } from '../workspace/workspace'
import type { AgentDeps, AgentHost } from './answer'

export const agent_host: AgentHost = {
  directories: () => workspaces.all().map((workspace) => workspace.root),
  locate: (directory) => {
    const located = workspaces.locate(canonical(directory))
    return located.ok ? { ok: true, deps: deps_of(located.workspace) } : located
  },
  open: (directory) => {
    const outcome = open_directory(directory)
    if (!outcome.ok) {
      return outcome
    }
    const { workspace, already } = outcome
    return {
      ok: true,
      directory: workspace.root,
      already,
      world: workspace.publisher.current_world()
    }
  }
}

/** Workspaces are keyed by canonical path; a directory that is gone stays as given. */
function canonical(directory: Maybe<string>): Maybe<string> {
  if (directory.is_empty()) {
    return directory
  }
  try {
    return some(fs.realpathSync(directory.value))
  } catch {
    return directory
  }
}

function deps_of({ engine, publisher, refresher }: Workspace): AgentDeps {
  return {
    // Reads are answered from the model the window renders from, so they
    // never wait on the engine — at most one pass old, which is what a read
    // over a socket is anyway.
    current_world: () => publisher.current_world(),
    // Writes take exactly the path a click takes: the same operation, the
    // same publish. Only the trigger differs.
    start: async (name, parameters, mail, target_cluster) => {
      const result = await operations.start_run(
        engine,
        name,
        parameters,
        target_cluster,
        'agent',
        undefined,
        mail
      )
      publisher.publish_cycle()
      return result
    },
    // As the button does (`bridge/ipc.ts`): mark it due, publish, and ask
    // for a tick rather than wait up to one.
    rerun_report: (target) => {
      const result = operations.rerun_report(engine, target)
      publisher.publish_cycle()
      if (result.ok) {
        void refresher.refresh()
      }
      return result
    },
    // As the report row's Lock does (`bridge/ipc.ts`).
    lock_report: (target) => {
      const result = operations.lock_report(engine, target)
      publisher.publish_cycle()
      return result
    },
    // As the Mail row's Send does (`bridge/ipc.ts`).
    send_mail: async (target) => {
      const sending = operations.send_mail(engine, target)
      publisher.publish_cycle()
      const result = await sending
      publisher.publish_cycle()
      return result
    },
    // As the cancel modal's confirm does (`bridge/ipc.ts`): an accepted
    // cancel has moved the run to `CANCELLING`, and the next poll settles it.
    cancel: async (target) => {
      const result = await operations.cancel(engine, target)
      publisher.publish_cycle()
      return result
    }
  }
}
