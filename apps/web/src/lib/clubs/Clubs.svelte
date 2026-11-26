<script>
  import { onMount } from 'svelte';
  import { errorMessage } from '../api/client.js';
  import * as clubsApi from '../api/clubs.js';
  import { userData } from '../../stores/user.svelte.js';
  import { navigate } from '../router.js';
  import ClubInfo from './ClubInfo.svelte';
  import ClubShips from './ClubShips.svelte';

  let clubData = $state(null);
  let ships = $state([]);
  let loading = $state(true);
  let checking = $state(false);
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
      } else {
        await userData.refresh();
        navigate('/', { replace: true });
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

  async function checkAgain() {
    checking = true;
    error = '';
    message = '';
    try {
      const data = await clubsApi.refreshClub();
      await userData.refresh();
      if (!data.data.club) {
        navigate('/', { replace: true });
        return;
      }
      clubData = data.data.club;
      message = 'Club info is up to date.';
      loadShips();
    } catch (err) {
      error = errorMessage(err, "Couldn't check your club.");
    } finally {
      checking = false;
    }
  }
</script>

<div class="page page-narrow">
  <header class="page-head">
    <h1 class="page-title">My club</h1>
  </header>

  {#if loading}
    <div class="loading">Loading club information...</div>
  {:else if !clubData}
    {#if error}
      <div class="error">{error}</div>
    {/if}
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
      <ClubInfo club={clubData} busy={checking} oncheck={checkAgain} />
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
