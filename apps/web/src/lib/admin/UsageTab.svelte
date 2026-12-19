<script>
  import * as adminApi from '../api/admin.js';
  import { formatDateTime, formatHours } from './helpers.js';

  let { usage = $bindable(null), usageDays = $bindable(7), onshowspaces } = $props();

  const HEAVY_HOURS_PER_DAY = 8;

  let loadingUsage = $state(false);
  let measurements = $state(null);
  let measurementsFailed = $state(false);

  const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });
  const countryName = (code) => (code ? (countryNames.of(code) ?? code) : 'Unknown');
  const seconds = (ms) => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`);
  const millis = (ms) => (ms == null ? '—' : `${ms} ms`);

  async function loadMeasurements(days) {
    measurementsFailed = false;
    try {
      const data = await adminApi.getMeasurements(days);
      if (data.data.days === usageDays) {
        measurements = data.data;
      }
    } catch (err) {
      console.error('Failed to load measurements:', err);
      measurementsFailed = true;
    }
  }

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
    loadMeasurements(usageDays);
  });
  let usageTotal = $derived((usage?.users ?? []).reduce((sum, user) => sum + user.hours, 0));
</script>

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
  than {HEAVY_HOURS_PER_DAY} hours a day. Recording started on Nov 2, 2026, so longer periods fill in over time.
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
          <th>Running time</th>
          <th>Per day</th>
          <th>Starts</th>
          <th>Longest run</th>
          <th>Days active</th>
          <th>Now</th>
          <th>Last started</th>
        </tr>
      </thead>
      <tbody>
        {#each usage.users as user (user.id)}
          <tr class:heavy={user.hours / usage.days > HEAVY_HOURS_PER_DAY}>
            <td><button class="btn btn-link btn-sm" onclick={() => onshowspaces?.(user)}>{user.username}</button></td>
            <td>{user.email}</td>
            <td>{formatHours(user.hours)}</td>
            <td>{formatHours(user.hours / usage.days)}</td>
            <td>{user.runs}</td>
            <td>{formatHours(user.longest_hours)}</td>
            <td>{user.active_days}</td>
            <td>{user.running_now ? 'Running' : '—'}</td>
            <td>{formatDateTime(user.last_started)}</td>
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

<h3 class="section-title">Ping and start times</h3>
<p class="stat-sub">
  Ping is what the indicator inside a space showed, sampled every 5 minutes while someone had it open, by the country
  the space was started from. Times run from the click to the space being ready; the percentiles count successful ones
  only. Measurements are kept for 90 days.
</p>
{#if measurements && measurements.days === usageDays}
  <div class="table-container">
    <table>
      <thead>
        <tr>
          <th>Country</th>
          <th>Region</th>
          <th>Samples</th>
          <th>Median ping</th>
          <th>95th percentile</th>
        </tr>
      </thead>
      <tbody>
        {#each measurements.pings as row (`${row.country}-${row.region}`)}
          <tr>
            <td>{countryName(row.country)}</td>
            <td>{row.region}</td>
            <td>{row.samples}</td>
            <td>{millis(row.p50_ms)}</td>
            <td>{millis(row.p95_ms)}</td>
          </tr>
        {:else}
          <tr><td colspan="5">No ping samples in this period.</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
  <div class="table-container">
    <table>
      <thead>
        <tr>
          <th>Action</th>
          <th>Space type</th>
          <th>Region</th>
          <th>Count</th>
          <th>Failed</th>
          <th>Median</th>
          <th>95th percentile</th>
        </tr>
      </thead>
      <tbody>
        {#each measurements.timings as row (`${row.kind}-${row.type}-${row.region}`)}
          <tr>
            <td>{row.kind === 'create' ? 'Create' : 'Start'}</td>
            <td>{row.type}</td>
            <td>{row.region}</td>
            <td>{row.count}</td>
            <td>{row.failures}</td>
            <td>{seconds(row.p50_ms)}</td>
            <td>{seconds(row.p95_ms)}</td>
          </tr>
        {:else}
          <tr><td colspan="7">No spaces were created or started in this period.</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
{:else if measurementsFailed}
  <p class="stat-sub">Couldn't load measurements.</p>
{:else}
  <p class="loading-note">Loading measurements...</p>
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

  tr.heavy td {
    background-color: rgba(230, 126, 34, 0.15);
  }

  .section-title {
    margin: 28px 0 0 0;
    font-size: var(--font-size-md);
  }

  .loading-note {
    color: var(--ui-text-muted);
  }
</style>
