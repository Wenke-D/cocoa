<!--
  What is still missing before an experiment's mails can be sent, said with
  the way to the page that sets it.
-->
<script lang="ts">
  import { navigate } from '../../navigation'

  let { blocker, entity_id }: { blocker: 'account' | 'recipients'; entity_id: string } = $props()
</script>

{#if blocker === 'account'}
  Mail needs a Resend API key and a sender.
  <button class="link" type="button" onclick={() => navigate({ page: 'settings' })}>
    Open Settings
  </button>
{:else}
  This experiment has no recipients.
  <button
    class="link"
    type="button"
    onclick={() => navigate({ page: 'entity_settings', entity_id })}
  >
    Open its settings
  </button>
{/if}

<style>
  .link {
    background: none;
    border: none;
    padding: 0;
    font: inherit;
    color: var(--link);
    cursor: pointer;
  }

  .link:hover {
    text-decoration: underline;
  }
</style>
