<script>
  import { createEventDispatcher } from 'svelte';
  import { confirmAction } from '../confirm.js';
  import Modal from '../components/Modal.svelte';
  import { manageUser } from '../api/admin.js';

  export let user;
  export let me;

  const dispatch = createEventDispatcher();
  const can = (permission) => Boolean(me?.is_superadmin || me?.permissions?.includes(permission));

  let maxSpaces = user.max_spaces;
  let maxRunning = user.max_running;
  let busy = '';
  let result = null;

  const SECTIONS = { limits: 'limits', superadmin: 'superadmin', beta: 'beta', signout: 'actions', stop: 'actions', delete: 'delete' };

  $: isSelf = me?.email === user.email;
  $: isStaff = user.is_superadmin || (user.roles ?? []).some((role) => role.staff);
  $: canManage = me?.is_superadmin || !isStaff;
  $: canGiveRoles = !me?.is_superadmin && (me?.grantable_roles ?? []).length > 0 && !isSelf;
  $: hasActions = can('users.sign_out') || (can('users.stop_spaces') && user.runningCount > 0) || (can('spaces.view') && user.spaceCount > 0);

  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

  function applyResult(name, path, data) {
    result = { section: SECTIONS[name], text: data.message || 'Saved.', error: false };
    if (data.data) user = { ...user, ...data.data };
    dispatch('changed');
    if (path === 'delete') dispatch('close');
  }

  async function act(name, path, body = {}, prompt = null) {
    result = null;
    if (prompt) {
      let data;
      const done = await confirmAction({
        ...prompt,
        action: async () => {
          busy = name;
          try {
            data = await manageUser(user.id, path, body);
          } finally {
            busy = '';
          }
        }
      });
      if (done) applyResult(name, path, data);
      return;
    }
    busy = name;
    try {
      applyResult(name, path, await manageUser(user.id, path, body));
    } catch (err) {
      result = { section: SECTIONS[name], text: err.message, error: true };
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

<Modal label="Manage {user.username}" on:close={close}>
  <svelte:fragment slot="title">{user.username}</svelte:fragment>
  <svelte:fragment slot="sub">{user.email} · ID {user.id}</svelte:fragment>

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
    <div class="settings">
      {#if can('users.limits')}
        <div class="setting">
          <div class="setting-text">
            <span class="setting-name">Limits</span>
          </div>
          <div class="limits">
            <label class="limit">
              Spaces
              <input type="number" min="0" max="100" bind:value={maxSpaces} />
            </label>
            <label class="limit">
              Running at once
              <input type="number" min="0" max="10" bind:value={maxRunning} />
            </label>
            <button class="btn small" disabled={busy !== '' || (maxSpaces === user.max_spaces && maxRunning === user.max_running)} on:click={() => act('limits', 'update', { max_spaces: Number(maxSpaces), max_running: Number(maxRunning) })}>
              {busy === 'limits' ? 'Saving...' : 'Save'}
            </button>
          </div>
          {#if result?.section === 'limits'}<p class="result" class:error={result.error} role={result.error ? 'alert' : 'status'}>{result.text}</p>{/if}
        </div>
      {/if}

      {#if me?.is_superadmin || canGiveRoles}
        <div class="setting">
          <div class="setting-text">
            <span class="setting-name">Roles</span>
            <span class="setting-desc">{(user.roles ?? []).map((role) => role.name).join(', ') || 'No roles'}</span>
          </div>
          <button class="link" on:click={() => dispatch('openroles')}>Change in {me?.is_superadmin ? 'Roles' : 'Give roles'}</button>
        </div>
      {/if}

      {#if me?.is_superadmin}
        <div class="setting">
          <div class="setting-text">
            <span class="setting-name" id="superadmin-label">Superadmin</span>
            <span class="setting-desc">
              {isSelf ? "You can't change your own superadmin." : 'Every permission, including managing roles. Their roles still apply if this is turned off.'}
            </span>
          </div>
          <button
            class="switch"
            role="switch"
            aria-checked={Boolean(user.is_superadmin)}
            aria-labelledby="superadmin-label"
            disabled={busy !== '' || isSelf}
            on:click={() => act('superadmin', 'superadmin', { is_superadmin: !user.is_superadmin }, user.is_superadmin ? PROMPTS.removeSuperadmin() : PROMPTS.makeSuperadmin())}
          ></button>
          {#if result?.section === 'superadmin'}<p class="result" class:error={result.error} role={result.error ? 'alert' : 'status'}>{result.text}</p>{/if}
        </div>
      {/if}

      {#if can('beta.manage')}
        <div class="setting">
          <div class="setting-text">
            <span class="setting-name" id="beta-label">Beta space types</span>
            <span class="setting-desc">
              {user.is_superadmin
                ? 'Superadmins always see them.'
                : user.beta_access
                  ? 'Turning this off keeps their existing beta spaces working.'
                  : 'Lets them see and create beta space types.'}
            </span>
          </div>
          <button
            class="switch"
            role="switch"
            aria-checked={Boolean(user.beta_access || user.is_superadmin)}
            aria-labelledby="beta-label"
            disabled={busy !== '' || user.is_superadmin}
            on:click={() => act('beta', 'beta', { beta_access: !user.beta_access })}
          ></button>
          {#if result?.section === 'beta'}<p class="result" class:error={result.error} role={result.error ? 'alert' : 'status'}>{result.text}</p>{/if}
        </div>
      {/if}
    </div>

    {#if hasActions}
      <div class="row actions">
        {#if can('spaces.view') && user.spaceCount > 0}
          <button class="btn small" on:click={() => dispatch('showspaces', user)}>Show their spaces</button>
        {/if}
        {#if can('users.sign_out')}
          <button class="btn small" disabled={busy !== ''} on:click={() => act('signout', 'sign-out', {}, PROMPTS.signOut())}>
            {busy === 'signout' ? 'Signing out...' : 'Sign out everywhere'}
          </button>
        {/if}
        {#if can('users.stop_spaces') && user.runningCount > 0}
          <button class="btn small" disabled={busy !== ''} on:click={() => act('stop', 'stop-spaces', {}, PROMPTS.stop())}>
            {busy === 'stop' ? 'Stopping...' : 'Stop running spaces'}
          </button>
        {/if}
      </div>
      {#if result?.section === 'actions'}<p class="result" class:error={result.error} role={result.error ? 'alert' : 'status'}>{result.text}</p>{/if}
    {/if}

    {#if can('users.delete') && !isSelf && !user.is_superadmin}
      <div class="danger">
        <span class="setting-text">
          <span class="setting-name">Delete account</span>
          <span class="setting-desc">With {user.spaceCount === 1 ? 'their space' : `all ${user.spaceCount} of their spaces`} and files. Can't be undone.</span>
        </span>
        <button class="delete-btn" disabled={busy !== ''} on:click={() => act('delete', 'delete', {}, PROMPTS.remove())}>
          {busy === 'delete' ? 'Deleting...' : 'Delete user'}
        </button>
      </div>
    {/if}
  {/if}
</Modal>

<style>
  .btn,
  .delete-btn {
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

  .btn:active:not(:disabled),
  .delete-btn:active:not(:disabled) {
    transform: translateY(1px);
  }

  .btn:focus-visible,
  .delete-btn:focus-visible,
  .switch:focus-visible,
  .link:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .btn:disabled,
  .delete-btn:disabled {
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

  .btn.small {
    min-height: 36px;
    padding: 0 14px;
    font-size: var(--font-size-md);
  }

  .delete-btn {
    flex-shrink: 0;
    background: var(--btn-red);
    border-color: transparent;
    color: var(--on-red);
  }

  .delete-btn:hover:not(:disabled) {
    background: var(--btn-red-hover);
  }

  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 14px 0 4px;
  }

  .badge {
    font-size: var(--font-size-xs);
    padding: 3px 8px;
    border-radius: 4px;
    background: var(--ui-surface-alt);
  }

  .badge.strong {
    background: var(--ui-accent);
    color: #fff;
  }

  .settings {
    margin-top: 12px;
    border-top: 1px solid var(--ui-border-soft);
  }

  .setting {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    padding: 10px 0;
    border-bottom: 1px solid var(--ui-border-soft);
  }

  .setting-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1 1 200px;
    min-width: 0;
  }

  .setting-name {
    font-size: var(--font-size-md);
    font-weight: bold;
  }

  .setting-desc {
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
  }

  .limits {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .limit {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--font-size-sm);
    color: var(--ui-text-secondary);
  }

  input[type="number"] {
    width: 64px;
    min-height: 36px;
    box-sizing: border-box;
    padding: 6px 8px;
    border: 1px solid var(--ui-border);
    border-radius: 8px;
    font-size: var(--font-size-md);
  }

  .switch {
    position: relative;
    flex-shrink: 0;
    width: 44px;
    height: 26px;
    padding: 0;
    border: none;
    border-radius: 13px;
    background: var(--ui-border);
    cursor: pointer;
    transition: background 0.15s ease-in-out;
  }

  .switch::after {
    content: '';
    position: absolute;
    top: 3px;
    left: 3px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
    transition: transform 0.15s ease-in-out;
  }

  .switch[aria-checked="true"] {
    background: var(--ui-accent);
  }

  .switch[aria-checked="true"]::after {
    transform: translateX(18px);
  }

  .switch:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }

  .actions {
    margin-top: 14px;
  }

  .actions + .result {
    margin-top: 8px;
  }

  .link {
    flex-shrink: 0;
    min-height: 32px;
    padding: 0 8px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--ui-accent);
    font-family: Phantom Sans, sans-serif;
    font-size: var(--font-size-md);
    font-weight: bold;
    cursor: pointer;
  }

  .link:hover {
    background: var(--ui-hover);
  }

  .danger {
    position: sticky;
    bottom: -20px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    margin: 16px 0 -20px;
    padding: 14px 0 20px;
    border-top: 1px solid var(--ui-border);
    background: var(--ui-surface);
  }

  .note {
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
    margin: 12px 0 0 0;
  }

  .result {
    flex-basis: 100%;
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--ui-success);
  }

  .result.error {
    color: var(--ui-danger);
  }

  @media (prefers-reduced-motion: reduce) {
    .switch,
    .switch::after {
      transition: none;
    }
  }
</style>
