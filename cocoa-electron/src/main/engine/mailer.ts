// Who sends a run's mail (convention §7.8). The engine composes a mail and
// knows nothing of accounts, recipients or the network: those are the
// person's, kept outside every experiment folder.

import { EngineError } from './errors'

/** A mail as an experiment's `[mail]` script wrote it: plain text only. */
export interface Mail {
  subject: string
  text: string
}

export interface Mailer {
  /**
   * Sends `mail` for the experiment in `folder` and answers who it went to.
   * Throws, with a sentence a person can act on, when it was not sent.
   */
  send(folder: string, mail: Mail): Promise<string[]>
}

/** The mailer of an engine that was given none: it refuses every mail. */
export const NO_MAILER: Mailer = {
  send: () => Promise.reject(EngineError.validation('mail is not set up'))
}
