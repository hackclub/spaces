<script>
  import { errorMessage } from "../api/client.js";
  import * as usersApi from "../api/users.js";

  export let user;
  export let refreshUser;

  let message = "";
  let error = "";
  let username = user.username || "";
  let savingProfile = false;
  $: usernameChanged = username.trim() !== "" && username.trim() !== user.username;
  $: if (usernameChanged) message = "";
  $: isHackclubLinked = !!user.hackclub_id;

  async function saveProfile() {
    message = "";
    error = "";
    savingProfile = true;

    try {
      const data = await usersApi.updateUser({ username: username.trim() });
      username = data.data.username;
      message = "Username saved.";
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
    <p>Your username shows on your spaces. Login codes go to your email.</p>
  </div>

  <div class="settings-panel">
    <form class="row" on:submit|preventDefault={saveProfile}>
      <label class="row-label" for="username">Username</label>
      <div class="field-inline">
        <input type="text" id="username" bind:value={username} autocomplete="username" spellcheck="false" />
        <button type="submit" class="btn btn-primary" disabled={!usernameChanged || savingProfile}>
          {savingProfile ? "Saving…" : "Save"}
        </button>
      </div>
      {#if message}<p class="notice notice-success row-full" role="status">{message}</p>{/if}
      {#if error}<p class="notice notice-error row-full" role="alert">{error}</p>{/if}
    </form>

    <div class="row">
      <span class="row-label" id="email-label">Email</span>
      <p class="value row-full">{user.email}</p>
      <p class="row-detail row-full">
        {#if isHackclubLinked}
          This comes from your Hack Club account. To change it, change it at
          <a href="https://auth.hackclub.com" target="_blank" rel="noopener noreferrer">auth.hackclub.com</a>,
          then log in to Spaces with Hack Club.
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
    box-sizing: border-box;
    min-height: 40px;
    padding: 8px 12px;
    border: 1px solid var(--ui-border);
    border-radius: 6px;
    font-size: var(--font-size-base);
    background: var(--ui-surface);
    color: var(--ui-text);
  }

  input::placeholder {
    color: var(--ui-text-muted);
  }

  input:focus {
    outline: none;
    border-color: var(--ui-accent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--blue) 25%, transparent);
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
