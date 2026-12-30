<script>
  import { untrack } from 'svelte';
  import { formatBytes } from '../bytes.js';
  import BlockedSignIns from './BlockedSignIns.svelte';
  import ListError from '../components/ListError.svelte';
  import { SEARCH_MAX_LENGTH, VERIFIED_STATUSES, formatDate, userQuery } from './helpers.js';

  let {
    list,
    canSuspend = false,
    userSearch = $bindable(''),
    userFilter = $bindable('all'),
    userSort = $bindable('newest'),
    onshowspaces,
    onmanage,
  } = $props();

  function hackClubLabel(user) {
    if (!user.hackclub_linked) return '—';
    if (VERIFIED_STATUSES.includes(user.hackclub_verification_status)) return 'Verified';
    return user.hackclub_verification_status?.replaceAll('_', ' ') || 'Linked';
  }

  function roleLabel(user) {
    const names = [user.is_superadmin && 'Superadmin', ...(user.roles ?? []).map((role) => role.name)].filter(Boolean);
    return names.length ? names.join(', ') : '—';
  }

  let roleOptions = $derived(list.summary?.roles ?? []);
  let failed = $derived(!list.current && !list.busy);

  $effect(() => {
    const query = userQuery({ search: userSearch, filter: userFilter, sort: userSort });
    untrack(() => list.show(query));
  });
</script>

<div class="spaces-controls">
  <input
    type="text"
    aria-label="Search users"
    placeholder="Search by ID, username, or email..."
    maxlength={SEARCH_MAX_LENGTH}
    bind:value={userSearch}
    class="search-input"
  />
  <select bind:value={userFilter} class="sort-select" aria-label="Filter">
    <option value="all">All users</option>
    <option value="staff">Anyone with a role</option>
    <option value="superadmins">Superadmins</option>
    {#each roleOptions as role}
      <option value={`role:${role.id}`}>Role: {role.name}</option>
    {/each}
    <option value="suspended">Suspended</option>
    <option value="beta">Beta testers</option>
    <option value="leaders">Club leaders</option>
    <option value="members">Club members</option>
    <option value="verified">Hack Club verified</option>
    <option value="linked">Hack Club linked</option>
    <option value="unlinked">No Hack Club account</option>
    <option value="running">Space running now</option>
    <option value="withSpaces">Has spaces</option>
    <option value="noSpaces">No spaces</option>
  </select>
  <select bind:value={userSort} class="sort-select" aria-label="Sort">
    <option value="newest">Newest first</option>
    <option value="oldest">Oldest first</option>
    <option value="active">Recently active</option>
    <option value="spaces">Most spaces</option>
    <option value="storage">Most storage</option>
    <option value="username">Username A–Z</option>
  </select>
  <span class="result-count" role="status">
    {#if list.summary && !list.current && list.busy}
      Searching…
    {:else if list.summary && list.current}
      {list.summary.matching} of {list.summary.total}
    {/if}
  </span>
</div>
{#if failed}
  {#if list.error}<ListError message={list.error} onretry={() => list.retry()} />{/if}
{:else if !list.rows.length && list.busy}
  <p class="loading-note" role="status">Loading users...</p>
{:else if !list.rows.length}
  <p class="loading-note">Nobody matches.</p>
{:else}
  <div class={['table-container', { stale: !list.current }]} aria-busy={!list.current}>
    <table>
      <thead>
        <tr>
          <th>ID</th>
          <th>Email</th>
          <th>Username</th>
          <th>Hack Club</th>
          <th>Club</th>
          <th>Spaces</th>
          <th>Storage</th>
          <th>Last active</th>
          <th>Max spaces</th>
          <th>Roles</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {#each list.rows as user (user.id)}
          <tr>
            <td>{user.id}</td>
            <td>{user.email}</td>
            <td>
              {user.username}
              {#if user.suspended_at}<span class="suspended">Suspended</span>{/if}
            </td>
            <td>{hackClubLabel(user)}</td>
            <td>{user.club_leader ? 'Leader' : user.in_club ? 'Member' : '—'}</td>
            <td>
              {#if user.spaceCount > 0}
                <button class="btn btn-link btn-sm" onclick={() => onshowspaces?.(user)}>{user.spaceCount}</button>
                {#if user.runningCount > 0}<span class="stat-sub"> ({user.runningCount} running)</span>{/if}
              {:else}
                0
              {/if}
            </td>
            <td>{user.storageBytes > 0 ? formatBytes(user.storageBytes) : '—'}</td>
            <td>{formatDate(user.last_active)}</td>
            <td>{user.max_spaces}</td>
            <td>{roleLabel(user)}</td>
            <td>
              <button class="btn btn-secondary btn-sm" onclick={() => onmanage?.(user)}>Manage</button>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if list.error}<ListError message={list.error} onretry={() => list.retry()} />{/if}
  {#if list.current && list.left > 0}
    <button class="btn btn-quiet show-more" disabled={list.busy === 'more'} onclick={() => list.more()}>
      {list.busy === 'more' ? 'Loading more...' : `Show more (${list.left} left)`}
    </button>
  {/if}
{/if}
{#if canSuspend && userFilter === 'suspended' && list.current}
  <BlockedSignIns />
{/if}

<style>
  .suspended {
    display: inline-block;
    padding: 2px 6px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--red) 15%, transparent);
    font-size: var(--font-size-xs);
    white-space: nowrap;
  }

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

  .stale {
    opacity: 0.5;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 10px;
  }

  th,
  td {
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
  }
</style>
