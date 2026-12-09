<script>
  import { untrack } from 'svelte';
  import Modal from './components/Modal.svelte';
  import UsernameField from './components/UsernameField.svelte';
  import { errorMessage } from './api/client.js';
  import { updateUser } from './api/users.js';
  import { userData } from '../stores/user.svelte.js';

  const current = untrack(() => userData.user?.username ?? '');
  const startingPoint = (name) => {
    if (/^user[0-9a-f]{8}$/.test(name)) return '';
    return name.replace(/[0-9a-f]{8}$/, '').length >= 3 ? name.replace(/[0-9a-f]{8}$/, '') : name;
  };

  let username = $state(startingPoint(current));
  let ready = $state(false);
  let saving = $state(false);
  let error = $state('');
  let input = $state();

  const trimmed = $derived(username.trim());

  $effect(() => {
    trimmed;
    error = '';
  });

  async function save() {
    if (!ready) return;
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

    <UsernameField id="chosen-username" bind:value={username} bind:ready bind:input {current} />

    {#if error}<div class="error-message" role="alert">{error}</div>{/if}

    <div class="dialog-actions">
      <button class="btn btn-primary" type="submit" disabled={saving || !ready}>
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
</style>
