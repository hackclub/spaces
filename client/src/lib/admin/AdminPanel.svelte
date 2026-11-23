<script>
  import { onMount } from 'svelte';
  import * as adminApi from '../api/admin.js';
  import AnalyticsTab from './AnalyticsTab.svelte';
  import UsersTab from './UsersTab.svelte';
  import SpacesTab from './SpacesTab.svelte';
  import UsageTab from './UsageTab.svelte';
  import HackatimeTab from './HackatimeTab.svelte';
  import SpaceTypesTab from './SpaceTypesTab.svelte';
  import LogsTab from './LogsTab.svelte';
  import RolesTab from './RolesTab.svelte';
  import GiveRolesTab from './GiveRolesTab.svelte';
  import UserManageModal from './UserManageModal.svelte';
  import SpaceModerationModal from './SpaceModerationModal.svelte';
  import { PAGE_SIZE, spaceSorts, spaceStatuses, userFilters, userSorts } from './helpers.js';
  import { userData } from '../../stores/user.svelte';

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
  let usage = null;
  let usageDays = 7;
  let stats = null;
  let statsDays = 30;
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
    !me?.is_superadmin && (me?.grantable_roles ?? []).length > 0 && 'give'
  ].filter(Boolean);
  const USAGE_PERIODS = [1, 7, 30];
  const STATS_PERIODS = [7, 30, 90];
  let activeTab = TABS[0];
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

  $: applyUrl(url);
  $: activeTab, userSearch, userFilter, userSort, spaceSearch, spaceType, spaceStatus, spaceSort, usageDays, statsDays, syncUrl();

  $: userSearch, userFilter, userSort, (userLimit = PAGE_SIZE);
  $: spaceSearch, spaceType, spaceStatus, spaceSort, (spaceLimit = PAGE_SIZE);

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
      <button class:active={activeTab === tab} aria-current={activeTab === tab ? 'page' : undefined} use:reveal={activeTab === tab} on:click={() => navigate(tabPath(tab))}>{TAB_LABELS[tab]}</button>
    {/each}
  </div>

  {#if TABS.length === 0}
    <p class="stat-sub">Your roles don't include anything in the admin panel yet.</p>
  {/if}

  {#if activeTab === 'analytics'}
    <AnalyticsTab {can} {analytics} {loadingAnalytics} {sandboxStats} {loadingSandboxStats} bind:stats bind:statsDays />
  {/if}

  {#if activeTab === 'users'}
    <UsersTab {users} {loadingUsers} bind:userSearch bind:userFilter bind:userSort bind:userLimit on:manage={(e) => (managing = e.detail)} on:showspaces={(e) => showSpacesOf(e.detail)} />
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
      on:moderate={(e) => (moderating = e.detail)}
      on:deleted={(e) => removeSpacesLocally(e.detail)}
    />
  {/if}

  {#if activeTab === 'usage' && can('usage.view')}
    <UsageTab bind:usage bind:usageDays on:showspaces={(e) => showSpacesOf(e.detail)} />
  {/if}

  {#if activeTab === 'hackatime' && can('hackatime.view')}
    <HackatimeTab canImport={Boolean(me?.is_superadmin)} />
  {/if}

  {#if activeTab === 'types' && can('templates.manage')}
    <SpaceTypesTab />
  {/if}

  {#if activeTab === 'logs' && can('logs.view')}
    <LogsTab />
  {/if}

  {#if activeTab === 'give'}
    <GiveRolesTab {users} on:changed={loadUsers} />
  {/if}

  {#if activeTab === 'roles' && me?.is_superadmin}
    <RolesTab {users} on:changed={loadUsers} on:viewas={(e) => viewAs(e.detail)} />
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
    on:openroles={() => { managing = null; navigate(tabPath(me?.is_superadmin ? 'roles' : 'give')); }}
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
    overflow-x: auto;
    scrollbar-width: none;
  }

  .tabs::-webkit-scrollbar {
    display: none;
  }

  .tabs button {
    flex-shrink: 0;
    padding: 10px 20px;
    background: none;
    border: none;
    cursor: pointer;
    font-size: var(--font-size-lg);
    white-space: nowrap;
    border-bottom: 3px solid transparent;
  }

  @media (max-width: 600px) {
    .admin-panel {
      padding: 16px;
    }

    h1 {
      margin-bottom: 16px;
    }

    .tabs {
      gap: 0;
      margin: 0 -16px 20px;
      padding: 0 8px;
    }

    .tabs button {
      padding: 10px 12px;
      font-size: var(--font-size-base);
    }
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
    font-size: var(--font-size-md);
  }

  .view-as-banner button {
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

  .view-as-banner button:active:not(:disabled) {
    transform: translateY(1px);
  }

  .view-as-banner button:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .view-as-banner button:disabled {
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

  .stat-sub {
    margin: 6px 0 0 0;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  input[type="number"] {
    width: 60px;
    padding: 5px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
  }
</style>
