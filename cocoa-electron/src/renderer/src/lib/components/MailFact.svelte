<!--
  The `Mail` row of a run's facts (convention §7.8, §8.6), for a run whose
  experiment has a `[mail]` script. Until the run has a report it is a
  switch: on, the first report that lands is mailed. From then on it says how
  the mail went, and sends it by hand.
-->
<script lang="ts">
  import type { RunMail } from '@shared/world'
  import { onMount } from 'svelte'
  import { send_mail, set_mail } from '../../commands'
  import { format_started_at } from '../../format'
  import { load_mail_settings, mail_blocker, recipients_of } from '../../mail_settings.svelte'
  import MailBlocker from './MailBlocker.svelte'
  import { Button } from '$lib/components/ui/button'
  import { Spinner } from '$lib/components/ui/spinner'
  import { Switch } from '$lib/components/ui/switch'
  import SendIcon from '@lucide/svelte/icons/send'

  let { mail, entity_id, run_id }: { mail: RunMail; entity_id: string; run_id: string } = $props()

  const blocker = $derived(mail_blocker(entity_id))
  const recipients = $derived(recipients_of(entity_id).join(', '))
  let asking = $state(false)

  onMount(() => void load_mail_settings())

  async function ask_send(): Promise<void> {
    asking = true
    await send_mail({ entity_id, run_id })
    asking = false
  }
</script>

<div class="fact">
  <dt>Mail</dt>
  <dd>
    {#if mail.switchable}
      <label class="switch">
        <Switch
          checked={mail.on}
          disabled={blocker !== null && !mail.on}
          onCheckedChange={(on: boolean) => set_mail({ entity_id, run_id, on })}
        />
        {#if !mail.on}
          Off
        {:else if blocker === null}
          Sent to {recipients} when the report lands
        {:else}
          On
        {/if}
      </label>
    {:else if mail.sending || asking}
      <span class="line"><Spinner />Sending…</span>
    {:else if mail.sent_at !== null}
      <span>Sent {format_started_at(mail.sent_at)} to {mail.sent_to.join(', ')}</span>
    {:else if mail.error === null}
      <span class="muted">Not sent</span>
    {/if}
    {#if mail.error !== null && !mail.sending && !asking}
      <p class="error">{mail.error}</p>
    {/if}
    {#if blocker === 'account' || blocker === 'recipients'}
      <p class="warning"><MailBlocker {blocker} {entity_id} /></p>
    {/if}
    {#if mail.sendable && !asking}
      <Button
        variant="secondary"
        class="send"
        title={blocker === null ? `Mail this report to ${recipients}` : undefined}
        disabled={blocker !== null}
        onclick={ask_send}
      >
        <SendIcon />{mail.sent_at === null ? 'Send' : 'Send again'}
      </Button>
    {/if}
  </dd>
</div>

<style>
  .switch,
  .line {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .muted {
    color: var(--description);
  }

  .error,
  .warning {
    margin: 4px 0 0;
  }

  .error {
    color: var(--error);
    user-select: text;
  }

  .warning {
    color: var(--warning);
  }

  dd :global(.send) {
    margin-top: 6px;
    display: flex;
  }
</style>
