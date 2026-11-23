<script>
  import { createEventDispatcher } from 'svelte';
  import { confirmAction } from '../confirm.js';
  import * as adminApi from '../api/admin.js';
  import { PAGE_SIZE, formatDate, formatDateTime, lastOpened, matches, spaceSorts, spaceStatuses } from './helpers.js';

  export let can;
  export let canModerate = false;
  export let spaces = [];
  export let loadingSpaces = true;
  export let inactiveDays = 90;
  export let spaceSearch = '';
  export let spaceType = 'all';
  export let spaceStatus = 'all';
  export let spaceSort = 'newest';
  export let spaceLimit = PAGE_SIZE;
  export let selectedSpaces = new Set();

  const dispatch = createEventDispatcher();

  $: allSelected = shownSpaces.length > 0 && shownSpaces.every(s => selectedSpaces.has(s.id));

  function toggleSpaceSelection(spaceId) {
    if (selectedSpaces.has(spaceId)) {
      selectedSpaces.delete(spaceId);
    } else {
      selectedSpaces.add(spaceId);
    }
    selectedSpaces = selectedSpaces;
  }

  function toggleSelectAll() {
    if (allSelected) {
      selectedSpaces = new Set();
    } else {
      selectedSpaces = new Set(shownSpaces.map(s => s.id));
    }
  }

  let bulk = null;
  let copiedId = null;
  let copiedTimer;

  async function copySandbox(space) {
    try {
      await navigator.clipboard.writeText(space.sandbox_name);
      copiedId = space.id;
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => (copiedId = null), 1500);
    } catch {
      copiedId = null;
    }
  }

  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

  async function deleteSelectedSpaces() {
    const ids = [...selectedSpaces];
    if (ids.length === 0) return;
    const chosen = spaces.filter(space => selectedSpaces.has(space.id));
    const running = chosen.filter(space => space.running).length;
    const owners = new Set(chosen.map(space => space.user_id)).size;

    const confirmed = await confirmAction({
      icon: 'trash',
      title: `Delete ${plural(ids.length, 'space')}?`,
      subtitle: owners > 1 ? `Owned by ${owners} people` : chosen[0] ? `Owned by ${chosen[0].username}` : '',
      message: `This deletes ${ids.length === 1 ? 'the space' : 'these spaces'} and all the files in ${ids.length === 1 ? 'it' : 'them'}. Owners aren't told, and deleted spaces can't be recovered.`,
      warning: !running ? '' : ids.length === 1 ? "It's running right now and will be shut down." : running === ids.length ? 'All of them are running and will be shut down.' : `${running} of them ${running === 1 ? 'is' : 'are'} running and will be shut down.`,
      confirmLabel: `Delete ${plural(ids.length, 'space')}`
    });
    if (!confirmed) return;

    bulk = { total: ids.length, done: 0, deleted: [], failed: [], reason: '', running: true };
    for (const spaceId of ids) {
      try {
        await adminApi.deleteSpace(spaceId);
        bulk.deleted = [...bulk.deleted, spaceId];
      } catch (err) {
        bulk.failed = [...bulk.failed, spaceId];
        bulk.reason ||= err.message;
      }
      bulk.done += 1;
    }
    bulk.running = false;
    dispatch('deleted', bulk.deleted);
    selectedSpaces = new Set(bulk.failed);
  }

  $: bulkSummary = !bulk || bulk.running ? '' : [
    bulk.deleted.length ? `Deleted ${plural(bulk.deleted.length, 'space')}.` : '',
    bulk.failed.length ? `Couldn't delete ${bulk.failed.map(id => `#${id}`).join(', ')}: ${bulk.reason} ${bulk.failed.length === 1 ? "It's" : "They're"} still selected.` : ''
  ].filter(Boolean).join(' ');

  $: spaceTypes = [...new Set(spaces.map(space => space.type).filter(Boolean))].sort();

  $: filteredSpaces = spaces
    .filter(space => spaceType === 'all' || space.type === spaceType)
    .filter((space) => spaceStatuses[spaceStatus](space, inactiveDays))
    .filter(space => matches(spaceSearch, [space.id, space.name, space.type, space.username, space.email, space.sandbox_name]))
    .sort(spaceSorts[spaceSort]);
  $: shownSpaces = filteredSpaces.slice(0, spaceLimit);

  function deleteSpace(space) {
    return confirmAction({
      icon: 'trash',
      title: `Delete ${space.name ?? space.type}?`,
      subtitle: `${space.type} space #${space.id} · owned by ${space.username}`,
      message: "This deletes the space and all the files in it. The owner isn't told, and deleted spaces can't be recovered.",
      warning: space.running ? "It's running right now and will be shut down." : '',
      confirmLabel: 'Delete space',
      busyLabel: 'Deleting…',
      action: async () => {
        await adminApi.deleteSpace(space.id);
        dispatch('deleted', [space.id]);
        if (selectedSpaces.delete(space.id)) selectedSpaces = selectedSpaces;
      }
    });
  }
</script>

<div class="spaces-controls">
  <input
    type="text"
    placeholder="Search by ID, name, owner, email, or sandbox..."
    bind:value={spaceSearch}
    class="search-input"
  />
  <select bind:value={spaceType} class="sort-select">
    <option value="all">All types</option>
    {#each spaceTypes as type}
      <option value={type}>{type}</option>
    {/each}
  </select>
  <select bind:value={spaceStatus} class="sort-select">
    <option value="all">Any status</option>
    <option value="running">Running</option>
    <option value="stopped">Stopped</option>
    <option value="locked">Locked</option>
    <option value="favorite">Favourited</option>
    <option value="inactive">Inactive &gt; {inactiveDays ?? 90} days</option>
    <option value="never">Never opened</option>
  </select>
  <select bind:value={spaceSort} class="sort-select">
    <option value="newest">Newest first</option>
    <option value="oldest">Oldest first</option>
    <option value="opened">Recently opened</option>
    <option value="owner">Owner A–Z</option>
    <option value="type">Type</option>
  </select>
  <span class="result-count">{filteredSpaces.length} of {spaces.length}</span>
</div>
<div class="spaces-controls">
  {#if can('spaces.delete') && selectedSpaces.size > 0 && !bulk?.running}
    <button on:click={deleteSelectedSpaces} class="delete-selected-btn">
      Delete Selected ({selectedSpaces.size})
    </button>
  {/if}
  <div class="bulk-status" role="status">
    {#if bulk?.running}
      <span class="bulk-progress">
        <span class="spinner" aria-hidden="true"></span>
        Deleting {Math.min(bulk.done + 1, bulk.total)} of {bulk.total}…
      </span>
    {:else if bulkSummary}
      <span class="bulk-result" class:error={bulk.failed.length > 0}>
        {bulkSummary}
        <button class="dismiss-btn" aria-label="Dismiss" on:click={() => (bulk = null)}>×</button>
      </span>
    {/if}
  </div>
</div>
{#if loadingSpaces}
  <p class="loading-note">Loading spaces...</p>
{:else}
  <div class="table-container">
    <table>
      <thead>
        <tr>
          {#if can('spaces.delete')}<th><input type="checkbox" aria-label="Select all shown spaces" checked={allSelected} disabled={bulk?.running} on:change={toggleSelectAll} /></th>{/if}
          <th>ID</th>
          <th>Name</th>
          <th>Type</th>
          <th>Owner</th>
          <th>Email</th>
          <th>Status</th>
          <th>Last Opened</th>
          <th>Created</th>
          <th>Sandbox</th>
          {#if canModerate || can('spaces.delete')}<th>Actions</th>{/if}
        </tr>
      </thead>
      <tbody>
        {#each shownSpaces as space (space.id)}
          <tr>
            {#if can('spaces.delete')}<td><input type="checkbox" aria-label="Select space #{space.id}" checked={selectedSpaces.has(space.id)} disabled={bulk?.running} on:change={() => toggleSpaceSelection(space.id)} /></td>{/if}
            <td>{space.id}</td>
            <td>{space.name ?? '—'}</td>
            <td class="nowrap">{space.type}</td>
            <td>{space.username}</td>
            <td>{space.email}</td>
            <td>
              {space.locked_at ? 'Locked' : space.running ? 'Running' : 'Stopped'}
              {#if space.locked_at && space.locked_reason}<p class="stat-sub">{space.locked_reason}</p>{/if}
            </td>
            <td class="nowrap">{lastOpened(space) ? formatDateTime(lastOpened(space)) : 'Never'}</td>
            <td class="nowrap">{formatDate(space.created_at)}</td>
            <td>
              {#if space.sandbox_name}
                <span class="sandbox">
                  <code class="sandbox-name" title={space.sandbox_name}>{space.sandbox_name}</code>
                  <button class="copy-btn" aria-label="Copy sandbox ID {space.sandbox_name}" title={copiedId === space.id ? 'Copied' : 'Copy sandbox ID'} on:click={() => copySandbox(space)}>
                    {#if copiedId === space.id}
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
                    {:else}
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></svg>
                    {/if}
                  </button>
                </span>
              {:else}
                —
              {/if}
            </td>
            {#if canModerate || can('spaces.delete')}
              <td class="row-actions">
                {#if canModerate}
                  <button class="manage-btn" on:click={() => dispatch('moderate', space)}>Moderate</button>
                {/if}
                {#if can('spaces.delete')}
                  <button on:click={() => deleteSpace(space)} class="delete-btn" disabled={bulk?.running}>Delete</button>
                {/if}
              </td>
            {/if}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if filteredSpaces.length > shownSpaces.length}
    <button class="show-more-btn" on:click={() => (spaceLimit += PAGE_SIZE)}>
      Show more ({filteredSpaces.length - shownSpaces.length} left)
    </button>
  {/if}
{/if}

<style>
  .delete-btn,
  .show-more-btn,
  .delete-selected-btn,
  .manage-btn {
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

  .delete-btn:active:not(:disabled),
  .show-more-btn:active:not(:disabled),
  .delete-selected-btn:active:not(:disabled),
  .manage-btn:active:not(:disabled) {
    transform: translateY(1px);
  }

  .delete-btn:focus-visible,
  .show-more-btn:focus-visible,
  .delete-selected-btn:focus-visible,
  .manage-btn:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .delete-btn:disabled,
  .show-more-btn:disabled,
  .delete-selected-btn:disabled,
  .manage-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .stat-sub {
    margin: 6px 0 0 0;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  .nowrap {
    white-space: nowrap;
  }

  .sandbox {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }

  .sandbox-name {
    display: inline-block;
    max-width: 9em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    vertical-align: middle;
    font-family: monospace;
    font-size: var(--font-size-xs);
  }

  .copy-btn {
    display: inline-grid;
    place-items: center;
    flex-shrink: 0;
    width: 28px;
    height: 28px;
    padding: 0;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--ui-text-muted);
    cursor: pointer;
  }

  .copy-btn:hover {
    background: var(--ui-hover);
    color: var(--ui-text);
  }

  .copy-btn:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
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

  input[type="checkbox"] {
    cursor: pointer;
  }

  .delete-btn {
    background: transparent;
    border-color: transparent;
    color: var(--ui-danger);
  }

  .delete-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--red) 10%, transparent);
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

  .show-more-btn {
    padding: 0 12px;
    background: transparent;
    border-color: transparent;
    color: var(--ui-text);
    display: flex;
    width: fit-content;
    margin: 15px auto 0;
  }

  .show-more-btn:hover:not(:disabled) {
    background: var(--ui-hover);
  }

  .search-input {
    flex: 1;
    min-width: 220px;
    padding: 8px 12px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    font-size: var(--font-size-md);
  }

  .sort-select {
    padding: 8px 12px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
    font-size: var(--font-size-md);
    cursor: pointer;
  }

  .delete-selected-btn {
    background: var(--btn-red);
    border-color: transparent;
    color: var(--on-red);
  }

  .delete-selected-btn:hover:not(:disabled) {
    background: var(--btn-red-hover);
  }

  .row-actions {
    white-space: nowrap;
  }

  .row-actions button + button {
    margin-left: 6px;
  }

  .manage-btn {
    background: transparent;
    border-color: var(--ui-border);
    color: var(--ui-text);
  }

  .manage-btn:hover:not(:disabled) {
    background: var(--ui-hover);
  }

  .manage-btn,
  .delete-btn {
    min-height: 32px;
    padding: 0 12px;
    font-size: var(--font-size-md);
    border-radius: 8px;
  }

  .bulk-status:empty {
    display: none;
  }

  .bulk-progress,
  .bulk-result {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: var(--font-size-md);
  }

  .bulk-result {
    padding: 6px 6px 6px 12px;
    border-left: 3px solid var(--ui-success);
    border-radius: 6px;
    background: color-mix(in srgb, var(--ui-success) 10%, transparent);
  }

  .bulk-result.error {
    border-left-color: var(--ui-danger);
    background: color-mix(in srgb, var(--red) 10%, transparent);
  }

  .dismiss-btn {
    display: inline-grid;
    place-items: center;
    flex-shrink: 0;
    width: 28px;
    height: 28px;
    padding: 0;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--ui-text-muted);
    font-size: var(--font-size-xl);
    line-height: 1;
    cursor: pointer;
  }

  .dismiss-btn:hover {
    background: var(--ui-hover);
    color: var(--ui-text);
  }

  .dismiss-btn:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .spinner {
    width: 14px;
    height: 14px;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: bulk-spin 0.8s linear infinite;
  }

  @keyframes bulk-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
