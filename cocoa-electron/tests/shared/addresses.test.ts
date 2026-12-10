import { describe, expect, it } from 'vitest'
import { is_sender, parse_addresses } from '../../src/shared/addresses'

describe('parse_addresses', () => {
  it('reads addresses separated by commas, semicolons, spaces and line ends, each once', () => {
    expect(parse_addresses('a@x.org, b@x.org;c@x.org\n a@x.org')).toEqual({
      ok: true,
      addresses: ['a@x.org', 'b@x.org', 'c@x.org']
    })
    expect(parse_addresses('  \n')).toEqual({ ok: true, addresses: [] })
  })

  it('names the word that is not an address', () => {
    expect(parse_addresses('a@x.org, nobody')).toEqual({
      ok: false,
      message: '`nobody` is not a mail address'
    })
  })
})

describe('is_sender', () => {
  it('takes an address, or a name with the address in angle brackets', () => {
    expect(is_sender('cocoa@x.org')).toBe(true)
    expect(is_sender('cocoa runs <cocoa@x.org>')).toBe(true)
    expect(is_sender('cocoa runs')).toBe(false)
    expect(is_sender('<cocoa@x.org>')).toBe(false)
  })
})
