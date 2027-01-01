<script>
  import * as adminApi from '../api/admin.js';
  import { warningsFrom } from './helpers.js';

  let { days = $bindable(7) } = $props();

  let measurements = $state(null);
  let measurementsFailed = $state(false);

  const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });
  const countryName = (code) => (code ? (countryNames.of(code) ?? code) : 'Unknown');
  const seconds = (ms) => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`);
  const millis = (ms) => (ms == null ? '—' : `${ms} ms`);

  async function loadMeasurements(period) {
    measurementsFailed = false;
    try {
      const data = await adminApi.getMeasurements(period);
      if (data.data.days === days) {
        measurements = data.data;
      }
    } catch (err) {
      console.error('Failed to load measurements:', err);
      measurementsFailed = true;
    }
  }

  $effect.pre(() => {
    loadMeasurements(days);
  });
</script>

{#if measurements}
  {#each warningsFrom(measurements) as { text, failing } (text)}
    <p class="warning" class:failing role="status">{text}</p>
  {/each}
{/if}
<div class="spaces-controls">
  <select bind:value={days} class="sort-select" aria-label="Period">
    <option value={1}>Last 24 hours</option>
    <option value={7}>Last 7 days</option>
    <option value={30}>Last 30 days</option>
  </select>
</div>
<p class="stat-sub">
  Ping is what the indicator inside a space showed, sampled every 5 minutes while someone had it open, by the country
  the space was started from. Times run from the click to the space being ready; the percentiles count successful ones
  only. Measurements are kept for 90 days.
</p>
{#if measurements && measurements.days === days}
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
  .warning {
    margin: 0 0 12px;
    padding: 8px 12px;
    border-left: 3px solid var(--ui-warning);
    border-radius: 6px;
    background: color-mix(in srgb, var(--orange) 12%, transparent);
    font-size: var(--font-size-md);
  }

  .warning.failing {
    border-left-color: var(--ui-danger);
    background: color-mix(in srgb, var(--red) 10%, transparent);
  }

  .stat-sub {
    margin: 6px 0 0 0;
    font-size: var(--font-size-xs);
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
