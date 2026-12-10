// This cocoa's mail: the profile's settings, and the mailer every workspace's
// engine sends through.

import { boot } from '../boot'
import { env_var } from '../env'
import { RESEND_URL } from './resend'
import { Settings } from './settings'
import { settings_mailer } from './settings_mailer'
import { system_vault } from './vault'

export const mail_settings = new Settings(boot.user_data, system_vault)

// `COCOA_RESEND_URL` points the sends at a stand-in server, so a drive run
// mails nobody. Never set in normal use.
export const app_mailer = settings_mailer(mail_settings, env_var('COCOA_RESEND_URL').or(RESEND_URL))
