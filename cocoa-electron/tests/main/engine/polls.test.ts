import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../../../src/main/engine/config'
import { engine, settle } from '../../support/engine'
import { read_text, write, write_script } from '../../support/files'
import { job_folder } from '../../support/fixtures'
import { cleanup_temp_dirs, temp_dir } from '../../support/temp_dir'

afterEach(cleanup_temp_dirs)

const HUMAN = 'human'

describe('the polls a tick starts', () => {
  it('asks every active run on each tick', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'followed')
    const cocoa = engine(dir)
    const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, HUMAN)
    await settle(cocoa)

    expect((await cocoa.refresh()).polls).toBe(1)
    await cocoa.polls.settle()
    expect(cocoa.job(job).runs.record(run_id).status).toBe('RUNNING')

    write(job, 'poll-state', 'PENDING')
    expect((await cocoa.refresh()).polls).toBe(1)
    await cocoa.polls.settle()
    expect(cocoa.job(job).runs.record(run_id).status).toBe('PENDING')
  })

  it("waits for the answers on a person's refresh", async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'asked')
    const cocoa = engine(dir)
    const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, HUMAN)
    await settle(cocoa)

    write(job, 'poll-state', 'PENDING')
    const tick = await cocoa.refresh(true)
    expect(tick.polls).toBe(1)
    expect(tick.poll_changes).toEqual([[run_id, 'PENDING']])
    expect(cocoa.job(job).runs.record(run_id).status).toBe('PENDING')
  })

  it("does not wait for a slow poll, nor let it hold another run's answer", async () => {
    const dir = temp_dir()
    const slow = job_folder(dir, 'slow')
    const quick = job_folder(dir, 'quick')
    const cocoa = engine(dir)
    const slow_run = await cocoa.start_job(slow, 'local', { size: '1' }, { gpu: '0' }, HUMAN)
    const quick_run = await cocoa.start_job(quick, 'local', { size: '1' }, { gpu: '0' }, HUMAN)
    await settle(cocoa)
    // A poll that answers only once the test lets it.
    write_script(
      slow,
      'poll.sh',
      'while [ ! -f let-go ]; do sleep 0.05; done\necho "COCOA_RETURN: RUNNING"\n'
    )

    expect((await cocoa.refresh()).polls).toBe(2)
    await expect
      .poll(() => cocoa.job(quick).runs.record(quick_run).status, { timeout: 20_000 })
      .toBe('RUNNING')
    expect(cocoa.job(slow).runs.record(slow_run).status).toBe('STARTING')

    write(slow, 'let-go', '')
    await cocoa.polls.settle()
    expect(cocoa.job(slow).runs.record(slow_run).status).toBe('RUNNING')
  })

  it('keeps no more polls in flight than the limit', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'crowded')
    const cocoa = engine(dir, { ...DEFAULT_CONFIG, poll_limit: 1 })
    await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, HUMAN)
    await cocoa.start_job(job, 'local', { size: '2' }, { gpu: '0' }, HUMAN)
    await settle(cocoa)
    write_script(
      job,
      'poll.sh',
      'while [ ! -f let-go ]; do sleep 0.05; done\necho "COCOA_RETURN: RUNNING"\n'
    )

    expect((await cocoa.refresh()).polls).toBe(1)
    expect((await cocoa.refresh()).polls).toBe(0)
    write(job, 'let-go', '')
    await cocoa.polls.settle()
  })

  // With more runs than places, the places go round: a run polled a moment
  // ago does not take one again while another still waits for its turn.
  it('gives a free place to the run that waited longest', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'in-turn')
    const cocoa = engine(dir, { ...DEFAULT_CONFIG, poll_limit: 1 })
    for (const size of ['1', '2', '3']) {
      await cocoa.start_job(job, 'local', { size }, { gpu: '0' }, HUMAN)
    }
    await settle(cocoa)
    write_script(job, 'poll.sh', 'echo "$2" >> asked\necho "COCOA_RETURN: RUNNING"\n')

    for (let tick = 0; tick < 6; tick += 1) {
      await cocoa.refresh()
      await cocoa.polls.settle()
    }
    const asked = read_text(job, 'asked').trim().split('\n')
    expect(asked.slice(0, 3).sort()).toEqual(['sub-0', 'sub-1', 'sub-2'])
    expect(asked.slice(3)).toEqual(asked.slice(0, 3))
  })

  // A tick that starts a poll has no answer from it yet: the failure of the
  // poll before has to stand, or a tick between two answers would read as
  // clean and the same failure be announced again as a new one (`notices.ts`).
  it('keeps a broken poll among the errors of every tick until a poll works', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'broken')
    const cocoa = engine(dir)
    const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, HUMAN)
    await cocoa.start_job(job, 'local', { size: '2' }, { gpu: '0' }, HUMAN)
    await settle(cocoa)
    write_script(job, 'poll.sh', "echo 'squeue broke' >&2\nexit 3\n")

    await cocoa.refresh()
    await cocoa.polls.settle()
    const messages = async (): Promise<string[]> =>
      (await cocoa.refresh()).poll_errors.map((error) => error.message)
    // Two runs of one job, one sentence.
    expect(await messages()).toHaveLength(1)
    expect((await messages())[0]).toContain('squeue broke')
    expect(cocoa.job(job).runs.record(run_id).status).toBe('UNREACHABLE')

    await cocoa.polls.settle()
    write_script(job, 'poll.sh', "echo 'COCOA_RETURN: RUNNING'\n")
    expect((await cocoa.refresh(true)).poll_errors).toEqual([])
    expect(cocoa.job(job).runs.record(run_id).status).toBe('RUNNING')
  })

  it('kills the polls in flight when the workspace closes', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'closing')
    const cocoa = engine(dir)
    const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, HUMAN)
    await settle(cocoa)
    write_script(job, 'poll.sh', 'sleep 30\necho "COCOA_RETURN: RUNNING"\n')

    await cocoa.refresh()
    cocoa.close()
    await cocoa.polls.settle()
    expect(engine(dir).job(job).runs.record(run_id).status).toBe('STARTING')
  })
})
