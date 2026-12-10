<!--
  Cancel confirmation (specification §16). Cancel is destructive, so it always
  asks first, and the copy states exactly what will and will not be touched.
-->
<script lang="ts">
  import { is_active, is_terminal } from '@shared/run_status'
  import { campaign_run, job_run } from '@shared/world'
  import { format_clock, format_run_duration, format_waited } from '../../format'
  import { close_overlay, confirm_cancel } from '../../overlays.svelte'
  import { app } from '../../state.svelte'
  import { entity_name, entity_of } from '../../world_queries'
  import type { Overlay } from '../../overlays.svelte'
  import ModalFrame from './ModalFrame.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Spinner } from '$lib/components/ui/spinner'

  let { overlay }: { overlay: Overlay & { kind: 'confirm_cancel' } } = $props()

  const copy = $derived.by(() => {
    const target = overlay.target
    if (target.kind === 'job_run') {
      const run = job_run(app.world, target.job_id, target.run_id)
      if (run === undefined) {
        return null
      }
      return {
        title: 'Cancel this Job run?',
        subject: entity_name(entity_of(target.job_id)),
        lines: [
          `Started at ${format_clock(run.started_at)}`,
          run.running_at === null
            ? `Waiting for ${format_waited(run, app.now_ms)}.`
            : `Running for ${format_run_duration(run, app.now_ms)}.`,
          '',
          'The cancellation operation defined by the manifest will be requested.'
        ],
        confirm: 'Cancel Run'
      }
    }
    const run = campaign_run(app.world, target.campaign_id, target.run_id)
    if (run === undefined) {
      return null
    }
    const children = run.plan.steps
      .map((step) => job_run(app.world, step.job_id, step.run_id))
      .filter((child) => child !== undefined)
    const active = children.filter((child) => is_active(child.status)).length
    const finished = children.filter((child) => is_terminal(child.status)).length
    return {
      title: 'Cancel this Campaign run?',
      subject: entity_name(entity_of(target.campaign_id)),
      lines: [
        `All ${active} runs still active will be cancelled.`,
        `${finished} runs have already finished and keep their results.`,
        '',
        'Runs of the same Jobs started outside this Campaign are not affected.'
      ],
      confirm: 'Cancel Campaign'
    }
  })
</script>

{#if copy !== null}
  <ModalFrame title={copy.title} error={overlay.error} busy={overlay.busy} onclose={close_overlay}>
    {#snippet body()}
      <p class="subject">{copy.subject}</p>
      {#each copy.lines as line, index (index)}
        {#if line === ''}
          <p class="gap"></p>
        {:else}
          <p>{line}</p>
        {/if}
      {/each}
    {/snippet}
    {#snippet actions()}
      <Button variant="secondary" onclick={close_overlay} disabled={overlay.busy}>
        Keep Running
      </Button>
      <Button class="confirm" onclick={confirm_cancel} disabled={overlay.busy}>
        {#if overlay.busy}<Spinner />Cancelling…{:else}{copy.confirm}{/if}
      </Button>
    {/snippet}
  </ModalFrame>
{/if}

<style>
  .subject {
    color: var(--strong-foreground);
    font-weight: 600;
  }

  p {
    margin: 0 0 4px;
  }

  .gap {
    height: 10px;
  }
</style>
