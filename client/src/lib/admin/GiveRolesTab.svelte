<script>
  import { createEventDispatcher, onMount } from 'svelte';
  import { roleInviteAction } from '../api/admin.js';
  import { userData } from '../../stores/user.svelte';

  export let users = [];

  const dispatch = createEventDispatcher();
  const me = userData.user;

  let roles = [];
  let invites = [];
  let loading = true;
  let loadError = '';
  let email = '';
  let roleId = null;
  let removeEmail = '';
  let removeRoleId = null;
  let busy = '';
  let message = '';
  let error = '';

  async function load() {
    try {
      const { data } = await roleInviteAction('');
      roles = data.roles;
      invites = data.invites;
      if (roleId === null && roles.length) roleId = roles[0].id;
      if (removeRoleId === null && roles.length) removeRoleId = roles[0].id;
      loadError = '';
    } catch (err) {
      loadError = err.message;
    } finally {
      loading = false;
    }
  }

  async function set(targetEmail, targetRoleId, granted, key) {
    busy = key;
    message = '';
    error = '';
    try {
      const result = await roleInviteAction('/set', { email: targetEmail, roleId: targetRoleId, granted });
      invites = result.data.invites;
      message = result.message;
      if (key === 'give') email = '';
      if (key === 'remove') removeEmail = '';
      dispatch('changed');
    } catch (err) {
      error = err.message;
    } finally {
      busy = '';
    }
  }

  const isEmail = (value) => value.trim().length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

  $: givableIds = new Set(roles.map((role) => role.id));
  $: holders = users
    .filter((user) => user.email !== me?.email)
    .flatMap((user) => (user.roles ?? []).filter((role) => givableIds.has(role.id)).map((role) => ({ user, role })));

  onMount(load);
</script>

<div class="give">
  <h2>Give roles</h2>
  {#if loading}
    <p class="note">Loading...</p>
  {:else if loadError}
    <p class="result error">{loadError}</p>
  {:else if !roles.length}
    <p class="note">There are no roles you can give right now.</p>
  {:else}
    <p class="note">Works whether or not they've logged in to Spaces before. If nobody uses the email yet, they get the role the first time they log in with it.</p>
    <form class="row" on:submit|preventDefault={() => set(email.trim(), roleId, true, 'give')}>
      <input type="email" bind:value={email} placeholder="their@email.com" aria-label="Email" autocomplete="off" />
      <select bind:value={roleId} aria-label="Role">
        {#each roles as role (role.id)}
          <option value={role.id}>{role.name}</option>
        {/each}
      </select>
      <button class="btn primary" type="submit" disabled={busy !== '' || !isEmail(email)}>
        {busy === 'give' ? 'Giving...' : 'Give'}
      </button>
    </form>
    {#if message}<p class="result" role="status">{message}</p>{/if}
    {#if error}<p class="result error" role="alert">{error}</p>{/if}

    {#if users.length}
      <h3>People with these roles</h3>
      {#if holders.length}
        <ul class="people">
          {#each holders as { user, role } (`${user.id}-${role.id}`)}
            <li>
              <span>
                {user.username}
                <span class="meta">{role.name} · {user.email}</span>
              </span>
              <button class="btn" disabled={busy !== ''} on:click={() => set(user.email, role.id, false, `user-${user.id}-${role.id}`)}>
                {busy === `user-${user.id}-${role.id}` ? 'Removing...' : 'Remove'}
              </button>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="note">Nobody has them yet.</p>
      {/if}
    {:else}
      <h3>Take a role away</h3>
      <form class="row" on:submit|preventDefault={() => set(removeEmail.trim(), removeRoleId, false, 'remove')}>
        <input type="email" bind:value={removeEmail} placeholder="their@email.com" aria-label="Email to take a role from" autocomplete="off" />
        <select bind:value={removeRoleId} aria-label="Role to take away">
          {#each roles as role (role.id)}
            <option value={role.id}>{role.name}</option>
          {/each}
        </select>
        <button class="btn" type="submit" disabled={busy !== '' || !isEmail(removeEmail)}>
          {busy === 'remove' ? 'Removing...' : 'Remove'}
        </button>
      </form>
    {/if}

    <h3>Waiting for their first login</h3>
    {#if invites.length}
      <ul class="people">
        {#each invites as invite (invite.id)}
          <li>
            <span>
              {invite.email}
              <span class="meta">{invite.role_name}{invite.granted_by ? ` · from ${invite.granted_by}` : ''} · {new Date(invite.created_at).toLocaleDateString()}</span>
            </span>
            <button class="btn" disabled={busy !== ''} on:click={() => set(invite.email, invite.role_id, false, `invite-${invite.id}`)}>
              {busy === `invite-${invite.id}` ? 'Removing...' : 'Remove'}
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="note">Nobody is waiting.</p>
    {/if}
  {/if}
</div>

<style>
  .give {
    max-width: 640px;
  }

  h2 {
    margin: 0 0 6px 0;
    font-size: var(--font-size-xl);
  }

  h3 {
    margin: 24px 0 8px 0;
    font-size: var(--font-size-md);
    color: var(--ui-text-muted);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
  }

  input[type="email"] {
    flex: 1 1 220px;
    min-width: 0;
    padding: 8px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    font-size: var(--font-size-md);
  }

  select {
    padding: 8px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    font-size: var(--font-size-md);
    background: var(--ui-surface);
    color: var(--ui-text);
  }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 18px;
    border: 2px solid transparent;
    border-radius: 10px;
    font-family: Phantom Sans, sans-serif;
    font-size: var(--font-size-base);
    font-weight: bold;
    line-height: 1.2;
    white-space: nowrap;
    cursor: pointer;
    text-decoration: none;
    transition: background 0.15s ease-in-out, border-color 0.15s ease-in-out, color 0.15s ease-in-out, transform 0.1s ease-in-out;
    -webkit-tap-highlight-color: transparent;
  }

  .btn:active:not(:disabled) {
    transform: translateY(1px);
  }

  .btn:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .btn {
    background: transparent;
    border-color: var(--ui-border);
    color: var(--ui-text);
  }

  .btn:hover:not(:disabled) {
    background: var(--ui-hover);
  }

  .btn.primary {
    background: var(--btn-red);
    border-color: transparent;
    color: var(--on-red);
  }

  .btn.primary:hover:not(:disabled) {
    background: var(--btn-red-hover);
  }

  .people .btn {
    min-height: 32px;
    padding: 0 12px;
    font-size: var(--font-size-md);
    border-radius: 8px;
  }

  .people {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
  }

  .people li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    font-size: var(--font-size-md);
    padding: 8px 0;
    border-bottom: 1px solid var(--ui-border-soft);
    word-break: break-all;
  }

  .meta {
    display: block;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  .note {
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
    margin: 4px 0;
  }

  .result {
    margin: 12px 0 0 0;
    font-size: var(--font-size-sm);
    color: var(--ui-success);
  }

  .result.error {
    color: var(--ui-danger);
  }
</style>
