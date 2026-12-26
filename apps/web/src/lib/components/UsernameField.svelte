<script>
  let {
    value = $bindable(''),
    ready = $bindable(false),
    current = '',
    id = 'username',
    input = $bindable(),
    large = false,
  } = $props();

  import { onDestroy } from 'svelte';
  import { errorMessage } from '../api/client.js';
  import { checkUsername } from '../api/users.js';

  let check = $state(/** @type {{ available: boolean, message?: string } | null} */ (null));
  let checking = $state(false);
  let timer;
  let latest = 0;

  const trimmed = $derived(value.trim());

  $effect(() => {
    ready = Boolean(trimmed && check?.available && !checking);
  });

  async function runCheck(name, ticket) {
    try {
      const result = (await checkUsername(name)).data;
      if (ticket === latest) check = result;
    } catch (err) {
      if (ticket === latest) check = { available: false, message: errorMessage(err, "Couldn't check that username.") };
    } finally {
      if (ticket === latest) checking = false;
    }
  }

  $effect(() => {
    const name = trimmed;
    clearTimeout(timer);
    latest += 1;
    const ticket = latest;
    if (!name) {
      check = null;
      checking = false;
      return;
    }
    if (current && name === current) {
      check = { available: true };
      checking = false;
      return;
    }
    checking = true;
    timer = setTimeout(() => runCheck(name, ticket), 350);
  });

  onDestroy(() => clearTimeout(timer));
</script>

<label class="form-label" for={id}>Username</label>
<input
  class="form-input"
  {id}
  bind:this={input}
  bind:value
  autocomplete="username"
  autocapitalize="off"
  spellcheck="false"
  maxlength="24"
  aria-describedby="{id}-status"
  aria-invalid={check && !check.available && !checking ? 'true' : undefined}
/>
<p
  class="username-status"
  class:large
  id="{id}-status"
  class:ok={check?.available && !checking}
  class:bad={check && !check.available && !checking}
  aria-live="polite"
>
  {#if !trimmed}
    3 to 24 letters, numbers, _ and -.
  {:else if checking}
    Checking...
  {:else if check?.available}
    {current && trimmed === current ? 'This is your current username.' : `${trimmed} is available.`}
  {:else if check}
    {check.message}
  {/if}
</p>

<style>
  .username-status {
    min-height: 1.4em;
    margin: 6px 0 12px;
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
  }

  .username-status.large {
    margin-bottom: 24px;
    font-size: var(--font-size-md);
  }

  .username-status.ok {
    color: var(--ui-success);
  }

  .username-status.bad {
    color: var(--ui-danger);
  }
</style>
