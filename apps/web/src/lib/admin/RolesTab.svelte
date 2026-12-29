<script>
  import { onMount } from 'svelte';
  import { listUsers, roleAction, listRoleInvites, setRoleInvite } from '../api/admin.js';
  import { confirmAction } from '../confirm.svelte.js';
  import { formatDate } from '../dates.js';

  let { onviewas } = $props();

  const SEARCH_WAIT_MS = 300;
  const MOST_CANDIDATES = 8;

  let roles = $state([]);
  let permissions = $state([]);
  let loading = $state(true);
  let loadError = $state('');
  let selectedId = $state(null);
  let draft = $state(null);
  let members = $state([]);
  let invites = $state([]);
  let membersLoading = $state(false);
  let memberSearch = $state('');
  let found = $state.raw({ search: '', users: [], error: '' });
  let busy = $state('');
  let message = $state('');
  let error = $state('');

  async function loadRoles() {
    try {
      const { data } = await roleAction('');
      roles = data.roles;
      permissions = data.permissions;
      loadError = '';
    } catch (err) {
      loadError = err.message;
    } finally {
      loading = false;
    }
  }

  async function loadInvites() {
    try {
      invites = (await listRoleInvites()).data.invites;
    } catch (err) {
      error = err.message;
    }
  }

  async function loadMembers(roleId) {
    membersLoading = true;
    try {
      members = (await roleAction(`/${roleId}/members`)).data;
    } catch (err) {
      error = err.message;
    } finally {
      membersLoading = false;
    }
  }

  function pick(role) {
    selectedId = role.id;
    draft = {
      id: role.id,
      name: role.name,
      description: role.description ?? '',
      permissions: [...role.permissions],
      grants: [...(role.grants ?? [])],
    };
    members = [];
    memberSearch = '';
    message = '';
    error = '';
    loadMembers(role.id);
  }

  function startNew() {
    selectedId = null;
    draft = { id: null, name: '', description: '', permissions: [], grants: [] };
    members = [];
    message = '';
    error = '';
  }

  function togglePermission(key) {
    draft.permissions = draft.permissions.includes(key)
      ? draft.permissions.filter((existing) => existing !== key)
      : [...draft.permissions, key];
  }

  function toggleGrant(id) {
    draft.grants = draft.grants.includes(id)
      ? draft.grants.filter((existing) => existing !== id)
      : [...draft.grants, id];
  }

  function toggleCategory(category) {
    const keys = permissions
      .filter((permission) => permission.category === category)
      .map((permission) => permission.key);
    const allOn = keys.every((key) => draft.permissions.includes(key));
    draft.permissions = allOn
      ? draft.permissions.filter((key) => !keys.includes(key))
      : [...new Set([...draft.permissions, ...keys])];
  }

  async function run(name, action) {
    busy = name;
    message = '';
    error = '';
    try {
      await action();
    } catch (err) {
      error = err.message;
    } finally {
      busy = '';
    }
  }

  const save = () =>
    run('save', async () => {
      const body = {
        name: draft.name,
        description: draft.description,
        permissions: draft.permissions,
        grants: draft.grants,
      };
      const result = isNew ? await roleAction('/create', body) : await roleAction(`/${draft.id}/update`, body);
      await loadRoles();
      const role = roles.find((existing) => existing.id === result.data.id);
      if (role) pick(role);
      message = result.message;
    });

  async function remove() {
    message = '';
    error = '';
    const role = selected;
    /** @type {any} */
    let result;
    const deleted = await confirmAction({
      icon: 'trash',
      title: `Delete the ${role.name} role?`,
      message: `The role and its permission settings are removed for good. Nobody has it right now${givenBy.length ? `, but ${givenBy.map((giver) => giver.name).join(', ')} can no longer give it out` : ''}.`,
      confirmLabel: 'Delete role',
      busyLabel: 'Deleting…',
      action: async () => {
        result = await roleAction(`/${role.id}/delete`);
      },
    });
    if (!deleted) return;
    if (selectedId === role.id) {
      selectedId = null;
      draft = null;
    }
    await loadRoles();
    message = result.message;
  }

  const changeMember = (user, adding) =>
    run(`member-${user.id}`, async () => {
      const result = await roleAction(`/${selectedId}/members/${adding ? 'add' : 'remove'}`, { userId: user.id });
      memberSearch = '';
      await Promise.all([loadMembers(selectedId), loadRoles()]);
      message = result.message;
    });

  const changeInvite = (email, granted) =>
    run(`invite-${email}`, async () => {
      const result = await setRoleInvite({ email, roleId: selectedId, granted });
      invites = result.data.invites;
      if (granted) memberSearch = '';
      message = result.message;
    });

  onMount(() => {
    loadRoles();
    loadInvites();
  });
  let categories = $derived([...new Set(permissions.map((permission) => permission.category))]);
  let perkKeys = $derived(
    new Set(permissions.filter((permission) => permission.perk).map((permission) => permission.key)),
  );
  let isStaffRole = $derived(
    (role) => role.permissions.some((key) => !perkKeys.has(key)) || (role.grants ?? []).length > 0,
  );
  let givable = $derived(draft ? roles.filter((role) => role.id !== draft.id && !isStaffRole(role)) : []);
  let isNew = $derived(draft && draft.id === null);
  let givenBy = $derived(draft && !isNew ? roles.filter((role) => (role.grants ?? []).includes(draft.id)) : []);
  let selected = $derived(roles.find((role) => role.id === selectedId) ?? null);
  let grantsChanged = $derived(
    draft &&
      selected &&
      (draft.grants.length !== (selected.grants ?? []).length ||
        draft.grants.some((id) => !(selected.grants ?? []).includes(id))),
  );
  let changed = $derived(
    draft &&
      (isNew ||
        !selected ||
        draft.name !== selected.name ||
        (draft.description ?? '') !== (selected.description ?? '') ||
        draft.permissions.length !== selected.permissions.length ||
        draft.permissions.some((key) => !selected.permissions.includes(key)) ||
        grantsChanged),
  );
  let memberIds = $derived(new Set(members.map((member) => member.id)));
  let peopleSearch = $derived(memberSearch.trim());
  let searching = $derived(peopleSearch !== '' && found.search !== peopleSearch);
  let candidates = $derived(
    peopleSearch && !searching ? found.users.filter((user) => !memberIds.has(user.id)).slice(0, MOST_CANDIDATES) : [],
  );

  $effect(() => {
    const search = peopleSearch;
    const limit = Math.min(MOST_CANDIDATES + members.length, 500);
    if (!search) return;
    let replaced = false;
    const show = (users, problem) => {
      if (!replaced) found = { search, users, error: problem };
    };
    const timer = setTimeout(
      () =>
        listUsers({ search, match: 'shown', limit }).then(
          ({ data }) => show(data, ''),
          (err) => show([], err.message),
        ),
      SEARCH_WAIT_MS,
    );
    return () => {
      replaced = true;
      clearTimeout(timer);
    };
  });

  let roleInvites = $derived(invites.filter((invite) => invite.role_id === selectedId));
  let searchEmail = $derived(peopleSearch.toLowerCase());
  let inviteEmail = $derived(
    !searching &&
      !found.error &&
      searchEmail.length <= 254 &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(searchEmail) &&
      !found.users.some((user) => user.email?.toLowerCase() === searchEmail) &&
      !roleInvites.some((invite) => invite.email === searchEmail)
      ? searchEmail
      : '',
  );
</script>

<div class="roles">
  {#if loading}
    <p class="note">Loading roles...</p>
  {:else if loadError}
    <p class="result error">{loadError}</p>
  {:else}
    <div class="role-list">
      <div class="list-header">
        <h2>Roles</h2>
        <button class="btn btn-secondary" onclick={startNew}>New role</button>
      </div>
      <p class="note">
        Someone's permissions are everything from all of their roles together. Superadmins have every permission.
      </p>
      {#each roles as role (role.id)}
        <button class="role-row" class:active={role.id === selectedId} onclick={() => pick(role)}>
          <span class="role-name">{role.name}</span>
          <span class="role-meta">
            {role.permissions.length} permission{role.permissions.length === 1 ? '' : 's'}{(role.grants ?? []).length
              ? ` · gives ${role.grants.length} role${role.grants.length === 1 ? '' : 's'}`
              : ''} · {role.memberCount}
            {role.memberCount === 1 ? 'person' : 'people'}
          </span>
          {#if role.description}<span class="role-meta">{role.description}</span>{/if}
        </button>
      {/each}
    </div>

    {#if draft}
      <div class="editor">
        <h2>{isNew ? 'New role' : draft.name || 'Untitled role'}</h2>

        <label class="field">
          Name
          <input type="text" maxlength="40" bind:value={draft.name} placeholder="Moderator" />
        </label>
        <label class="field">
          Description
          <input type="text" maxlength="200" bind:value={draft.description} placeholder="What this role is for" />
        </label>

        <h3>Permissions</h3>
        {#each categories as category}
          <fieldset>
            <legend>
              <button class="btn btn-link btn-sm" onclick={() => toggleCategory(category)}>{category}</button>
            </legend>
            {#each permissions.filter((permission) => permission.category === category) as permission}
              <label class="permission">
                <input
                  type="checkbox"
                  checked={draft.permissions.includes(permission.key)}
                  onchange={() => togglePermission(permission.key)}
                />
                <span>{permission.label} <code>{permission.key}</code></span>
              </label>
            {/each}
          </fieldset>
        {/each}

        <h3>Roles they can give</h3>
        {#if givenBy.length}
          <p class="note">
            {givenBy.map((role) => role.name).join(', ')} can give this role, so it can't give roles itself.
          </p>
        {:else}
          <p class="note">
            People with this role can give these roles to others, or take them away, from the Give roles tab. They can't
            change their own roles. They also need "See the users list, including emails" to find people. Only roles
            without staff permissions can be picked.
          </p>
          {#if givable.length}
            <fieldset>
              {#each givable as role (role.id)}
                <label class="permission">
                  <input
                    type="checkbox"
                    checked={draft.grants.includes(role.id)}
                    onchange={() => toggleGrant(role.id)}
                  />
                  <span>
                    {role.name}{#if role.description}
                      <code>{role.description}</code>{/if}
                  </span>
                </label>
              {/each}
            </fieldset>
          {:else}
            <p class="note">There are no roles without staff permissions yet.</p>
          {/if}
        {/if}

        <div class="row">
          <button class="btn btn-primary" disabled={busy !== '' || !changed || !draft.name.trim()} onclick={save}>
            {busy === 'save' ? 'Saving...' : isNew ? 'Create role' : 'Save role'}
          </button>
          {#if !isNew}
            <button
              class="btn btn-secondary"
              disabled={busy !== '' || changed}
              title={changed ? 'Save your changes first' : ''}
              onclick={() => onviewas?.(selected)}
            >
              See the panel as this role
            </button>
            <button
              class="btn btn-danger"
              disabled={busy !== '' || members.length > 0}
              title={members.length ? 'Remove everyone from this role first' : ''}
              onclick={remove}
            >
              Delete role
            </button>
          {/if}
        </div>
        {#if !isNew && members.length > 0}<p class="note">To delete this role, remove everyone from it first.</p>{/if}

        {#if !isNew}
          <h3>People with this role</h3>
          <input
            type="text"
            class="search"
            maxlength="254"
            bind:value={memberSearch}
            placeholder="Add someone: search by username, email or ID, or enter a new email"
          />
          {#if candidates.length}
            <ul class="people">
              {#each candidates as user (user.id)}
                <li>
                  <span>{user.username} <span class="role-meta">{user.email}</span></span>
                  <button
                    class="btn btn-secondary btn-sm"
                    disabled={busy !== ''}
                    onclick={() => changeMember(user, true)}
                  >
                    Add
                  </button>
                </li>
              {/each}
            </ul>
          {:else if inviteEmail}
            <ul class="people">
              <li>
                <span>{inviteEmail} <span class="role-meta">Nobody uses this email yet</span></span>
                <button
                  class="btn btn-secondary btn-sm"
                  disabled={busy !== ''}
                  onclick={() => changeInvite(inviteEmail, true)}
                >
                  Give when they sign in
                </button>
              </li>
            </ul>
          {:else if searching}
            <p class="note" role="status">Searching...</p>
          {:else if peopleSearch && found.error}
            <p class="result error" role="alert">{found.error}</p>
          {:else if peopleSearch}
            <p class="note">Nobody else matches.</p>
          {/if}

          {#if membersLoading}
            <p class="note">Loading people...</p>
          {:else if members.length === 0}
            <p class="note">Nobody has this role yet.</p>
          {:else}
            <ul class="people">
              {#each members as member (member.id)}
                <li>
                  <span>
                    {member.username}
                    {#if member.is_superadmin}<span class="tag">Superadmin</span>{/if}
                    <span class="role-meta">{member.email}</span>
                  </span>
                  <button
                    class="btn btn-secondary btn-sm"
                    disabled={busy !== ''}
                    onclick={() => changeMember(member, false)}
                  >
                    {busy === `member-${member.id}` ? 'Removing...' : 'Remove'}
                  </button>
                </li>
              {/each}
            </ul>
          {/if}

          {#if roleInvites.length}
            <h4>Waiting for their first sign-in</h4>
            <ul class="people">
              {#each roleInvites as invite (invite.id)}
                <li>
                  <span>
                    {invite.email}
                    <span class="role-meta">
                      {invite.granted_by ? `from ${invite.granted_by} · ` : ''}{formatDate(invite.created_at)}
                    </span>
                  </span>
                  <button
                    class="btn btn-secondary btn-sm"
                    disabled={busy !== ''}
                    onclick={() => changeInvite(invite.email, false)}
                  >
                    {busy === `invite-${invite.email}` ? 'Removing...' : 'Remove'}
                  </button>
                </li>
              {/each}
            </ul>
          {/if}
        {/if}

        {#if message}<p class="result">{message}</p>{/if}
        {#if error}<p class="result error">{error}</p>{/if}
      </div>
    {:else}
      <p class="note">Pick a role to edit it and see who has it, or make a new one.</p>
      {#if message}<p class="result">{message}</p>{/if}
    {/if}
  {/if}
</div>

<style>
  .roles {
    display: grid;
    grid-template-columns: minmax(220px, 300px) 1fr;
    gap: 24px;
    align-items: start;
  }

  @media (max-width: 720px) {
    .roles {
      grid-template-columns: 1fr;
    }
  }

  h2 {
    margin: 0;
    font-size: var(--font-size-xl);
  }

  h3 {
    margin: 20px 0 8px 0;
    font-size: var(--font-size-md);
    color: var(--ui-text-muted);
  }

  h4 {
    margin: 16px 0 4px 0;
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
  }

  .list-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }

  .role-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .role-row {
    display: flex;
    flex-direction: column;
    gap: 2px;
    text-align: left;
    padding: 10px 12px;
    border: 1px solid var(--ui-border);
    border-radius: 8px;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }

  .role-row.active {
    border-color: var(--ui-accent);
    box-shadow: 0 0 0 1px var(--ui-accent);
  }

  .role-name {
    font-weight: bold;
  }

  .role-meta {
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  .editor {
    border: 1px solid var(--ui-border);
    border-radius: 8px;
    padding: 16px;
    min-width: 0;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 12px;
    font-size: var(--font-size-sm);
  }

  input[type='text'] {
    width: 100%;
  }

  .search {
    margin-bottom: 8px;
  }

  fieldset {
    border: 1px solid var(--ui-border-soft);
    border-radius: 6px;
    margin: 0 0 10px 0;
    padding: 8px 12px;
  }

  legend {
    padding: 0 4px;
  }

  .permission {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    font-size: var(--font-size-sm);
    padding: 3px 0;
    cursor: pointer;
  }

  code {
    font-size: var(--font-size-2xs);
    color: var(--ui-text-muted);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
  }

  .people {
    list-style: none;
    padding: 0;
    margin: 0 0 8px 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .people li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    font-size: var(--font-size-md);
    padding: 6px 0;
    border-bottom: 1px solid var(--ui-border-soft);
  }

  .people .role-meta {
    display: block;
  }

  .tag {
    font-size: var(--font-size-2xs);
    padding: 1px 6px;
    border-radius: 4px;
    background: var(--btn-blue);
    color: var(--on-blue);
    margin-left: 4px;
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
