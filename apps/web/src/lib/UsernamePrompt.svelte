<script>
  import { onDestroy, untrack } from 'svelte';
  import Modal from './components/Modal.svelte';
  import { errorMessage } from './api/client.js';
  import { checkUsername, updateUser } from './api/users.js';
  import { userData } from '../stores/user.svelte.js';

  const current = untrack(() => userData.user?.username ?? '');
  const startingPoint = (name) => {
    if (/^user[0-9a-f]{8}$/.test(name)) return '';
    return name.replace(/[0-9a-f]{8}$/, '').length >= 3 ? name.replace(/[0-9a-f]{8}$/, '') : name;
  };

  let username = $state(startingPoint(current));
  let check = $state(/** @type {{ available: boolean, message?: string } | null} */ (null));
  let checking = $state(false);
  let saving = $state(false);
  let error = $state('');
  let input = $state();
  let timer;
  let latest = 0;

  const trimmed = $derived(username.trim());

  async function runCheck(value, ticket) {
    try {
      const result = (await checkUsername(value)).data;
      if (ticket === latest) check = result;
    } catch (err) {
      if (ticket === latest) check = { available: false, message: errorMessage(err, "Couldn't check that username.") };
    } finally {
      if (ticket === latest) checking = false;
    }
  }

  $effect(() => {
    const value = trimmed;
    clearTimeout(timer);
    error = '';
    latest += 1;
    const ticket = latest;
    if (!value) {
      check = null;
      checking = false;
      return;
    }
    if (value === current) {
      check = { available: true };
      checking = false;
      return;
    }
    checking = true;
    timer = setTimeout(() => runCheck(value, ticket), 350);
  });

  onDestroy(() => clearTimeout(timer));

  async function save() {
    if (!trimmed || !check?.available || checking) return;
    saving = true;
    error = '';
    try {
      await updateUser({ username: trimmed });
      await userData.refresh();
    } catch (err) {
      error = errorMessage(err, "Couldn't save your username. Please try again.");
    } finally {
      saving = false;
    }
  }
</script>

<Modal label="Choose your username" size="sm" busy={saving} initialFocus={input}>
  <form
    class="username-prompt"
    onsubmit={(event) => {
      event.preventDefault();
      save();
    }}
  >
    <h2 class="dialog-title">Choose your username</h2>
    <p class="dialog-text">
      You'll use it to sign in, and it's how people see you in Spaces. You can change it once later.
    </p>

    <label class="form-label" for="chosen-username">Username</label>
    <input
      class="form-input"
      id="chosen-username"
      bind:this={input}
      bind:value={username}
      autocomplete="username"
      autocapitalize="off"
      spellcheck="false"
      maxlength="24"
      aria-describedby="username-status"
      aria-invalid={check && !check.available ? 'true' : undefined}
    />
    <p
      class="username-status"
      id="username-status"
      class:ok={check?.available && !checking}
      class:bad={check && !check.available && !checking}
      aria-live="polite"
    >
      {#if !trimmed}
        3 to 24 letters, numbers, _ and -.
      {:else if checking}
        Checking...
      {:else if check?.available}
        {trimmed === current ? 'This is your current username.' : `${trimmed} is available.`}
      {:else if check}
        {check.message}
      {/if}
    </p>

    {#if error}<div class="error-message" role="alert">{error}</div>{/if}

    <div class="dialog-actions">
      <button class="btn btn-primary" type="submit" disabled={saving || checking || !check?.available}>
        {saving ? 'Saving...' : trimmed === current ? 'Keep this username' : 'Save username'}
      </button>
    </div>
  </form>
</Modal>

<style>
  .username-prompt .dialog-title {
    margin-bottom: 8px;
  }

  .username-prompt .dialog-text {
    margin-bottom: 18px;
  }

  .username-status {
    min-height: 1.4em;
    margin: 6px 0 12px;
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
  }

  .username-status.ok {
    color: var(--ui-success);
  }

  .username-status.bad {
    color: var(--ui-danger);
  }
</style>
