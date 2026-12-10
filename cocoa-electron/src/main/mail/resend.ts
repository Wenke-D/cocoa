// Sending one mail through Resend's HTTP API
// (https://resend.com/docs/api-reference/emails/send-email).

import type { Mail } from '../engine/mailer'

export const RESEND_URL = 'https://api.resend.com/emails'

const TIMEOUT_MS = 30_000

export interface Envelope {
  key: string
  from: string
  to: string[]
}

/** Sends `mail`. Throws, with Resend's own words when it gave any, if it was not accepted. */
export async function send_with_resend(
  envelope: Envelope,
  mail: Mail,
  url: string = RESEND_URL
): Promise<void> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${envelope.key}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: envelope.from,
        to: envelope.to,
        subject: mail.subject,
        text: mail.text
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  } catch (cause) {
    throw new Error(`the mail was not sent: Resend could not be reached (${reason_of(cause)})`, {
      cause
    })
  }
  if (!response.ok) {
    throw new Error(
      `the mail was not sent: Resend answered ${response.status}: ${await said(response)}`
    )
  }
}

function reason_of(cause: unknown): string {
  const error = cause as Error & { cause?: { message?: string } }
  return error.cause?.message ?? error.message
}

async function said(response: Response): Promise<string> {
  const body = await response.text().catch(() => '')
  try {
    const message = (JSON.parse(body) as { message?: unknown }).message
    if (typeof message === 'string' && message !== '') {
      return message
    }
  } catch {
    // Not JSON: the body as it came.
  }
  return body.trim() === '' ? response.statusText : body.trim()
}
