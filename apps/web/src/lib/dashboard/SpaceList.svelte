<script>
  import { onDestroy } from 'svelte';
  import SpaceCard from './SpaceCard.svelte';
  import { typeLabel } from './spaceTypes.js';

  let {
    spaces = [],
    spaceTypes = [],
    regions = [],
    viewMode = 'grid',
    actionLoading = {},
    actionError = {},
    startDone = {},
    deletingId = null,
    stoppingId = null,
    nameEditor = { spaceId: null },
    searchQuery = '',
    filterType = 'all',
    filterStatus = 'all',
    onopen,
    onstart,
    onstop,
    onrestart,
    onrefresh,
    ondelete,
    onfavorite,
    onrenamestart,
    onrenamecancel,
    onrename,
  } = $props();

  let now = $state(Date.now());
  const clock = setInterval(() => (now = Date.now()), 60 * 1000);
  onDestroy(() => clearInterval(clock));

  let sortedSpaces = $derived(
    [...spaces].sort((a, b) => {
      if (a.is_favorite === b.is_favorite) return 0;
      return a.is_favorite ? -1 : 1;
    }),
  );

  let filteredSpaces = $derived(
    sortedSpaces.filter((space) => {
      const q = searchQuery.trim().toLowerCase();
      const statusText = space.running ? 'running' : 'stopped';

      const matchesSearch =
        !q ||
        space.name?.toLowerCase().includes(q) ||
        typeLabel(spaceTypes, space.type)?.toLowerCase().includes(q) ||
        statusText.includes(q);

      const matchesType = filterType === 'all' || space.type?.toLowerCase() === filterType.toLowerCase();

      const matchesStatus = filterStatus === 'all' || statusText === filterStatus;

      return matchesSearch && matchesType && matchesStatus;
    }),
  );
</script>

<div class="spaces-list">
  {#if spaces.length === 0}
    <div class="empty-state">
      <p>No spaces yet. Create your first space to get started!</p>
    </div>
  {:else if filteredSpaces.length === 0}
    <div class="empty-state">
      <p>No spaces match your search.</p>
    </div>
  {:else}
    <div class="spaces-grid" class:list-view={viewMode === 'list'}>
      {#each filteredSpaces as space}
        <SpaceCard
          {space}
          {spaceTypes}
          {regions}
          {now}
          listMode={viewMode === 'list'}
          loading={actionLoading[space.id]}
          error={actionError[space.id]}
          started={Boolean(startDone[space.id])}
          deleting={deletingId === space.id}
          {stoppingId}
          editor={nameEditor.spaceId === space.id ? nameEditor : null}
          onopen={() => onopen?.(space)}
          onstart={() => onstart?.(space)}
          onstop={() => onstop?.(space)}
          onrestart={() => onrestart?.(space)}
          onrefresh={() => onrefresh?.(space)}
          ondelete={(options) => ondelete?.(space, options)}
          onfavorite={() => onfavorite?.(space)}
          onrenamestart={() => onrenamestart?.(space)}
          onrenamecancel={() => onrenamecancel?.(space)}
          onrename={(detail) => onrename?.({ space, name: detail })}
        />
      {/each}
    </div>
  {/if}
</div>
