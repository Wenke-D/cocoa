import { EngineError } from '../engine/errors'
import type { Mailer } from '../engine/mailer'
import { RESEND_URL, send_with_resend } from './resend'
import type { Settings } from './settings'

/**
 * The mailer over a person's settings: each mail goes through their Resend
 * account to the recipients they gave its experiment. What is missing is
 * read at every send, so a setting changed while a run is under way counts.
 */
export function settings_mailer(settings: Settings, url: string = RESEND_URL): Mailer {
  return {
    async send(folder, mail) {
      const key = settings.key()
      const from = settings.from()
      const to = settings.recipients(folder)
      if (key === null || from === '') {
        throw EngineError.validation(
          'the mail was not sent: Settings has no Resend API key or no sender address'
        )
      }
      if (to.length === 0) {
        throw EngineError.validation(
          'the mail was not sent: the experiment has no recipients in its settings'
        )
      }
      try {
        await send_with_resend({ key, from, to }, mail, url)
      } catch (cause) {
        throw EngineError.validation((cause as Error).message)
      }
      return to
    }
  }
}
