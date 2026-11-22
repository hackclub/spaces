<script>
  import { createEventDispatcher, onMount } from 'svelte';
  import { API_BASE } from '../config.js';
  import { confirmAction, requestOrThrow } from './confirm.js';

  export let user;
  export let me;

  const dispatch = createEventDispatcher();
  const can = (permission) => Boolean(me?.is_superadmin || me?.permissions?.includes(permission));

  let maxSpaces = user.max_spaces;
  let maxRunning = user.max_running;
  let busy = '';
  let message = '';
  let error = '';
  let allRoles = [];
  let chosenRoles = new Set((user.roles ?? []).map((role) => role.id));

  $: isSelf = me?.email === user.email;
  $: isStaff = user.is_superadmin || (user.roles ?? []).some((role) => role.staff);
  $: canManage = me?.is_superadmin || !isStaff;
  $: currentRoleIds = (user.roles ?? []).map((role) => role.id);
  $: rolesChanged = chosenRoles.size !== currentRoleIds.length || currentRoleIds.some((id) => !chosenRoles.has(id));
  $: grantable = me?.is_superadmin ? [] : (me?.grantable_roles ?? []);
  $: hasActions = can('users.sign_out') || (can('users.stop_spaces') && user.runningCount > 0) || (can('spaces.view') && user.spaceCount > 0);

  onMount(async () => {
    if (!me?.is_superadmin) return;
    try {
      const response = await fetch(`${API_BASE}/admin/roles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include'
      });
      const data = await response.json();
      if (response.ok) allRoles = data.data.roles;
    } catch (err) {
      console.error('Failed to load roles:', err);
    }
  });

  function toggleRole(id) {
    if (chosenRoles.has(id)) chosenRoles.delete(id);
    else chosenRoles.add(id);
    chosenRoles = chosenRoles;
  }

  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

  function request(path, body) {
    return requestOrThrow(`${API_BASE}/admin/users/${user.id}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }, 'Something went wrong.');
  }

  function applyResult(path, data) {
    message = data.message || 'Saved.';
    if (data.data) user = { ...user, ...data.data };
    if (path === 'roles') chosenRoles = new Set((user.roles ?? []).map((role) => role.id));
    dispatch('changed');
    if (path === 'delete') dispatch('close');
  }

  async function act(name, path, body = {}, prompt = null) {
    message = '';
    error = '';
    if (prompt) {
      let data;
      const done = await confirmAction({
        ...prompt,
        action: async () => {
          busy = name;
          try {
            data = await request(path, body);
          } finally {
            busy = '';
          }
        }
      });
      if (done) applyResult(path, data);
      return;
    }
    busy = name;
    try {
      applyResult(path, await request(path, body));
    } catch (err) {
      error = err.message;
    } finally {
      busy = '';
    }
  }

  const PROMPTS = {
    removeSuperadmin: () => ({
      title: `Remove superadmin from ${user.username}?`,
      message: "They lose every permission that comes from being a superadmin, including managing roles and other superadmins. Any roles they have still apply.",
      confirmLabel: 'Remove superadmin',
      busyLabel: 'Removing…'
    }),
    makeSuperadmin: () => ({
      title: `Make ${user.username} a superadmin?`,
      message: "They'll get every permission, including managing roles and other superadmins, and can see and change everything in this panel.",
      confirmLabel: 'Make superadmin',
      busyLabel: 'Saving…'
    }),
    signOut: () => ({
      title: `Sign ${user.username} out everywhere?`,
      message: "Every login on every device ends, so they'll have to log in again. Their running spaces keep running.",
      confirmLabel: 'Sign out everywhere',
      busyLabel: 'Signing out…'
    }),
    stop: () => ({
      title: `Stop ${user.username}'s running spaces?`,
      message: `${plural(user.runningCount, 'space')} ${user.runningCount === 1 ? 'stops' : 'stop'} now. Their files are kept, and they can start them again.`,
      warning: "Anything they haven't saved in those spaces is lost.",
      confirmLabel: 'Stop spaces',
      busyLabel: 'Stopping…'
    }),
    remove: () => ({
      icon: 'trash',
      title: `Delete ${user.username}?`,
      subtitle: `${user.email} · ID ${user.id}`,
      message: user.spaceCount === 0
        ? "This deletes the account. They don't have any spaces. It can't be undone."
        : `This deletes the account and ${user.spaceCount === 1 ? 'their space' : `all ${user.spaceCount} of their spaces`}, including their files. It can't be undone.`,
      warning: user.runningCount ? `${plural(user.runningCount, 'space')} ${user.runningCount === 1 ? 'is' : 'are'} running and will be shut down.` : '',
      confirmLabel: 'Delete user',
      busyLabel: 'Deleting…'
    })
  };

  function close() {
    dispatch('close');
  }
</script>

<svelte:window on:keydown={(e) => e.key === 'Escape' && close()} />

<div class="overlay" role="presentation" on:click|self={close}>
  <div class="modal" role="dialog" aria-modal="true" aria-label="Manage {user.username}">
    <div class="modal-header">
      <div>
        <h2>{user.username}</h2>
        <p class="sub">{user.email} · ID {user.id}</p>
      </div>
      <button class="close-btn" on:click={close} aria-label="Close">×</button>
    </div>

    <div class="badges">
      {#if user.is_superadmin}<span class="badge strong">Superadmin</span>{/if}
      {#each user.roles ?? [] as role}<span class="badge strong">{role.name}</span>{/each}
      {#if user.club_leader}<span class="badge">Club leader</span>{:else if user.in_club}<span class="badge">Club member</span>{/if}
      <span class="badge">{user.hackclub_linked ? `Hack Club: ${user.hackclub_verification_status || 'linked'}` : 'No Hack Club account'}</span>
      {#if user.has_password}<span class="badge">Club password login</span>{/if}
      {#if user.beta_access}<span class="badge">Beta tester</span>{/if}
      <span class="badge">{user.spaceCount} space{user.spaceCount === 1 ? '' : 's'}{user.runningCount ? `, ${user.runningCount} running` : ''}</span>
    </div>

    {#if !canManage}
      <p class="note">Only superadmins can manage people with roles.</p>
    {:else}
      {#if can('users.limits')}
        <section>
          <h3>Limits</h3>
          <div class="row bottom">
            <label class="limit">
              Spaces they can have
              <input type="number" min="0" max="100" bind:value={maxSpaces} />
            </label>
            <label class="limit">
              Running at once
              <input type="number" min="0" max="10" bind:value={maxRunning} />
            </label>
            <button class="btn" disabled={busy !== '' || (maxSpaces === user.max_spaces && maxRunning === user.max_running)} on:click={() => act('limits', 'update', { max_spaces: Number(maxSpaces), max_running: Number(maxRunning) })}>
              {busy === 'limits' ? 'Saving...' : 'Save'}
            </button>
          </div>
        </section>
      {/if}

      {#if me?.is_superadmin}
        <section>
          <h3>Roles</h3>
          {#if allRoles.length}
            <div class="role-list">
              {#each allRoles as role}
                <label class="role-option">
                  <input type="checkbox" checked={chosenRoles.has(role.id)} on:change={() => toggleRole(role.id)} />
                  <span>
                    <strong>{role.name}</strong>
                    {#if role.description}<span class="role-desc">{role.description}</span>{/if}
                  </span>
                </label>
              {/each}
            </div>
            <button class="btn" disabled={busy !== '' || !rolesChanged} on:click={() => act('roles', 'roles', { roleIds: [...chosenRoles] })}>
              {busy === 'roles' ? 'Saving...' : 'Save roles'}
            </button>
          {:else}
            <p class="note">Loading roles...</p>
          {/if}
        </section>

        <section>
          <h3>Superadmin</h3>
          {#if isSelf}
            <p class="note">You can't change your own superadmin.</p>
          {:else if user.is_superadmin}
            <p class="note">Superadmins have every permission and manage roles. Their roles above still apply if superadmin is removed.</p>
            <button class="btn" disabled={busy !== ''} on:click={() => act('superadmin', 'superadmin', { is_superadmin: false }, PROMPTS.removeSuperadmin())}>Remove superadmin</button>
          {:else}
            <button class="btn" disabled={busy !== ''} on:click={() => act('superadmin', 'superadmin', { is_superadmin: true }, PROMPTS.makeSuperadmin())}>Make superadmin</button>
          {/if}
        </section>
      {/if}

      {#if grantable.length && !isSelf}
        <section>
          <h3>Roles you can give</h3>
          {#each grantable as role (role.id)}
            {@const has = (user.roles ?? []).some((existing) => existing.id === role.id)}
            <div class="row grant">
              <span class="grant-name">
                <strong>{role.name}</strong>
                {#if role.description}<span class="role-desc">{role.description}</span>{/if}
              </span>
              <button class="btn" disabled={busy !== ''} on:click={() => act(`grant-${role.id}`, 'grant-role', { roleId: role.id, granted: !has })}>
                {busy === `grant-${role.id}` ? 'Saving...' : has ? 'Remove' : 'Give'}
              </button>
            </div>
          {/each}
        </section>
      {/if}

      {#if can('beta.manage')}
        <section>
          <h3>Beta</h3>
          <p class="note">
            {user.is_superadmin
              ? 'Superadmins always see beta space types.'
              : user.beta_access
                ? 'They can see and create beta space types. Removing access keeps their existing beta spaces working.'
                : "They can't see beta space types."}
          </p>
          {#if !user.is_superadmin}
            <button class="btn" disabled={busy !== ''} on:click={() => act('beta', 'beta', { beta_access: !user.beta_access })}>
              {busy === 'beta' ? 'Saving...' : user.beta_access ? 'Remove beta access' : 'Give beta access'}
            </button>
          {/if}
        </section>
      {/if}

      {#if hasActions}
        <section>
          <h3>Actions</h3>
          <div class="row">
            {#if can('spaces.view') && user.spaceCount > 0}
              <button class="btn" on:click={() => dispatch('showspaces', user)}>Show their spaces</button>
            {/if}
            {#if can('users.sign_out')}
              <button class="btn" disabled={busy !== ''} on:click={() => act('signout', 'sign-out', {}, PROMPTS.signOut())}>
                {busy === 'signout' ? 'Signing out...' : 'Sign out everywhere'}
              </button>
            {/if}
            {#if can('users.stop_spaces') && user.runningCount > 0}
              <button class="btn" disabled={busy !== ''} on:click={() => act('stop', 'stop-spaces', {}, PROMPTS.stop())}>
                {busy === 'stop' ? 'Stopping...' : 'Stop running spaces'}
              </button>
            {/if}
          </div>
        </section>
      {/if}

      {#if can('users.delete') && !isSelf && !user.is_superadmin}
        <section class="danger">
          <h3>Delete</h3>
          <p class="note">Deletes the account and all {user.spaceCount} of their spaces, including their files. This can't be undone.</p>
          <button class="delete-btn" disabled={busy !== ''} on:click={() => act('delete', 'delete', {}, PROMPTS.remove())}>
            {busy === 'delete' ? 'Deleting...' : 'Delete user'}
          </button>
        </section>
      {/if}
    {/if}

    {#if message}<p class="result">{message}</p>{/if}
    {#if error}<p class="result error">{error}</p>{/if}
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.4);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    z-index: 1000;
  }

  .modal {
    background: var(--ui-surface);
    color: var(--ui-text);
    border-radius: 8px;
    padding: 20px;
    width: 100%;
    max-width: 520px;
    max-height: 90vh;
    overflow-y: auto;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
  }

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
  }

  h2 {
    margin: 0;
    font-size: 20px;
  }

  h3 {
    margin: 0 0 8px 0;
    font-size: 14px;
    color: var(--ui-text-muted);
  }

  .sub {
    margin: 4px 0 0 0;
    font-size: 13px;
    color: var(--ui-text-muted);
    word-break: break-all;
  }

  .btn,
  .delete-btn,
  .close-btn {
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

  .btn:active:not(:disabled),
  .delete-btn:active:not(:disabled),
  .close-btn:active:not(:disabled) {
    transform: translateY(1px);
  }

  .btn:focus-visible,
  .delete-btn:focus-visible,
  .close-btn:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .btn:disabled,
  .delete-btn:disabled,
  .close-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .close-btn {
    width: 40px;
    height: 40px;
    min-height: 40px;
    padding: 0;
    flex-shrink: 0;
    background: transparent;
    border-color: transparent;
    color: var(--ui-text-muted);
    font-size: 24px;
    line-height: 1;
  }

  .close-btn:hover:not(:disabled) {
    background: var(--ui-hover);
    color: var(--ui-text);
  }

  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 14px 0 4px;
  }

  .badge {
    font-size: 12px;
    padding: 3px 8px;
    border-radius: 4px;
    background: var(--ui-surface-alt);
  }

  .badge.strong {
    background: var(--ui-accent);
    color: #fff;
  }

  section {
    margin-top: 18px;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }

  .row.bottom {
    align-items: flex-end;
  }

  .limit {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
  }

  input[type="number"] {
    width: 70px;
    padding: 6px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
  }

  .btn {
    background: transparent;
    border-color: var(--ui-border);
    color: var(--ui-text);
  }

  .btn:hover:not(:disabled) {
    background: var(--ui-hover);
  }

  .delete-btn {
    background: var(--red);
    border-color: transparent;
    color: var(--ui-on-accent);
  }

  .delete-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--red) 86%, var(--black));
  }

  .grant .btn {
    min-height: 32px;
    padding: 0 12px;
    font-size: 14px;
    border-radius: 8px;
  }

  .role-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-bottom: 10px;
  }

  .role-option {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    font-size: 13px;
    cursor: pointer;
  }

  .role-desc {
    display: block;
    color: var(--ui-text-muted);
  }

  .grant {
    justify-content: space-between;
    font-size: 13px;
    padding: 4px 0;
  }

  .grant-name {
    min-width: 0;
  }

  .danger {
    border-top: 1px solid var(--ui-border-soft);
    padding-top: 14px;
  }

  .note {
    font-size: 13px;
    color: var(--ui-text-muted);
    margin: 0 0 8px 0;
  }

  .result {
    margin: 16px 0 0 0;
    font-size: 13px;
    color: var(--ui-success);
  }

  .result.error {
    color: var(--ui-danger);
  }
</style>
