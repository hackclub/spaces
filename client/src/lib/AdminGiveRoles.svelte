<script>
  import { onMount } from 'svelte';
  import { API_BASE } from '../config.js';

  let roles = [];
  let invites = [];
  let loading = true;
  let loadError = '';
  let email = '';
  let roleId = null;
  let busy = '';
  let message = '';
  let error = '';

  async function api(path, body = {}) {
    const response = await fetch(`${API_BASE}/admin/role-invites${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Something went wrong.');
    return data;
  }

  async function load() {
    try {
      const { data } = await api('');
      roles = data.roles;
      invites = data.invites;
      if (roleId === null && roles.length) roleId = roles[0].id;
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
      const result = await api('/set', { email: targetEmail, roleId: targetRoleId, granted });
      invites = result.data.invites;
      message = result.message;
      if (key === 'give' || key === 'remove') email = '';
    } catch (err) {
      error = err.message;
    } finally {
      busy = '';
    }
  }

  $: validEmail = email.trim().length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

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
      <button class="btn primary" type="submit" disabled={busy !== '' || !validEmail}>
        {busy === 'give' ? 'Giving...' : 'Give'}
      </button>
      <button class="btn" type="button" disabled={busy !== '' || !validEmail} on:click={() => set(email.trim(), roleId, false, 'remove')}>
        {busy === 'remove' ? 'Removing...' : 'Remove'}
      </button>
    </form>
    {#if message}<p class="result">{message}</p>{/if}
    {#if error}<p class="result error">{error}</p>{/if}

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
    font-size: 18px;
  }

  h3 {
    margin: 24px 0 8px 0;
    font-size: 14px;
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
    font-size: 14px;
  }

  select {
    padding: 8px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    font-size: 14px;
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
    font-size: 15px;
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
    background: var(--red);
    border-color: transparent;
    color: var(--ui-on-accent);
  }

  .btn.primary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--red) 86%, var(--black));
  }

  .people .btn {
    min-height: 32px;
    padding: 0 12px;
    font-size: 14px;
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
    font-size: 14px;
    padding: 8px 0;
    border-bottom: 1px solid var(--ui-border-soft);
    word-break: break-all;
  }

  .meta {
    display: block;
    font-size: 12px;
    color: var(--ui-text-muted);
  }

  .note {
    font-size: 13px;
    color: var(--ui-text-muted);
    margin: 4px 0;
  }

  .result {
    margin: 12px 0 0 0;
    font-size: 13px;
    color: var(--ui-success);
  }

  .result.error {
    color: var(--ui-danger);
  }
</style>
