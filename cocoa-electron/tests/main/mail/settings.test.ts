import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Settings } from '../../../src/main/mail/settings'
import type { Vault } from '../../../src/main/mail/vault'
import { cleanup_temp_dirs, temp_dir } from '../../support/temp_dir'

afterEach(cleanup_temp_dirs)

/** Seals by reversing: enough to see that what is kept is not the key. */
const vault: Vault = {
  seal: (secret) => [...secret].reverse().join(''),
  open: (sealed) => [...sealed].reverse().join('')
}

describe('mail settings', () => {
  it('keep the account and each experiment’s recipients across launches', () => {
    const dir = temp_dir()
    const settings = new Settings(dir, vault)
    expect(settings.view()).toEqual({ key_set: false, from: '', recipients: {} })

    settings.set_account('re_secret', ' cocoa <cocoa@x.org> ')
    settings.set_recipients('/exp/solver', 'ada@x.org, bob@x.org')

    const next = new Settings(dir, vault)
    expect(next.view()).toEqual({
      key_set: true,
      from: 'cocoa <cocoa@x.org>',
      recipients: { '/exp/solver': ['ada@x.org', 'bob@x.org'] }
    })
    expect(next.key()).toBe('re_secret')
    expect(next.recipients('/exp/other')).toEqual([])
    expect(fs.readFileSync(path.join(dir, 'mail.json'), 'utf8')).not.toContain('re_secret')
  })

  it('leave the key alone on null, and forget it on an empty one', () => {
    const settings = new Settings(temp_dir(), vault)
    settings.set_account('re_secret', 'cocoa@x.org')
    settings.set_account(null, 'other@x.org')
    expect(settings.key()).toBe('re_secret')
    expect(settings.from()).toBe('other@x.org')
    settings.set_account('', 'other@x.org')
    expect(settings.view().key_set).toBe(false)
  })

  it('refuse a sender or a recipient that is not an address, and keep what was there', () => {
    const settings = new Settings(temp_dir(), vault)
    settings.set_recipients('/exp/solver', 'ada@x.org')
    expect(() => settings.set_account(null, 'nobody')).toThrow('`nobody` is not a sender')
    expect(() => settings.set_recipients('/exp/solver', 'ada@x.org nobody')).toThrow(
      '`nobody` is not a mail address'
    )
    expect(settings.recipients('/exp/solver')).toEqual(['ada@x.org'])
    settings.set_recipients('/exp/solver', '')
    expect(settings.view().recipients).toEqual({})
  })
})
