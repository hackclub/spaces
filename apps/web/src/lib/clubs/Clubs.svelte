<script>
  import { onMount } from 'svelte';
  import { confirmAction } from '../confirm.svelte.js';
  import { errorMessage } from '../api/client.js';
  import * as clubsApi from '../api/clubs.js';
  import { userData } from '../../stores/user.svelte.js';
  import ClubLinkPrompt from './ClubLinkPrompt.svelte';
  import ClubInfo from './ClubInfo.svelte';
  import ClubShips from './ClubShips.svelte';

  let clubData = $state(null);
  let ships = $state([]);
  let loading = $state(true);
  let linkLoading = $state(false);
  let shipsLoading = $state(false);
  let shipsError = $state('');
  let error = $state('');
  let message = $state('');
  let activeTab = $state('info');

  onMount(() => {
    loadClubData();
  });

  async function loadClubData() {
    loading = true;
    error = '';

    try {
      const data = await clubsApi.getMyClub();
      clubData = data.data.club;
      if (clubData) {
        loadShips();
      }
    } catch (err) {
      error = errorMessage(err, 'Failed to load club data');
      console.error(err);
    } finally {
      loading = false;
    }
  }

  async function loadShips() {
    shipsLoading = true;
    shipsError = '';

    try {
      const data = await clubsApi.getMyClubShips();
      ships = data.data.ships || [];
    } catch (err) {
      console.error('Failed to load ships:', err);
      shipsError = errorMessage(err, "Couldn't load your club's ships.", "Couldn't load your club's ships.");
    } finally {
      shipsLoading = false;
    }
  }

  async function connectClub() {
    linkLoading = true;
    error = '';
    message = '';

    try {
      await clubsApi.linkClub();
      message = 'Club connected.';
      await loadClubData();
    } catch (err) {
      error = linkError(err);
      console.error(err);
    } finally {
      linkLoading = false;
    }
  }

  function linkError(err) {
    const email = userData.user?.email;
    if (err?.status === 404)
      return `${email} isn't on any club's leader or member list. Ask your club leader to add it, or change your email to the one your club has.`;
    if (err?.status === 403)
      return 'Club leaders need a Hack Club account. Connect it in Settings, then connect your club again.';
    return errorMessage(err, "Couldn't connect your club.");
  }

  async function disconnectClub() {
    error = '';
    message = '';
    const clubName = clubData.displayName || clubData.name;
    const disconnected = await confirmAction({
      title: `Disconnect ${clubName}?`,
      message: `You stop being a ${clubData.role === 'leader' ? 'leader' : 'member'} of ${clubName} on Spaces, and this page stops showing its info and ships. You can connect it again with your registered email.`,
      warning: 'Without a club, you can only create new spaces if your Hack Club account is connected and verified.',
      confirmLabel: 'Disconnect club',
      busyLabel: 'Disconnecting…',
      action: clubsApi.unlinkClub,
    });
    if (!disconnected) return;
    message = 'Club disconnected.';
    clubData = null;
    ships = [];
  }
</script>

<div class="page page-narrow">
  <header class="page-head">
    <h1 class="page-title">My club</h1>
  </header>

  {#if loading}
    <div class="loading">Loading club information...</div>
  {:else if !clubData}
    <ClubLinkPrompt {error} {message} email={userData.user?.email} loading={linkLoading} onconnect={connectClub} />
  {:else}
    <div class="club-tabs">
      <button
        class="tab-btn"
        class:active={activeTab === 'info'}
        aria-pressed={activeTab === 'info'}
        onclick={() => (activeTab = 'info')}
      >
        Club info
      </button>
      <button
        class="tab-btn"
        class:active={activeTab === 'ships'}
        aria-pressed={activeTab === 'ships'}
        onclick={() => (activeTab = 'ships')}
      >
        Ships{shipsLoading || shipsError ? '' : ` (${ships.length})`}
      </button>
    </div>

    {#if error}
      <div class="error">{error}</div>
    {/if}
    {#if message}
      <div class="success">{message}</div>
    {/if}

    {#if activeTab === 'info'}
      <ClubInfo club={clubData} {loading} busy={linkLoading} onrefresh={loadClubData} ondisconnect={disconnectClub} />
    {:else if activeTab === 'ships'}
      <ClubShips {ships} loading={shipsLoading} error={shipsError} />
    {/if}
  {/if}
</div>

<style>
  .loading {
    text-align: center;
    padding: 40px;
    color: var(--ui-text-muted);
  }

  .club-tabs {
    display: flex;
    gap: 4px;
    margin-bottom: 20px;
    padding: 4px;
    background: var(--ui-surface-alt);
    border: 1px solid var(--ui-border-soft);
    border-radius: 12px;
  }

  .tab-btn {
    flex: 1;
    min-height: 36px;
    padding: 0 16px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--ui-text-muted);
    font-family:
      Phantom Sans,
      sans-serif;
    font-size: var(--font-size-md);
    font-weight: bold;
    cursor: pointer;
    transition:
      background 0.15s ease-in-out,
      color 0.15s ease-in-out;
  }

  .tab-btn:hover:not(.active) {
    color: var(--ui-text);
  }

  .tab-btn:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: 2px;
  }

  .tab-btn.active {
    background: var(--white);
    color: var(--ui-text);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
  }

  .error {
    color: var(--ui-danger);
    margin-bottom: 15px;
    padding: 10px;
    background: color-mix(in srgb, var(--red) 10%, transparent);
    border-radius: 4px;
  }

  .success {
    color: var(--ui-success);
    margin-bottom: 15px;
    padding: 10px;
    background: color-mix(in srgb, var(--green) 12%, transparent);
    border-radius: 4px;
  }
</style>
