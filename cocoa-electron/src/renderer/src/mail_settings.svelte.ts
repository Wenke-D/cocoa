// What the person has set up for mail, as the pages that offer mail read it.
// It is the profile's, not the world's: no event carries it, so a page pulls
// it when it opens, and a save answers with the new state.

import type { MailSettings } from '@shared/protocol'
import { notify } from './notice'

/** `null` until the first answer. */
export const mail_settings = $state<{ current: MailSettings | null }>({ current: null })

export async function load_mail_settings(): Promise<void> {
  try {
    mail_settings.current = await window.cocoa.mail_settings()
  } catch (error) {
    notify((error as Error).message, 'error')
  }
}

/** Who the experiment's mails go to. */
export function recipients_of(entity_id: string): string[] {
  return mail_settings.current?.recipients[entity_id] ?? []
}

/** What is still missing before the experiment's mails can be sent, or `null`. */
export function mail_blocker(entity_id: string): 'loading' | 'account' | 'recipients' | null {
  const settings = mail_settings.current
  if (settings === null) {
    return 'loading'
  }
  if (!settings.key_set || settings.from === '') {
    return 'account'
  }
  return recipients_of(entity_id).length === 0 ? 'recipients' : null
}
