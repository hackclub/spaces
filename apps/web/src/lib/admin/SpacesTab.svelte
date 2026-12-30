<script>
  import { untrack } from 'svelte';
  import { confirmAction } from '../confirm.svelte.js';
  import * as adminApi from '../api/admin.js';
  import AddressRuns from './AddressRuns.svelte';
  import ListError from '../components/ListError.svelte';
  import { formatDate, formatDateTime, keepShown, lastOpened, looksLikeAddress, spaceQuery } from './helpers.js';

  let {
    can,
    canModerate = false,
    list,
    moderated = 0,
    inactiveDays = 90,
    spaceSearch = $bindable(''),
    spaceType = $bindable('all'),
    spaceStatus = $bindable('all'),
    spaceSort = $bindable('newest'),
    selectedSpaces = $bindable(new Set()),
    ondeleted,
    onmoderate,
  } = $props();

  function toggleSpaceSelection(spaceId) {
    if (selectedSpaces.has(spaceId)) {
      selectedSpaces.delete(spaceId);
    } else {
      selectedSpaces.add(spaceId);
    }
    selectedSpaces = new Set(selectedSpaces);
  }

  function toggleSelectAll() {
    if (allSelected) {
      selectedSpaces = new Set();
    } else {
      selectedSpaces = new Set(visibleSpaces.map((s) => s.id));
    }
  }

  let bulk = $state(null);
  let copiedId = $state(null);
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
    if (!settled) return;
    const chosen = visibleSpaces.filter((space) => selectedSpaces.has(space.id));
    const ids = chosen.map((space) => space.id);
    if (ids.length === 0) return;
    const running = chosen.filter((space) => space.running).length;
    const owners = new Set(chosen.map((space) => space.user_id)).size;

    const confirmed = await confirmAction({
      icon: 'trash',
      title: `Delete ${plural(ids.length, 'space')}?`,
      subtitle: owners > 1 ? `Owned by ${owners} people` : chosen[0] ? `Owned by ${chosen[0].username}` : '',
      message: `This deletes ${ids.length === 1 ? 'the space' : 'these spaces'} and all the files in ${ids.length === 1 ? 'it' : 'them'}. Owners aren't told, and deleted spaces can't be recovered.`,
      items: chosen.map((space) => ({
        id: space.id,
        name: space.name ?? space.type,
        detail: `${space.type} space #${space.id} · owned by ${space.username}`,
      })),
      warning: !running
        ? ''
        : ids.length === 1
          ? "It's running right now and will be shut down."
          : running === ids.length
            ? 'All of them are running and will be shut down.'
            : `${running} of them ${running === 1 ? 'is' : 'are'} running and will be shut down.`,
      confirmLabel: `Delete ${plural(ids.length, 'space')}`,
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
    ondeleted?.(bulk.deleted);
    selectedSpaces = new Set(bulk.failed);
  }

  function deleteSpace(space) {
    return confirmAction({
      icon: 'trash',
      title: `Delete ${space.name ?? space.type}?`,
      subtitle: `${space.type} space #${space.id} · owned by ${space.username}`,
      message:
        "This deletes the space and all the files in it. The owner isn't told, and deleted spaces can't be recovered.",
      warning: space.running ? "It's running right now and will be shut down." : '',
      confirmLabel: 'Delete space',
      busyLabel: 'Deleting…',
      action: async () => {
        await adminApi.deleteSpace(space.id);
        ondeleted?.([space.id]);
        if (selectedSpaces.delete(space.id)) selectedSpaces = new Set(selectedSpaces);
      },
    });
  }
  let tracing = $derived(looksLikeAddress(spaceSearch));
  let settled = $derived(!tracing && list.current);
  let failed = $derived(!list.current && !list.busy);
  let visibleSpaces = $derived(tracing || failed ? [] : list.rows);
  let allSelected = $derived(visibleSpaces.length > 0 && visibleSpaces.every((s) => selectedSpaces.has(s.id)));
  let stillSelected = $derived(
    !bulk?.failed.length || !bulk.failed.every((id) => selectedSpaces.has(id))
      ? ''
      : ` ${bulk.failed.length === 1 ? "It's" : "They're"} still selected.`,
  );
  let bulkSummary = $derived(
    !bulk || bulk.running
      ? ''
      : [
          bulk.deleted.length ? `Deleted ${plural(bulk.deleted.length, 'space')}.` : '',
          bulk.failed.length
            ? `Couldn't delete ${bulk.failed.map((id) => `#${id}`).join(', ')}: ${bulk.reason.replace(/([^.!?])$/, '$1.')}${stillSelected}`
            : '',
        ]
          .filter(Boolean)
          .join(' '),
  );
  $effect.pre(() => {
    selectedSpaces = keepShown(selectedSpaces, visibleSpaces);
  });

  $effect(() => {
    if (tracing) return;
    const query = spaceQuery({ search: spaceSearch, type: spaceType, status: spaceStatus, sort: spaceSort });
    untrack(() => list.show(query));
  });

  let spaceTypes = $derived(list.summary?.types ?? []);
</script>

<div class="spaces-controls">
  <input
    type="text"
    aria-label="Search spaces"
    placeholder="Search by ID, name, owner, email, sandbox or web address..."
    bind:value={spaceSearch}
    class="search-input"
  />
  {#if !tracing}
    <select bind:value={spaceType} class="sort-select" aria-label="Type">
      <option value="all">All types</option>
      {#each spaceTypes as type}
        <option value={type}>{type}</option>
      {/each}
    </select>
    <select bind:value={spaceStatus} class="sort-select" aria-label="Status">
      <option value="all">Any status</option>
      <option value="running">Running</option>
      <option value="stopped">Stopped</option>
      <option value="locked">Locked</option>
      <option value="favorite">Favourited</option>
      <option value="inactive">Inactive &gt; {inactiveDays ?? 90} days</option>
      <option value="never">Never opened</option>
    </select>
    <select bind:value={spaceSort} class="sort-select" aria-label="Sort">
      <option value="newest">Newest first</option>
      <option value="oldest">Oldest first</option>
      <option value="opened">Recently opened</option>
      <option value="owner">Owner A–Z</option>
      <option value="type">Type</option>
    </select>
    <span class="result-count" role="status">
      {#if list.summary && !list.current && list.busy}
        Searching…
      {:else if list.summary && list.current}
        {list.summary.matching} of {list.summary.total}
      {/if}
    </span>
  {/if}
</div>
<div class="spaces-controls">
  {#if can('spaces.delete') && selectedSpaces.size > 0 && !bulk?.running}
    <button onclick={deleteSelectedSpaces} class="btn btn-danger" disabled={!settled}>
      Delete selected ({selectedSpaces.size})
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
        <button class="btn btn-icon btn-sm dismiss-btn" aria-label="Dismiss" onclick={() => (bulk = null)}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
          </svg>
        </button>
      </span>
    {/if}
  </div>
</div>
{#if tracing}
  <AddressRuns address={spaceSearch} {moderated} {canModerate} {onmoderate} />
{:else if failed}
  {#if list.error}<ListError message={list.error} onretry={() => list.retry()} />{/if}
{:else if !visibleSpaces.length && list.busy}
  <p class="loading-note" role="status">Loading spaces...</p>
{:else if !visibleSpaces.length}
  <p class="loading-note">{list.summary?.total ? 'No spaces match.' : 'There are no spaces yet.'}</p>
{:else}
  <div class={['table-container', { stale: !list.current }]} aria-busy={!list.current}>
    <table>
      <thead>
        <tr>
          {#if can('spaces.delete')}<th>
              <input
                type="checkbox"
                aria-label="Select all shown spaces"
                checked={allSelected}
                disabled={bulk?.running || !settled}
                onchange={toggleSelectAll}
              />
            </th>{/if}
          <th>ID</th>
          <th>Name</th>
          <th>Type</th>
          <th>Owner</th>
          <th>Email</th>
          <th>Status</th>
          <th>Last opened</th>
          <th>Created</th>
          <th>Sandbox</th>
          {#if canModerate || can('spaces.delete')}<th>Actions</th>{/if}
        </tr>
      </thead>
      <tbody>
        {#each visibleSpaces as space (space.id)}
          <tr>
            {#if can('spaces.delete')}<td>
                <input
                  type="checkbox"
                  aria-label="Select space #{space.id}"
                  checked={selectedSpaces.has(space.id)}
                  disabled={bulk?.running || !settled}
                  onchange={() => toggleSpaceSelection(space.id)}
                />
              </td>{/if}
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
                  <button
                    class="btn btn-icon btn-sm copy-btn"
                    aria-label="Copy sandbox ID {space.sandbox_name}"
                    title={copiedId === space.id ? 'Copied' : 'Copy sandbox ID'}
                    onclick={() => copySandbox(space)}
                  >
                    {#if copiedId === space.id}
                      <svg
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    {:else}
                      <svg
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <rect x="9" y="9" width="12" height="12" rx="2" /><path
                          d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"
                        />
                      </svg>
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
                  <button class="btn btn-secondary btn-sm" onclick={() => onmoderate?.(space)}>Moderate</button>
                {/if}
                {#if can('spaces.delete')}
                  <button
                    onclick={() => deleteSpace(space)}
                    class="btn btn-quiet-danger btn-sm"
                    disabled={bulk?.running}
                  >
                    Delete
                  </button>
                {/if}
              </td>
            {/if}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if list.error}<ListError message={list.error} onretry={() => list.retry()} />{/if}
  {#if list.current && list.left > 0}
    <button class="btn btn-quiet show-more" disabled={list.busy === 'more'} onclick={() => list.more()}>
      {list.busy === 'more' ? 'Loading more...' : `Show more (${list.left} left)`}
    </button>
  {/if}
{/if}

<style>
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
    width: 28px;
    min-height: 28px;
    height: 28px;
    border-radius: 6px;
  }

  .result-count {
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
    white-space: nowrap;
  }

  .table-container {
    overflow-x: auto;
  }

  .stale {
    opacity: 0.5;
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

  input[type='checkbox'] {
    cursor: pointer;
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

  .show-more {
    display: flex;
    margin: 15px auto 0;
  }

  .search-input {
    flex: 1;
    min-width: 220px;
  }

  .row-actions {
    white-space: nowrap;
  }

  .row-actions button + button {
    margin-left: 6px;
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
    width: 28px;
    min-height: 28px;
    height: 28px;
    border-radius: 6px;
  }
</style>
