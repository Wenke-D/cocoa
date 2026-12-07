// The in-memory truth (convention §1–§5, §12): the jobs and campaigns of one
// workspace, each holding its manifest and its runs. Reads never touch the
// disk. Writes mutate memory first and write through to the experiment
// folder — same file formats, so folders stay inspectable. Between reconcile
// passes memory wins; a concurrent hand-edit can lose, which is accepted
// (local, one engine per folder).
//
// Jobs and campaigns are the whole domain; there is no type over both. A
// folder whose manifest breaks stays what it was, carrying the error, and one
// whose manifest changes kind moves across.

import fs from 'node:fs'
import { Campaign } from './campaign/campaign'
import { EngineError, as_engine_error } from './errors'
import { Job } from './job/job'
import { declared_kind, load_manifest } from './manifest'
import type { CampaignManifest, JobManifest, Kind, Manifest } from './manifest'
import type { CampaignRecord, RunRecord } from './record'
import { experiment_folders } from './scan'

/** A campaign member looked up in its job's records (§8.3, §9.1); `null` where the lookup fails. */
export interface ResolvedMember {
  run_id: number
  job_name: string
  job_path: string | null
  record: RunRecord | null
}

/** Every job and campaign of one workspace, keyed by folder. */
export class Memory {
  /** The workspace's directory, canonical. */
  readonly root: string
  private readonly jobs_by_path = new Map<string, Job>()
  private readonly campaigns_by_path = new Map<string, Campaign>()
  /** Set by `close`: from then on no record is written. */
  private is_closed = false

  /** Opens the workspace at `root`; throws when that is not a readable directory. */
  constructor(root: string) {
    try {
      this.root = fs.realpathSync(root)
    } catch (cause) {
      throw EngineError.io(root, cause)
    }
    this.adopt_all(experiment_folders(this.root))
  }

  // ------------------------------------------------------------------
  // Reconciliation. The folders and their manifests are the user's: the scan
  // and every `cocoa.toml` are read again each pass, so a new folder or an
  // edit lands at the next tick (§4, §5.1). Runs were read when the folder
  // was first seen and are not looked at again — see `Runs`.
  // ------------------------------------------------------------------

  reconcile(): void {
    let found: string[]
    try {
      found = experiment_folders(this.root)
    } catch {
      // A workspace that cannot be read just now has not lost its experiments.
      found = this.folders()
    }
    for (const folder of this.folders()) {
      if (!found.includes(folder)) {
        if (this.in_use(folder)) {
          found.push(folder)
        } else {
          this.jobs_by_path.delete(folder)
          this.campaigns_by_path.delete(folder)
        }
      }
    }
    this.adopt_all(found)
  }

  /** Whether a script still to answer needs the folder kept (§5.1). */
  protected in_use(_folder: string): boolean {
    return false
  }

  private folders(): string[] {
    return [...this.jobs_by_path.keys(), ...this.campaigns_by_path.keys()]
  }

  /** Reads each folder's manifest again, and settles who has which name (§5.2). */
  private adopt_all(folders: string[]): void {
    const reads = folders.map((folder) => ({ folder, ...read_manifest(folder) }))
    const holders = new Map<string, string>()
    for (const { folder, manifest } of reads) {
      const held = this.find(folder)?.manifest?.name
      if (manifest !== null && manifest.name === held) {
        holders.set(manifest.name, folder)
      }
    }
    for (const { folder, manifest, error } of reads) {
      if (manifest === null) {
        this.adopt(folder, this.kind_of(folder), null, error)
        continue
      }
      const holder = holders.get(manifest.name) ?? folder
      holders.set(manifest.name, holder)
      if (holder === folder) {
        this.adopt(folder, manifest.kind, manifest, null)
      } else {
        const taken = EngineError.name_collision(manifest.name, holder)
        this.adopt(folder, manifest.kind, null, taken)
      }
    }
  }

  /** What a folder whose manifest does not load is listed as (§5.2). */
  private kind_of(folder: string): Kind {
    if (this.jobs_by_path.has(folder)) {
      return 'job'
    }
    if (this.campaigns_by_path.has(folder)) {
      return 'campaign'
    }
    return declared_kind(folder) ?? 'job'
  }

  /**
   * Puts what was read on the folder's job or campaign. A folder new here, or
   * whose manifest now says the other kind, is built afresh, its runs read as
   * that kind's records.
   */
  private adopt(
    folder: string,
    kind: Kind,
    manifest: Manifest | null,
    error: EngineError | null
  ): void {
    if (kind === 'job') {
      this.campaigns_by_path.delete(folder)
      const job = this.jobs_by_path.get(folder) ?? new Job(folder, () => this.is_closed)
      job.manifest = manifest as JobManifest | null
      job.manifest_error = error
      this.jobs_by_path.set(folder, job)
    } else {
      this.jobs_by_path.delete(folder)
      const campaign =
        this.campaigns_by_path.get(folder) ?? new Campaign(folder, () => this.is_closed)
      campaign.manifest = manifest as CampaignManifest | null
      campaign.manifest_error = error
      this.campaigns_by_path.set(folder, campaign)
    }
  }

  /**
   * Ends this memory's hold on the workspace (§5.3). A script that answers
   * afterwards finds its record refusing the write, since another engine may
   * have the folder by then.
   */
  close(): void {
    this.is_closed = true
  }

  get closed(): boolean {
    return this.is_closed
  }

  // ------------------------------------------------------------------
  // Lookup (all answered from memory)
  // ------------------------------------------------------------------

  has(folder: string): boolean {
    return this.find(folder) !== undefined
  }

  private find(folder: string): Job | Campaign | undefined {
    return this.jobs_by_path.get(folder) ?? this.campaigns_by_path.get(folder)
  }

  /** Every job, in path order. */
  jobs(): Job[] {
    return in_path_order(this.jobs_by_path)
  }

  /** Every campaign, in path order. */
  campaigns(): Campaign[] {
    return in_path_order(this.campaigns_by_path)
  }

  job(folder: string): Job {
    const job = this.jobs_by_path.get(folder)
    if (job === undefined) {
      if (this.campaigns_by_path.has(folder)) {
        throw EngineError.validation(`${folder} is a campaign, not a job`)
      }
      throw EngineError.not_found(`job ${folder}`)
    }
    return job
  }

  campaign(folder: string): Campaign {
    const campaign = this.campaigns_by_path.get(folder)
    if (campaign === undefined) {
      if (this.jobs_by_path.has(folder)) {
        throw EngineError.validation(`${folder} is a job, not a campaign`)
      }
      throw EngineError.not_found(`campaign ${folder}`)
    }
    return campaign
  }

  /** Names are read off manifests, so a job whose manifest is broken has none (§5). */
  find_job_by_name(name: string): Job | null {
    return this.jobs().find((job) => job.manifest?.name === name) ?? null
  }

  find_campaign_by_name(name: string): Campaign | null {
    return this.campaigns().find((campaign) => campaign.manifest?.name === name) ?? null
  }

  resolve_members(record: CampaignRecord): ResolvedMember[] {
    return record.members.map((member) => {
      const job = this.find_job_by_name(member.job)
      return {
        run_id: member.run_id,
        job_name: member.job,
        job_path: job?.path ?? null,
        record: job?.runs.find(member.run_id) ?? null
      }
    })
  }

  /** Every member's earlier attempts (§8.5), looked up as `resolve_members` looks up the current runs. */
  resolve_attempts(record: CampaignRecord): ResolvedMember[] {
    return record.members.flatMap((member) => {
      const job = this.find_job_by_name(member.job)
      return (member.attempts ?? []).map((run_id) => ({
        run_id,
        job_name: member.job,
        job_path: job?.path ?? null,
        record: job?.runs.find(run_id) ?? null
      }))
    })
  }
}

function in_path_order<T extends { path: string }>(by_path: Map<string, T>): T[] {
  return [...by_path.values()].sort((a, b) => (a.path < b.path ? -1 : 1))
}

function read_manifest(folder: string): { manifest: Manifest | null; error: EngineError | null } {
  try {
    return { manifest: load_manifest(folder), error: null }
  } catch (cause) {
    return { manifest: null, error: as_engine_error(folder, cause) }
  }
}
