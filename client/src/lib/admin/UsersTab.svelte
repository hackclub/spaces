<script>
  import { createEventDispatcher } from 'svelte';
  import { PAGE_SIZE, VERIFIED_STATUSES, formatDate, matches, userFilters, userSorts } from './helpers.js';

  export let users = [];
  export let loadingUsers = true;
  export let userSearch = '';
  export let userFilter = 'all';
  export let userSort = 'newest';
  export let userLimit = PAGE_SIZE;

  const dispatch = createEventDispatcher();

  function hackClubLabel(user) {
    if (!user.hackclub_linked) return '—';
    if (VERIFIED_STATUSES.includes(user.hackclub_verification_status)) return 'Verified';
    return user.hackclub_verification_status?.replaceAll('_', ' ') || 'Linked';
  }

  function roleLabel(user) {
    const names = [user.is_superadmin && 'Superadmin', ...(user.roles ?? []).map((role) => role.name)].filter(Boolean);
    return names.length ? names.join(', ') : '—';
  }

  $: roleOptions = [...new Map(users.flatMap((user) => user.roles ?? []).map((role) => [role.id, role])).values()].sort((a, b) => a.name.localeCompare(b.name));
  $: userFilterFn = userFilter.startsWith('role:')
    ? (user) => (user.roles ?? []).some((role) => String(role.id) === userFilter.slice(5))
    : userFilters[userFilter] ?? userFilters.all;

  $: filteredUsers = users
    .filter(userFilterFn)
    .filter(user => matches(userSearch, [user.id, user.email, user.username]))
    .sort(userSorts[userSort]);
  $: shownUsers = filteredUsers.slice(0, userLimit);
</script>

<div class="spaces-controls">
  <input
    type="text"
    placeholder="Search by ID, username, or email..."
    bind:value={userSearch}
    class="search-input"
  />
  <select bind:value={userFilter} class="sort-select">
    <option value="all">All users</option>
    <option value="staff">Anyone with a role</option>
    <option value="superadmins">Superadmins</option>
    {#each roleOptions as role}
      <option value={`role:${role.id}`}>Role: {role.name}</option>
    {/each}
    <option value="beta">Beta testers</option>
    <option value="leaders">Club leaders</option>
    <option value="members">Club members</option>
    <option value="verified">Hack Club verified</option>
    <option value="linked">Hack Club linked</option>
    <option value="unlinked">No Hack Club account</option>
    <option value="password">Club password login</option>
    <option value="running">Space running now</option>
    <option value="withSpaces">Has spaces</option>
    <option value="noSpaces">No spaces</option>
  </select>
  <select bind:value={userSort} class="sort-select">
    <option value="newest">Newest first</option>
    <option value="oldest">Oldest first</option>
    <option value="active">Recently active</option>
    <option value="spaces">Most spaces</option>
    <option value="username">Username A–Z</option>
  </select>
  <span class="result-count">{filteredUsers.length} of {users.length}</span>
</div>
{#if loadingUsers}
  <p class="loading-note">Loading users...</p>
{:else}
  <div class="table-container">
    <table>
      <thead>
        <tr>
          <th>ID</th>
          <th>Email</th>
          <th>Username</th>
          <th>Hack Club</th>
          <th>Club</th>
          <th>Spaces</th>
          <th>Last Active</th>
          <th>Max Spaces</th>
          <th>Roles</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {#each shownUsers as user (user.id)}
          <tr>
            <td>{user.id}</td>
            <td>{user.email}</td>
            <td>{user.username}</td>
            <td>{hackClubLabel(user)}</td>
            <td>{user.club_leader ? 'Leader' : user.in_club ? 'Member' : '—'}</td>
            <td>
              {#if user.spaceCount > 0}
                <button class="btn btn-link btn-sm" on:click={() => dispatch('showspaces', user)}>{user.spaceCount}</button>
                {#if user.runningCount > 0}<span class="stat-sub"> ({user.runningCount} running)</span>{/if}
              {:else}
                0
              {/if}
            </td>
            <td>{formatDate(user.last_active)}</td>
            <td>{user.max_spaces}</td>
            <td>{roleLabel(user)}</td>
            <td>
              <button class="btn btn-secondary btn-sm" on:click={() => dispatch('manage', user)}>Manage</button>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if filteredUsers.length > shownUsers.length}
    <button class="btn btn-quiet show-more" on:click={() => (userLimit += PAGE_SIZE)}>
      Show more ({filteredUsers.length - shownUsers.length} left)
    </button>
  {/if}
{/if}

<style>
  .stat-sub {
    margin: 6px 0 0 0;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  .result-count {
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
    white-space: nowrap;
  }

  .table-container {
    overflow-x: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 10px;
  }

  th, td {
    padding: 10px;
    text-align: left;
    border-bottom: 1px solid var(--ui-border);
  }

  th {
    background-color: var(--ui-surface-alt);
    font-weight: bold;
  }

  .spaces-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-bottom: 15px;
  }

  .loading-note {
    color: var(--ui-text-muted);
  }

  .show-more {
    display: flex;
    margin: 15px auto 0;
  }

  .search-input {
    flex: 1;
    min-width: 220px;
    padding: 8px 12px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    font-size: var(--font-size-md);
  }

  .sort-select {
    padding: 8px 12px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    font-size: var(--font-size-md);
    cursor: pointer;
  }
</style>
