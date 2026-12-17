import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../../../src/main/engine/config'
import { engine, poll_job, refresh_to_rest, settle } from '../../support/engine'
import { exists, write, write_script } from '../../support/files'
import { job_folder } from '../../support/fixtures'
import { cleanup_temp_dirs, temp_dir } from '../../support/temp_dir'

afterEach(cleanup_temp_dirs)

describe('refresh', () => {
  // A record still "launching" in a cocoa that holds no script for it is a
  // previous cocoa's leftover (§10): the stdout that carried its submission id
  // died with that process, so refresh ends it LAUNCH_FAILED rather than leaving
  // a run that can never advance.
  it('sweeps a launch orphaned by a crash to LAUNCH_FAILED on refresh', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'interrupted')
    // A slow script stands in for a cocoa that died mid-launch: a second
    // engine opens the same store while the first still holds the script.
    write_script(job, 'launch.sh', "sleep 5\necho 'COCOA_RETURN: late'\n")
    const crashed = engine(dir)
    const run_id = await crashed.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')

    const reopened = engine(dir)
    await refresh_to_rest(reopened)
    const record = reopened.job(job).runs.record(run_id)
    expect(record.status).toBe('LAUNCH_FAILED')
    expect(record.error).toContain('closed')

    crashed.close()
  })

  // The run ended while cocoa was closed. The next cocoa learns it from the
  // first poll, and the report that follows may take minutes: the tick that
  // starts it answers at once, with the run at REPORTING for the window to show.
  it('starts a report and answers while the script still runs', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'overnight')
    const yesterday = engine(dir)
    const run_id = await yesterday.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await settle(yesterday)
    await poll_job(yesterday, job)
    yesterday.close()
    write(job, 'poll-state', 'COMPLETED')
    write_script(job, 'report.sh', SLOW_REPORT)

    const today = engine(dir)
    await today.refresh()
    await today.polls.settle()
    expect(today.job(job).runs.record(run_id).status).toBe('COMPLETED')

    expect((await today.refresh()).reports_run).toBe(1)
    expect(today.job(job).runs.record(run_id).status).toBe('REPORTING')
    expect(exists(job, 'report', `${run_id}.txt`)).toBe(false)
    // The script is still running: a tick meanwhile does not start it again,
    // and does not poll the run, whose answer would land on REPORTING.
    const meanwhile = await today.refresh()
    expect(meanwhile.reports_run).toBe(0)
    expect(meanwhile.polls).toBe(0)

    write(job, 'let-go', '')
    await today.reporting.settle()
    const record = today.job(job).runs.record(run_id)
    expect(record.history.map((change) => change.status)).toEqual([
      'STARTING',
      'RUNNING',
      'COMPLETED',
      'REPORTING',
      'SUCCEEDED'
    ])
    expect(exists(job, 'report', `${run_id}.txt`)).toBe(true)
  })

  it('keeps no more reports running than the limit', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'queued')
    const cocoa = engine(dir, { ...DEFAULT_CONFIG, report_limit: 1 })
    await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await cocoa.start_job(job, 'local', { size: '2' }, { gpu: '0' }, 'human')
    await settle(cocoa)
    write(job, 'poll-state', 'COMPLETED')
    write_script(job, 'report.sh', SLOW_REPORT)
    await poll_job(cocoa, job)
    const statuses = (): (string | undefined)[] =>
      cocoa
        .job(job)
        .runs.all()
        .map((view) => view.record?.status)

    expect((await cocoa.refresh()).reports_run).toBe(1)
    expect(statuses().sort()).toEqual(['COMPLETED', 'REPORTING'])
    write(job, 'let-go', '')
    await cocoa.reporting.settle()
    expect((await cocoa.refresh()).reports_run).toBe(1)
    await cocoa.reporting.settle()
    expect(statuses()).toEqual(['SUCCEEDED', 'SUCCEEDED'])
  })
})

/** A report script that writes its report only once the test lets it. */
const SLOW_REPORT = `run=""
while [ $# -gt 0 ]; do
  case "$1" in
    --run) run="$2"; shift 2 ;;
    *) shift ;;
  esac
done
while [ ! -f let-go ]; do sleep 0.05; done
mkdir -p report
echo "report for run $run" > "report/$run.txt"
`
