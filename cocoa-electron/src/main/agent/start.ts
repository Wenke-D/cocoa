// The write route's answer: a start over the socket, refused or queued
// exactly as a click would be (§43).

import type { AgentDeps, AgentResponse } from './answer'
import { failure, json, status_for, with_timeout } from './answer'

export async function start_run(
  name: string,
  body: string,
  deps: AgentDeps
): Promise<AgentResponse> {
  let parameters: Record<string, unknown> = {}
  let target_cluster: unknown
  let mail: unknown = false
  if (body.trim() !== '') {
    try {
      const parsed = JSON.parse(body) as {
        parameters?: Record<string, unknown>
        target_cluster?: unknown
        mail?: unknown
      }
      parameters = parsed.parameters ?? {}
      target_cluster = parsed.target_cluster
      mail = parsed.mail ?? false
    } catch (error) {
      return failure(400, (error as Error).message)
    }
  }
  if (typeof mail !== 'boolean') {
    return failure(400, '`mail` is true or false')
  }

  // The name is answered for here, before the engine is asked, so an unknown
  // experiment gets the `No such entity` refusal and its 404.
  const entity = deps.current_world().entities.find((candidate) => candidate.name === name)
  if (entity === undefined) {
    return failure(404, `No such entity: ${name}`)
  }
  // Refused before anything starts: a run that cannot mail is not the run asked for.
  if (mail && !entity.mailable) {
    return failure(400, `\`${name}\` has no mail script, so its report cannot be mailed`)
  }

  const result = await with_timeout(deps.start(name, parameters, mail, target_cluster))
  // The workbench's own failure text, unchanged: an agent reading it should
  // see what a person would have been shown.
  if (!result.ok) {
    return failure(status_for(result.message), result.message)
  }
  return json(201, mail ? { run_id: result.run_id, mail: true } : { run_id: result.run_id })
}
