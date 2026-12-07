// The workspace routes' answers: which directories are open, and opening one
// as the window's Open Folder does (§43.4, convention §5.3).

import path from 'node:path'
import type { World } from '@shared/world'
import type { AgentHost, AgentResponse } from './answer'
import { failure, json } from './answer'

export function list_workspaces(host: AgentHost): AgentResponse {
  return json(
    200,
    host.directories().map((directory) => ({ directory }))
  )
}

/**
 * Opens the directory at `{"path": …}`. The path must be absolute: the
 * agent's working directory is not cocoa's, and a relative one would quietly
 * resolve against the wrong one. Answers `201` for a new window, `200` for a
 * directory that is open or inside an open one, and `400` with the
 * workbench's own refusal.
 */
export function open_workspace(body: string, host: AgentHost): AgentResponse {
  let directory: unknown
  try {
    directory = (JSON.parse(body === '' ? '{}' : body) as { path?: unknown }).path
  } catch (error) {
    return failure(400, (error as Error).message)
  }
  if (typeof directory !== 'string' || directory === '') {
    return failure(400, 'opening a folder needs {"path": "/absolute/directory"}')
  }
  if (!path.isAbsolute(directory)) {
    return failure(400, `\`${directory}\` is not an absolute path`)
  }
  const opened = host.open(directory)
  if (!opened.ok) {
    return failure(400, opened.message)
  }
  return json(opened.already ? 200 : 201, {
    directory: opened.directory,
    already: opened.already,
    jobs: names_of(opened.world, 'Job'),
    campaigns: names_of(opened.world, 'Campaign')
  })
}

function names_of(world: World, kind: 'Job' | 'Campaign'): string[] {
  return world.entities.filter((entity) => entity.kind === kind).map((entity) => entity.name)
}
