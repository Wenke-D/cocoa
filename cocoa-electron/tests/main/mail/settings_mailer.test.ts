import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { Settings } from '../../../src/main/mail/settings'
import { settings_mailer } from '../../../src/main/mail/settings_mailer'
import { cleanup_temp_dirs, temp_dir } from '../../support/temp_dir'

const plain = { seal: (secret: string) => secret, open: (sealed: string) => sealed }
const MAIL = { subject: 'it ran', text: 'all good\n' }

interface Received {
  authorization: string | undefined
  body: unknown
}

let server: http.Server | undefined

afterEach(() => {
  server?.close()
  server = undefined
  cleanup_temp_dirs()
})

/** A stand-in for Resend that answers every send with `status` and `answer`. */
async function resend(status: number, answer: object, received: Received[]): Promise<string> {
  server = http.createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      received.push({ authorization: request.headers.authorization, body: JSON.parse(body) })
      response.writeHead(status, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify(answer))
    })
  })
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/emails`
}

describe('the settings mailer', () => {
  it('sends a mail to the experiment’s recipients with the kept account', async () => {
    const received: Received[] = []
    const url = await resend(200, { id: 'abc' }, received)
    const settings = new Settings(temp_dir(), plain)
    settings.set_account('re_secret', 'cocoa@x.org')
    settings.set_recipients('/exp/solver', 'ada@x.org bob@x.org')

    const to = await settings_mailer(settings, url).send('/exp/solver', MAIL)

    expect(to).toEqual(['ada@x.org', 'bob@x.org'])
    expect(received).toEqual([
      {
        authorization: 'Bearer re_secret',
        body: {
          from: 'cocoa@x.org',
          to: ['ada@x.org', 'bob@x.org'],
          subject: 'it ran',
          text: 'all good\n'
        }
      }
    ])
  })

  it('says what is missing before it asks Resend anything', async () => {
    const received: Received[] = []
    const url = await resend(200, {}, received)
    const settings = new Settings(temp_dir(), plain)
    const mailer = settings_mailer(settings, url)

    await expect(mailer.send('/exp/solver', MAIL)).rejects.toThrow(
      'Settings has no Resend API key or no sender address'
    )
    settings.set_account('re_secret', 'cocoa@x.org')
    await expect(mailer.send('/exp/solver', MAIL)).rejects.toThrow(
      'the experiment has no recipients in its settings'
    )
    expect(received).toEqual([])
  })

  it('passes on Resend’s refusal in its own words', async () => {
    const url = await resend(403, { message: 'The x.org domain is not verified.' }, [])
    const settings = new Settings(temp_dir(), plain)
    settings.set_account('re_secret', 'cocoa@x.org')
    settings.set_recipients('/exp/solver', 'ada@x.org')

    await expect(settings_mailer(settings, url).send('/exp/solver', MAIL)).rejects.toThrow(
      'the mail was not sent: Resend answered 403: The x.org domain is not verified.'
    )
  })
})
