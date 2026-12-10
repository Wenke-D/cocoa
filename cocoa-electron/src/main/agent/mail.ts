// The mail route's answer: a job run's or a campaign run's mail sent over the
// socket, exactly as the run page's Send button does (convention §7.8, §8.6).

import { campaign_run, job_run } from '@shared/world'
import type { AgentDeps, AgentResponse } from './answer'
import { failure, json } from './answer'

/**
 * Sends the run's mail now. Answers `200` with who it went to, `404` for an
 * experiment or run that is not there, and `400` with the workbench's
 * refusal or the reason the mail was not sent.
 */
export async function send_mail(
  name: string,
  run_id: string,
  deps: AgentDeps
): Promise<AgentResponse> {
  const find_run = () => {
    const world = deps.current_world()
    const entity = world.entities.find((candidate) => candidate.name === name)
    if (entity === undefined) {
      return { entity, run: undefined }
    }
    const run =
      entity.kind === 'Job'
        ? job_run(world, entity.id, run_id)
        : campaign_run(world, entity.id, run_id)
    return { entity, run }
  }

  const { entity, run } = find_run()
  if (entity === undefined) {
    return failure(404, `No such entity: ${name}`)
  }
  if (run === undefined) {
    return failure(404, `No such run: ${name} run ${run_id}`)
  }

  const result = await deps.send_mail({ entity_id: entity.id, run_id })
  if (!result.ok) {
    return failure(400, result.message)
  }
  return json(200, { run_id, sent_to: find_run().run?.mail?.sent_to ?? [] })
}
