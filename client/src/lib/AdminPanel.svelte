<script>
  import { onMount } from 'svelte';
  import { API_BASE } from '../config.js';
  import StatChart from './StatChart.svelte';
  import UserManageModal from './UserManageModal.svelte';
  import SpaceModerationModal from './SpaceModerationModal.svelte';
  import AdminLogs from './AdminLogs.svelte';
  import AdminRoles from './AdminRoles.svelte';
  import AdminHackatime from './AdminHackatime.svelte';
  import AdminSpaceTypes from './AdminSpaceTypes.svelte';
  import AdminGiveRoles from './AdminGiveRoles.svelte';
  import { userData } from '../stores/user.svelte';
  import { confirmAction, requestOrThrow } from './confirm.js';


  let analytics = {
    totalUsers: 0,
    totalSpaces: 0,
    activeSpaces: 0,
    inactiveSpaces: 0,
    inactiveDays: 90
  };
  let sandboxStats = null;
  let users = [];
  let spaces = [];
  let loadingAnalytics = true;
  let loadingSandboxStats = true;
  let loadingUsers = true;
  let loadingSpaces = true;
  let loadingUsage = false;
  let usage = null;
  let usageDays = 7;
  let stats = null;
  let statsDays = 30;
  let loadingStats = false;
  let managing = null;
  let moderating = null;
  const me = userData.user;
  export let url = '/admin';
  export let navigate = () => {};

  const can = (permission) => Boolean(me?.is_superadmin || me?.permissions?.includes(permission));
  const canModerate = can('moderation.lock') || can('moderation.files') || can('moderation.full_access');
  const TAB_LABELS = { analytics: 'Analytics', users: 'Users', spaces: 'Spaces', usage: 'Usage', hackatime: 'Hackatime', logs: 'Logs', types: 'Space types', roles: 'Roles', give: 'Give roles' };
  const TABS = [
    (can('stats.view') || can('sandbox.view')) && 'analytics',
    can('users.view') && 'users',
    can('spaces.view') && 'spaces',
    can('usage.view') && 'usage',
    can('hackatime.view') && 'hackatime',
    can('templates.manage') && 'types',
    can('logs.view') && 'logs',
    me?.is_superadmin && 'roles',
    (me?.is_superadmin || (me?.grantable_roles ?? []).length > 0) && 'give'
  ].filter(Boolean);
  const USAGE_PERIODS = [1, 7, 30];
  const STATS_PERIODS = [7, 30, 90];
  const HEAVY_HOURS_PER_DAY = 8;
  let activeTab = TABS[0];
  const PAGE_SIZE = 100;
  const VERIFIED_STATUSES = ['verified', 'verified_eligible', 'verified_but_over_18'];
  let userSearch = '';
  let userFilter = 'all';
  let userSort = 'newest';
  let userLimit = PAGE_SIZE;
  let spaceSearch = '';
  let spaceType = 'all';
  let spaceStatus = 'all';
  let spaceSort = 'newest';
  let spaceLimit = PAGE_SIZE;
  let selectedSpaces = new Set();

  $: allSelected = shownSpaces.length > 0 && shownSpaces.every(s => selectedSpaces.has(s.id));

  function removeSpacesLocally(deletedIds) {
    const ids = new Set(deletedIds);
    const removed = spaces.filter(space => ids.has(space.id));
    if (removed.length === 0) return;

    spaces = spaces.filter(space => !ids.has(space.id));

    const removedPerUser = new Map();
    for (const space of removed) {
      removedPerUser.set(space.user_id, (removedPerUser.get(space.user_id) || 0) + 1);
    }
    users = users.map((user) => {
      const count = removedPerUser.get(user.id);
      return count ? { ...user, spaceCount: Math.max(0, user.spaceCount - count) } : user;
    });

    analytics = {
      ...analytics,
      totalSpaces: Math.max(0, analytics.totalSpaces - removed.length),
      activeSpaces: Math.max(0, analytics.activeSpaces - removed.filter(s => s.running).length)
    };
  }

  function toggleSpaceSelection(spaceId) {
    if (selectedSpaces.has(spaceId)) {
      selectedSpaces.delete(spaceId);
    } else {
      selectedSpaces.add(spaceId);
    }
    selectedSpaces = selectedSpaces;
  }

  function toggleSelectAll() {
    if (allSelected) {
      selectedSpaces = new Set();
    } else {
      selectedSpaces = new Set(shownSpaces.map(s => s.id));
    }
  }

  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

  function deleteSpaceRequest(spaceId) {
    return requestOrThrow(`${API_BASE}/admin/spaces/${spaceId}/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }, `Couldn't delete space #${spaceId}.`);
  }

  async function deleteSelectedSpaces() {
    const ids = [...selectedSpaces];
    if (ids.length === 0) return;
    const chosen = spaces.filter(space => selectedSpaces.has(space.id));
    const running = chosen.filter(space => space.running).length;
    const owners = new Set(chosen.map(space => space.email)).size;

    await confirmAction({
      icon: 'trash',
      title: `Delete ${plural(ids.length, 'space')}?`,
      subtitle: owners > 1 ? `Owned by ${owners} people` : chosen[0] ? `Owned by ${chosen[0].username}` : '',
      message: `This deletes ${ids.length === 1 ? 'the space' : 'these spaces'} and all the files in ${ids.length === 1 ? 'it' : 'them'}. Owners aren't told, and deleted spaces can't be recovered.`,
      warning: !running ? '' : ids.length === 1 ? "It's running right now and will be shut down." : running === ids.length ? 'All of them are running and will be shut down.' : `${running} of them ${running === 1 ? 'is' : 'are'} running and will be shut down.`,
      confirmLabel: `Delete ${plural(ids.length, 'space')}`,
      busyLabel: 'Deleting…',
      action: async () => {
        const failed = [];
        const deleted = [];
        let reason = '';
        for (const spaceId of ids) {
          try {
            await deleteSpaceRequest(spaceId);
            deleted.push(spaceId);
          } catch (err) {
            failed.push(spaceId);
            reason ||= err.message;
          }
        }
        removeSpacesLocally(deleted);
        selectedSpaces = new Set(failed);
        if (failed.length) {
          const done = deleted.length ? `Deleted ${deleted.length} of ${ids.length}. ` : '';
          const list = failed.map(id => `#${id}`).join(', ');
          throw new Error(`${done}Couldn't delete ${list}: ${reason} ${failed.length === 1 ? "It's" : "They're"} still selected.`);
        }
      }
    });
  }

  function formatBytes(bytes = 0) {
    const value = Number(bytes) || 0;
    if (value <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const exponent = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
    const scaled = value / Math.pow(1024, exponent);
    return `${scaled.toFixed(scaled >= 10 || exponent === 0 ? 0 : 1)} ${units[exponent]}`;
  }

  const time = (value) => (value ? new Date(value).getTime() : 0);
  const lastOpened = (space) => space.last_opened_at || space.started_at;
  const formatDate = (value) => (value ? new Date(value).toLocaleDateString() : '—');

  function matches(search, values) {
    const needle = search.trim().toLowerCase();
    if (!needle) return true;
    return values.some((value) => value != null && String(value).toLowerCase().includes(needle));
  }

  function hackClubLabel(user) {
    if (!user.hackclub_linked) return '—';
    if (VERIFIED_STATUSES.includes(user.hackclub_verification_status)) return 'Verified';
    return user.hackclub_verification_status?.replaceAll('_', ' ') || 'Linked';
  }

  function isInactive(space) {
    const cutoff = Date.now() - (analytics.inactiveDays ?? 90) * 24 * 60 * 60 * 1000;
    return !space.running && time(lastOpened(space) || space.created_at) < cutoff;
  }

  function showSpacesOf(user) {
    spaceSearch = user.email;
    spaceType = 'all';
    spaceStatus = 'all';
    navigate(tabPath('spaces'));
  }

  function tabPath(tab) {
    const params = new URLSearchParams();
    if (tab === 'users') {
      if (userSearch) params.set('q', userSearch);
      if (userFilter !== 'all') params.set('filter', userFilter);
      if (userSort !== 'newest') params.set('sort', userSort);
    }
    if (tab === 'spaces') {
      if (spaceSearch) params.set('q', spaceSearch);
      if (spaceType !== 'all') params.set('type', spaceType);
      if (spaceStatus !== 'all') params.set('status', spaceStatus);
      if (spaceSort !== 'newest') params.set('sort', spaceSort);
    }
    if (tab === 'analytics' && statsDays !== 30) {
      params.set('days', statsDays);
    }
    if (tab === 'usage' && usageDays !== 7) {
      params.set('days', usageDays);
    }
    const query = params.toString();
    return `/admin${tab === TABS[0] ? '' : `/${tab}`}${query ? `?${query}` : ''}`;
  }

  function applyUrl(value) {
    const parsed = new URL(value, window.location.origin);
    const tab = parsed.pathname.split('/')[2];
    const params = parsed.searchParams;
    activeTab = TABS.includes(tab) ? tab : TABS[0];
    if (activeTab === 'users') {
      userSearch = params.get('q') ?? '';
      userFilter = params.get('filter') in userFilters || params.get('filter')?.startsWith('role:') ? params.get('filter') : 'all';
      userSort = params.get('sort') in userSorts ? params.get('sort') : 'newest';
    }
    if (activeTab === 'spaces') {
      spaceSearch = params.get('q') ?? '';
      spaceType = params.get('type') ?? 'all';
      spaceStatus = params.get('status') in spaceStatuses ? params.get('status') : 'all';
      spaceSort = params.get('sort') in spaceSorts ? params.get('sort') : 'newest';
    }
    if (activeTab === 'analytics') {
      const days = Number(params.get('days'));
      statsDays = STATS_PERIODS.includes(days) ? days : 30;
    }
    if (activeTab === 'usage') {
      const days = Number(params.get('days'));
      usageDays = USAGE_PERIODS.includes(days) ? days : 7;
    }
  }

  function syncUrl() {
    const next = tabPath(activeTab);
    if (window.location.pathname + window.location.search !== next) {
      history.replaceState(null, '', next);
    }
  }

  const userFilters = {
    all: () => true,
    staff: (user) => user.is_superadmin || user.roles?.length > 0,
    superadmins: (user) => user.is_superadmin,
    beta: (user) => user.beta_access || user.is_superadmin,
    leaders: (user) => user.club_leader,
    members: (user) => user.in_club && !user.club_leader,
    verified: (user) => VERIFIED_STATUSES.includes(user.hackclub_verification_status),
    linked: (user) => user.hackclub_linked,
    unlinked: (user) => !user.hackclub_linked,
    password: (user) => user.has_password,
    running: (user) => user.runningCount > 0,
    withSpaces: (user) => user.spaceCount > 0,
    noSpaces: (user) => user.spaceCount === 0
  };

  const userSorts = {
    newest: (a, b) => b.id - a.id,
    oldest: (a, b) => a.id - b.id,
    active: (a, b) => time(b.last_active) - time(a.last_active),
    spaces: (a, b) => b.spaceCount - a.spaceCount || b.id - a.id,
    username: (a, b) => (a.username || '').localeCompare(b.username || '')
  };

  const spaceStatuses = {
    all: () => true,
    running: (space) => space.running,
    stopped: (space) => !space.running,
    locked: (space) => Boolean(space.locked_at),
    favorite: (space) => space.is_favorite,
    inactive: isInactive,
    never: (space) => !lastOpened(space)
  };

  const spaceSorts = {
    newest: (a, b) => b.id - a.id,
    oldest: (a, b) => a.id - b.id,
    opened: (a, b) => time(lastOpened(b)) - time(lastOpened(a)),
    owner: (a, b) => (a.username || '').localeCompare(b.username || '') || b.id - a.id,
    type: (a, b) => (a.type || '').localeCompare(b.type || '') || b.id - a.id
  };

  $: spaceTypes = [...new Set(spaces.map(space => space.type).filter(Boolean))].sort();

  $: applyUrl(url);
  $: activeTab, userSearch, userFilter, userSort, spaceSearch, spaceType, spaceStatus, spaceSort, usageDays, statsDays, syncUrl();
  $: if (activeTab === 'usage' && can('usage.view')) loadUsage(usageDays);
  $: if (activeTab === 'analytics' && can('stats.view')) loadStats(statsDays);
  $: roleOptions = [...new Map(users.flatMap((user) => user.roles ?? []).map((role) => [role.id, role])).values()].sort((a, b) => a.name.localeCompare(b.name));
  $: userFilterFn = userFilter.startsWith('role:')
    ? (user) => (user.roles ?? []).some((role) => String(role.id) === userFilter.slice(5))
    : userFilters[userFilter] ?? userFilters.all;

  function formatHours(hours = 0) {
    return hours < 1 ? `${Math.round(hours * 60)} min` : `${hours.toFixed(1)} h`;
  }

  $: usageTotal = (usage?.users ?? []).reduce((sum, user) => sum + user.hours, 0);

  $: userSearch, userFilter, userSort, (userLimit = PAGE_SIZE);
  $: spaceSearch, spaceType, spaceStatus, spaceSort, (spaceLimit = PAGE_SIZE);

  $: filteredUsers = users
    .filter(userFilterFn)
    .filter(user => matches(userSearch, [user.id, user.email, user.username]))
    .sort(userSorts[userSort]);
  $: shownUsers = filteredUsers.slice(0, userLimit);

  $: filteredSpaces = spaces
    .filter(space => spaceType === 'all' || space.type === spaceType)
    .filter(spaceStatuses[spaceStatus])
    .filter(space => matches(spaceSearch, [space.id, space.name, space.type, space.username, space.email, space.container_id]))
    .sort(spaceSorts[spaceSort]);
  $: shownSpaces = filteredSpaces.slice(0, spaceLimit);

  onMount(() => {
    loadData();
  });

  function loadData() {
    if (can('stats.view')) loadAnalytics();
    if (can('sandbox.view')) loadSandboxStats();
    if (can('users.view')) loadUsers();
    if (can('spaces.view')) loadSpaces();
  }

  async function loadAnalytics() {
    try {
      const response = await fetch(`${API_BASE}/admin/analytics`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include'
      });
      const data = await response.json();
      if (response.ok) {
        analytics = data.data;
      }
    } catch (err) {
      console.error('Failed to load analytics:', err);
    } finally {
      loadingAnalytics = false;
    }
  }

  async function loadSandboxStats() {
    try {
      const response = await fetch(`${API_BASE}/admin/sandbox-stats`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include'
      });
      const data = await response.json();
      sandboxStats = response.ok ? data.data : null;
    } catch (err) {
      console.error('Failed to load sandbox stats:', err);
      sandboxStats = null;
    } finally {
      loadingSandboxStats = false;
    }
  }

  async function loadStats(days) {
    loadingStats = true;
    try {
      const response = await fetch(`${API_BASE}/admin/stats`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ days })
      });
      const data = await response.json();
      if (response.ok && data.data.days === statsDays) {
        stats = data.data;
      }
    } catch (err) {
      console.error('Failed to load stats:', err);
    } finally {
      loadingStats = false;
    }
  }

  function sumOf(rows, key) {
    return rows.reduce((sum, row) => sum + (row[key] ?? 0), 0);
  }

  $: statRows = stats?.daily ?? [];

  async function loadUsage(days) {
    loadingUsage = true;
    try {
      const response = await fetch(`${API_BASE}/admin/usage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ days })
      });
      const data = await response.json();
      if (response.ok && data.data.days === usageDays) {
        usage = data.data;
      }
    } catch (err) {
      console.error('Failed to load usage:', err);
    } finally {
      loadingUsage = false;
    }
  }

  async function loadUsers() {
    try {
      const response = await fetch(`${API_BASE}/admin/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include'
      });
      const data = await response.json();
      if (response.ok) {
        users = data.data;
      }
    } catch (err) {
      console.error('Failed to load users:', err);
    } finally {
      loadingUsers = false;
    }
  }

  async function loadSpaces() {
    try {
      const response = await fetch(`${API_BASE}/admin/spaces`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include'
      });
      const data = await response.json();
      if (response.ok) {
        spaces = data.data;
      }
    } catch (err) {
      console.error('Failed to load spaces:', err);
    } finally {
      loadingSpaces = false;
    }
  }

  function deleteSpace(space) {
    return confirmAction({
      icon: 'trash',
      title: `Delete ${space.name ?? space.type}?`,
      subtitle: `${space.type} space #${space.id} · owned by ${space.username}`,
      message: "This deletes the space and all the files in it. The owner isn't told, and deleted spaces can't be recovered.",
      warning: space.running ? "It's running right now and will be shut down." : '',
      confirmLabel: 'Delete space',
      busyLabel: 'Deleting…',
      action: async () => {
        await deleteSpaceRequest(space.id);
        removeSpacesLocally([space.id]);
        if (selectedSpaces.delete(space.id)) selectedSpaces = selectedSpaces;
      }
    });
  }

  function userChanged() {
    loadUsers();
    if (can('stats.view')) loadAnalytics();
  }

  async function viewAs(role) {
    await userData.viewAs([role.id]);
    navigate('/admin');
  }

  async function stopViewing() {
    await userData.stopViewing();
    navigate('/admin/roles');
  }

  function roleLabel(user) {
    const names = [user.is_superadmin && 'Superadmin', ...(user.roles ?? []).map((role) => role.name)].filter(Boolean);
    return names.length ? names.join(', ') : '—';
  }
</script>

<div class="admin-panel">
  <h1>Admin Panel</h1>

  {#if me?.viewing_as}
    <div class="view-as-banner" role="status">
      <span>
        You're seeing the panel as <strong>{me.viewing_as.map((role) => role.name).join(', ')}</strong>.
        Anything you do here is real and logged as you, with only this role's permissions.
      </span>
      <button on:click={stopViewing}>Stop and go back to superadmin</button>
    </div>
  {/if}

  <div class="tabs">
    {#each TABS as tab}
      <button class:active={activeTab === tab} on:click={() => navigate(tabPath(tab))}>{TAB_LABELS[tab]}</button>
    {/each}
  </div>

  {#if TABS.length === 0}
    <p class="stat-sub">Your roles don't include anything in the admin panel yet.</p>
  {/if}

  {#if activeTab === 'analytics'}
    {#if can('stats.view')}
    {#if loadingAnalytics}
      <p class="loading-note">Loading stats...</p>
    {:else}
      <div class="analytics">
        <div class="stat-card">
          <h3>Total Users</h3>
          <p class="stat">{analytics.totalUsers}</p>
        </div>
        <div class="stat-card">
          <h3>Total Spaces</h3>
          <p class="stat">{analytics.totalSpaces}</p>
        </div>
        <div class="stat-card">
          <h3>Active Spaces</h3>
          <p class="stat">{analytics.activeSpaces}</p>
        </div>
        <div class="stat-card">
          <h3>Inactive &gt; {analytics.inactiveDays ?? 90}d</h3>
          <p class="stat">{analytics.inactiveSpaces ?? 0}</p>
        </div>
      </div>
    {/if}

    <h2 class="section-heading">Growth</h2>
    <div class="spaces-controls">
      <select bind:value={statsDays} class="sort-select">
        <option value={7}>Last 7 days</option>
        <option value={30}>Last 30 days</option>
        <option value={90}>Last 90 days</option>
      </select>
    </div>
    {#if loadingStats && !(stats && stats.days === statsDays)}
      <p class="loading-note">Loading growth stats...</p>
    {:else if stats}
      <p class="stat-sub">
        Sign-ups and logins are recorded from {formatDate(stats.recordedSince.users)}, and space use from {formatDate(stats.recordedSince.runs)}. Days before that are left empty.
        Deleted users and spaces aren't counted. Days are in UTC.
      </p>
      <div class="analytics growth-cards">
        <div class="stat-card">
          <h3>Logged In, Last 7 Days</h3>
          <p class="stat">{stats.totals.loggedInWeek ?? '—'}</p>
          <p class="stat-sub">different people</p>
        </div>
        <div class="stat-card">
          <h3>Used a Space, Last 7 Days</h3>
          <p class="stat">{stats.totals.activeWeek ?? '—'}</p>
          <p class="stat-sub">different people</p>
        </div>
        <div class="stat-card">
          <h3>New Users</h3>
          <p class="stat">{sumOf(statRows, 'newUsers')}</p>
          <p class="stat-sub">in this period</p>
        </div>
        <div class="stat-card">
          <h3>New Spaces</h3>
          <p class="stat">{sumOf(statRows, 'newSpaces')}</p>
          <p class="stat-sub">{stats.spaceTypes.map(t => `${t.count} ${t.type}`).join(', ') || 'in this period'}</p>
        </div>
      </div>
      <div class="charts">
        <StatChart title="New users per day" rows={statRows} key="newUsers" />
        <StatChart title="Total users" rows={statRows} key="totalUsers" kind="line" />
        <StatChart title="People who logged in per day" rows={statRows} key="loggedIn" detail={row => `${row.logins} login${row.logins === 1 ? '' : 's'}`} />
        <StatChart title="People who used a space per day" rows={statRows} key="activePeople" />
        <StatChart title="New spaces per day" rows={statRows} key="newSpaces" />
        <StatChart title="Total spaces" rows={statRows} key="totalSpaces" kind="line" />
        <StatChart title="Spaces started per day" rows={statRows} key="starts" />
        <StatChart title="Hours of space use per day" rows={statRows} key="hours" format={formatHours} />
      </div>
      <details class="stats-table">
        <summary>Show as a table</summary>
        <div class="table-container">
          <table>
            <thead>
              <tr>
                <th>Day</th>
                <th>New Users</th>
                <th>Total Users</th>
                <th>Logged In</th>
                <th>Logins</th>
                <th>Used a Space</th>
                <th>New Spaces</th>
                <th>Total Spaces</th>
                <th>Starts</th>
                <th>Hours</th>
              </tr>
            </thead>
            <tbody>
              {#each [...statRows].reverse() as row (row.day)}
                <tr>
                  <td>{row.day}</td>
                  <td>{row.newUsers ?? '—'}</td>
                  <td>{row.totalUsers ?? '—'}</td>
                  <td>{row.loggedIn ?? '—'}</td>
                  <td>{row.logins ?? '—'}</td>
                  <td>{row.activePeople ?? '—'}</td>
                  <td>{row.newSpaces}</td>
                  <td>{row.totalSpaces}</td>
                  <td>{row.starts ?? '—'}</td>
                  <td>{row.hours === null ? '—' : formatHours(row.hours)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </details>
    {:else}
      <p class="stat-sub">Couldn't load growth stats.</p>
    {/if}

    {/if}

    {#if can('sandbox.view')}
    <h2 class="section-heading">Sandboxes</h2>
    {#if loadingSandboxStats}
      <p class="loading-note">Loading sandbox stats from Vercel...</p>
    {:else if sandboxStats}
      <div class="analytics">
        <div class="stat-card">
          <h3>Sandboxes</h3>
          <p class="stat">{sandboxStats.sandboxes}</p>
          <p class="stat-sub">{sandboxStats.running} running now</p>
        </div>
        <div class="stat-card">
          <h3>Snapshot Storage</h3>
          <p class="stat">{formatBytes(sandboxStats.snapshotBytes)}</p>
          <p class="stat-sub">{sandboxStats.snapshots} snapshot(s)</p>
        </div>
        <div class="stat-card">
          <h3>Average per Snapshot</h3>
          <p class="stat">{formatBytes(sandboxStats.snapshots ? sandboxStats.snapshotBytes / sandboxStats.snapshots : 0)}</p>
          <p class="stat-sub">saved when a space stops</p>
        </div>
      </div>
    {:else}
      <p class="stat-sub">Couldn't load sandbox stats from Vercel.</p>
    {/if}
    {/if}
  {/if}

  {#if activeTab === 'users'}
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
                    <button class="link-btn" on:click={() => showSpacesOf(user)}>{user.spaceCount}</button>
                    {#if user.runningCount > 0}<span class="stat-sub"> ({user.runningCount} running)</span>{/if}
                  {:else}
                    0
                  {/if}
                </td>
                <td>{formatDate(user.last_active)}</td>
                <td>{user.max_spaces}</td>
                <td>{roleLabel(user)}</td>
                <td>
                  <button class="manage-btn" on:click={() => (managing = user)}>Manage</button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if filteredUsers.length > shownUsers.length}
        <button class="show-more-btn" on:click={() => (userLimit += PAGE_SIZE)}>
          Show more ({filteredUsers.length - shownUsers.length} left)
        </button>
      {/if}
    {/if}
  {/if}

  {#if activeTab === 'spaces'}
    <div class="spaces-controls">
      <input
        type="text"
        placeholder="Search by ID, name, owner, email, or sandbox..."
        bind:value={spaceSearch}
        class="search-input"
      />
      <select bind:value={spaceType} class="sort-select">
        <option value="all">All types</option>
        {#each spaceTypes as type}
          <option value={type}>{type}</option>
        {/each}
      </select>
      <select bind:value={spaceStatus} class="sort-select">
        <option value="all">Any status</option>
        <option value="running">Running</option>
        <option value="stopped">Stopped</option>
        <option value="locked">Locked</option>
        <option value="favorite">Favourited</option>
        <option value="inactive">Inactive &gt; {analytics.inactiveDays ?? 90} days</option>
        <option value="never">Never opened</option>
      </select>
      <select bind:value={spaceSort} class="sort-select">
        <option value="newest">Newest first</option>
        <option value="oldest">Oldest first</option>
        <option value="opened">Recently opened</option>
        <option value="owner">Owner A–Z</option>
        <option value="type">Type</option>
      </select>
      <span class="result-count">{filteredSpaces.length} of {spaces.length}</span>
    </div>
    <div class="spaces-controls">
      {#if can('spaces.delete') && selectedSpaces.size > 0}
        <button on:click={deleteSelectedSpaces} class="delete-selected-btn">
          Delete Selected ({selectedSpaces.size})
        </button>
      {/if}
    </div>
    {#if loadingSpaces}
      <p class="loading-note">Loading spaces...</p>
    {:else}
      <div class="table-container">
        <table>
          <thead>
            <tr>
              {#if can('spaces.delete')}<th><input type="checkbox" checked={allSelected} on:change={toggleSelectAll} /></th>{/if}
              <th>ID</th>
              <th>Name</th>
              <th>Type</th>
              <th>Owner</th>
              <th>Email</th>
              <th>Status</th>
              <th>Last Opened</th>
              <th>Created</th>
              <th>Sandbox</th>
              {#if canModerate || can('spaces.delete')}<th>Actions</th>{/if}
            </tr>
          </thead>
          <tbody>
            {#each shownSpaces as space (space.id)}
              <tr>
                {#if can('spaces.delete')}<td><input type="checkbox" checked={selectedSpaces.has(space.id)} on:change={() => toggleSpaceSelection(space.id)} /></td>{/if}
                <td>{space.id}</td>
                <td>{space.name ?? '—'}</td>
                <td>{space.type}</td>
                <td>{space.username}</td>
                <td>{space.email}</td>
                <td>
                  {space.locked_at ? 'Locked' : space.running ? 'Running' : 'Stopped'}
                  {#if space.locked_at && space.locked_reason}<p class="stat-sub">{space.locked_reason}</p>{/if}
                </td>
                <td>{lastOpened(space) ? new Date(lastOpened(space)).toLocaleString() : 'Never'}</td>
                <td>{formatDate(space.created_at)}</td>
                <td class="sandbox-name">{space.container_id ?? '—'}</td>
                {#if canModerate || can('spaces.delete')}
                  <td class="row-actions">
                    {#if canModerate}
                      <button class="manage-btn" on:click={() => (moderating = space)}>Moderate</button>
                    {/if}
                    {#if can('spaces.delete')}
                      <button on:click={() => deleteSpace(space)} class="delete-btn">Delete</button>
                    {/if}
                  </td>
                {/if}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if filteredSpaces.length > shownSpaces.length}
        <button class="show-more-btn" on:click={() => (spaceLimit += PAGE_SIZE)}>
          Show more ({filteredSpaces.length - shownSpaces.length} left)
        </button>
      {/if}
    {/if}
  {/if}
  {#if activeTab === 'usage' && can('usage.view')}
    <div class="spaces-controls">
      <select bind:value={usageDays} class="sort-select">
        <option value={1}>Last 24 hours</option>
        <option value={7}>Last 7 days</option>
        <option value={30}>Last 30 days</option>
      </select>
      {#if usage && usage.days === usageDays}
        <span class="result-count">
          {usage.users.length} {usage.users.length === 1 ? 'person' : 'people'}, {formatHours(usageTotal)} in total
        </span>
      {/if}
    </div>
    <p class="stat-sub">
      Time spaces were running, per person. Rows are highlighted when someone averaged more than {HEAVY_HOURS_PER_DAY} hours a day.
      Recording started on 2 Nov 2026, so longer periods fill in over time.
    </p>
    {#if loadingUsage && !(usage && usage.days === usageDays)}
      <p class="loading-note">Loading usage...</p>
    {:else if usage}
      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Username</th>
              <th>Email</th>
              <th>Running Time</th>
              <th>Per Day</th>
              <th>Starts</th>
              <th>Longest Run</th>
              <th>Days Active</th>
              <th>Now</th>
              <th>Last Started</th>
            </tr>
          </thead>
          <tbody>
            {#each usage.users as user (user.id)}
              <tr class:heavy={user.hours / usage.days > HEAVY_HOURS_PER_DAY}>
                <td><button class="link-btn" on:click={() => showSpacesOf(user)}>{user.username}</button></td>
                <td>{user.email}</td>
                <td>{formatHours(user.hours)}</td>
                <td>{formatHours(user.hours / usage.days)}</td>
                <td>{user.runs}</td>
                <td>{formatHours(user.longest_hours)}</td>
                <td>{user.active_days}</td>
                <td>{user.running_now ? 'Running' : '—'}</td>
                <td>{user.last_started ? new Date(user.last_started).toLocaleString() : '—'}</td>
              </tr>
            {:else}
              <tr><td colspan="9">No spaces ran in this period.</td></tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <p class="stat-sub">Couldn't load usage.</p>
    {/if}
  {/if}

  {#if activeTab === 'hackatime' && can('hackatime.view')}
    <AdminHackatime canImport={Boolean(me?.is_superadmin)} />
  {/if}

  {#if activeTab === 'types' && can('templates.manage')}
    <AdminSpaceTypes />
  {/if}

  {#if activeTab === 'logs' && can('logs.view')}
    <AdminLogs />
  {/if}

  {#if activeTab === 'give'}
    <AdminGiveRoles />
  {/if}

  {#if activeTab === 'roles' && me?.is_superadmin}
    <AdminRoles {users} on:changed={loadUsers} on:viewas={(e) => viewAs(e.detail)} />
  {/if}
</div>

{#if moderating}
  <SpaceModerationModal
    space={moderating}
    on:close={() => (moderating = null)}
    on:changed={loadSpaces}
  />
{/if}

{#if managing}
  <UserManageModal
    user={managing}
    {me}
    on:close={() => (managing = null)}
    on:changed={userChanged}
    on:showspaces={(e) => { managing = null; showSpacesOf(e.detail); }}
  />
{/if}

<style>
  .admin-panel {
    padding: 20px;
    max-width: 1200px;
    margin: 0 auto;
  }

  h1 {
    margin-bottom: 30px;
  }

  .tabs {
    display: flex;
    gap: 10px;
    margin-bottom: 20px;
    border-bottom: 2px solid var(--ui-border);
  }

  .tabs button {
    padding: 10px 20px;
    background: none;
    border: none;
    cursor: pointer;
    font-size: 16px;
    border-bottom: 3px solid transparent;
  }

  .tabs button.active {
    border-bottom-color: var(--ui-accent);
    font-weight: bold;
  }

  .view-as-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 16px;
    margin-bottom: 16px;
    border-radius: 8px;
    background: #fff3cd;
    color: #664d03;
    border: 1px solid #ffe69c;
    font-size: 14px;
  }

  .view-as-banner button,
  .delete-btn,
  .link-btn,
  .show-more-btn,
  .delete-selected-btn,
  .manage-btn {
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

  .view-as-banner button:active:not(:disabled),
  .delete-btn:active:not(:disabled),
  .link-btn:active:not(:disabled),
  .show-more-btn:active:not(:disabled),
  .delete-selected-btn:active:not(:disabled),
  .manage-btn:active:not(:disabled) {
    transform: translateY(1px);
  }

  .view-as-banner button:focus-visible,
  .delete-btn:focus-visible,
  .link-btn:focus-visible,
  .show-more-btn:focus-visible,
  .delete-selected-btn:focus-visible,
  .manage-btn:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .view-as-banner button:disabled,
  .delete-btn:disabled,
  .link-btn:disabled,
  .show-more-btn:disabled,
  .delete-selected-btn:disabled,
  .manage-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .view-as-banner button {
    background: transparent;
    border-color: color-mix(in srgb, #664d03 50%, transparent);
    color: #664d03;
  }

  .view-as-banner button:hover:not(:disabled) {
    border-color: color-mix(in srgb, #664d03 70%, transparent);
    background: color-mix(in srgb, #664d03 8%, transparent);
  }

  .analytics {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 20px;
  }

  .stat-card {
    padding: 20px;
    border: 1px solid var(--ui-border);
    border-radius: 8px;
    text-align: center;
  }

  .stat-card h3 {
    margin: 0 0 10px 0;
    font-size: 14px;
    color: var(--ui-text-muted);
  }

  .stat {
    font-size: 32px;
    font-weight: bold;
    margin: 0;
  }

  .stat-sub {
    margin: 6px 0 0 0;
    font-size: 12px;
    color: var(--ui-text-muted);
  }

  .growth-cards {
    margin-top: 12px;
  }

  .charts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
    gap: 20px;
    margin-top: 20px;
  }

  .stats-table {
    margin-top: 20px;
  }

  .stats-table summary {
    cursor: pointer;
    font-size: 14px;
    margin-bottom: 10px;
  }

  .section-heading {
    margin: 32px 0 16px 0;
    font-size: 18px;
  }

  .sandbox-name {
    font-family: monospace;
    font-size: 12px;
  }

  .result-count {
    font-size: 13px;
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

  input[type="number"] {
    width: 60px;
    padding: 5px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
  }

  input[type="checkbox"] {
    cursor: pointer;
  }

  .delete-btn {
    background: var(--red);
    border-color: transparent;
    color: var(--ui-on-accent);
  }

  .delete-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--red) 86%, var(--black));
  }

  .spaces-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-bottom: 15px;
  }

  tr.heavy td {
    background-color: rgba(230, 126, 34, 0.15);
  }

  .loading-note {
    color: var(--ui-text-muted);
  }

  .link-btn {
    padding: 0 12px;
    background: transparent;
    border-color: transparent;
    color: var(--ui-accent);
    min-height: 32px;
    font-size: 14px;
    border-radius: 8px;
  }

  .link-btn:hover:not(:disabled) {
    background: var(--ui-hover);
  }

  .show-more-btn {
    padding: 0 12px;
    background: transparent;
    border-color: transparent;
    color: var(--ui-text);
    display: flex;
    width: fit-content;
    margin: 15px auto 0;
  }

  .show-more-btn:hover:not(:disabled) {
    background: var(--ui-hover);
  }

  .search-input {
    flex: 1;
    min-width: 220px;
    padding: 8px 12px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    font-size: 14px;
  }

  .sort-select {
    padding: 8px 12px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    font-size: 14px;
    cursor: pointer;
  }

  .delete-selected-btn {
    background: var(--red);
    border-color: transparent;
    color: var(--ui-on-accent);
  }

  .delete-selected-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--red) 86%, var(--black));
  }

  .row-actions {
    white-space: nowrap;
  }

  .row-actions button + button {
    margin-left: 6px;
  }

  .manage-btn {
    background: transparent;
    border-color: var(--ui-border);
    color: var(--ui-text);
  }

  .manage-btn:hover:not(:disabled) {
    background: var(--ui-hover);
  }

  .manage-btn,
  .delete-btn {
    min-height: 32px;
    padding: 0 12px;
    font-size: 14px;
    border-radius: 8px;
  }
</style>
