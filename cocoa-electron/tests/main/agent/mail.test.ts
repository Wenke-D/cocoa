import { describe, expect, it } from 'vitest'
import type { MailResult, SendMailTarget } from '@shared/protocol'
import { CAMPAIGN_FOLDER, ask } from '../../support/agent'

/** One send request, with the workbench's answer `answer` and what it was asked. */
async function send(url: string, answer: MailResult = { ok: true }) {
  let asked: SendMailTarget | null = null
  const reply = await ask(
    'POST',
    url,
    '',
    undefined,
    undefined,
    undefined,
    undefined,
    async (target) => {
      asked = target
      return answer
    }
  )
  return { ...reply, asked: asked as SendMailTarget | null }
}

// A send is the Mail row's button over the socket (convention §7.8).
describe('sending a run’s mail', () => {
  it('sends it, and answers who it went to', async () => {
    const { status, json, asked } = await send('/experiments/nightly/runs/2/mail')
    expect(status).toBe(200)
    expect(json).toEqual({ run_id: '2', sent_to: ['ada@example.org'] })
    expect(asked).toEqual({ entity_id: CAMPAIGN_FOLDER, run_id: '2' })
  })

  it("is a 404 for an unknown experiment or run, and passes the workbench's refusal through", async () => {
    expect((await send('/experiments/ghost/runs/0/mail')).status).toBe(404)
    const missing = await send('/experiments/nightly/runs/41/mail')
    expect(missing.status).toBe(404)
    expect(missing.asked).toBeNull()

    const refused = await send('/experiments/solver-gpu/runs/1/mail', {
      ok: false,
      message: '`solver-gpu` has no mail script'
    })
    expect(refused.status).toBe(400)
    expect(refused.json.error).toBe('`solver-gpu` has no mail script')
  })

  it('is a POST', async () => {
    expect((await ask('GET', '/experiments/nightly/runs/2/mail')).status).toBe(405)
  })
})
