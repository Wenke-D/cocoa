// The engine: every operation the convention defines, over the folders of
// one workspace (convention §1–§12). **Memory is the truth**: the whole domain
// state lives in memory, reads never touch the disk, and writes go through
// to the experiment folder. Script invocations are async, because the
// Electron main process must not block.

import { cancel_campaign } from './campaign/cancel'
import type { MemberCancel } from './campaign/cancel'
import { plan_campaign } from './campaign/plan'
import type { PlanInstance } from './campaign/plan'
import { AwaitingMembers } from './campaign/awaiting'
import { campaign_report, request_campaign_report, request_members_report } from './campaign/report'
import { replace_member } from './campaign/replace'
import { start_campaign } from './campaign/start'
import type { CampaignStart } from './campaign/start'
import { campaign_status } from './campaign/status'
import type { CampaignStatusView } from './campaign/status'
import { DEFAULT_CONFIG } from './config'
import type { Config } from './config'
import { EngineError } from './errors'
import { visualize } from './visualize'
import { mail_due, send_mail, set_mail } from './mail'
import { NO_MAILER } from './mailer'
import type { Mailer } from './mailer'
import { Deploys } from './deploys'
import { InFlight } from './in_flight'
import { JobGates } from './job_gates'
import * as del from './delete'
import type { Campaign } from './campaign/campaign'
import type { Job } from './job/job'
import { cancel_run } from './job/cancel'
import { poll_run } from './job/poll'
import { postprocess_run } from './job/postprocess'
import type { PollAnswer } from './job/poll'
import { report_in_flight, report_run, request_report } from './job/report'
import { start_job } from './job/start'
import { Memory } from './memory'
import { Polls } from './polls'
import type { RunOrigin, Trigger } from './record'
import { no_findings, refresh } from './refresh'
import { set_report_lock } from './report_lock'
import type { RefreshReport } from './refresh'
import { Underway } from './underway'

/**
 * The engine: the truth (`Memory`) with the convention's operations over it.
 * Operations are called directly — there is no queue. Synchronous work is
 * atomic on the event loop, and every write that follows an `await` guards
 * itself against the world having moved (`poll_run`'s history check,
 * `cancel_run`'s recheck, `start_job`'s reservation).
 *
 * Every operation takes a folder, the id a job or campaign is addressed by
 * everywhere (IPC, the agent socket, a campaign's members), and resolves it
 * once; the operation modules work on the `Job` or `Campaign` itself.
 */
export class Engine extends Memory {
  readonly config: Config
  /** The launch scripts this engine is still waiting on. */
  readonly in_flight: InFlight
  /** Each job's gate: one start at a time checks or deploys a job (§7.5). */
  readonly gates = new JobGates()
  /** The deploys this engine is still waiting on. */
  readonly deploys: Deploys
  /** Campaign runs whose report is regenerated once their members' have landed (§8.3). */
  readonly awaiting_members = new AwaitingMembers()
  /** Members being run again while their new run starts (§8.5), as `replace.ts` keys them. */
  readonly replacing = new Set<string>()
  /** The polls the tick has started and does not wait for (§7.2). */
  readonly polls: Polls
  /** The postprocesses the tick has started and does not wait for (§7.9). */
  readonly postprocessing = new Underway()
  /** The reports the tick has started and does not wait for, each with the mail that follows it. */
  readonly reporting = new Underway()
  /** What has landed since the last tick answered; the next one takes it. */
  findings: RefreshReport = no_findings()
  /** Aborted by `close`: kills the poll, postprocess, report and mail scripts still running. */
  readonly closing = new AbortController()
  /** Sends the mails the `[mail]` scripts write (§7.8). */
  readonly mailer: Mailer
  /** The runs whose mail is being written or sent, as `mail.ts` keys them. */
  readonly mailing = new Set<string>()

  constructor(root: string, config: Config = DEFAULT_CONFIG, mailer: Mailer = NO_MAILER) {
    super(root)
    this.config = config
    this.mailer = mailer
    this.in_flight = new InFlight(this)
    this.deploys = new Deploys(this)
    this.polls = new Polls(this)
  }

  // ------------------------------------------------------------------
  // Job operations
  // ------------------------------------------------------------------

  async start_job(
    folder: string,
    target_cluster: unknown,
    render: Record<string, unknown>,
    launch: Record<string, unknown>,
    by: Trigger
  ): Promise<number> {
    const origin: RunOrigin = by === 'human' ? { by: 'human' } : { by: 'agent' }
    return start_job(this, this.job(folder), target_cluster, render, launch, origin)
  }

  async poll_run(folder: string, run_id: number): Promise<PollAnswer> {
    return poll_run(this, this.job(folder), run_id)
  }

  async postprocess_run(folder: string, run_id: number): Promise<void> {
    return postprocess_run(this, this.job(folder), run_id)
  }

  async report_run(folder: string, run_id: number): Promise<void> {
    return report_run(this, this.job(folder), run_id)
  }

  /**
   * Asks for a job run's or a campaign run's report again, by hand (§7.3.2,
   * §8.3). `postprocess` asks for a job run's postprocess first (§7.9); a
   * campaign has none of its own.
   */
  request_report(folder: string, run_id: number, postprocess = false): void {
    const job = this.jobs().find((candidate) => candidate.path === folder)
    if (job !== undefined) {
      request_report(job, run_id, postprocess)
    } else if (postprocess) {
      throw EngineError.validation(
        "a campaign has no postprocess of its own; ask for its members' with their reports"
      )
    } else {
      request_campaign_report(this, this.campaign(folder), run_id)
    }
  }

  /**
   * Asks for every member's report of a campaign run again, then its own
   * (§8.3). `postprocess` asks for the postprocess of each member that has
   * one, before that member's report.
   */
  request_members_report(folder: string, run_id: number, postprocess = false): void {
    request_members_report(this, this.campaign(folder), run_id, postprocess)
  }

  /** Locks or unlocks a job run's or a campaign run's report (§7.3.3). */
  set_report_lock(folder: string, run_id: number, locked: boolean): void {
    const job = this.jobs().find((candidate) => candidate.path === folder)
    if (job !== undefined) {
      set_report_lock(folder, job.runs, run_id, locked, report_in_flight)
    } else {
      set_report_lock(
        folder,
        this.campaign(folder).runs,
        run_id,
        locked,
        (record) =>
          record.report?.attempted === false || this.awaiting_members.has(folder, record.run_id)
      )
    }
  }

  async cancel_run(folder: string, run_id: number): Promise<void> {
    return cancel_run(this, this.job(folder), run_id)
  }

  delete_run(folder: string, run_id: number): void {
    del.delete_run(this.job(folder), run_id)
  }

  delete_campaign_run(folder: string, run_id: number): void {
    del.delete_campaign_run(this, this.campaign(folder), run_id)
  }

  // ------------------------------------------------------------------
  // Campaign operations
  // ------------------------------------------------------------------

  async plan_campaign(folder: string, params: Record<string, unknown>): Promise<PlanInstance[]> {
    return plan_campaign(this, this.campaign(folder), params)
  }

  async start_campaign(
    folder: string,
    params: Record<string, unknown>,
    by: Trigger
  ): Promise<CampaignStart> {
    return start_campaign(this, this.campaign(folder), params, by)
  }

  /**
   * Runs a campaign run's call again in its place (§8.5): a new run of
   * `job_folder`, the member's job, with these values. Answers its run id.
   */
  async replace_member(
    folder: string,
    run_id: number,
    member_run_id: number,
    job_folder: string,
    target_cluster: unknown,
    render: Record<string, unknown>,
    launch: Record<string, unknown>
  ): Promise<number> {
    return replace_member(
      this,
      this.campaign(folder),
      run_id,
      member_run_id,
      job_folder,
      target_cluster,
      render,
      launch
    )
  }

  async campaign_report(folder: string, run_id: number): Promise<void> {
    return campaign_report(this, this.campaign(folder), run_id)
  }

  async cancel_campaign(folder: string, run_id: number): Promise<MemberCancel[]> {
    return cancel_campaign(this, this.campaign(folder), run_id)
  }

  campaign_status(folder: string, run_id: number): CampaignStatusView {
    return campaign_status(this, this.campaign(folder), run_id)
  }

  /**
   * Opens a job's or a campaign's viewer on one reported run (§7.7, §8.4);
   * `on_failure` hears of a viewer that exits non-zero, whenever that is.
   */
  async visualize(
    folder: string,
    run_id: number,
    on_failure: (error: EngineError) => void
  ): Promise<void> {
    const entity = this.jobs().find((job) => job.path === folder) ?? this.campaign(folder)
    return visualize(entity, run_id, on_failure)
  }

  /** Turns a job run's or a campaign run's mail on or off (§7.8, §8.6). */
  set_mail(folder: string, run_id: number, on: boolean): void {
    set_mail(this.entity(folder), run_id, on)
  }

  /** Writes and sends a job run's or a campaign run's mail, by hand (§7.8, §8.6). */
  async send_mail(folder: string, run_id: number): Promise<void> {
    return send_mail(this, this.entity(folder), run_id)
  }

  /** Sends the run's mail if cocoa owes it one: the tick's call, once its report has landed (§7.8). */
  async send_due_mail(folder: string, run_id: number): Promise<void> {
    const entity = this.entity(folder)
    const record = entity.runs.find(run_id)
    if (record !== null && mail_due(record) && (entity.manifest?.mail ?? null) !== null) {
      await send_mail(this, entity, run_id)
    }
  }

  private entity(folder: string): Job | Campaign {
    return this.jobs().find((job) => job.path === folder) ?? this.campaign(folder)
  }

  // ------------------------------------------------------------------
  // Launches and deploys
  // ------------------------------------------------------------------

  harvest_launches(): EngineError[] {
    return this.in_flight.harvest()
  }

  /**
   * Waits until no deploy and no launch is in flight. For tests and
   * shutdown. A deploy that lands launches its runs, so deploys go first.
   */
  async settle_launches(): Promise<EngineError[]> {
    const errors: EngineError[] = []
    while (this.deploys.count() > 0) {
      errors.push(...(await this.deploys.harvest()))
      if (this.deploys.count() > 0) {
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
    }
    errors.push(...(await this.in_flight.settle()))
    return errors
  }

  launches_in_flight(): number {
    return this.in_flight.count()
  }

  /**
   * The close (§5.3, §10): deploys first, since a deploy that lands would
   * launch. Polls, postprocesses and reports still running are killed; the
   * postprocesses and reports stay due on disk, and the next open runs them.
   */
  override close(): void {
    this.deploys.abandon()
    this.in_flight.abandon()
    super.close()
    this.closing.abort()
  }

  protected override in_use(folder: string): boolean {
    return (
      this.deploys.holds_any(folder) ||
      this.in_flight.holds_any(folder) ||
      this.polls.holds_any(folder) ||
      this.postprocessing.holds_any(folder) ||
      this.reporting.holds_any(folder)
    )
  }

  // ------------------------------------------------------------------
  // Refresh
  // ------------------------------------------------------------------

  /** One refresh tick (§7.5, §10); `wait_for_polls` is a person's, which answers once the polls in flight have. */
  async refresh(wait_for_polls = false): Promise<RefreshReport> {
    return refresh(this, wait_for_polls)
  }
}
