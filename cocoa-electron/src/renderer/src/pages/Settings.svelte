<!--
  cocoa's own settings: the mail account every experiment's mails are sent
  with (convention §7.8). The API key is write-only here: the page learns
  whether one is kept, never what it is.
-->
<script lang="ts">
  import type { MailSettingsResult } from '@shared/protocol'
  import { onMount } from 'svelte'
  import { load_mail_settings, mail_settings } from '../mail_settings.svelte'
  import { notify } from '../notice'
  import { Button } from '$lib/components/ui/button'
  import { Input } from '$lib/components/ui/input'
  import { Label } from '$lib/components/ui/label'
  import SettingsIcon from '@lucide/svelte/icons/settings'

  let key = $state('')
  let from = $state('')
  let saving = $state(false)
  let error = $state<string | null>(null)

  const key_set = $derived(mail_settings.current?.key_set === true)

  onMount(async () => {
    await load_mail_settings()
    from = mail_settings.current?.from ?? ''
  })

  async function save(account: { key: string | null; from: string }): Promise<void> {
    saving = true
    error = null
    let result: MailSettingsResult
    try {
      result = await window.cocoa.set_mail_account(account)
    } catch (cause) {
      result = { ok: false, message: (cause as Error).message }
    }
    saving = false
    if (result.ok) {
      mail_settings.current = result.settings
      key = ''
      notify('Settings saved.')
    } else {
      error = result.message
    }
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault()
    void save({ key: key.trim() === '' ? null : key, from })
  }
</script>

<h1><SettingsIcon size={20} />Settings</h1>

<form class="panel" onsubmit={submit}>
  <h2>Mail</h2>
  <p class="description">
    cocoa mails a run's report through your Resend account, for the experiments that have a
    <code>[mail]</code> script. Who receives them is set per experiment, in its own settings.
  </p>

  <div class="field">
    <Label for="resend-key" class="name">Resend API key</Label>
    <p class="description">
      {key_set
        ? 'A key is kept, encrypted. Type a new one to replace it.'
        : 'Kept encrypted on this computer, and never written to an experiment folder.'}
    </p>
    <div class="row">
      <Input
        id="resend-key"
        type="password"
        autocomplete="off"
        placeholder={key_set ? '••••••••••••' : 're_…'}
        bind:value={key}
        disabled={saving}
      />
      {#if key_set}
        <Button
          type="button"
          variant="secondary"
          disabled={saving}
          onclick={() => save({ key: '', from })}
        >
          Forget
        </Button>
      {/if}
    </div>
  </div>

  <div class="field">
    <Label for="mail-from" class="name">Sender</Label>
    <p class="description">
      The address the mails come from, on a domain verified in your Resend account:
      <code>cocoa@example.org</code>, or <code>cocoa &lt;cocoa@example.org&gt;</code>.
    </p>
    <Input id="mail-from" type="text" bind:value={from} disabled={saving} />
  </div>

  {#if error !== null}
    <p class="error">{error}</p>
  {/if}

  <div class="actions">
    <Button type="submit" disabled={saving}>Save</Button>
  </div>
</form>

<style>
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

  .row {
    display: flex;
    gap: 8px;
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
