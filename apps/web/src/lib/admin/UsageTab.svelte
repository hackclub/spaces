<script>
  import * as adminApi from '../api/admin.js';
  import UnusualRuns from './UnusualRuns.svelte';
  import { formatBytes } from '../bytes.js';
  import { formatDateTime, formatHours } from './helpers.js';

  let { usage = $bindable(null), usageDays = $bindable(7), unusual = null, onshowspaces, onchecked } = $props();

  const HEAVY_HOURS_PER_DAY = 8;

  let loadingUsage = $state(false);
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

  $effect.pre(() => {
    loadUsage(usageDays);
  });
  let usageTotal = $derived((usage?.users ?? []).reduce((sum, user) => sum + user.hours, 0));
</script>

{#if unusual}
  <UnusualRuns {unusual} {onshowspaces} {onchecked} />
{/if}

<h2>Per person</h2>
<div class="spaces-controls">
  <select bind:value={usageDays} class="sort-select" aria-label="Period">
    <option value={1}>Last 24 hours</option>
    <option value={7}>Last 7 days</option>
    <option value={30}>Last 30 days</option>
  </select>
  {#if usage && usage.days === usageDays}
    <span class="result-count">
      {usage.users.length}
      {usage.users.length === 1 ? 'person' : 'people'}, {formatHours(usageTotal)} in total
    </span>
  {/if}
</div>
<p class="stat-sub">
  Time spaces were running, per person, including spaces running now. Rows are highlighted when someone averaged more
  than {HEAVY_HOURS_PER_DAY} hours a day. Recording started on Nov 2, 2026, so longer periods fill in over time. Processor
  time and data sent are recorded since Dec 27, 2026 and count once a space stops.
</p>
{#if loadingUsage && !(usage && usage.days === usageDays)}
  <p class="loading-note">Loading usage...</p>
{:else if usage}
  <div class="table-container">
    <table>
      <thead>
        <tr>
          <th>Username</th>
          <th>Running time</th>
          <th>Per day</th>
          <th>Starts</th>
          <th>Longest run</th>
          <th>Processor time</th>
          <th>Sent</th>
          <th>Days active</th>
          <th>Now</th>
          <th>Last started</th>
        </tr>
      </thead>
      <tbody>
        {#each usage.users as user (user.id)}
          <tr class:heavy={user.hours / usage.days > HEAVY_HOURS_PER_DAY}>
            <td>
              <button class="btn btn-link btn-sm" onclick={() => onshowspaces?.(user)}>{user.username}</button>
              <span class="detail">{user.email}</span>
            </td>
            <td>{formatHours(user.hours)}</td>
            <td>{formatHours(user.hours / usage.days)}</td>
            <td>{user.runs}</td>
            <td>{formatHours(user.longest_hours)}</td>
            <td>{user.cpu_hours ? formatHours(user.cpu_hours) : '—'}</td>
            <td>{user.sent_bytes ? formatBytes(user.sent_bytes) : '—'}</td>
            <td>{user.active_days}</td>
            <td>{user.running_now ? 'Running' : '—'}</td>
            <td>{formatDateTime(user.last_started)}</td>
          </tr>
        {:else}
          <tr><td colspan="10">No spaces ran in this period.</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
{:else}
  <p class="stat-sub">Couldn't load usage.</p>
{/if}

<style>
  h2 {
    margin: 0 0 10px 0;
    font-size: var(--font-size-lg);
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

  .detail {
    display: block;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  td .btn-link {
    padding-left: 0;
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
</style>
