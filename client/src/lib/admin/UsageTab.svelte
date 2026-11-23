<script>
  import { createEventDispatcher } from 'svelte';
  import * as adminApi from '../api/admin.js';
  import { formatHours } from './helpers.js';

  export let usage = null;
  export let usageDays = 7;

  const HEAVY_HOURS_PER_DAY = 8;
  const dispatch = createEventDispatcher();

  let loadingUsage = false;

  async function loadUsage(days) {
    loadingUsage = true;
    try {
      const data = await adminApi.getUsage(days);
      if (data.data.days === usageDays) {
        usage = data.data;
      }
    } catch (err) {
      console.error('Failed to load usage:', err);
    } finally {
      loadingUsage = false;
    }
  }

  $: loadUsage(usageDays);
  $: usageTotal = (usage?.users ?? []).reduce((sum, user) => sum + user.hours, 0);
</script>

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
  Time spaces were running, per person, including spaces running now. Rows are highlighted when someone averaged more than {HEAVY_HOURS_PER_DAY} hours a day.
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
            <td><button class="btn btn-link btn-sm" on:click={() => dispatch('showspaces', user)}>{user.username}</button></td>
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

  tr.heavy td {
    background-color: rgba(230, 126, 34, 0.15);
  }

  .loading-note {
    color: var(--ui-text-muted);
  }

  .sort-select {
    padding: 8px 12px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    font-size: var(--font-size-md);
    cursor: pointer;
  }
</style>
