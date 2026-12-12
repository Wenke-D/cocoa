<!--
  A run's Report row (§17.5): the report itself when it is short enough to
  be read in place, the way to open it when it is not, and the state in
  words when there is none.

  A report is `.txt`, `.html`, or both (convention §11), and the two are for
  different reading. The plain text is the quick answer — a verdict, a few
  numbers — so it is shown right here, read from `source`, held to a fixed
  height and scrolling inside past it: no extra page between the reader and
  a line. The HTML is the long analysis, so it is `Open`, to the report
  viewer (§20). Both: the text here and `Open` for the HTML.

  `attachments` is how many entries the report script left in its
  attachment directory (convention §7.3); when there are any, a button
  opens the directory in the system file manager.

  `visualize`, when the experiment has a `[visualize]` script and the run a
  report (convention §7.7), opens the script's viewer. It is busy only until
  the script has started, so one click opens one viewer.

  `save` saves a copy of the report, files and attachments, wherever the
  person picks: a copy that a later regenerate or delete leaves alone.

  `lock` locks and unlocks the report (convention §7.3.3), offered while
  there is a report to keep, and always while one is locked. Locked, the
  report is not regenerated and the run is not deleted, so `Regenerate` stays
  in the row, disabled, its tooltip saying why.

  `rerun`, when the run may have its report re-run by hand (convention
  §7.3.2), is the last action in the row. It is busy only until the engine
  answers: by then the report is due and the row reads `Generating`, with
  no button, until the outcome lands.

  `choices` are the depths a report can be regenerated at (§17.5): a campaign
  run's own report or its members' first (convention §8.3), a job run's
  report alone or its postprocess first (convention §7.9). Given, `Regenerate`
  is a split button in place of `rerun`: its face takes the first choice and
  its menu names them all, each with what it does, or why it cannot be taken
  now. `regenerating_members` counts the members' reports landed meanwhile,
  and `postprocessing` says that the run's postprocess is the step in flight.
-->
<script lang="ts">
  import { report_summary } from '../../format'
  import type { ReportResult } from '@shared/protocol'
  import type { ReportState, RunStatus } from '@shared/world'
  import type { RegenerateChoice } from '../../regenerate'
  import { Button } from '$lib/components/ui/button'
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu'
  import { Spinner } from '$lib/components/ui/spinner'
  import BookOpenTextIcon from '@lucide/svelte/icons/book-open-text'
  import ChartLineIcon from '@lucide/svelte/icons/chart-line'
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import FolderOpenIcon from '@lucide/svelte/icons/folder-open'
  import LockIcon from '@lucide/svelte/icons/lock'
  import LockOpenIcon from '@lucide/svelte/icons/lock-open'
  import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw'
  import SaveIcon from '@lucide/svelte/icons/save'

  let {
    report,
    status,
    source,
    open_html,
    attachments = 0,
    open_attachments = null,
    visualize = null,
    save = null,
    lock = null,
    rerun = null,
    choices = null,
    regenerating_members = null,
    postprocessing = false
  }: {
    report: ReportState
    /** The run's status: why a run that ended early has no report. */
    status: RunStatus
    /** Whose report this is: the folder it is in, and the run. */
    source: { entity_id: string; run_id: string }
    open_html: () => void
    attachments?: number
    open_attachments?: (() => Promise<void>) | null
    visualize?: (() => Promise<void>) | null
    save?: (() => Promise<void>) | null
    lock?: { locked: boolean; toggle: () => Promise<void> } | null
    rerun?: (() => Promise<void>) | null
    choices?: RegenerateChoice[] | null
    regenerating_members?: { done: number; total: number } | null
    postprocessing?: boolean
  } = $props()

  const locked = $derived(lock?.locked ?? false)

  /** The split button's face: the first depth on offer. */
  const face = $derived(choices?.[0] ?? null)

  /** Why the split button's face cannot be pressed, or `null`. */
  const face_blocked = $derived(
    locked ? 'The report is locked; unlock it to regenerate it' : (face?.blocked ?? null)
  )

  const summary = $derived(
    report !== 'Generating'
      ? report_summary(report, status)
      : regenerating_members !== null
        ? `Regenerating member reports: ${regenerating_members.done} of ${regenerating_members.total} done.`
        : postprocessing
          ? 'Postprocess is running. The report follows it.'
          : report_summary(report, status)
  )

  const files = $derived(
    typeof report === 'object' && 'Available' in report ? report.Available.files : []
  )
  const html = $derived(files.some((file) => file.format === 'Html'))

  /**
   * What the plain text is read for, as one string: it changes only when
   * there is a different text to read. A world refresh hands the same report
   * over every tick, and a regenerate passes through `Generating`, where
   * this is `null`, so a new report is read again and an unchanged one is
   * not.
   */
  const text_key = $derived(
    files.some((file) => file.format === 'PlainText')
      ? `${source.entity_id}\n${source.run_id}`
      : null
  )

  /** The plain text once read, or why it could not be. */
  let text = $state<ReportResult | null>(null)
  const body = $derived(text !== null && text.ok ? text.text : '')

  $effect(() => {
    text = null
    if (text_key === null) {
      return
    }
    // Taken from the key, not from `source`, which is a fresh object
    // whenever the run is: the read follows the key alone.
    const [entity_id, run_id] = text_key.split('\n')
    let current = true
    void window.cocoa
      .report({ entity_id, run_id, format: 'PlainText' })
      .catch((cause: unknown): ReportResult => ({ ok: false, message: (cause as Error).message }))
      .then((result) => {
        if (current) {
          text = result
        }
      })
    return () => {
      current = false
    }
  })

  /** Held while the save dialog is open, so one click asks once. */
  let saving = $state(false)

  async function ask_save(): Promise<void> {
    if (save === null || saving) {
      return
    }
    saving = true
    try {
      await save()
    } finally {
      saving = false
    }
  }

  /** Held from the click until the engine has written the lock. */
  let locking = $state(false)

  async function ask_lock(): Promise<void> {
    if (lock === null || locking) {
      return
    }
    locking = true
    try {
      await lock.toggle()
    } finally {
      locking = false
    }
  }

  /** Held from the click to the answer; after that the world says `Generating`. */
  let asking = $state(false)

  async function ask(take: (() => void | Promise<void>) | null): Promise<void> {
    if (take === null || asking) {
      return
    }
    asking = true
    try {
      await take()
    } finally {
      asking = false
    }
  }

  /** Held from the click until the viewer has started. */
  let starting = $state(false)

  async function ask_visualize(): Promise<void> {
    if (visualize === null || starting) {
      return
    }
    starting = true
    try {
      await visualize()
    } finally {
      starting = false
    }
  }
</script>

{#if text_key !== null}
  {#if text === null}
    <p class="reading">Reading the report…</p>
  {:else if !text.ok}
    <p class="error">Unable to read the report: {text.message}</p>
  {:else if body.trim() === ''}
    <p class="reading">The plain-text report is empty.</p>
  {:else}
    <pre class="text" aria-label="Plain-text report">{body}</pre>
  {/if}
{/if}
<div class="row">
  {#if html}
    <Button variant="secondary" title="Open the HTML report" onclick={open_html}>
      <BookOpenTextIcon />Open
    </Button>
  {:else if files.length === 0}
    <span>{summary}</span>
  {/if}
  {#if attachments > 0 && open_attachments !== null}
    <Button
      variant="secondary"
      title="Open the {attachments} {attachments === 1
        ? 'item'
        : 'items'} the report attached in the file manager"
      onclick={open_attachments}
    >
      <FolderOpenIcon />Attachments
    </Button>
  {/if}
  {#if visualize !== null}
    <Button
      variant="secondary"
      title="Open this run's report in the experiment's viewer"
      disabled={starting}
      onclick={ask_visualize}
    >
      {#if starting}<Spinner />Opening…{:else}<ChartLineIcon />Visualize{/if}
    </Button>
  {/if}
  {#if save !== null}
    <Button
      variant="secondary"
      title="Save a copy of this report and its attachments to a folder you choose"
      disabled={saving}
      onclick={ask_save}
    >
      <SaveIcon />Save as…
    </Button>
  {/if}
  {#if lock !== null}
    <Button
      variant="secondary"
      aria-pressed={locked}
      title={locked
        ? 'Locked: the report is not regenerated and the run not deleted. Click to unlock.'
        : 'Lock the report: keep it from being regenerated, and the run from being deleted'}
      disabled={locking}
      onclick={ask_lock}
    >
      {#if locked}<LockIcon />Locked{:else}<LockOpenIcon />Lock{/if}
    </Button>
  {/if}
  {#if choices !== null && face !== null}
    <!-- The face and its chevron are one control, joined; the lock holds
         both, so the group carries the lock's why. -->
    <span class="split" title={locked ? (face_blocked ?? undefined) : undefined}>
      <span title={locked ? undefined : (face_blocked ?? undefined)}>
        <Button
          variant="secondary"
          class="rounded-r-none"
          title="{face.label}: {face.line}"
          disabled={asking || face_blocked !== null}
          onclick={() => ask(face.take)}
        >
          {#if asking}<Spinner />Regenerating…{:else}<RotateCcwIcon />Regenerate{/if}
        </Button>
      </span>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger disabled={asking || locked}>
          {#snippet child({ props })}
            <Button
              {...props}
              variant="secondary"
              class="-ml-px rounded-l-none px-1.5"
              aria-label="Choose what to regenerate"
              title="Choose what to regenerate"
            >
              <ChevronDownIcon />
            </Button>
          {/snippet}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end" class="w-72">
          {#each choices as choice (choice.label)}
            <DropdownMenu.Item
              class="flex-col items-start gap-0"
              disabled={choice.blocked !== null}
              onSelect={() => ask(choice.take)}
            >
              <span class="item">{choice.label}</span>
              <span class="item-line">{choice.blocked ?? choice.line}</span>
            </DropdownMenu.Item>
          {/each}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    </span>
  {:else if rerun !== null}
    <!-- A disabled button takes no pointer, so the span carries the why. -->
    <span title={locked ? 'The report is locked; unlock it to regenerate it' : undefined}>
      <Button
        variant="secondary"
        title="Run the report script again; its output replaces this report"
        disabled={asking || locked}
        onclick={() => ask(rerun)}
      >
        {#if asking}<Spinner />Regenerating…{:else}<RotateCcwIcon />Regenerate{/if}
      </Button>
    </span>
  {/if}
</div>

<style>
  /* The quick answer, in place: as long as it is short, all of it; past
     about a dozen lines it scrolls inside itself, so a long text cannot
     push the rest of the page away. */
  .text {
    margin: 0 0 10px;
    padding: 10px 12px;
    max-height: 220px;
    overflow: auto;
    background: var(--code-bg);
    border: 1px solid var(--border);
    border-radius: 6px;
    font-family: ui-monospace, 'SF Mono', Menlo, monospace;
    font-size: 12px;
    line-height: 1.5;
    color: var(--strong-foreground);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
  }

  .reading {
    margin: 0 0 10px;
    color: var(--description);
  }

  .row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .row:empty {
    display: none;
  }

  .split {
    display: inline-flex;
  }

  .item {
    color: var(--strong-foreground);
  }

  .item-line {
    font-size: 12px;
    color: var(--description);
  }

  .error {
    margin: 8px 0 0;
    color: var(--error);
    white-space: pre-wrap;
    user-select: text;
  }
</style>
