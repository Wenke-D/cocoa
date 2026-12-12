// The closed status vocabulary (convention §9).
// Scripts speak this vocabulary; the engine never learns new state names at
// runtime. Serialized UPPERCASE in run.json.

/**
 * A run is a sequence of steps (§9): deploy, launch, the execution on the
 * cluster, postprocess, report. Each step has the words it is under way in
 * and the word it fails with; a step that fails ends the run there.
 */
export type Status =
  | 'DEPLOYING'
  | 'DEPLOY_FAILED'
  | 'STARTING'
  | 'LAUNCH_FAILED'
  | 'PENDING'
  | 'RUNNING'
  | 'CANCELLING'
  | 'UNREACHABLE'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED'
  | 'POSTPROCESSING'
  | 'POSTPROCESS_FAILED'
  | 'REPORTING'
  | 'REPORT_FAILED'
  | 'SUCCEEDED'
  /** A campaign run only (§9.2): a member's run cannot be found. */
  | 'MEMBER_MISSING'

const TERMINAL: readonly Status[] = [
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'DEPLOY_FAILED',
  'LAUNCH_FAILED',
  'POSTPROCESS_FAILED',
  'REPORT_FAILED',
  'MEMBER_MISSING'
]

export function is_terminal(status: Status): boolean {
  return TERMINAL.includes(status)
}

export function is_active(status: Status): boolean {
  return !is_terminal(status)
}

export function is_cancellable(status: Status): boolean {
  return (
    status === 'STARTING' ||
    status === 'PENDING' ||
    status === 'RUNNING' ||
    status === 'UNREACHABLE'
  )
}

/** Whether the run ended neither succeeded nor cancelled: a step of it failed, the execution's included. */
export function is_failure(status: Status): boolean {
  return is_terminal(status) && status !== 'SUCCEEDED' && status !== 'CANCELLED'
}

/** The cluster's words come from `poll` and nowhere else (§9). */
export function from_poll_word(word: string): Status | null {
  switch (word) {
    case 'PENDING':
    case 'RUNNING':
    case 'COMPLETED':
    case 'FAILED':
    case 'CANCELLED':
      return word
    default:
      return null
  }
}
