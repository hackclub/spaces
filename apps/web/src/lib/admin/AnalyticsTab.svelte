<script>
  import StatChart from '../components/StatChart.svelte';
  import * as adminApi from '../api/admin.js';
  import { formatDate, formatHours } from './helpers.js';

  let {
    can,
    analytics,
    loadingAnalytics = true,
    sandboxStats = null,
    loadingSandboxStats = true,
    stats = $bindable(null),
    statsDays = $bindable(30),
  } = $props();

  let loadingStats = $state(false);

  function formatBytes(bytes = 0) {
    const value = Number(bytes) || 0;
    if (value <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const exponent = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
    const scaled = value / Math.pow(1024, exponent);
    return `${scaled.toFixed(scaled >= 10 || exponent === 0 ? 0 : 1)} ${units[exponent]}`;
  }

  async function loadStats(days) {
    loadingStats = true;
    try {
      const data = await adminApi.getStats(days);
      if (data.data.days === statsDays) {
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

  $effect.pre(() => {
    if (can('stats.view')) loadStats(statsDays);
  });
  let statRows = $derived(stats?.daily ?? []);
</script>

{#if can('stats.view')}
  {#if loadingAnalytics}
    <p class="loading-note">Loading stats...</p>
  {:else}
    <h2 class="visually-hidden">Totals</h2>
    <div class="analytics">
      <div class="stat-card">
        <h3>Total users</h3>
        <p class="stat">{analytics.totalUsers}</p>
      </div>
      <div class="stat-card">
        <h3>Total spaces</h3>
        <p class="stat">{analytics.totalSpaces}</p>
      </div>
      <div class="stat-card">
        <h3>Active spaces</h3>
        <p class="stat">{analytics.activeSpaces}</p>
      </div>
      <div class="stat-card">
        <h3>Inactive for {analytics.inactiveDays ?? 90} days</h3>
        <p class="stat">{analytics.inactiveSpaces ?? 0}</p>
      </div>
    </div>
  {/if}

  <h2 class="section-heading">Growth</h2>
  <div class="spaces-controls">
    <select bind:value={statsDays} class="sort-select" aria-label="Period">
      <option value={7}>Last 7 days</option>
      <option value={30}>Last 30 days</option>
      <option value={90}>Last 90 days</option>
    </select>
  </div>
  {#if loadingStats && !(stats && stats.days === statsDays)}
    <p class="loading-note">Loading growth stats...</p>
  {:else if stats}
    <p class="stat-sub">
      Sign-ups and logins are recorded from {formatDate(stats.recordedSince.users)}, and space use from {formatDate(
        stats.recordedSince.runs,
      )}. Days before that are left empty. Deleted users and spaces aren't counted. Days are in UTC.
    </p>
    <div class="analytics growth-cards">
      <div class="stat-card">
        <h3>Signed in, last 7 days</h3>
        <p class="stat">{stats.totals.loggedInWeek ?? '—'}</p>
        <p class="stat-sub">different people</p>
      </div>
      <div class="stat-card">
        <h3>Used a space, last 7 days</h3>
        <p class="stat">{stats.totals.activeWeek ?? '—'}</p>
        <p class="stat-sub">different people</p>
      </div>
      <div class="stat-card">
        <h3>New users</h3>
        <p class="stat">{sumOf(statRows, 'newUsers')}</p>
        <p class="stat-sub">in this period</p>
      </div>
      <div class="stat-card">
        <h3>New spaces</h3>
        <p class="stat">{sumOf(statRows, 'newSpaces')}</p>
        <p class="stat-sub">{stats.spaceTypes.map((t) => `${t.count} ${t.type}`).join(', ') || 'in this period'}</p>
      </div>
    </div>
    <div class="charts">
      <StatChart title="New users per day" rows={statRows} key="newUsers" />
      <StatChart title="Total users" rows={statRows} key="totalUsers" kind="line" />
      <StatChart
        title="People who logged in per day"
        rows={statRows}
        key="loggedIn"
        detail={(row) => `${row.logins} login${row.logins === 1 ? '' : 's'}`}
      />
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
              <th>New users</th>
              <th>Total users</th>
              <th>Signed in</th>
              <th>Logins</th>
              <th>Used a space</th>
              <th>New spaces</th>
              <th>Total spaces</th>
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
        <h3>Snapshot storage</h3>
        <p class="stat">{formatBytes(sandboxStats.snapshotBytes)}</p>
        <p class="stat-sub">{sandboxStats.snapshots} snapshot(s)</p>
      </div>
      <div class="stat-card">
        <h3>Average per snapshot</h3>
        <p class="stat">
          {formatBytes(sandboxStats.snapshots ? sandboxStats.snapshotBytes / sandboxStats.snapshots : 0)}
        </p>
        <p class="stat-sub">saved when a space stops</p>
      </div>
    </div>
  {:else}
    <p class="stat-sub">Couldn't load sandbox stats from Vercel.</p>
  {/if}
{/if}

<style>
  .analytics {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 10px;
  }

  .stat-card {
    min-width: 0;
    padding: 10px 14px;
    border: 1px solid var(--ui-border);
    border-radius: 8px;
  }

  .stat-card h3 {
    margin: 0 0 2px 0;
    font-size: var(--font-size-sm);
    font-weight: normal;
    color: var(--ui-text-muted);
  }

  .stat {
    font-size: var(--font-size-3xl);
    font-weight: bold;
    font-variant-numeric: tabular-nums;
    line-height: 1.3;
    margin: 0;
  }

  .stat-sub {
    margin: 6px 0 0 0;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  .stat-card .stat-sub {
    margin-top: 2px;
  }

  @media (max-width: 600px) {
    .analytics {
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }

    .stat-card {
      padding: 8px 12px;
    }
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
    font-size: var(--font-size-md);
    margin-bottom: 10px;
  }

  .section-heading {
    margin: 32px 0 16px 0;
    font-size: var(--font-size-xl);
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

  .loading-note {
    color: var(--ui-text-muted);
  }
</style>
