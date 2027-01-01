<script>
  import { onMount } from 'svelte';
  import { errorMessage } from '../api/client.js';
  import { getLogs } from '../api/admin.js';
  import { formatDateTime } from '../dates.js';
  import { actionLabel, describeAction } from './admin-actions.js';

  let entries = $state([]);
  let actions = $state([]);
  let action = $state('');
  let search = $state('');
  let hasMore = $state(false);
  let loading = $state(false);
  let error = $state('');
  let searchTimer;

  function target(entry) {
    const parts = [];
    if (entry.target_email) parts.push(entry.target_email);
    if (entry.target_space_id)
      parts.push(`space #${entry.target_space_id}${entry.target_space_name ? ` (${entry.target_space_name})` : ''}`);
    return parts.join(' · ') || '—';
  }

  async function load(more = false) {
    loading = true;
    error = '';
    try {
      const data = await getLogs({
        action: action || null,
        search: search || null,
        before: more && entries.length ? entries[entries.length - 1].id : null,
      });
      entries = more ? [...entries, ...data.data.entries] : data.data.entries;
      actions = data.data.actions;
      hasMore = data.data.hasMore;
    } catch (err) {
      error = errorMessage(err, "Couldn't load the log.", "Couldn't load the log.");
    } finally {
      loading = false;
    }
  }

  function searchChanged() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => load(), 300);
  }

  onMount(() => load());
</script>

<div class="spaces-controls">
  <input
    type="text"
    class="search-input"
    aria-label="Search the log"
    placeholder="Search by email or space ID..."
    bind:value={search}
    oninput={searchChanged}
  />
  <select class="sort-select" aria-label="Action" bind:value={action} onchange={() => load()}>
    <option value="">All actions</option>
    {#each actions as name}
      <option value={name}>{actionLabel(name)}</option>
    {/each}
  </select>
</div>
<p class="stat-sub">
  Changes made in this panel, and every space and file opened while moderating. Superadmins and roles with “Read the
  admin log” can see it.
</p>

{#if error}
  <p class="stat-sub">{error}</p>
{:else if loading && entries.length === 0}
  <p class="loading-note">Loading log...</p>
{:else}
  <div class="table-container">
    <table>
      <thead>
        <tr>
          <th>When</th>
          <th>Who</th>
          <th>Action</th>
          <th>Target</th>
          <th>Details</th>
          <th>Reason</th>
        </tr>
      </thead>
      <tbody>
        {#each entries as entry (entry.id)}
          <tr>
            <td class="nowrap">{formatDateTime(entry.created_at)}</td>
            <td>{entry.actor_email ?? '—'}</td>
            <td>{actionLabel(entry.action)}</td>
            <td>{target(entry)}</td>
            <td class="details">{describeAction(entry) || '—'}</td>
            <td>{entry.reason ?? '—'}</td>
          </tr>
        {:else}
          <tr><td colspan="6">Nothing logged yet.</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if hasMore}
    <button class="btn btn-quiet show-more" disabled={loading} onclick={() => load(true)}>
      {loading ? 'Loading...' : 'Show older'}
    </button>
  {/if}
{/if}

<style>
  .spaces-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-bottom: 15px;
  }

  .search-input {
    flex: 1;
    min-width: 200px;
  }

  .stat-sub {
    margin: 6px 0 0 0;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  .loading-note {
    color: var(--ui-text-muted);
  }

  .table-container {
    overflow-x: auto;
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

  .nowrap {
    white-space: nowrap;
  }

  .details {
    font-size: var(--font-size-sm);
    word-break: break-word;
  }

  .show-more {
    display: flex;
    margin: 15px auto 0;
  }
</style>
