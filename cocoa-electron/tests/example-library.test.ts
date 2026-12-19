// End-to-end check of the bundled `examples/` library: opening it as
// a workspace and driving the engine through the mock scripts (launch, poll, campaign plan,
// fan-out). No cluster needed — the same folders the user gets by opening
// `examples/`.
//
// The folders are copied into a temp directory rather than driven in place,
// so a test run leaves no `runs/` or `report/` behind in the repository.

import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { now_stamp } from '../src/main/engine/record'
import { engine, poll_job, refresh_to_rest, settle } from './support/engine'
import { hand_edit } from './support/files'
import { EXAMPLES_ROOT } from './support/fixtures'
import { record_path } from './support/run_paths'
import { cleanup_temp_dirs, temp_dir } from './support/temp_dir'

afterEach(cleanup_temp_dirs)

/** A private copy of the bundled library, with any generated state dropped. */
function example_library(): string {
  const root = path.join(temp_dir(), 'examples')
  fs.cpSync(EXAMPLES_ROOT, root, { recursive: true })
  for (const folder of walk_folders(root)) {
    for (const generated of ['runs', 'report', 'deployed']) {
      fs.rmSync(path.join(folder, generated), { recursive: true, force: true })
    }
  }
  return root
}

function walk_folders(root: string): string[] {
  const found: string[] = []
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) {
      continue
    }
    const child = path.join(root, entry.name)
    if (fs.existsSync(path.join(child, 'cocoa.toml'))) {
      found.push(child)
    } else {
      found.push(...walk_folders(child))
    }
  }
  return found
}

describe('bundled example library', () => {
  it('is found, launches, polls and fans out', async () => {
    const root = example_library()
    const cocoa = engine(root)

    const solver = path.join(root, 'jobs/solver-gpu')
    const campaign = path.join(root, 'campaigns/nightly-benchmark')
    expect(cocoa.jobs()).toHaveLength(4)
    expect(cocoa.campaigns()).toHaveLength(1)

    // A healthy job lifecycle through the first polls. Nothing is deployed
    // yet, so the first start deploys (§7.6) before its launch; both scripts
    // run in their own time, and the record settles once they land.
    const run_id = await cocoa.start_job(solver, 'local', { nodes: '64' }, { gpu: '0' }, 'human')
    expect(cocoa.job(solver).runs.record(run_id).status).toBe('DEPLOYING')
    expect(await settle(cocoa)).toEqual([])
    expect(cocoa.job(solver).runs.record(run_id).submission_id).toBe(`slurm-${run_id}`)
    expect(cocoa.job(solver).runs.record(run_id).deploy).toMatchObject({ check: 'STALE' })
    expect(fs.existsSync(path.join(solver, 'deployed', 'local', 'solver.cfg'))).toBe(true)

    const poll = await poll_job(cocoa, solver)
    expect(poll.warnings).toEqual([])
    expect(poll.changed).toHaveLength(1)
    expect(['PENDING', 'RUNNING']).toContain(cocoa.job(solver).runs.record(run_id).status)

    // The campaign plans three instances and dispatches them all at once.
    const plan = await cocoa.plan_campaign(campaign, { sweep: 'nightly' })
    expect(plan.calls).toHaveLength(3)
    expect(plan.historical_runs).toEqual([])
    expect(plan.calls.map((instance) => instance.job_name)).toEqual([
      'solver-gpu',
      'solver-gpu',
      'flaky-solver'
    ])

    // Only local is current. The call on beta needs its own deploy.
    const start = await cocoa.start_campaign(campaign, { sweep: 'nightly' }, 'human')
    expect(await settle(cocoa)).toEqual([])
    expect(start.members).toHaveLength(3)
    expect(start.launch_failures).toEqual([])
    expect(cocoa.job(solver).runs.record(start.members[0].run_id).deploy).toEqual({
      check: 'CURRENT'
    })

    expect(cocoa.job(solver).runs.record(start.members[1].run_id)).toMatchObject({
      target_cluster: 'beta',
      deploy: { check: 'STALE' }
    })
    expect(fs.existsSync(path.join(solver, 'deployed', 'beta', 'solver.cfg'))).toBe(true)

    // A config changed while runs are still active is the check's CONFLICT:
    // the start is refused, and no run is left behind.
    fs.appendFileSync(path.join(solver, 'solver.cfg'), 'damping = 0.5\n')
    const before = cocoa.job(solver).runs.all().length
    await expect(
      cocoa.start_job(solver, 'local', { nodes: '64' }, { gpu: '0' }, 'human')
    ).rejects.toThrow(
      /cannot start on `local` now: deploying it would conflict\. Why: solver\.cfg has changed, and run \d+ still uses the deployed one\./
    )
    expect(cocoa.job(solver).runs.all()).toHaveLength(before)
  })

  // The failing example is the other half of the library's point: a run whose
  // execution fails ends FAILED, carrying the cluster's reason, and no later
  // step runs for it (§9).
  it('carries a failing job to FAILED with the cluster reason, and runs no report', async () => {
    const root = example_library()
    const cocoa = engine(root)
    const failing = path.join(root, 'jobs/failing-solver')

    const run_id = await cocoa.start_job(
      failing,
      'local',
      { nodes: '4' },
      { mode: 'fail', profile: 'false', tags: ['smoke'] },
      'human'
    )
    expect(await settle(cocoa)).toEqual([])

    // The mock reports FAILED once the run is 8 s old, and it reads the age
    // from the record on disk — so backdating means editing the file and
    // letting the reconcile pass bring it back in, exactly as a hand-edit
    // would.
    const record = cocoa.job(failing).runs.record(run_id)
    record.history[0].at = now_stamp(new Date(Date.now() - 60_000))
    hand_edit(record_path(failing, run_id), JSON.stringify(record, null, 2))
    cocoa.reconcile()

    const report = await poll_job(cocoa, failing)
    expect(report.changed).toEqual([[run_id, 'FAILED']])
    const polled = cocoa.job(failing).runs.record(run_id)
    expect(polled.status).toBe('FAILED')
    expect(polled.reason).toContain('convergence stalled')

    const tick = await refresh_to_rest(cocoa)
    expect(tick.reports_run).toBe(0)
    expect(cocoa.job(failing).runs.record(run_id).status).toBe('FAILED')
    expect(fs.existsSync(path.join(failing, 'report', `${run_id}.txt`))).toBe(false)
  })

  // The postprocess example is the step between the execution and the report
  // (§7.9): a postprocess that fails ends the run there, with no data and no
  // report, and asking for the postprocess again carries the run to both.
  it('carries the postprocess job to its data and report, past a postprocess that failed', async () => {
    const root = example_library()
    const cocoa = engine(root)
    const job = path.join(root, 'jobs/postprocess-solver')

    const run_id = await cocoa.start_job(
      job,
      'local',
      { nodes: '4' },
      { reduce: 'fail-once' },
      'human'
    )
    expect(await settle(cocoa)).toEqual([])

    // The mock completes once the run is 10 s old, by the record on disk.
    const record = cocoa.job(job).runs.record(run_id)
    record.history[0].at = now_stamp(new Date(Date.now() - 60_000))
    hand_edit(record_path(job, run_id), JSON.stringify(record, null, 2))
    cocoa.reconcile()

    expect((await poll_job(cocoa, job)).changed).toEqual([[run_id, 'COMPLETED']])
    await refresh_to_rest(cocoa)
    const failed = cocoa.job(job).runs.record(run_id)
    expect(failed.status).toBe('POSTPROCESS_FAILED')
    expect(failed.error).toContain('the reduction ran out of scratch space')
    expect(fs.existsSync(path.join(job, 'runs', String(run_id), 'data'))).toBe(false)
    expect(fs.existsSync(path.join(job, 'report', `${run_id}.txt`))).toBe(false)

    cocoa.request_report(job, run_id, true)
    await refresh_to_rest(cocoa)
    expect(cocoa.job(job).runs.record(run_id).status).toBe('SUCCEEDED')
    const data = path.join(job, 'runs', String(run_id), 'data')
    expect(fs.readdirSync(data).sort()).toEqual(['residuals.csv', 'summary.json'])
    expect(fs.readFileSync(path.join(job, 'report', `${run_id}.txt`), 'utf8')).toMatch(
      /^PASS {2}residual 1\.1e-07 < tolerance 1e-06 after 2000 steps\n {6}data reduced /
    )
    expect(
      fs.existsSync(path.join(job, 'runs', String(run_id), 'report', 'attachment', 'residuals.csv'))
    ).toBe(true)
  }, 40_000)
})
