<script>
  import { createEventDispatcher, onDestroy } from "svelte";
  import SpaceCard from "./SpaceCard.svelte";
  import SpaceFilters from "./SpaceFilters.svelte";

  export let spaces = [];
  export let spaceTypes = [];
  export let viewMode = "grid";
  export let actionLoading = {};
  export let actionError = {};
  export let startDone = {};
  export let deletingId = null;
  export let stoppingId = null;
  export let nameEditor = { spaceId: null };

  const dispatch = createEventDispatcher();

  let searchQuery = "";
  let filterType = "all";
  let filterStatus = "all";

  let now = Date.now();
  const clock = setInterval(() => (now = Date.now()), 60 * 1000);
  onDestroy(() => clearInterval(clock));

  $: sortedSpaces = [...spaces].sort((a, b) => {
    if (a.is_favorite === b.is_favorite) return 0;
    return a.is_favorite ? -1 : 1;
  });

  $: uniqueTypes = [
    ...new Set(spaces.map((s) => s.type).filter(Boolean)),
  ].sort();

  $: filteredSpaces = sortedSpaces.filter((space) => {
    const q = searchQuery.trim().toLowerCase();
    const statusText = space.running ? "running" : "stopped";

    const matchesSearch =
      !q ||
      String(space.id).includes(q) ||
      space.name?.toLowerCase().includes(q) ||
      space.type?.toLowerCase().includes(q) ||
      statusText.includes(q);

    const matchesType =
      filterType === "all" ||
      space.type?.toLowerCase() === filterType.toLowerCase();

    const matchesStatus = filterStatus === "all" || statusText === filterStatus;

    return matchesSearch && matchesType && matchesStatus;
  });
</script>

<div class="spaces-list">
  <h1 class="section-title">Your Spaces</h1>

  <SpaceFilters types={uniqueTypes} bind:searchQuery bind:filterType bind:filterStatus />

  {#if spaces.length === 0}
    <div class="empty-state">
      <p>No spaces yet. Create your first space to get started!</p>
    </div>
  {:else if filteredSpaces.length === 0}
    <div class="empty-state">
      <p>No spaces match your search.</p>
    </div>
  {:else}
    <div class="spaces-grid" class:list-view={viewMode === "list"}>
      {#each filteredSpaces as space}
        <SpaceCard
          {space}
          {spaceTypes}
          {now}
          listMode={viewMode === "list"}
          loading={actionLoading[space.id]}
          error={actionError[space.id]}
          started={Boolean(startDone[space.id])}
          deleting={deletingId === space.id}
          {stoppingId}
          editor={nameEditor.spaceId === space.id ? nameEditor : null}
          on:open={() => dispatch("open", space)}
          on:start={() => dispatch("start", space)}
          on:stop={() => dispatch("stop", space)}
          on:refresh={() => dispatch("refresh", space)}
          on:delete={() => dispatch("delete", space)}
          on:favorite={() => dispatch("favorite", space)}
          on:renamestart={() => dispatch("renamestart", space)}
          on:renamecancel={() => dispatch("renamecancel", space)}
          on:rename={(e) => dispatch("rename", { space, name: e.detail })}
        />
      {/each}
    </div>
  {/if}
</div>
