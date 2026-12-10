// The mail file a `[mail]` script writes (convention §7.8): the subject on
// the first line, an empty line, then the body, all plain text.

import type { Mail } from './mailer'

const SUBJECT = 'Subject:'

/** Reads a mail file's text. Throws a plain `Error` that says what is wrong with it. */
export function parse_mail(text: string): Mail {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const first = lines[0] ?? ''
  if (!first.startsWith(SUBJECT)) {
    throw new Error('the first line must be `Subject: <subject>`')
  }
  const subject = first.slice(SUBJECT.length).trim()
  if (subject === '') {
    throw new Error('the subject is empty')
  }
  if ((lines[1] ?? '').trim() !== '') {
    throw new Error('the second line must be empty, between the subject and the body')
  }
  const body = lines.slice(2).join('\n').trim()
  if (body === '') {
    throw new Error('the body is empty')
  }
  return { subject, text: `${body}\n` }
}
