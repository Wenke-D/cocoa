<!--
  The `Data` row of a job run's facts (convention §7.9), for a run whose job
  has a `[postprocess]` script: whether the run has data and when they were
  written, the way to them, and how the last postprocess went. The data and
  the last attempt are two facts: a postprocess that failed leaves the data
  an earlier one wrote, and the row says both.

  `run_error` is the run's own error. A postprocess that ended the run is
  that error, shown in its row below, so here it is only named.
-->
<script lang="ts">
  import type { RunPostprocess } from '@shared/world'
  import { open_data } from '../../commands'
  import { data_summary, format_started_at } from '../../format'
  import { Button } from '$lib/components/ui/button'
  import { Spinner } from '$lib/components/ui/spinner'
  import FolderOpenIcon from '@lucide/svelte/icons/folder-open'

  let {
    postprocess,
    entity_id,
    run_id,
    run_error
  }: {
    postprocess: RunPostprocess
    entity_id: string
    run_id: string
    run_error: string | null
  } = $props()

  const failed = $derived(postprocess.error !== null && !postprocess.running)
  const failed_when = $derived(
    postprocess.at === null ? '' : ` ${format_started_at(postprocess.at)}`
  )
</script>

<div class="fact">
  <dt>Data</dt>
  <dd>
    <div class="row">
      {#if postprocess.running}
        <span class="line"><Spinner />Postprocess is running.</span>
      {/if}
      <span class:muted={postprocess.data_at === null}>{data_summary(postprocess)}</span>
      {#if postprocess.data_items > 0}
        <Button
          variant="secondary"
          title="Open the {postprocess.data_items} {postprocess.data_items === 1
            ? 'item'
            : 'items'} of postprocess data in the file manager"
          onclick={() => open_data({ entity_id, run_id })}
        >
          <FolderOpenIcon />Open
        </Button>
      {/if}
    </div>
    {#if failed}
      <p class="error">
        Postprocess failed{failed_when}{#if postprocess.error !== run_error}: {postprocess.error}{:else}.{/if}
      </p>
    {/if}
  </dd>
</div>

<style>
  .row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .line {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .muted {
    color: var(--description);
  }

  .error {
    margin: 8px 0 0;
    color: var(--error);
    white-space: pre-wrap;
    user-select: text;
  }
</style>
