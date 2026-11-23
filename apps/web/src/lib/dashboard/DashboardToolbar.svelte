<script>
  import SpaceFilters from './SpaceFilters.svelte';

  let {
    viewMode = $bindable('grid'),
    types = [],
    searchQuery = $bindable(''),
    filterType = $bindable('all'),
    filterStatus = $bindable('all'),
    onrefresh,
    oncreate,
  } = $props();
</script>

<div class="actions-bar">
  <SpaceFilters {types} bind:searchQuery bind:filterType bind:filterStatus />
  <div class="toolbar-end">
    <div class="view-switcher" role="group" aria-label="View">
      <button
        class="view-tab"
        class:active={viewMode === 'grid'}
        aria-pressed={viewMode === 'grid'}
        onclick={() => (viewMode = 'grid')}>Grid</button
      >
      <button
        class="view-tab"
        class:active={viewMode === 'list'}
        aria-pressed={viewMode === 'list'}
        onclick={() => (viewMode = 'list')}>List</button
      >
    </div>
    <button
      type="button"
      class="btn btn-icon"
      title="Refresh"
      aria-label="Refresh spaces"
      onclick={() => onrefresh?.()}
    >
      <svg
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" /><path d="M21 3v5h-5" /></svg
      >
    </button>
    <button class="btn btn-primary" onclick={() => oncreate?.()}>
      <svg
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
        aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg
      >
      New space
    </button>
  </div>
</div>
