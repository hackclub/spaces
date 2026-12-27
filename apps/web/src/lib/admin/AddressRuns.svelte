<script>
  import { errorMessage } from '../api/client.js';
  import { traceSpaceAddress } from '../api/admin.js';
  import { formatDateTime } from './helpers.js';

  let { address, spaces = [], canModerate = false, onmoderate } = $props();

  const WAIT_MS = 300;

  let found = $state(null);
  let error = $state('');
  let latest = 0;

  $effect(() => {
    const url = address.trim();
    const request = ++latest;
    const timer = setTimeout(async () => {
      try {
        const { data } = await traceSpaceAddress(url);
        if (request !== latest) return;
        found = data;
        error = '';
      } catch (err) {
        if (request !== latest) return;
        found = null;
        error = errorMessage(err, "Couldn't look up that address.");
      }
    }, WAIT_MS);
    return () => clearTimeout(timer);
  });

  const spaceFor = (run) => spaces.find((space) => space.id === run.space_id);

  function spaceState(run) {
    if (run.deleted_at) return `Deleted ${formatDateTime(run.deleted_at)}`;
    if (!run.space_exists) return 'Deleted';
    if (spaceFor(run)?.locked_at) return 'Locked';
    return run.stopped_at ? 'Stopped' : 'Running';
  }
</script>

{#if error}
  <p class="note" role="alert">{error}</p>
{:else if !found}
  <p class="note" role="status">Looking up the address...</p>
{:else if found.runs.length === 0}
  <p class="note" role="status">
    No space has used <strong>{found.hostname}</strong>. Addresses are recorded since December 27, 2026 and kept for a
    year.
  </p>
{:else}
  <p class="note" role="status">Spaces that used <strong>{found.hostname}</strong>, newest first.</p>
  <div class="table-container">
    <table>
      <thead>
        <tr>
          <th>Owner</th>
          <th>Space</th>
          <th>Started</th>
          <th>Stopped</th>
          <th>Space now</th>
          {#if canModerate}<th>Actions</th>{/if}
        </tr>
      </thead>
      <tbody>
        {#each found.runs as run (run.id)}
          <tr>
            <td>{run.username}<span class="detail">{run.email}</span></td>
            <td>
              {run.space_name ?? '—'}{run.space_id ? ` #${run.space_id}` : ''}<span class="detail">
                {run.type ?? ''}
              </span>
            </td>
            <td class="nowrap">{formatDateTime(run.started_at)}</td>
            <td class="nowrap">{run.stopped_at ? formatDateTime(run.stopped_at) : 'Still running'}</td>
            <td>{spaceState(run)}</td>
            {#if canModerate}
              <td>
                {#if spaceFor(run)}
                  <button class="btn btn-secondary btn-sm" onclick={() => onmoderate?.(spaceFor(run))}>Moderate</button>
                {:else}
                  —
                {/if}
              </td>
            {/if}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

<style>
  .note {
    margin: 0;
    color: var(--ui-text-muted);
  }

  .note strong {
    color: var(--ui-text);
    overflow-wrap: anywhere;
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

  .nowrap {
    white-space: nowrap;
  }
</style>
