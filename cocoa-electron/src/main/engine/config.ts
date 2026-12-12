/**
 * Timeouts (convention §6), in milliseconds, and how many of the scripts the
 * refresh tick starts and does not wait for run at once (architecture §27.3).
 */
export interface Config {
  launch_timeout: number
  poll_timeout: number
  cancel_timeout: number
  plan_timeout: number
  report_timeout: number
  check_timeout: number
  deploy_timeout: number
  mail_timeout: number
  /** How many polls run at once. */
  poll_limit: number
  /** How many reports run at once, each with the mail that follows it. */
  report_limit: number
}

export const DEFAULT_CONFIG: Config = {
  launch_timeout: 60_000,
  poll_timeout: 60_000,
  cancel_timeout: 60_000,
  plan_timeout: 120_000,
  report_timeout: 600_000,
  check_timeout: 60_000,
  // A deploy may build what it puts in place; it gets the report's allowance.
  deploy_timeout: 600_000,
  mail_timeout: 60_000,
  // Most polls and reports are an `ssh`. The two limits together stay under
  // the ten unauthenticated connections at which a default sshd starts to
  // refuse new ones.
  poll_limit: 4,
  report_limit: 4
}
