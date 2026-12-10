// The Express surface: every route §43.2 answers, wired to the answers the
// sibling files compute. Routing, decoding, the body cap, and framing are
// the library's; what is cocoa's here is only which places exist and who
// answers for them.

import express from 'express'
import type { Maybe } from '@shared/maybe'
import { empty, some } from '@shared/maybe'
import type { AgentDeps, AgentHost, AgentResponse } from './answer'
import { failure } from './answer'
import { cancel_run } from './cancel'
import { help } from './help'
import { lock_report } from './lock'
import { send_mail } from './mail'
import { campaign_detail, job_detail, list_entities } from './reads'
import { rerun_report } from './report'
import { start_run } from './start'
import { list_workspaces, open_workspace } from './workspaces'

/**
 * The most a request body may be. A start's parameters are a handful of short
 * strings; anything at this size is a mistake or an attack, and reading it
 * into memory to find out is the mistake's accomplice.
 */
const MAX_BODY = 64 * 1024

/** Writes a finished answer; `send` on a string frames it with its length. */
function reply(response: express.Response, answer: AgentResponse): void {
  response.status(answer.status).type('application/json').send(answer.body)
}

/** The body as `start_run` reads it: text when one arrived, empty when not. */
function text_of(body: unknown): string {
  return typeof body === 'string' ? body : ''
}

/** The directory a request is made from: `X-Cocoa-Directory`, percent-encoded (§43.4). */
function directory_of(request: express.Request): Maybe<string> {
  const header = request.get('X-Cocoa-Directory')
  return header === undefined || header === '' ? empty() : some(decodeURIComponent(header))
}

/** The routes. Kept in one place so the whole surface is readable at once. */
export function agent_app(host: AgentHost): express.Express {
  const app = express()
  // Two headers the wire does not need: the advert, and cache validators on
  // replies nothing ever caches.
  app.disable('x-powered-by')
  app.disable('etag')

  // The body arrives as text: neither the MCP binary nor a bare `curl -d`
  // promises a Content-Type, and the JSON parse belongs to `start_run`,
  // whose 400 carries the parse error's own sentence. The 64 KiB cap is
  // enforced here — on the declared length first.
  app.use(express.text({ type: () => true, limit: MAX_BODY }))

  /** Answers from the workspace the request is for, or `409` when none is. */
  const within =
    <P>(
      answer: (deps: AgentDeps, params: P, body: string) => AgentResponse | Promise<AgentResponse>
    ) =>
    async (request: express.Request<P>, response: express.Response): Promise<void> => {
      let directory: Maybe<string>
      try {
        directory = directory_of(request as express.Request)
      } catch {
        reply(response, failure(400, 'X-Cocoa-Directory is not percent-encoded'))
        return
      }
      const located = host.locate(directory)
      reply(
        response,
        located.ok
          ? await answer(located.deps, request.params, text_of(request.body))
          : failure(409, located.message)
      )
    }

  app.get('/help', (_request, response) => reply(response, help()))
  app.get('/workspaces', (_request, response) => reply(response, list_workspaces(host)))
  app.post('/workspaces', (request, response) =>
    reply(response, open_workspace(text_of(request.body), host))
  )
  app.get(
    '/jobs',
    within((deps) => list_entities(deps.current_world(), 'Job'))
  )
  app.get(
    '/campaigns',
    within((deps) => list_entities(deps.current_world(), 'Campaign'))
  )
  app.get(
    '/jobs/:name',
    within<{ name: string }>((deps, { name }) => job_detail(deps.current_world(), name))
  )
  app.get(
    '/campaigns/:name',
    within<{ name: string }>((deps, { name }) => campaign_detail(deps.current_world(), name))
  )
  app.post(
    '/experiments/:name/runs',
    within<{ name: string }>((deps, { name }, body) => start_run(name, body, deps))
  )
  app.post(
    '/experiments/:name/runs/:run_id/report',
    within<{ name: string; run_id: string }>((deps, { name, run_id }, body) =>
      rerun_report(name, run_id, body, deps)
    )
  )
  app.post(
    '/experiments/:name/runs/:run_id/report/lock',
    within<{ name: string; run_id: string }>((deps, { name, run_id }, body) =>
      lock_report(name, run_id, body, deps)
    )
  )
  app.post(
    '/experiments/:name/runs/:run_id/mail',
    within<{ name: string; run_id: string }>((deps, { name, run_id }) =>
      send_mail(name, run_id, deps)
    )
  )
  app.post(
    '/experiments/:name/runs/:run_id/cancel',
    within<{ name: string; run_id: string }>((deps, { name, run_id }) =>
      cancel_run(name, run_id, deps)
    )
  )

  // A place spoken to with the wrong verb, then everything that is no place.
  const surface = [
    '/help',
    '/workspaces',
    '/jobs',
    '/campaigns',
    '/jobs/:name',
    '/campaigns/:name',
    '/experiments/:name/runs',
    '/experiments/:name/runs/:run_id/report',
    '/experiments/:name/runs/:run_id/report/lock',
    '/experiments/:name/runs/:run_id/mail',
    '/experiments/:name/runs/:run_id/cancel'
  ]
  app.all(surface, (_request, response) => reply(response, failure(405, 'unsupported method')))
  app.use((_request, response) => reply(response, failure(404, 'no such endpoint')))

  // What the body layer refuses arrives as an error carrying its status —
  // the cap's 413, an aborted read's 400.
  const on_error: express.ErrorRequestHandler = (error, _request, response, _next) => {
    const status = error instanceof Error && 'status' in error ? Number(error.status) : 400
    const message = error instanceof Error ? error.message : String(error)
    reply(response, failure(Number.isFinite(status) ? status : 400, message))
  }
  app.use(on_error)
  return app
}
