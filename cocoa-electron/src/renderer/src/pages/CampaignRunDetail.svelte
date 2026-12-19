<script lang="ts">
  import { is_cancellable, is_terminal } from '@shared/run_status'
  import {
    display_status,
    format_run_duration,
    format_started_at,
    format_waited,
    trigger_label
  } from '../format'
  import { tone_color, tone_of } from '../tone'
  import { campaign_run, job_run } from '@shared/world'
  import type { Crumb } from '../route'
  import { rerun_report, lock_report, open_attachments, save_report, visualize } from '../commands'
  import { navigate } from '../navigation'
  import { request_cancel, request_delete } from '../overlays.svelte'
  import { campaign_choices } from '../regenerate'
  import { app } from '../state.svelte'
  import { entity_name, entity_of } from '../world_queries'
  import Breadcrumbs from '../lib/components/Breadcrumbs.svelte'
  import CallRow from '../lib/components/CallRow.svelte'
  import MailFact from '../lib/components/MailFact.svelte'
  import ReportButtons from '../lib/components/ReportButtons.svelte'
  import RunHeader from '../lib/components/RunHeader.svelte'
  import StatusPill from '../lib/components/StatusPill.svelte'
  import { Button } from '$lib/components/ui/button'
  import SquareIcon from '@lucide/svelte/icons/square'
  import Trash2Icon from '@lucide/svelte/icons/trash-2'

  let { campaign_id, run_id }: { campaign_id: string; run_id: string } = $props()

  const run = $derived(campaign_run(app.world, campaign_id, run_id))
  const campaign = $derived(entity_of(campaign_id))

  const crumbs = $derived<Crumb[]>([
    { label: entity_name(campaign), route: { page: 'entity', entity_id: campaign_id } },
    { label: run_id, route: null, mono: true }
  ])

  /** A member whose report is locked: it holds the whole fan-out (convention §7.3.3). */
  const locked_member = $derived(
    run?.plan.steps.find(
      (step) => job_run(app.world, step.job_id, step.run_id)?.report_locked === true
    )
  )

  /** Why Delete is unavailable: a locked report it would take with it, or `null`. */
  const delete_lock = $derived.by(() => {
    if (run === undefined) {
      return null
    }
    if (run.report_locked) {
      return 'The report is locked; unlock it to delete this run'
    }
    // An earlier attempt goes with the campaign run too (convention §8.5).
    const locked_attempt = run.plan.steps
      .flatMap((step) => step.attempts.map((id) => ({ job_id: step.job_id, run_id: id })))
      .find((attempt) => job_run(app.world, attempt.job_id, attempt.run_id)?.report_locked === true)
    const locked = locked_member?.run_id ?? locked_attempt?.run_id
    return locked === undefined
      ? null
      : `The report of member run ${locked} is locked; unlock it to delete this run`
  })

  const finished = $derived.by(() => {
    if (run === undefined) {
      return 0
    }
    return run.plan.steps.filter((step) => {
      const child = job_run(app.world, step.job_id, step.run_id)
      return child !== undefined && is_terminal(child.status)
    }).length
  })

  /** One segment per call, in plan order, in its status's colour; a call not listed is grey. */
  const segments = $derived(
    (run?.plan.steps ?? []).map((step) => {
      const child = job_run(app.world, step.job_id, step.run_id)
      if (child === undefined) {
        return { index: step.index, label: 'not listed', color: tone_color('neutral') }
      }
      const label = display_status(child.status, child.query_health)
      return {
        index: step.index,
        label,
        color: tone_color(label === 'Unknown' ? 'warn' : tone_of(child.status))
      }
    })
  )
</script>

{#if run !== undefined}
  <Breadcrumbs {crumbs} />

  <RunHeader kind="Campaign run" id={run.id} status={run.status} health={run.query_health}>
    {#snippet meta()}
      {#if run.plan.steps.length > 0}
        <span class="progress">{finished} / {run.plan.steps.length} finished</span>
      {/if}
      {#if run.plan.historical_runs.length > 0}
        <span class="progress"
          >{run.plan.historical_runs.length} historical {run.plan.historical_runs.length === 1
            ? 'run'
            : 'runs'}</span
        >
      {/if}
    {/snippet}
    {#snippet actions()}
      {#if is_cancellable(run.status)}
        <Button
          variant="secondary"
          class="cancel"
          onclick={() => request_cancel({ kind: 'campaign_run', campaign_id, run_id: run.id })}
        >
          <SquareIcon />Cancel Campaign
        </Button>
      {:else if is_terminal(run.status)}
        <!-- Deleting takes the members with it, so any locked report among
             them keeps it, the campaign's own included (convention §7.3.3);
             the span takes the pointer a disabled button does not, to say why. -->
        <span title={delete_lock ?? undefined}>
          <Button
            variant="destructive"
            disabled={delete_lock !== null}
            onclick={() => request_delete({ kind: 'campaign_run', campaign_id, run_id: run.id })}
          >
            <Trash2Icon />Delete
          </Button>
        </span>
      {/if}
    {/snippet}
  </RunHeader>

  <dl class="facts panel">
    <div class="fact">
      <dt>Started by</dt>
      <dd>{trigger_label(run.by)}</dd>
    </div>
    <div class="fact">
      <dt>Started at</dt>
      <dd>{format_started_at(run.started_at)}</dd>
    </div>
    <div class="fact">
      <dt>Waited</dt>
      <dd class="mono">{format_waited(run, app.now_ms)}</dd>
    </div>
    <div class="fact">
      <dt>Duration</dt>
      <dd class="mono">{format_run_duration(run, app.now_ms)}</dd>
    </div>
    <div class="fact">
      <dt>Arguments</dt>
      <dd><span class="mono params">{run.parameters === '' ? '(none)' : run.parameters}</span></dd>
    </div>
    <div class="fact">
      <dt>Report</dt>
      <dd>
        <ReportButtons
          report={run.report}
          status={run.status}
          source={{ entity_id: campaign_id, run_id: run.id }}
          open_html={() =>
            navigate({
              page: 'report',
              context: { kind: 'campaign_run', campaign_id },
              run_id: run.id,
              format: 'Html'
            })}
          attachments={run.attachments}
          open_attachments={() => open_attachments({ entity_id: campaign_id, run_id: run.id })}
          visualize={run.visualizable
            ? () => visualize({ entity_id: campaign_id, run_id: run.id })
            : null}
          save={typeof run.report === 'object' && 'Available' in run.report
            ? () => save_report({ entity_id: campaign_id, run_id: run.id })
            : null}
          lock={(typeof run.report === 'object' && 'Available' in run.report) || run.report_locked
            ? {
                locked: run.report_locked,
                toggle: () =>
                  lock_report({
                    entity_id: campaign_id,
                    run_id: run.id,
                    locked: !run.report_locked
                  })
              }
            : null}
          choices={campaign_choices(app.world, run)}
          rerun={run.plan.steps.length === 0 && run.report_rerunnable
            ? () => rerun_report({ entity_id: campaign_id, run_id: run.id })
            : null}
          regenerating_members={run.members_regenerating}
        />
      </dd>
    </div>
    {#if run.mail !== null}
      <MailFact mail={run.mail} entity_id={campaign_id} run_id={run.id} />
    {/if}
    {#if run.error !== null}
      <div class="fact">
        <dt>Error</dt>
        <dd class="error">{run.error}</dd>
      </div>
    {/if}
  </dl>

  {#if segments.length > 0 || run.plan.historical_runs.length === 0}
    <h2 class="section-title">
      Dispatched calls <span class="tally">{run.plan.steps.length}</span>
    </h2>
    <!-- The plan at a glance: one segment per call, in its status's colour,
       so a fan-out half-finished or one call failed is seen before a row is
       read. The table below says the same thing in words. -->
    {#if segments.length > 0}
      <div class="segments" role="img" aria-label="{finished} of {segments.length} calls finished">
        {#each segments as segment (segment.index)}
          <span
            class="segment"
            style="background: {segment.color}"
            title="Call {segment.index}: {segment.label}"
          ></span>
        {/each}
      </div>
    {/if}
    <div class="panel">
      <table class="runs">
        <!-- Parameters last, and the remainder: it is the column whose content has
           no bound — a sweep is what varies it — so it gets the leftover width,
           and the leftover width belongs to the last column (§22.2). -->
        <colgroup>
          <col style="width: 68px" />
          <col style="width: 180px" />
          <col style="width: 110px" />
          <col style="width: 124px" />
          <col />
        </colgroup>
        <thead>
          <tr
            ><th class="num">#</th><th>Job</th><th>Target</th><th>Status</th><th class="over-params"
              >Arguments</th
            ></tr
          >
        </thead>
        <tbody>
          {#each run.plan.steps as step (step.index)}
            {@const child = job_run(app.world, step.job_id, step.run_id)}
            {@const job_name = entity_name(entity_of(step.job_id))}
            <!-- The campaign's context, not the job's: same run, other address
               (§2.3.1), and the Explorer stays on the campaign (§19). -->
            <CallRow
              {campaign_id}
              campaign_run_id={run.id}
              {step}
              run={child}
              report_locked={run.report_locked}
            >
              <td class="num">{step.index}</td>
              <td title={job_name}>
                {job_name}
                {#if step.attempts.length > 0}
                  <!-- Run again in its place (convention §8.5): the row is the
                     current run, the earlier ones are on its page. -->
                  <span class="attempt" title="Earlier runs: {step.attempts.join(', ')}"
                    >attempt {step.attempts.length + 1}</span
                  >
                {/if}
              </td>
              <td class="mono" title={step.target_cluster ?? undefined}
                >{step.target_cluster ?? 'not recorded'}</td
              >
              <td>
                {#if child !== undefined}
                  <StatusPill status={child.status} health={child.query_health} />
                {:else}
                  <span class="missing">not listed</span>
                {/if}
              </td>
              <td title={step.parameters}>
                {#if step.parameters !== ''}<span class="mono params">{step.parameters}</span>{/if}
              </td>
            </CallRow>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}

  {#if run.plan.historical_runs.length > 0}
    <h2 class="section-title">
      Historical Runs <span class="tally">{run.plan.historical_runs.length}</span>
    </h2>
    <div class="panel">
      <table class="runs" aria-label="Historical Runs">
        <colgroup>
          <col style="width: 68px" />
          <col style="width: 180px" />
          <col style="width: 110px" />
          <col style="width: 190px" />
          <col />
        </colgroup>
        <thead>
          <tr
            ><th class="num">Run</th><th>Job</th><th>Target</th><th>Started at</th><th
              class="over-params">Arguments</th
            ></tr
          >
        </thead>
        <tbody>
          {#each run.plan.historical_runs as input, index (index)}
            {@const source =
              input.job_id === null ? undefined : job_run(app.world, input.job_id, input.run_id)}
            <tr
              class:unavailable={source === undefined}
              onclick={source === undefined
                ? undefined
                : () => navigate({ page: 'job_run', job_id: source.job_id, run_id: source.id })}
            >
              <td class="num">{input.run_id}</td>
              <td title={input.job}>{input.job}</td>
              {#if input.problem !== null || source === undefined}
                <td colspan="3" class="error" title={input.problem ?? undefined}
                  >{input.problem ?? 'Run unavailable'}</td
                >
              {:else}
                <td class="mono" title={source.target_cluster ?? undefined}
                  >{source.target_cluster ?? 'not recorded'}</td
                >
                <td title={source.started_at}>{format_started_at(source.started_at)}</td>
                <td title={source.parameters}
                  >{#if source.parameters !== ''}<span class="mono params">{source.parameters}</span
                    >{/if}</td
                >
              {/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
{/if}

<style>
  table.runs tbody tr.unavailable {
    cursor: default;
  }

  .progress {
    color: var(--description);
    font-variant-numeric: tabular-nums;
  }

  .error {
    color: var(--error);
    user-select: text;
  }

  .segments {
    display: flex;
    gap: 3px;
    height: 6px;
    margin-bottom: 10px;
  }

  .segment {
    flex: 1;
    border-radius: 3px;
  }

  .missing {
    color: var(--description);
    font-style: italic;
  }

  .attempt {
    margin-left: 6px;
    color: var(--description);
    font-size: 12px;
  }
</style>
