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
  /** A postprocess whose manifest sets no `timeout` of its own gets this one (§7.9). */
  postprocess_timeout: number
  check_timeout: number
  deploy_timeout: number
  mail_timeout: number
  /** How many polls run at once. */
  poll_limit: number
  /** How many reports run at once, each with the mail that follows it. */
  report_limit: number
  /** How many postprocesses run at once. */
  postprocess_limit: number
}

export const DEFAULT_CONFIG: Config = {
  launch_timeout: 60_000,
  poll_timeout: 60_000,
  cancel_timeout: 60_000,
  plan_timeout: 120_000,
  report_timeout: 600_000,
  // A postprocess reduces raw output where it lies and brings the result
  // back, which can take far longer than writing a report from local data.
  postprocess_timeout: 3_600_000,
  check_timeout: 60_000,
  // A deploy may build what it puts in place; it gets the report's allowance.
  deploy_timeout: 600_000,
  mail_timeout: 60_000,
  // Most polls, reports and postprocesses are an `ssh`. The three limits
  // together stay at the ten unauthenticated connections at which a default
  // sshd starts to refuse new ones, and a postprocess is past its handshake
  // for nearly all of its run.
  poll_limit: 4,
  report_limit: 4,
  postprocess_limit: 2
}
