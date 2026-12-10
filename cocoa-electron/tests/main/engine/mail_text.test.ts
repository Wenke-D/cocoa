import { describe, expect, it } from 'vitest'
import { parse_mail } from '../../../src/main/engine/mail_text'

describe('parse_mail', () => {
  it('reads the subject, and the body after the empty line', () => {
    expect(parse_mail('Subject:  run 4: PASS \r\n\r\nresidual 1e-9\n\nall stages ok\n\n')).toEqual({
      subject: 'run 4: PASS',
      text: 'residual 1e-9\n\nall stages ok\n'
    })
  })

  it('says what is wrong with a file that is not a mail', () => {
    expect(() => parse_mail('run 4: PASS\n\nbody')).toThrow(
      'the first line must be `Subject: <subject>`'
    )
    expect(() => parse_mail('Subject:\n\nbody')).toThrow('the subject is empty')
    expect(() => parse_mail('Subject: s\nbody')).toThrow('the second line must be empty')
    expect(() => parse_mail('Subject: s\n\n  \n')).toThrow('the body is empty')
  })
})
