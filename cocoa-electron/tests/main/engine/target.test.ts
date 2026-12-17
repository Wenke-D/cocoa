import { afterEach, describe, expect, it, vi } from 'vitest'
import { start_run } from '../../../src/main/bridge/operations'
import { build_world } from '../../../src/main/engine/world'
import { engine, settle } from '../../support/engine'
import { exists, read_text, write, write_script } from '../../support/files'
import {
  campaign_folder,
  job_folder,
  plan_lines,
  postprocess_job_folder
} from '../../support/fixtures'
import { cleanup_temp_dirs, temp_dir } from '../../support/temp_dir'

afterEach(() => {
  vi.unstubAllEnvs()
  cleanup_temp_dirs()
})

const parameters = { size: '1', gpu: '0' }

function pair(dir: string): string {
  const job = job_folder(dir, 'solver')
  write(job, 'cocoa.toml', read_text(job, 'cocoa.toml').replace('["local"]', '["alpha","beta"]'))
  write_script(
    job,
    'check.sh',
    'echo "check $COCOA_TARGET_CLUSTER" >> trace\necho "COCOA_RETURN: STALE"'
  )
  write_script(
    job,
    'launch.sh',
    'echo "launch $COCOA_TARGET_CLUSTER" >> trace\necho "COCOA_RETURN: 5001"'
  )
  return job
}

function plan(dir: string, targets: unknown[]): string {
  const campaign = campaign_folder(dir, 'sweep', [])
  plan_lines(
    campaign,
    targets.map((target_cluster) =>
      JSON.stringify({ job: 'solver', target_cluster, params: parameters })
    )
  )
  return campaign
}

describe('a run’s target cluster', () => {
  it('refuses bad targets for both callers and the entire plan before checking or reserving', async () => {
    const dir = temp_dir()
    const job = pair(dir)
    const campaign = plan(dir, ['alpha', undefined, 'bad'])
    const cocoa = engine(dir)
    for (const by of ['human', 'agent'] as const) {
      for (const target of [undefined, null, 'bad', ['alpha']]) {
        const result = await start_run(cocoa, 'solver', parameters, target, by)
        expect(result.ok).toBe(false)
        if (!result.ok) {
          expect(result.message).toContain('target cluster')
        }
      }
    }
    await expect(cocoa.start_campaign(campaign, { mesh: 'fine' }, 'human')).rejects.toThrow(
      /call 2[\s\S]*call 3/
    )
    expect(await start_run(cocoa, 'sweep', { mesh: 'fine' }, 'alpha')).toMatchObject({ ok: false })
    expect(exists(job, 'trace')).toBe(false)
    expect(cocoa.job(job).runs.all()).toEqual([])
    expect(cocoa.campaign(campaign).runs.all()).toEqual([])
  })

  it('checks a queued start against the latest target list before running a script', async () => {
    const dir = temp_dir()
    const job = pair(dir)
    const cocoa = engine(dir)
    const release = await cocoa.gates.acquire(job)
    const queued = cocoa.start_job(job, 'alpha', { size: '1' }, { gpu: '0' }, 'human')
    write(job, 'cocoa.toml', read_text(job, 'cocoa.toml').replace('["alpha","beta"]', '["beta"]'))
    cocoa.reconcile()
    release()
    await expect(queued).rejects.toThrow('target cluster')
    expect(exists(job, 'trace')).toBe(false)
    expect(cocoa.job(job).runs.all()).toEqual([])
  })

  it('checks and deploys per target, serializing the job and isolating a failed deploy', async () => {
    const dir = temp_dir()
    const job = pair(dir)
    const campaign = plan(dir, ['alpha', 'beta', 'alpha'])
    write_script(
      job,
      'deploy.sh',
      [
        'echo "begin $COCOA_TARGET_CLUSTER" >> trace',
        'sleep 0.1',
        'echo "end $COCOA_TARGET_CLUSTER" >> trace',
        'test "$COCOA_TARGET_CLUSTER" = beta'
      ].join('\n')
    )
    const cocoa = engine(dir)
    const { members } = await cocoa.start_campaign(campaign, { mesh: 'fine' }, 'agent')
    expect(await settle(cocoa)).toHaveLength(1)
    expect(read_text(job, 'trace').trim().split('\n')).toEqual([
      'check alpha',
      'check beta',
      'begin alpha',
      'end alpha',
      'begin beta',
      'end beta',
      'launch beta'
    ])
    const records = members.map((member) => cocoa.job(job).runs.record(member.run_id))
    expect(records.map((r) => r.target_cluster)).toEqual(['alpha', 'beta', 'alpha'])
    expect(records.map((r) => r.status)).toEqual(['DEPLOY_FAILED', 'STARTING', 'DEPLOY_FAILED'])
  })

  it('routes identical submissions to their own targets after a restart and removal', async () => {
    vi.stubEnv('COCOA_TARGET_CLUSTER', 'ambient')
    const dir = temp_dir()
    const job = pair(dir)
    const campaign = plan(dir, ['alpha', 'beta', 'alpha'])
    write_script(
      campaign,
      'plan.sh',
      'test -z "$COCOA_TARGET_CLUSTER" || exit 1\n' + read_text(campaign, 'plan.sh')
    )
    write_script(
      job,
      'check.sh',
      'echo "check $COCOA_TARGET_CLUSTER" >> trace\nif [ "$COCOA_TARGET_CLUSTER" = beta ]; then echo "COCOA_RETURN: CURRENT"; else echo "COCOA_RETURN: STALE"; fi'
    )
    write_script(job, 'deploy.sh', 'echo "deploy $COCOA_TARGET_CLUSTER" >> trace')
    write_script(
      job,
      'poll.sh',
      'echo "poll $COCOA_TARGET_CLUSTER $2" >> trace\necho "COCOA_RETURN: RUNNING"'
    )
    write_script(job, 'cancel.sh', 'echo "cancel $COCOA_TARGET_CLUSTER $2" >> trace')
    const first = engine(dir)
    const { members } = await first.start_campaign(campaign, { mesh: 'fine' }, 'human')
    expect(await settle(first)).toEqual([])
    const trace = read_text(job, 'trace').trim().split('\n')
    expect(trace.filter((line) => line.startsWith('deploy'))).toEqual(['deploy alpha'])
    expect(trace.filter((line) => line.startsWith('launch')).sort()).toEqual([
      'launch alpha',
      'launch alpha',
      'launch beta'
    ])
    first.close()
    write(job, 'cocoa.toml', read_text(job, 'cocoa.toml').replace('["alpha","beta"]', '["beta"]'))
    const cocoa = engine(dir)
    const [a, b] = members.map((member) => member.run_id)
    expect(build_world(cocoa, null).job_runs[job][String(a)].target_cluster).toBe('alpha')
    await Promise.all([cocoa.poll_run(job, a), cocoa.poll_run(job, b)])
    await cocoa.cancel_run(job, a)
    const events = read_text(job, 'trace')
    expect(events).toContain('poll alpha 5001')
    expect(events).toContain('poll beta 5001')
    expect(events).toContain('cancel alpha 5001')
    expect(process.env.COCOA_TARGET_CLUSTER).toBe('ambient')
  })

  it('uses the recorded target for postprocessing and report regeneration', async () => {
    const dir = temp_dir()
    const job = postprocess_job_folder(dir, 'solver')
    for (const script of ['postprocess', 'report']) {
      write_script(
        job,
        script + '.sh',
        'echo "' + script + ' $COCOA_TARGET_CLUSTER" >> trace\n' + read_text(job, script + '.sh')
      )
    }
    const first = engine(dir)
    const id = await first.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await settle(first)
    write(job, 'poll-state', 'COMPLETED')
    await first.poll_run(job, id)
    first.close()
    write(job, 'cocoa.toml', read_text(job, 'cocoa.toml').replace('["local"]', '["beta"]'))
    const cocoa = engine(dir)
    await cocoa.postprocess_run(job, id)
    await cocoa.report_run(job, id)
    cocoa.request_report(job, id)
    await cocoa.report_run(job, id)
    expect(read_text(job, 'trace').trim().split('\n')).toEqual([
      'postprocess local',
      'report local',
      'report local'
    ])
  })
})
