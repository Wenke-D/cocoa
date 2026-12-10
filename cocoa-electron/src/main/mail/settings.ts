// What a person has set up for mail (convention §7.8): the account every
// mail is sent with, and who each experiment's mails go to. It is kept in
// `mail.json` in the profile's `userData`, never in an experiment folder: a
// folder is copied and shared, an API key and its owner's contacts are not.

import fs from 'node:fs'
import path from 'node:path'
import type { MailSettings } from '@shared/protocol'
import { is_sender, parse_addresses } from '@shared/addresses'
import { log_for } from '../log'
import type { Vault } from './vault'

const log = log_for('mail')

interface Kept {
  /** The Resend API key, sealed by the vault. */
  key?: string
  from?: string
  /** Recipients by experiment folder, canonical. */
  recipients?: Record<string, string[]>
}

export class Settings {
  private readonly file: string
  private kept: Kept

  constructor(
    user_data_dir: string,
    private readonly vault: Vault
  ) {
    this.file = path.join(user_data_dir, 'mail.json')
    this.kept = read(this.file)
  }

  /** What the settings pages show: everything but the key itself. */
  view(): MailSettings {
    return {
      key_set: this.kept.key !== undefined,
      from: this.kept.from ?? '',
      recipients: { ...this.kept.recipients }
    }
  }

  /** The API key, or `null` when none is kept or it no longer opens. */
  key(): string | null {
    if (this.kept.key === undefined) {
      return null
    }
    try {
      return this.vault.open(this.kept.key)
    } catch (error) {
      log.error('the kept API key does not open:', error)
      return null
    }
  }

  from(): string {
    return this.kept.from ?? ''
  }

  recipients(folder: string): string[] {
    return this.kept.recipients?.[folder] ?? []
  }

  /**
   * Sets the account. `key` is the new API key, `''` to forget the kept one,
   * or `null` to leave it as it is. Throws what is wrong with the values.
   */
  set_account(key: string | null, from: string): void {
    const sender = from.trim()
    if (sender !== '' && !is_sender(sender)) {
      throw new Error(`\`${sender}\` is not a sender: give an address, or \`Name <address>\``)
    }
    const next: Kept = { ...this.kept }
    if (key !== null && key.trim() === '') {
      delete next.key
    } else if (key !== null) {
      next.key = this.vault.seal(key.trim())
    }
    if (sender === '') {
      delete next.from
    } else {
      next.from = sender
    }
    this.write(next)
  }

  /** Sets who the mails of the experiment in `folder` go to, as typed. Throws on a bad address. */
  set_recipients(folder: string, text: string): void {
    const parsed = parse_addresses(text)
    if (!parsed.ok) {
      throw new Error(parsed.message)
    }
    const recipients = { ...this.kept.recipients }
    if (parsed.addresses.length === 0) {
      delete recipients[folder]
    } else {
      recipients[folder] = parsed.addresses
    }
    this.write({ ...this.kept, recipients })
  }

  private write(next: Kept): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    fs.writeFileSync(this.file, JSON.stringify(next, null, 2), { mode: 0o600 })
    this.kept = next
  }
}

function read(file: string): Kept {
  let parsed: unknown
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return {}
  }
  const raw = parsed as Record<string, unknown>
  const kept: Kept = {}
  if (typeof raw.key === 'string') {
    kept.key = raw.key
  }
  if (typeof raw.from === 'string') {
    kept.from = raw.from
  }
  if (typeof raw.recipients === 'object' && raw.recipients !== null) {
    kept.recipients = {}
    for (const [folder, list] of Object.entries(raw.recipients)) {
      if (Array.isArray(list)) {
        kept.recipients[folder] = list.filter((entry) => typeof entry === 'string')
      }
    }
  }
  return kept
}
