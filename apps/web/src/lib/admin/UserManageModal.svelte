<script>
  import { confirmAction } from '../confirm.svelte.js';
  import Modal from '../components/Modal.svelte';
  import { getTimeline, manageUser } from '../api/admin.js';
  import { formatBytes } from '../bytes.js';
  import { formatDateTime } from '../dates.js';
  import NotesPanel from './NotesPanel.svelte';
  import PersonTabs from './PersonTabs.svelte';
  import TimelinePanel from './TimelinePanel.svelte';
  import { PersonNotes } from './person-notes.svelte.js';
  import { Timeline } from './timeline.svelte.js';

  let { user = $bindable(), me, onchanged, onclose, onopenroles, onshowspaces, onmoderate } = $props();
  const can = (permission) => Boolean(me?.is_superadmin || me?.permissions?.includes(permission));

  let maxSpaces = $state(user.max_spaces);
  let maxRunning = $state(user.max_running);
  let maxStorage = $state(user.max_storage_gb);
  let limitsChanged = $derived(
    maxSpaces !== user.max_spaces || maxRunning !== user.max_running || maxStorage !== user.max_storage_gb,
  );
  let suspendReason = $state('');
  let busy = $state('');
  let result = $state(null);

  const SECTIONS = {
    limits: 'limits',
    superadmin: 'superadmin',
    beta: 'beta',
    signout: 'actions',
    stop: 'actions',
    suspend: 'suspend',
    unsuspend: 'suspend',
    delete: 'delete',
  };

  let isSelf = $derived(me?.email === user.email);
  let isStaff = $derived(user.is_superadmin || (user.roles ?? []).some((role) => role.staff));
  let canManage = $derived(me?.is_superadmin || !isStaff);
  let canSuspend = $derived(can('users.suspend') && !isSelf && !user.is_superadmin);
  let canGiveRoles = $derived(!me?.is_superadmin && (me?.grantable_roles ?? []).length > 0 && !isSelf);
  const uid = $props.id();
  const panelId = `manage-panel-${uid}`;
  const notes = canManage ? new PersonNotes(user.id) : null;
  const timeline = new Timeline((query) => getTimeline(user.id, query));
  notes?.load();
  let tab = $state('account');
  let panel = $state();
  let panelHeight = $state(0);
  let tabs = $derived([
    { key: 'account', label: 'Account' },
    { key: 'notes', label: 'Notes', count: notes?.items?.length },
    { key: 'timeline', label: 'Timeline' },
  ]);

  function selectTab(key) {
    panelHeight = Math.max(panelHeight, panel?.offsetHeight ?? 0);
    tab = key;
    if (key === 'timeline') timeline.load();
  }

  export function refresh() {
    notes?.load();
    if (tab === 'timeline') timeline.load();
  }

  let hasActions = $derived(
    can('users.sign_out') ||
      (can('users.stop_spaces') && user.runningCount > 0) ||
      (can('spaces.view') && user.spaceCount > 0),
  );

  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

  function applyResult(name, path, data) {
    result = { section: SECTIONS[name], text: data.message || 'Saved.', error: false };
    if (data.data) user = { ...user, ...data.data };
    onchanged?.();
    if (path === 'delete') onclose?.();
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
        },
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
      message:
        'They lose every permission that comes from being a superadmin, including managing roles and other superadmins. Any roles they have still apply.',
      confirmLabel: 'Remove superadmin',
      busyLabel: 'Removing…',
    }),
    makeSuperadmin: () => ({
      title: `Make ${user.username} a superadmin?`,
      message:
        "They'll get every permission, including managing roles and other superadmins, and can see and change everything in this panel.",
      confirmLabel: 'Make superadmin',
      busyLabel: 'Saving…',
    }),
    signOut: () => ({
      title: `Sign ${user.username} out everywhere?`,
      message:
        "They're signed out on every device and have to sign in again, and any MCP tokens they have are revoked. Their running spaces keep running.",
      confirmLabel: 'Sign out everywhere',
      busyLabel: 'Signing out…',
    }),
    stop: () => ({
      title: `Stop ${user.username}'s running spaces?`,
      message: `${plural(user.runningCount, 'space')} ${user.runningCount === 1 ? 'stops' : 'stop'} now. Their files are kept, and they can start them again.`,
      warning: "Anything they haven't saved in those spaces is lost.",
      confirmLabel: 'Stop spaces',
      busyLabel: 'Stopping…',
    }),
    suspend: () => ({
      title: `Suspend ${user.username}?`,
      subtitle: `${user.email} · ID ${user.id}`,
      message:
        "They're signed out everywhere, their running spaces stop, and they can't sign in or make another account until you lift this. Their spaces and files are kept.",
      warning: user.runningCount ? "Anything they haven't saved in their running spaces is lost." : '',
      confirmLabel: 'Suspend account',
      busyLabel: 'Suspending…',
    }),
    unsuspend: () => ({
      title: `Lift ${user.username}'s suspension?`,
      subtitle: `${user.email} · ID ${user.id}`,
      message: 'They can sign in and use their spaces again. Spaces you locked stay locked.',
      confirmLabel: 'Lift suspension',
      busyLabel: 'Lifting…',
    }),
    remove: () => ({
      icon: 'trash',
      title: `Delete ${user.username}?`,
      subtitle: `${user.email} · ID ${user.id}`,
      message:
        user.spaceCount === 0
          ? "This deletes the account. They don't have any spaces. It can't be undone."
          : `This deletes the account and ${user.spaceCount === 1 ? 'their space' : `all ${user.spaceCount} of their spaces`}, including their files. It can't be undone.`,
      warning: [
        user.runningCount
          ? `${plural(user.runningCount, 'space')} ${user.runningCount === 1 ? 'is' : 'are'} running and will be shut down.`
          : '',
        user.suspended_at ? "They're suspended, so they still can't sign up again afterwards." : '',
      ]
        .filter(Boolean)
        .join(' '),
      confirmLabel: 'Delete user',
      busyLabel: 'Deleting…',
    }),
  };

  function suspend() {
    const reason = suspendReason.trim();
    if (!reason) {
      result = { section: 'suspend', text: 'Give a reason. Only staff see it.', error: true };
      return;
    }
    act('suspend', 'suspend', { reason }, PROMPTS.suspend());
  }

  function close() {
    onclose?.();
  }
</script>

<Modal label="Manage {user.username}" busy={busy !== ''} onclose={close}>
  {#snippet title()}
    {user.username}
  {/snippet}
  {#snippet sub()}
    {user.email} · ID {user.id}
  {/snippet}

  <div class="badges">
    {#if user.suspended_at}<span class="badge suspended">Suspended</span>{/if}
    {#if user.is_superadmin}<span class="badge strong">Superadmin</span>{/if}
    {#each user.roles ?? [] as role}<span class="badge strong">{role.name}</span>{/each}
    {#if user.club_leader}<span class="badge">Club leader</span>{:else if user.in_club}<span class="badge">
        Club member
      </span>{/if}
    <span class="badge">
      {user.hackclub_linked ? `Hack Club: ${user.hackclub_verification_status || 'linked'}` : 'No Hack Club account'}
    </span>
    {#if user.beta_access}<span class="badge">Beta tester</span>{/if}
    <span class="badge">
      {user.spaceCount} space{user.spaceCount === 1 ? '' : 's'}{user.runningCount
        ? `, ${user.runningCount} running`
        : ''}, {formatBytes(user.storageBytes)}
    </span>
  </div>

  {#if !canManage}
    <p class="note">Only superadmins can manage people with roles.</p>
  {:else}
    <PersonTabs {tabs} active={tab} {panelId} onselect={selectTab} />
    <div
      class="panel"
      id={panelId}
      role="tabpanel"
      aria-labelledby="{panelId}-{tab}"
      bind:this={panel}
      style:min-height="{panelHeight}px"
    >
      {#if tab === 'account'}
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
                <label class="limit">
                  Storage (GB)
                  <input type="number" min="1" max="1000" bind:value={maxStorage} />
                </label>
                <button
                  class="btn btn-secondary"
                  disabled={busy !== '' || !limitsChanged}
                  onclick={() =>
                    act('limits', 'update', {
                      max_spaces: Number(maxSpaces),
                      max_running: Number(maxRunning),
                      max_storage_gb: Number(maxStorage),
                    })}
                >
                  {busy === 'limits' ? 'Saving...' : 'Save'}
                </button>
              </div>
              {#if result?.section === 'limits'}<p
                  class="result"
                  class:error={result.error}
                  role={result.error ? 'alert' : 'status'}
                >
                  {result.text}
                </p>{/if}
            </div>
          {/if}

          {#if me?.is_superadmin || canGiveRoles}
            <div class="setting">
              <div class="setting-text">
                <span class="setting-name">Roles</span>
                <span class="setting-desc">{(user.roles ?? []).map((role) => role.name).join(', ') || 'No roles'}</span>
              </div>
              <button class="btn btn-link btn-sm" onclick={() => onopenroles?.()}>
                Change in {me?.is_superadmin ? 'Roles' : 'Give roles'}
              </button>
            </div>
          {/if}

          {#if me?.is_superadmin}
            <div class="setting">
              <div class="setting-text">
                <span class="setting-name" id="superadmin-label">Superadmin</span>
                <span class="setting-desc">
                  {isSelf
                    ? "You can't change your own superadmin."
                    : 'Every permission, including managing roles. Their roles still apply if this is turned off.'}
                </span>
              </div>
              <button
                class="switch"
                role="switch"
                aria-checked={Boolean(user.is_superadmin)}
                aria-labelledby="superadmin-label"
                disabled={busy !== '' || isSelf}
                onclick={() =>
                  act(
                    'superadmin',
                    'superadmin',
                    { is_superadmin: !user.is_superadmin },
                    user.is_superadmin ? PROMPTS.removeSuperadmin() : PROMPTS.makeSuperadmin(),
                  )}
              ></button>
              {#if result?.section === 'superadmin'}<p
                  class="result"
                  class:error={result.error}
                  role={result.error ? 'alert' : 'status'}
                >
                  {result.text}
                </p>{/if}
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
                onclick={() => act('beta', 'beta', { beta_access: !user.beta_access })}
              ></button>
              {#if result?.section === 'beta'}<p
                  class="result"
                  class:error={result.error}
                  role={result.error ? 'alert' : 'status'}
                >
                  {result.text}
                </p>{/if}
            </div>
          {/if}
        </div>

        {#if hasActions}
          <div class="row actions">
            {#if can('spaces.view') && user.spaceCount > 0}
              <button class="btn btn-secondary" onclick={() => onshowspaces?.(user)}>Show their spaces</button>
            {/if}
            {#if can('users.sign_out')}
              <button
                class="btn btn-secondary"
                disabled={busy !== ''}
                onclick={() => act('signout', 'sign-out', {}, PROMPTS.signOut())}
              >
                {busy === 'signout' ? 'Signing out...' : 'Sign out everywhere'}
              </button>
            {/if}
            {#if can('users.stop_spaces') && user.runningCount > 0}
              <button
                class="btn btn-secondary"
                disabled={busy !== ''}
                onclick={() => act('stop', 'stop-spaces', {}, PROMPTS.stop())}
              >
                {busy === 'stop' ? 'Stopping...' : 'Stop running spaces'}
              </button>
            {/if}
          </div>
          {#if result?.section === 'actions'}<p
              class="result"
              class:error={result.error}
              role={result.error ? 'alert' : 'status'}
            >
              {result.text}
            </p>{/if}
        {/if}

        {#if canSuspend}
          <div class="suspension">
            <span class="setting-text">
              <span class="setting-name">{user.suspended_at ? 'Suspended' : 'Suspend account'}</span>
              <span class="setting-desc">
                {#if user.suspended_at}
                  Since {formatDateTime(user.suspended_at)}{user.suspended_reason ? `: ${user.suspended_reason}` : ''}
                {:else}
                  Signs them out, stops their spaces and refuses new sign-ins. Their files are kept.
                {/if}
              </span>
            </span>
            {#if user.suspended_at}
              <button
                class="btn btn-secondary"
                disabled={busy !== ''}
                onclick={() => act('unsuspend', 'unsuspend', {}, PROMPTS.unsuspend())}
              >
                {busy === 'unsuspend' ? 'Lifting...' : 'Lift suspension'}
              </button>
            {:else}
              <div class="suspend-form">
                <input
                  type="text"
                  aria-label="Reason for suspending"
                  placeholder="Reason (only staff see this)"
                  bind:value={suspendReason}
                  maxlength="1000"
                />
                <button class="btn btn-warning" disabled={busy !== ''} onclick={suspend}>
                  {busy === 'suspend' ? 'Suspending...' : 'Suspend'}
                </button>
              </div>
            {/if}
            {#if result?.section === 'suspend'}<p
                class="result"
                class:error={result.error}
                role={result.error ? 'alert' : 'status'}
              >
                {result.text}
              </p>{/if}
          </div>
        {/if}

        {#if can('users.delete') && !isSelf && !user.is_superadmin}
          <div class="danger">
            <span class="setting-text">
              <span class="setting-name">Delete account</span>
              <span class="setting-desc">
                With {user.spaceCount === 1 ? 'their space' : `all ${user.spaceCount} of their spaces`} and files. Can't be
                undone.
              </span>
            </span>
            <button
              class="btn btn-danger"
              disabled={busy !== ''}
              onclick={() => act('delete', 'delete', {}, PROMPTS.remove())}
            >
              {busy === 'delete' ? 'Deleting...' : 'Delete user'}
            </button>
          </div>
        {/if}
      {:else if tab === 'notes'}
        <NotesPanel {notes} />
      {:else if tab === 'timeline'}
        <TimelinePanel {timeline} {onmoderate} />
      {/if}
    </div>
  {/if}
</Modal>

<style>
  .switch:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: 2px;
  }

  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0 0 4px;
  }

  .badge {
    font-size: var(--font-size-xs);
    padding: 3px 8px;
    border-radius: 4px;
    background: var(--ui-surface-alt);
  }

  .badge.strong {
    background: var(--btn-blue);
    color: var(--on-blue);
  }

  .badge.suspended {
    background: color-mix(in srgb, var(--red) 15%, transparent);
  }

  .suspension {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    margin-top: 16px;
    padding-top: 14px;
    border-top: 1px solid var(--ui-border);
  }

  .suspend-form {
    display: flex;
    flex: 1 1 100%;
    gap: 8px;
  }

  .suspend-form input {
    flex: 1;
    min-width: 0;
  }

  .panel {
    padding-top: 14px;
  }

  .settings {
    margin-top: -14px;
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

  input[type='number'] {
    width: 72px;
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

  .switch[aria-checked='true'] {
    background: var(--ui-accent);
  }

  .switch[aria-checked='true']::after {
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

  .danger {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    margin: 16px 0 calc(-1 * var(--dialog-padding));
    padding: 14px 0 var(--dialog-padding);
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
