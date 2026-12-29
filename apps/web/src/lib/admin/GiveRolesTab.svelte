<script>
  import { onMount } from 'svelte';
  import { listEveryUser, listRoleInvites, setRoleInvite } from '../api/admin.js';
  import { formatDate } from '../dates.js';
  import { userData } from '../../stores/user.svelte.js';

  let { canSeeUsers = false } = $props();
  const me = userData.user;

  let roles = $state([]);
  let invites = $state([]);
  let people = $state.raw(null);
  let peopleError = $state('');
  let loading = $state(true);
  let loadError = $state('');
  let email = $state('');
  let roleId = $state(null);
  let removeEmail = $state('');
  let removeRoleId = $state(null);
  let busy = $state('');
  let message = $state('');
  let error = $state('');

  async function load() {
    try {
      const { data } = await listRoleInvites();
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

  async function loadPeople() {
    if (!canSeeUsers) return;
    try {
      people = (await listEveryUser({ has_role: true })).data;
      peopleError = '';
    } catch (err) {
      people = null;
      peopleError = err.message;
    }
  }

  async function set(targetEmail, targetRoleId, granted, key) {
    busy = key;
    message = '';
    error = '';
    try {
      const result = await setRoleInvite({ email: targetEmail, roleId: targetRoleId, granted });
      invites = result.data.invites;
      message = result.message;
      if (key === 'give') email = '';
      if (key === 'remove') removeEmail = '';
      loadPeople();
    } catch (err) {
      error = err.message;
    } finally {
      busy = '';
    }
  }

  const isEmail = (value) => value.trim().length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

  let givableIds = $derived(new Set(roles.map((role) => role.id)));
  let holders = $derived(
    (people ?? [])
      .filter((user) => user.email !== me?.email)
      .flatMap((user) => (user.roles ?? []).filter((role) => givableIds.has(role.id)).map((role) => ({ user, role }))),
  );

  onMount(() => {
    load();
    loadPeople();
  });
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
    <p class="note">
      Works whether or not they've signed in to Spaces before. If nobody uses the email yet, they get the role the first
      time they sign in with it.
    </p>
    <form
      class="row"
      onsubmit={(event) => {
        event.preventDefault();
        set(email.trim(), roleId, true, 'give');
      }}
    >
      <input type="email" bind:value={email} placeholder="their@email.com" aria-label="Email" autocomplete="off" />
      <select bind:value={roleId} aria-label="Role">
        {#each roles as role (role.id)}
          <option value={role.id}>{role.name}</option>
        {/each}
      </select>
      <button class="btn btn-primary" type="submit" disabled={busy !== '' || !isEmail(email)}>
        {busy === 'give' ? 'Giving...' : 'Give'}
      </button>
    </form>
    {#if message}<p class="result" role="status">{message}</p>{/if}
    {#if error}<p class="result error" role="alert">{error}</p>{/if}

    {#if canSeeUsers && !peopleError}
      <h3>People with these roles</h3>
      {#if !people}
        <p class="note" role="status">Loading people...</p>
      {:else if holders.length}
        <ul class="people">
          {#each holders as { user, role } (`${user.id}-${role.id}`)}
            <li>
              <span>
                {user.username}
                <span class="meta">{role.name} · {user.email}</span>
              </span>
              <button
                class="btn btn-secondary btn-sm"
                disabled={busy !== ''}
                onclick={() => set(user.email, role.id, false, `user-${user.id}-${role.id}`)}
              >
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
      {#if peopleError}
        <p class="result error" role="alert">Couldn't load who has these roles: {peopleError}</p>
      {/if}
      <form
        class="row"
        onsubmit={(event) => {
          event.preventDefault();
          set(removeEmail.trim(), removeRoleId, false, 'remove');
        }}
      >
        <input
          type="email"
          bind:value={removeEmail}
          placeholder="their@email.com"
          aria-label="Email to take a role from"
          autocomplete="off"
        />
        <select bind:value={removeRoleId} aria-label="Role to take away">
          {#each roles as role (role.id)}
            <option value={role.id}>{role.name}</option>
          {/each}
        </select>
        <button class="btn btn-secondary" type="submit" disabled={busy !== '' || !isEmail(removeEmail)}>
          {busy === 'remove' ? 'Removing...' : 'Remove'}
        </button>
      </form>
    {/if}

    <h3>Waiting for their first sign-in</h3>
    {#if invites.length}
      <ul class="people">
        {#each invites as invite (invite.id)}
          <li>
            <span>
              {invite.email}
              <span class="meta">
                {invite.role_name}{invite.granted_by ? ` · from ${invite.granted_by}` : ''} · {formatDate(
                  invite.created_at,
                )}
              </span>
            </span>
            <button
              class="btn btn-secondary btn-sm"
              disabled={busy !== ''}
              onclick={() => set(invite.email, invite.role_id, false, `invite-${invite.id}`)}
            >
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

  input[type='email'] {
    flex: 1 1 220px;
    min-width: 0;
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
