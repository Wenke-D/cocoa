<!--
  One experiment's settings: who its runs' mails go to (convention §7.8).
  They are the person's, kept by cocoa beside the mail account, not in the
  experiment's folder.
-->
<script lang="ts">
  import type { MailSettingsResult } from '@shared/protocol'
  import { onMount } from 'svelte'
  import {
    load_mail_settings,
    mail_blocker,
    mail_settings,
    recipients_of
  } from '../mail_settings.svelte'
  import { navigate } from '../navigation'
  import { notify } from '../notice'
  import { entity_of } from '../world_queries'
  import KindIcon from '../lib/components/KindIcon.svelte'
  import MailBlocker from '../lib/components/MailBlocker.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Label } from '$lib/components/ui/label'
  import { Textarea } from '$lib/components/ui/textarea'

  let { entity_id }: { entity_id: string } = $props()

  const entity = $derived(entity_of(entity_id))
  let text = $state('')
  let saving = $state(false)
  let error = $state<string | null>(null)

  onMount(async () => {
    await load_mail_settings()
    text = recipients_of(entity_id).join('\n')
  })

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    saving = true
    error = null
    let result: MailSettingsResult
    try {
      result = await window.cocoa.set_mail_recipients({ entity_id, text })
    } catch (cause) {
      result = { ok: false, message: (cause as Error).message }
    }
    saving = false
    if (result.ok) {
      mail_settings.current = result.settings
      text = recipients_of(entity_id).join('\n')
      notify('Settings saved.')
    } else {
      error = result.message
    }
  }
</script>

{#if entity !== undefined}
  <nav>
    <button class="crumb" onclick={() => navigate({ page: 'entity', entity_id })}>
      {entity.name}
    </button>
    <span class="crumb-sep">›</span>
    <span>Settings</span>
  </nav>

  <h1><KindIcon kind={entity.kind} size={20} />Settings</h1>

  <form class="panel" onsubmit={submit}>
    <h2>Mail</h2>
    {#if entity.mailable}
      <p class="description">
        A run launched with its mail on sends its report to these addresses when the report lands.
      </p>
    {:else}
      <p class="warning">
        This experiment has no <code>[mail]</code> script, so its reports cannot be mailed yet.
      </p>
    {/if}

    <div class="field">
      <Label for="mail-recipients" class="name">Recipients</Label>
      <p class="description">One address per line.</p>
      <Textarea id="mail-recipients" rows={4} bind:value={text} disabled={saving} />
    </div>

    {#if entity.mailable && mail_blocker(entity_id) === 'account'}
      <p class="warning"><MailBlocker blocker="account" {entity_id} /></p>
    {/if}
    {#if error !== null}
      <p class="error">{error}</p>
    {/if}

    <div class="actions">
      <Button type="submit" disabled={saving}>Save</Button>
    </div>
  </form>
{/if}

<style>
  nav {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--description);
    margin-bottom: 8px;
  }

  .crumb {
    background: none;
    border: none;
    padding: 0;
    color: var(--link);
    cursor: pointer;
  }

  .crumb:hover {
    text-decoration: underline;
  }

  .crumb-sep {
    opacity: 0.6;
  }

  h1 {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0 0 16px;
    font-size: 22px;
    font-weight: 600;
    color: var(--strong-foreground);
  }

  form {
    max-width: 560px;
    padding: 16px 20px;
  }

  h2 {
    margin: 0 0 4px;
    font-size: 15px;
    font-weight: 600;
    color: var(--strong-foreground);
  }

  .field {
    padding: 14px 0 0;
  }

  .field :global(.name) {
    display: block;
    font-weight: 500;
    color: var(--strong-foreground);
  }

  .description {
    margin: 2px 0 6px;
    color: var(--description);
  }

  .warning {
    margin: 10px 0 0;
    color: var(--warning);
  }

  .error {
    margin: 14px 0 0;
    color: var(--error);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 16px;
  }
</style>
