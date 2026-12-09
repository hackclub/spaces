<script>
  import { untrack } from 'svelte';
  import { errorMessage } from '../api/client.js';
  import * as usersApi from '../api/users.js';
  import { confirmAction } from '../confirm.svelte.js';

  let { user, refreshUser } = $props();

  let message = $state('');
  let error = $state('');
  let username = $state(untrack(() => user.username) || '');
  let savingProfile = $state(false);
  let usernameChanged = $derived(username.trim() !== '' && username.trim() !== user.username);
  $effect.pre(() => {
    if (usernameChanged) message = '';
  });
  let isHackclubLinked = $derived(!!user.hackclub_id);

  let usernameState = $derived(user.username_state);

  async function saveProfile() {
    message = '';
    error = '';
    if (usernameState === 'can_change') {
      const confirmed = await confirmAction({
        title: `Change your username to ${username.trim()}?`,
        message: `You can only change it once. After this it's locked, and ${user.username} stays reserved so nobody else can take it.`,
        confirmLabel: 'Change username',
      });
      if (!confirmed) return;
    }
    savingProfile = true;

    try {
      const data = await usersApi.updateUser({ username: username.trim() });
      username = data.data.username;
      message = 'Username saved.';
      await refreshUser();
    } catch (err) {
      error = errorMessage(err, "Couldn't save your username.", "Couldn't save your username. Please try again.");
      console.error(err);
    }
    savingProfile = false;
  }
</script>

<section class="settings-section" aria-labelledby="account-heading">
  <div class="section-intro">
    <h2 id="account-heading">Account</h2>
  </div>

  <div class="settings-panel">
    <form
      class="row"
      onsubmit={(event) => {
        event.preventDefault();
        saveProfile();
      }}
    >
      <label class="row-label" for="username">Username</label>
      {#if usernameState === 'locked'}
        <p class="value row-full">{user.username}</p>
        <p class="row-detail row-full">You've already changed your username once, so it can't change again.</p>
      {:else}
        <div class="field-inline">
          <input
            type="text"
            id="username"
            bind:value={username}
            autocomplete="username"
            spellcheck="false"
            maxlength="24"
            aria-describedby="username-detail"
          />
          <button type="submit" class="btn btn-primary" disabled={!usernameChanged || savingProfile}>
            {savingProfile ? 'Saving…' : 'Save'}
          </button>
        </div>
        <p class="row-detail row-full" id="username-detail">
          {usernameState === 'can_change'
            ? 'You sign in with this. You can change it once.'
            : 'You sign in with this. Pick the one you want to keep.'}
        </p>
      {/if}
      {#if message}<p class="notice notice-success row-full" role="status">{message}</p>{/if}
      {#if error}<p class="notice notice-error row-full" role="alert">{error}</p>{/if}
    </form>

    <div class="row">
      <span class="row-label" id="email-label">Email</span>
      <p class="value row-full">{user.email}</p>
      <p class="row-detail row-full">
        {#if isHackclubLinked}
          This comes from your Hack Club account. To change it, change it at
          <a href="https://auth.hackclub.com" target="_blank" rel="noopener noreferrer">auth.hackclub.com</a>, then sign
          in to Spaces with Hack Club.
        {:else}
          Connect your Hack Club account above to use its email instead. You can change that email at
          <a href="https://auth.hackclub.com" target="_blank" rel="noopener noreferrer">auth.hackclub.com</a>.
        {/if}
      </p>
    </div>
  </div>
</section>

<style>
  .field-inline {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .field-inline input {
    flex: 1;
  }

  .value {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: var(--font-size-base);
    overflow-wrap: anywhere;
  }

  input {
    width: 100%;
  }

  @media (max-width: 560px) {
    .field-inline {
      flex-wrap: wrap;
    }

    .field-inline input,
    .value {
      flex-basis: 100%;
    }
  }
</style>
