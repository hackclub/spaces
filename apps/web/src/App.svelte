<script>
  import { onMount } from 'svelte';
  import Landing from './lib/Landing.svelte';
  import Auth from './lib/Auth.svelte';
  import ClubMemberAuth from './lib/ClubMemberAuth.svelte';
  import Signup from './lib/Signup.svelte';
  import JoinEvent from './lib/JoinEvent.svelte';
  import Dashboard from './lib/dashboard/Dashboard.svelte';
  import OpenSpace from './lib/OpenSpace.svelte';
  import Settings from './lib/settings/Settings.svelte';
  import Clubs from './lib/clubs/Clubs.svelte';
  import { onUnauthorized } from './lib/api/client.js';
  import { signOut } from './lib/api/users.js';
  import {
    url,
    navigate,
    matchRoute,
    handleOAuthReturn,
    justSignedIn,
    leavesHomeOnLoad,
    takeReturn,
  } from './lib/router.js';
  import { forgetSession, mayBeSignedIn, rememberSignedIn, signedInBefore } from './lib/signedInBefore.js';
  import { theme } from './stores/theme.svelte.js';
  import HackatimePrompt from './lib/HackatimePrompt.svelte';
  import UsernamePrompt from './lib/UsernamePrompt.svelte';
  import ConfirmDialog from './lib/components/ConfirmDialog.svelte';
  import AppHeader from './lib/components/AppHeader.svelte';
  import ListError from './lib/components/ListError.svelte';

  import { userData } from './stores/user.svelte.js';

  const loadAdminPanel = () => import('./lib/admin/AdminPanel.svelte');

  let ready = $state(false);
  let isAuthenticated = $state(false);
  let spaces = $state([]);
  let spacesLoaded = $state(false);
  let hackatimePromptClosed = $state(false);
  let sessionEnded = $state(false);
  let unreachable = $state(false);
  let checkedAt = 0;
  const expected = (mayBeSignedIn() || justSignedIn()) && !leavesHomeOnLoad();

  let signedIn = $derived(isAuthenticated && Boolean(userData.user));
  let route = $derived(matchRoute($url));
  let page = $derived(route?.page);
  let opening = $derived(!ready && expected && ['home', 'open'].includes(page));
  let openId = $derived($url.match(/^\/open\/(\d+)\/?$/)?.[1]);

  $effect.pre(() => {
    if (ready) {
      if (!route) navigate('/', { replace: true });
      else if (signedIn && route.access === 'guest') navigate('/', { replace: true });
      else if (signedIn && page === 'admin' && !userData.user.is_admin) navigate('/', { replace: true });
      else if (signedIn && page === 'club' && !userData.user.club) navigate('/', { replace: true });
      else if (page === 'open' && !openId) navigate('/', { replace: true });
    }
  });

  onMount(() =>
    onUnauthorized(({ sentAt }) => {
      if (isAuthenticated && sentAt >= checkedAt) {
        clearSession();
        sessionEnded = true;
        if (page === 'home') navigate('/signin');
      }
    }),
  );

  function clearSession() {
    isAuthenticated = false;
    spaces = [];
    spacesLoaded = false;
    forgetSession();
  }

  async function checkSession() {
    checkedAt = performance.now();
    isAuthenticated = await userData.refresh();
    if (isAuthenticated) rememberSignedIn();
    else if (!userData.unreachable) forgetSession();
  }

  async function load() {
    unreachable = false;
    await checkSession();
    if (opening && userData.unreachable) {
      unreachable = true;
      return;
    }
    if (isAuthenticated) theme.adoptAccount(userData.user?.theme);
    handleOAuthReturn(isAuthenticated);
    if (isAuthenticated) {
      const next = takeReturn();
      if (next) navigate(next, { replace: true });
    }
    ready = true;
  }

  load();

  async function handleAuthenticated() {
    await checkSession();
    if (isAuthenticated) {
      sessionEnded = false;
      theme.adoptAccount(userData.user?.theme);
    }
    if (isAuthenticated && route?.access === 'guest') navigate(takeReturn() ?? '/', { replace: true });
  }

  async function handleSignOut() {
    try {
      await signOut();
    } catch (err) {
      console.error('Sign out error:', err);
    }

    clearSession();
    navigate('/');
  }

  $effect.pre(() => {
    if (page === 'home' && !signedIn) sessionEnded = false;
  });
</script>

{#if ready && signedIn}
  {#if userData.user.username_state === 'choose' && !userData.user.viewing_as}
    <UsernamePrompt />
  {:else if userData.user.hackatime_prompt && !hackatimePromptClosed && !['settings', 'open'].includes(page)}
    <HackatimePrompt onclose={() => (hackatimePromptClosed = true)} />
  {/if}
{/if}

{#if opening || (ready && signedIn)}
  <AppHeader
    {page}
    loading={opening}
    username={userData.user?.username}
    displayName={userData.user?.slack_display_name}
    avatarUrl={userData.user?.slack_avatar_url}
    isAdmin={userData.user?.is_admin}
    hasClub={Boolean(userData.user?.club)}
    onsignout={handleSignOut}
  />
{/if}

<main>
  {#if opening && unreachable}
    <div class="page">
      <ListError message="Couldn't load your spaces." onretry={load} />
    </div>
  {:else if opening || (ready && signedIn)}
    {#if page === 'admin' && userData.user.is_admin}
      {#await loadAdminPanel() then { default: AdminPanel }}
        {#key userData.user}
          <AdminPanel url={$url} {navigate} />
        {/key}
      {/await}
    {:else if page === 'settings'}
      <Settings />
    {:else if page === 'club'}
      <Clubs />
    {:else if page === 'join'}
      <JoinEvent signedIn />
    {:else if page === 'open' && openId}
      {#key openId}
        <OpenSpace spaceId={openId} />
      {/key}
    {:else if page === 'home'}
      <Dashboard bind:spaces bind:loaded={spacesLoaded} onsettings={() => navigate('/settings')} />
    {/if}
  {:else if ready}
    {#if sessionEnded}
      <p class="session-notice" role="status">Your session ended. Sign in again.</p>
    {/if}
    {#if page === 'club-signin'}
      <ClubMemberAuth onauthenticated={handleAuthenticated} onback={() => navigate('/signin')} />
    {:else if page === 'signup'}
      <Signup />
    {:else if page === 'join'}
      <JoinEvent onauthenticated={handleAuthenticated} />
    {:else if page === 'home'}
      <Landing ongetstarted={() => navigate(signedInBefore() ? '/signin' : '/signup')} />
    {:else if route}
      <Auth onauthenticated={handleAuthenticated} />
    {/if}
  {/if}
</main>

<ConfirmDialog />

<style>
  main {
    position: relative;
    width: 100%;
  }

  .session-notice {
    position: fixed;
    bottom: 24px;
    left: 25%;
    z-index: 10;
    transform: translateX(-50%);
    width: max-content;
    max-width: calc(100% - 32px);
    margin: 0;
    padding: 10px 16px;
    border: 2px solid var(--ui-border);
    border-radius: 10px;
    background: var(--ui-panel);
    color: var(--ui-text);
    font-size: var(--font-size-base);
    font-weight: bold;
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.12);
  }

  @media (max-width: 768px) {
    .session-notice {
      bottom: 16px;
      left: 50%;
    }
  }
</style>
