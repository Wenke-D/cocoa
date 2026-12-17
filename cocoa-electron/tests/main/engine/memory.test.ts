import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { engine, refresh_to_rest, settle } from '../../support/engine'
import { failure, throws } from '../../support/failure'
import { write, write_script } from '../../support/files'
import { campaign_folder, job_folder } from '../../support/fixtures'
import { cleanup_temp_dirs, temp_dir } from '../../support/temp_dir'

afterEach(cleanup_temp_dirs)

/** A second folder claiming `name`: what a copied experiment is before anyone renames it. */
function copy_named(dir: string, folder_name: string, name: string): string {
  const folder = job_folder(dir, folder_name)
  const manifest = path.join(folder, 'cocoa.toml')
  fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace(folder_name, name))
  return folder
}

describe('a manifest that does not load', () => {
  // The entity is one the user knows and has run, so it stays listed carrying
  // the error. Memory is the truth here, so the edit lands at the next
  // reconcile — the refresh tick's job.
  it('keeps its entity, carrying the error', async () => {
    const dir = temp_dir()
    const folder = job_folder(dir, 'solver')
    const cocoa = engine(dir)

    write(folder, 'cocoa.toml', 'kind = "pipeline"\nname = "solver"\n')
    cocoa.reconcile()

    expect(cocoa.job(folder).manifest_error?.message).toContain('kind')
    expect(await failure(cocoa.start_job(folder, 'local', {}, {}, 'human'))).toContain('kind')
  })

  it('is listed as what it was, else as what it declares, else as a job', () => {
    const dir = temp_dir()
    const was_campaign = campaign_folder(dir, 'was-campaign', [])
    const cocoa = engine(dir)
    write(was_campaign, 'cocoa.toml', '{ not toml')
    const declared = campaign_folder(dir, 'declared', [])
    write(declared, 'cocoa.toml', 'kind = "campaign"\n')
    const unreadable = job_folder(dir, 'unreadable')
    write(unreadable, 'cocoa.toml', '{ not toml')
    cocoa.reconcile()

    expect(cocoa.campaigns().map((campaign) => campaign.path)).toEqual([declared, was_campaign])
    expect(cocoa.jobs().map((job) => job.path)).toEqual([unreadable])
    expect(cocoa.job(unreadable).manifest).toBeNull()
  })

  it('moves a folder to the other side when it loads as the other kind', () => {
    const dir = temp_dir()
    const folder = job_folder(dir, 'was-a-job')
    const cocoa = engine(dir)

    const campaign = campaign_folder(temp_dir(), 'now-a-campaign', [])
    fs.copyFileSync(path.join(campaign, 'cocoa.toml'), path.join(folder, 'cocoa.toml'))
    cocoa.reconcile()

    expect(cocoa.jobs()).toEqual([])
    expect(cocoa.campaign(folder).manifest?.name).toBe('now-a-campaign')
  })
})

describe('a name two folders claim', () => {
  it('stays with the folder that had it, and heals when the other is renamed', () => {
    const dir = temp_dir()
    const first = job_folder(dir, 'solver')
    const cocoa = engine(dir)
    // Sorts before `solver`, so path order alone would give it the name.
    const copy = copy_named(dir, 'copy', 'solver')
    cocoa.reconcile()

    expect(cocoa.find_job_by_name('solver')?.path).toBe(first)
    expect(cocoa.job(copy).manifest_error?.message).toContain(`already taken by ${first}`)

    const manifest = path.join(copy, 'cocoa.toml')
    fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('"solver"', '"copy"'))
    cocoa.reconcile()
    expect(cocoa.find_job_by_name('copy')?.path).toBe(copy)
  })

  it('goes to the first in path order when the workspace opens', () => {
    const dir = temp_dir()
    const second = job_folder(dir, 'solver')
    const first = copy_named(dir, 'copy', 'solver')
    const cocoa = engine(dir)
    expect(cocoa.find_job_by_name('solver')?.path).toBe(first)
    expect(cocoa.job(second).manifest).toBeNull()
  })
})

describe('folders that come and go', () => {
  it('lists a new one, drops one that is gone, and brings its runs back', async () => {
    const dir = temp_dir()
    const cocoa = engine(dir)
    expect(cocoa.jobs()).toEqual([])

    const job = job_folder(dir, 'come-and-go')
    cocoa.reconcile()
    await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await settle(cocoa)

    const elsewhere = path.join(temp_dir(), 'moved')
    fs.renameSync(job, elsewhere)
    cocoa.reconcile()
    expect(throws(() => cocoa.job(job))).toContain('not found')

    fs.renameSync(elsewhere, job)
    cocoa.reconcile()
    expect(cocoa.job(job).runs.all()).toHaveLength(1)
  })

  it('keeps a folder whose launch script has not answered', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'launching')
    write_script(job, 'launch.sh', "sleep 5\necho 'COCOA_RETURN: late'\n")
    const cocoa = engine(dir)
    await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')

    fs.rmSync(path.join(job, 'cocoa.toml'))
    cocoa.reconcile()
    expect(cocoa.has(job)).toBe(true)

    cocoa.close()
  })

  it('keeps everything while the workspace cannot be read', () => {
    const dir = temp_dir()
    const root = path.join(dir, 'root')
    fs.mkdirSync(root)
    const job = job_folder(root, 'solver')
    const cocoa = engine(root)
    fs.renameSync(root, path.join(dir, 'away'))
    cocoa.reconcile()
    expect(cocoa.has(job)).toBe(true)
  })
})

// Another engine may have the folder once a window has closed (§5.3).
describe('a closed workspace', () => {
  it('kills a running report, writes nothing more, and leaves the report due', async () => {
    const dir = temp_dir()
    const job = job_folder(dir, 'reporting')
    write_script(job, 'report.sh', 'touch reporting\nexec sleep 30\n')
    write(job, 'poll-state', 'COMPLETED')
    const cocoa = engine(dir)
    const run_id = await cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human')
    await settle(cocoa)

    const pass = refresh_to_rest(cocoa)
    while (!fs.existsSync(path.join(job, 'reporting'))) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    cocoa.close()
    await pass

    expect(engine(dir).job(job).runs.record(run_id).status).toBe('REPORTING')
    expect(
      await failure(cocoa.start_job(job, 'local', { size: '1' }, { gpu: '0' }, 'human'))
    ).toContain('has closed')
  })
})
