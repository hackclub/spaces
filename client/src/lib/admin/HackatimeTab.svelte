<script>
  import { getHackatimeReport, recalculateHackatime } from '../api/admin.js';
  import StatChart from '../components/StatChart.svelte';
  import InfoTip from './InfoTip.svelte';

  export let canImport = false;

  const PERIODS = [
    { value: 7, label: 'Last 7 days' },
    { value: 30, label: 'Last 30 days' },
    { value: 90, label: 'Last 90 days' },
    { value: null, label: 'All time' }
  ];

  let days = null;
  let type = '';
  let report = null;
  let loading = true;
  let error = '';
  let expanded = new Set();
  let importing = false;
  let importMessage = '';

  const hours = (seconds) => `${(seconds / 3600).toFixed(1)} h`;
  const when = (value) => (value ? new Date(value).toLocaleString() : '—');
  const day = (value) => (value ? new Date(value).toLocaleDateString() : '—');
  const percent = (share) => `${(share * 100).toFixed(share > 0 && share < 0.01 ? 1 : 0)}%`;

  async function load() {
    loading = true;
    error = '';
    try {
      report = (await getHackatimeReport({ days, type: type || null })).data;
    } catch (err) {
      error = err.message;
    } finally {
      loading = false;
    }
  }

  function toggle(key) {
    if (expanded.has(key)) expanded.delete(key);
    else expanded.add(key);
    expanded = expanded;
  }

  async function recalculate() {
    importing = true;
    importMessage = '';
    try {
      let afterId = 0;
      let failed = 0;
      let result;
      do {
        result = (await recalculateHackatime({ afterId })).data;
        afterId = result.afterId;
        failed += result.failed;
        importMessage = `Recounting spaces, ${result.remaining} left${failed ? `, ${failed} failed` : ''}`;
      } while (result.remaining > 0);
      importMessage = failed ? `Recounted, but ${failed} spaces failed. Try again later.` : "Recounted every space with Hackatime's rule.";
      await load();
    } catch (err) {
      importMessage = err.message;
    } finally {
      importing = false;
    }
  }

  function pickType(value) {
    type = type === value ? '' : value;
  }

  $: days, type, load();
  $: typeOptions = (report?.byType ?? []).map((item) => ({ value: item.type, label: item.label }));
  $: maxTypeSeconds = Math.max(1, ...(report?.byType ?? []).map((item) => item.seconds));

</script>

<section class="hackatime">
  <div class="head">
    <div class="filters">
      <select bind:value={type} class="period" aria-label="Space type">
        <option value="">All space types</option>
        {#each typeOptions as option}
          <option value={option.value}>{option.label}</option>
        {/each}
      </select>
      <select bind:value={days} class="period" aria-label="Period">
        {#each PERIODS as period}
          <option value={period.value}>{period.label}</option>
        {/each}
      </select>
    </div>
  </div>

  {#if loading && !report}
    <p class="note">Loading Hackatime time...</p>
  {:else if error}
    <p class="note error">{error}</p>
  {:else if report}
    {#if !report.configured}
      <p class="note warn">Hackatime isn't connected yet. Add an admin key with only the <code>heartbeats:read</code> scope as <code>HACKATIME_ADMIN_KEY</code> in Vercel.</p>
    {/if}

    <div class="cards">
      <div class="card">
        <h3>
          Total
          <InfoTip label="What's counted">
            Time from Nov 1, 2026 until spaces started tagging their Hackatime heartbeats{report.trackingSince ? ` on ${day(report.trackingSince)}` : ''} can't be told apart from other machines, so it isn't counted.
          </InfoTip>
        </h3>
        <p class="big">{hours(report.totalSeconds)}</p>
        <p class="sub">
          {report.users.length} {report.users.length === 1 ? 'person' : 'people'}{report.bySource.hetzner ? `, ${hours(report.bySource.hetzner)} from the old server` : ''}
        </p>
      </div>
      <div class="card">
        <h3>Activity</h3>
        <p class="range">{when(report.firstAt)}</p>
        <p class="sub">to {when(report.lastAt)}</p>
      </div>
    </div>

    {#if report.excludedSpaces}
      <p class="note">{report.excludedSpaces} {report.excludedSpaces === 1 ? 'space is' : 'spaces are'} left out of these numbers. Change that in the space's moderation window.</p>
    {/if}

    <h3 class="section">By space type</h3>
    <div class="table-wrap">
      <table class="types">
        <thead>
          <tr>
            <th>Type</th>
            <th>Hours</th>
            <th>Share</th>
            <th>People</th>
            <th>Spaces with time</th>
            <th>Per person</th>
            <th>Active days</th>
            <th>Last activity</th>
          </tr>
        </thead>
        <tbody>
          {#each report.byType as item (item.type)}
            <tr class:selected={type === item.type}>
              <td>
                <button class="type-pick" aria-pressed={type === item.type} on:click={() => pickType(item.type)}>{item.label}</button>
                {#if item.tracksHackatime === false}<span class="tag" title="No Hackatime plugin, so it never shows time">doesn't track</span>{/if}
              </td>
              <td>
                {hours(item.seconds)}
                <span class="bar" aria-hidden="true"><span style="width: {(item.seconds / maxTypeSeconds) * 100}%"></span></span>
              </td>
              <td>{percent(item.share)}</td>
              <td>{item.people}</td>
              <td>{item.spaces > item.totalSpaces ? item.spaces : `${item.spaces} of ${item.totalSpaces}`}</td>
              <td>{item.people ? hours(item.seconds / item.people) : '—'}</td>
              <td>{item.activeDays}</td>
              <td>{when(item.lastAt)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    {#if report.daily.length > 1}
      <StatChart title={`Hackatime hours per day${report.typeLabel ? ` in ${report.typeLabel}` : ''}`} rows={report.daily} key="hours" format={(value) => `${value} h`} />
    {/if}

    {#if canImport && !type && report.configured}
      <details class="maintenance">
        <summary>Maintenance</summary>
        <div class="import">
          <button class="btn" on:click={recalculate} disabled={importing} title="Recounts every space's time from Hackatime, counting each gap between heartbeats up to 2 minutes like Hackatime does">Recalculate time</button>
        </div>
        {#if importMessage}<p class="note" role="status">{importMessage}</p>{/if}
      </details>
    {/if}

    {#if report.users.length}
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Person</th>
              <th>Hours</th>
              <th>Spaces</th>
              <th>First</th>
              <th>Last</th>
            </tr>
          </thead>
          <tbody>
            {#each report.users as person (`${person.userId}|${person.hackatimeUserId}`)}
              {@const key = `${person.userId}|${person.hackatimeUserId}`}
              <tr>
                <td>
                  <button class="expand" aria-expanded={expanded.has(key)} on:click={() => toggle(key)}>
                    <svg class="chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
                    {#if person.username}
                      <strong>{person.username}</strong> <span class="sub">{person.email}</span>
                    {:else}
                      <strong>Hackatime user #{person.hackatimeUserId}</strong> <span class="sub">no Spaces account matched</span>
                    {/if}
                  </button>
                </td>
                <td>{hours(person.seconds)}</td>
                <td>{person.spaces.length}</td>
                <td>{when(person.firstAt)}</td>
                <td>{when(person.lastAt)}</td>
              </tr>
              {#if expanded.has(key)}
                {#each person.spaces as space (`${space.machine}|${space.source}`)}
                  <tr class="space-row">
                    <td>
                      {#if space.spaceId}
                        {space.name ?? `Space #${space.spaceId}`} <span class="sub">#{space.spaceId} · {space.typeLabel}</span>
                      {:else}
                        Old server machine <code>{space.machine || 'unknown'}</code>
                      {/if}
                    </td>
                    <td>{hours(space.seconds)}</td>
                    <td></td>
                    <td>{when(space.firstAt)}</td>
                    <td>{when(space.lastAt)}</td>
                  </tr>
                {/each}
              {/if}
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <p class="note">No Hackatime time recorded for this period yet.</p>
    {/if}
  {/if}
</section>

<style>
  .filters {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .section {
    margin: 24px 0 0 0;
    font-size: var(--font-size-base);
  }

  tr.selected td {
    background: color-mix(in srgb, var(--ui-accent) 10%, transparent);
  }

  .type-pick {
    padding: 4px 8px;
    margin: -4px -8px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--ui-accent);
    font: inherit;
    font-weight: bold;
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
    text-underline-offset: 3px;
    cursor: pointer;
  }

  .type-pick:hover {
    background: var(--ui-hover);
    text-decoration-color: currentColor;
  }

  .type-pick[aria-pressed="true"] {
    text-decoration: none;
  }

  .type-pick:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .maintenance {
    margin: 20px 0;
    padding: 10px 14px;
    border: 1px solid var(--ui-border-soft);
    border-radius: 8px;
  }

  .maintenance summary {
    cursor: pointer;
    font-size: var(--font-size-md);
    font-weight: bold;
    color: var(--ui-text-muted);
  }

  .maintenance[open] summary {
    margin-bottom: 4px;
  }

  .bar {
    display: block;
    width: 80px;
    height: 4px;
    margin-top: 4px;
    border-radius: 2px;
    background: var(--ui-surface-alt);
  }

  .bar span {
    display: block;
    height: 100%;
    border-radius: 2px;
    background: var(--red);
  }

  .head {
    margin-bottom: 16px;
  }

  .period {
    padding: 8px 12px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    font-size: var(--font-size-md);
  }

  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 16px;
    margin-bottom: 12px;
  }

  .card {
    padding: 16px;
    border: 1px solid var(--ui-border);
    border-radius: 8px;
  }

  .card h3 {
    display: flex;
    align-items: center;
    gap: 4px;
    margin: 0 0 8px 0;
    font-size: var(--font-size-md);
    color: var(--ui-text-muted);
  }

  .big {
    margin: 0;
    font-size: var(--font-size-4xl);
    font-weight: bold;
    font-variant-numeric: tabular-nums;
  }

  .range {
    margin: 0;
    font-size: var(--font-size-md);
    font-weight: bold;
  }

  .sub {
    margin: 4px 0 0 0;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  .note {
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
    margin: 8px 0;
  }

  .note.warn {
    color: var(--ui-warning);
  }

  .note.error {
    color: var(--ui-danger);
  }

  .import {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin: 12px 0 0;
  }

  .btn,
  .expand {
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

  .btn:active:not(:disabled),
  .expand:active:not(:disabled) {
    transform: translateY(1px);
  }

  .btn:focus-visible,
  .expand:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .btn:disabled,
  .expand:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .btn {
    background: transparent;
    border-color: var(--ui-border);
    color: var(--ui-text);
  }

  .btn:hover:not(:disabled) {
    background: var(--ui-hover);
  }

  .table-wrap {
    overflow-x: auto;
    margin-top: 16px;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--font-size-md);
  }

  th,
  td {
    text-align: left;
    padding: 8px 10px;
    border-bottom: 1px solid var(--ui-border-soft);
    white-space: nowrap;
  }

  td:nth-child(2) {
    font-variant-numeric: tabular-nums;
  }

  .space-row td:first-child {
    padding-left: 40px;
  }

  .expand {
    min-height: 32px;
    padding: 0 8px 0 4px;
    margin: -4px 0 -4px -4px;
    border-radius: 8px;
    background: transparent;
    border-color: transparent;
    color: var(--ui-text);
    font-size: var(--font-size-md);
    font-weight: normal;
  }

  .expand strong {
    color: var(--ui-accent);
  }

  .expand:hover:not(:disabled) {
    background: var(--ui-hover);
  }

  .chevron {
    flex-shrink: 0;
    color: var(--ui-text-muted);
    transition: transform 0.15s ease-in-out;
  }

  .expand[aria-expanded="true"] .chevron {
    transform: rotate(90deg);
  }

  @media (prefers-reduced-motion: reduce) {
    .chevron {
      transition: none;
    }
  }

  .tag {
    margin-left: 6px;
    padding: 1px 6px;
    border-radius: 4px;
    font-size: var(--font-size-2xs);
    background: var(--ui-surface-alt);
  }

  code {
    font-size: var(--font-size-xs);
  }
</style>
