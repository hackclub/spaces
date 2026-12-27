<script>
  import { onMount } from 'svelte';
  import * as adminApi from '../api/admin.js';
  import AnalyticsTab from './AnalyticsTab.svelte';
  import UsersTab from './UsersTab.svelte';
  import SpacesTab from './SpacesTab.svelte';
  import UsageTab from './UsageTab.svelte';
  import LatencyTab from './LatencyTab.svelte';
  import HackatimeTab from './HackatimeTab.svelte';
  import SpaceTypesTab from './SpaceTypesTab.svelte';
  import EventsTab from './EventsTab.svelte';
  import LogsTab from './LogsTab.svelte';
  import RolesTab from './RolesTab.svelte';
  import GiveRolesTab from './GiveRolesTab.svelte';
  import McpTab from './McpTab.svelte';
  import UserManageModal from './UserManageModal.svelte';
  import SpaceModerationModal from './SpaceModerationModal.svelte';
  import { PAGE_SIZE, spaceSorts, spaceStatuses, userFilters, userSorts } from './helpers.js';
  import { userData } from '../../stores/user.svelte.js';

  let analytics = $state({
    totalUsers: 0,
    totalSpaces: 0,
    activeSpaces: 0,
    inactiveSpaces: 0,
    inactiveDays: 90,
  });
  let signInEmails = $state(null);
  let unusual = $state(null);
  let sandboxStats = $state(null);
  let users = $state([]);
  let spaces = $state([]);
  let loadingAnalytics = $state(true);
  let loadingSandboxStats = $state(true);
  let loadingUsers = $state(true);
  let loadingSpaces = $state(true);
  let usage = $state(null);
  let usageDays = $state(7);
  let latencyDays = $state(7);
  let stats = $state(null);
  let statsDays = $state(30);
  let managing = $state(null);
  let moderating = $state(null);
  const me = userData.user;

  let { url = '/admin', navigate = () => {} } = $props();

  const can = (permission) => Boolean(me?.is_superadmin || me?.permissions?.includes(permission));
  const canModerate = can('moderation.lock') || can('moderation.files') || can('moderation.full_access');
  const TAB_LABELS = {
    analytics: 'Analytics',
    users: 'Users',
    spaces: 'Spaces',
    usage: 'Usage',
    latency: 'Latency',
    hackatime: 'Hackatime',
    logs: 'Logs',
    types: 'Space types',
    events: 'Events',
    roles: 'Roles',
    give: 'Give roles',
    mcp: 'MCP access',
  };
  const TABS = [
    (can('stats.view') || can('sandbox.view')) && 'analytics',
    can('users.view') && 'users',
    can('events.manage') && 'events',
    can('spaces.view') && 'spaces',
    can('usage.view') && 'usage',
    can('usage.view') && 'latency',
    can('hackatime.view') && 'hackatime',
    can('templates.manage') && 'types',
    can('logs.view') && 'logs',
    me?.is_superadmin && 'roles',
    !me?.is_superadmin && (me?.grantable_roles ?? []).length > 0 && 'give',
    (me?.is_superadmin || (me?.permissions ?? []).some((key) => key !== 'spaces.skip_verification')) && 'mcp',
  ].filter(Boolean);
  const TAB_GROUPS = [
    { label: 'Overview', tabs: ['analytics', 'usage', 'latency', 'hackatime'] },
    { label: 'People', tabs: ['users', 'events', 'roles', 'give'] },
    { label: 'Spaces', tabs: ['spaces', 'types'] },
    { label: 'Records', tabs: ['logs', 'mcp'] },
  ]
    .map((group) => ({ ...group, tabs: group.tabs.filter((tab) => TABS.includes(tab)) }))
    .filter((group) => group.tabs.length > 0);
  const USAGE_PERIODS = [1, 7, 30];
  const STATS_PERIODS = [7, 30, 90];
  let activeTab = $state(TABS[0]);
  let userSearch = $state('');
  let userFilter = $state('all');
  let userSort = $state('newest');
  let userLimit = $state(PAGE_SIZE);
  let spaceSearch = $state('');
  let spaceType = $state('all');
  let spaceStatus = $state('all');
  let spaceSort = $state('newest');
  let spaceLimit = $state(PAGE_SIZE);
  let selectedSpaces = $state(new Set());

  function removeSpacesLocally(deletedIds) {
    const ids = new Set(deletedIds);
    const removed = spaces.filter((space) => ids.has(space.id));
    if (removed.length === 0) return;

    spaces = spaces.filter((space) => !ids.has(space.id));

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
      activeSpaces: Math.max(0, analytics.activeSpaces - removed.filter((s) => s.running).length),
    };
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
      params.set('days', String(statsDays));
    }
    if (tab === 'usage' && usageDays !== 7) {
      params.set('days', String(usageDays));
    }
    if (tab === 'latency' && latencyDays !== 7) {
      params.set('days', String(latencyDays));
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
      userFilter =
        params.get('filter') in userFilters || params.get('filter')?.startsWith('role:') ? params.get('filter') : 'all';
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
    if (activeTab === 'latency') {
      const days = Number(params.get('days'));
      latencyDays = USAGE_PERIODS.includes(days) ? days : 7;
    }
  }

  function syncUrl() {
    const next = tabPath(activeTab);
    if (window.location.pathname + window.location.search !== next) {
      history.replaceState(null, '', next);
    }
  }

  $effect.pre(() => {
    applyUrl(url);
  });
  $effect.pre(() => {
    activeTab;
    userSearch;
    userFilter;
    userSort;
    spaceSearch;
    spaceType;
    spaceStatus;
    spaceSort;
    usageDays;
    latencyDays;
    statsDays;
    syncUrl();
  });

  $effect.pre(() => {
    userSearch;
    userFilter;
    userSort;
    userLimit = PAGE_SIZE;
  });
  $effect.pre(() => {
    spaceSearch;
    spaceType;
    spaceStatus;
    spaceSort;
    spaceLimit = PAGE_SIZE;
  });

  onMount(() => {
    loadData();
  });

  function loadData() {
    if (TABS.length > 0) loadSignInEmails();
    if (can('usage.view')) loadUnusualRuns();
    if (can('stats.view')) loadAnalytics();
    if (can('sandbox.view')) loadSandboxStats();
    if (can('users.view')) loadUsers();
    if (can('spaces.view')) loadSpaces();
  }

  async function loadSignInEmails() {
    try {
      signInEmails = (await adminApi.getSignInEmails()).data;
    } catch (err) {
      console.error('Failed to load sign-in email use:', err);
    }
  }

  async function loadUnusualRuns() {
    try {
      unusual = (await adminApi.listUnusualRuns()).data;
    } catch (err) {
      console.error('Failed to load unusual runs:', err);
    }
  }

  async function loadAnalytics() {
    try {
      analytics = (await adminApi.getAnalytics()).data;
    } catch (err) {
      console.error('Failed to load analytics:', err);
    } finally {
      loadingAnalytics = false;
    }
  }

  async function loadSandboxStats() {
    try {
      sandboxStats = (await adminApi.getSandboxStats()).data;
    } catch (err) {
      console.error('Failed to load sandbox stats:', err);
      sandboxStats = null;
    } finally {
      loadingSandboxStats = false;
    }
  }

  async function loadUsers() {
    try {
      users = (await adminApi.listUsers()).data;
    } catch (err) {
      console.error('Failed to load users:', err);
    } finally {
      loadingUsers = false;
    }
  }

  async function loadSpaces() {
    try {
      spaces = (await adminApi.listSpaces()).data;
    } catch (err) {
      console.error('Failed to load spaces:', err);
    } finally {
      loadingSpaces = false;
    }
  }

  function userChanged() {
    loadUsers();
    if (can('stats.view')) loadAnalytics();
  }

  function reveal(node, active) {
    const show = (value) => {
      if (value) node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    show(active);
    return { update: show };
  }

  async function viewAs(role) {
    await userData.viewAs([role.id]);
    navigate('/admin');
  }

  async function stopViewing() {
    await userData.stopViewing();
    navigate('/admin/roles');
  }
</script>

<div class="page admin-panel">
  <header class="page-head">
    <h1 class="page-title">Admin panel</h1>
  </header>

  {#if me?.viewing_as}
    <div class="banner" role="status">
      <span>
        You're seeing the panel as <strong>{me.viewing_as.map((role) => role.name).join(', ')}</strong>. Anything you do
        here is real and logged as you, with only this role's permissions.
      </span>
      <button class="btn btn-secondary" onclick={stopViewing}>Stop and go back to superadmin</button>
    </div>
  {/if}

  {#if signInEmails?.nearly_used}
    <div class="banner" role="status">
      <span>
        <strong>
          {signInEmails.used >= signInEmails.limit
            ? 'Sign-in emails are used up.'
            : 'Sign-in emails are nearly used up.'}
        </strong>
        {signInEmails.used} of {signInEmails.limit} were sent this hour. At {signInEmails.limit}, nobody can get a code
        by email until {new Date(signInEmails.resets_at).toLocaleTimeString(undefined, {
          hour: 'numeric',
          minute: '2-digit',
        })}. Signing in with HCA still works.
      </span>
    </div>
  {/if}

  {#if unusual?.spaces.length > 0 && activeTab !== 'usage'}
    <div class="banner" role="status">
      <span>
        <strong>
          {unusual.spaces.length === 1 ? '1 space' : `${unusual.spaces.length} spaces`} had unusual runs.
        </strong>
        They used far more processor time or sent far more data than spaces usually do, and nobody has checked them yet.
      </span>
      <button class="btn btn-secondary" onclick={() => navigate(tabPath('usage'))}>Take a look</button>
    </div>
  {/if}

  {#if TABS.length === 0}
    <p class="stat-sub">Your roles don't include anything in the admin panel yet.</p>
  {/if}

  <div class="admin-layout" class:empty={TABS.length === 0}>
    {#if TABS.length > 0}
      <nav class="admin-nav" aria-label="Admin sections">
        {#each TAB_GROUPS as group (group.label)}
          <div class="nav-group">
            <p class="nav-group-label">{group.label}</p>
            {#each group.tabs as tab (tab)}
              <button
                class="nav-item"
                class:active={activeTab === tab}
                aria-current={activeTab === tab ? 'page' : undefined}
                use:reveal={activeTab === tab}
                onclick={() => navigate(tabPath(tab))}
              >
                {TAB_LABELS[tab]}
              </button>
            {/each}
          </div>
        {/each}
      </nav>
    {/if}

    <div class="admin-content">
      {#if activeTab === 'analytics'}
        <AnalyticsTab
          {can}
          {analytics}
          {loadingAnalytics}
          {sandboxStats}
          {loadingSandboxStats}
          bind:stats
          bind:statsDays
        />
      {/if}

      {#if activeTab === 'users'}
        <UsersTab
          {users}
          canSuspend={can('users.suspend')}
          {loadingUsers}
          bind:userSearch
          bind:userFilter
          bind:userSort
          bind:userLimit
          onmanage={(detail) => (managing = detail)}
          onshowspaces={(detail) => showSpacesOf(detail)}
        />
      {/if}

      {#if activeTab === 'spaces'}
        <SpacesTab
          {can}
          {canModerate}
          {spaces}
          {loadingSpaces}
          inactiveDays={analytics.inactiveDays}
          bind:spaceSearch
          bind:spaceType
          bind:spaceStatus
          bind:spaceSort
          bind:spaceLimit
          bind:selectedSpaces
          onmoderate={(detail) => (moderating = detail)}
          ondeleted={(detail) => removeSpacesLocally(detail)}
        />
      {/if}

      {#if activeTab === 'usage' && can('usage.view')}
        <UsageTab
          bind:usage
          bind:usageDays
          {unusual}
          onshowspaces={(detail) => showSpacesOf(detail)}
          onchecked={loadUnusualRuns}
        />
      {/if}

      {#if activeTab === 'latency' && can('usage.view')}
        <LatencyTab bind:days={latencyDays} />
      {/if}

      {#if activeTab === 'hackatime' && can('hackatime.view')}
        <HackatimeTab canImport={Boolean(me?.is_superadmin)} />
      {/if}

      {#if activeTab === 'events' && can('events.manage')}
        <EventsTab />
      {/if}

      {#if activeTab === 'types' && can('templates.manage')}
        <SpaceTypesTab canSetBeta={can('beta.manage')} canCleanSnapshots={Boolean(me?.is_superadmin)} />
      {/if}

      {#if activeTab === 'logs' && can('logs.view')}
        <LogsTab />
      {/if}

      {#if activeTab === 'mcp'}
        <McpTab seesEveryone={Boolean(me?.is_superadmin)} />
      {/if}

      {#if activeTab === 'give'}
        <GiveRolesTab {users} onchanged={loadUsers} />
      {/if}

      {#if activeTab === 'roles' && me?.is_superadmin}
        <RolesTab {users} onchanged={loadUsers} onviewas={(detail) => viewAs(detail)} />
      {/if}
    </div>
  </div>
</div>

{#if moderating}
  <SpaceModerationModal space={moderating} onclose={() => (moderating = null)} onchanged={loadSpaces} />
{/if}

{#if managing}
  <UserManageModal
    user={managing}
    {me}
    onclose={() => (managing = null)}
    onchanged={userChanged}
    onshowspaces={(detail) => {
      managing = null;
      showSpacesOf(detail);
    }}
    onopenroles={() => {
      managing = null;
      navigate(tabPath(me?.is_superadmin ? 'roles' : 'give'));
    }}
  />
{/if}

<style>
  .admin-panel {
    --page-width: 1440px;
  }

  .admin-layout {
    display: grid;
    grid-template-columns: 200px minmax(0, 1fr);
    gap: 40px;
    align-items: start;
  }

  .admin-layout.empty {
    grid-template-columns: minmax(0, 1fr);
  }

  .admin-nav {
    position: sticky;
    top: 24px;
    display: flex;
    flex-direction: column;
    gap: 20px;
    padding-right: 20px;
    border-right: 1px solid var(--ui-border-soft);
  }

  .nav-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .nav-group-label {
    margin: 0 0 6px;
    padding: 0 12px;
    font-size: var(--font-size-xs);
    font-weight: bold;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--ui-text-muted);
  }

  .nav-item {
    position: relative;
    width: 100%;
    padding: 8px 12px;
    border: none;
    border-radius: 8px;
    background: none;
    color: var(--ui-text-secondary);
    font: inherit;
    font-size: var(--font-size-base);
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background 0.12s ease-in-out,
      color 0.12s ease-in-out;
  }

  .nav-item:hover {
    background: var(--ui-hover);
    color: var(--ui-text);
  }

  .nav-item:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: 2px;
  }

  .nav-item.active {
    background: color-mix(in srgb, var(--ui-accent) 14%, transparent);
    color: var(--ui-text);
    font-weight: bold;
  }

  .nav-item.active::before {
    content: '';
    position: absolute;
    left: 0;
    top: 8px;
    bottom: 8px;
    width: 3px;
    border-radius: 2px;
    background: var(--ui-accent);
  }

  @media (max-width: 900px) {
    .admin-layout {
      grid-template-columns: minmax(0, 1fr);
      gap: 20px;
    }

    .admin-nav {
      position: static;
      flex-direction: row;
      gap: 4px;
      margin: 0 calc(-1 * var(--page-gutter));
      padding: 0 calc(var(--page-gutter) - 8px) 8px;
      border-right: none;
      border-bottom: 1px solid var(--ui-border-soft);
      overflow-x: auto;
      scrollbar-width: none;
    }

    .admin-nav::-webkit-scrollbar {
      display: none;
    }

    .nav-group {
      flex-direction: row;
      flex-shrink: 0;
    }

    .nav-group-label {
      display: none;
    }

    .nav-item {
      width: auto;
    }

    .nav-item.active::before {
      left: 12px;
      right: 12px;
      top: auto;
      bottom: -9px;
      width: auto;
      height: 3px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .nav-item {
      transition: none;
    }
  }

  .banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 16px;
    margin-bottom: 16px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--orange) 12%, transparent);
    color: var(--ui-text);
    border: 1px solid var(--orange);
    font-size: var(--font-size-md);
  }

  .stat-sub {
    margin: 6px 0 0 0;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }
</style>
