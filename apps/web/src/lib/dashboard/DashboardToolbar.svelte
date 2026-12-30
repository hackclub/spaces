<script>
  import { GB } from '../bytes.js';
  import SpaceFilters from './SpaceFilters.svelte';

  let {
    viewMode = $bindable('grid'),
    types = [],
    limits = null,
    limitsLoading = false,
    searchQuery = $bindable(''),
    filterType = $bindable('all'),
    filterStatus = $bindable('all'),
    onrefresh,
    refreshing = false,
    oncreate,
  } = $props();

  let noSpacesLeft = $derived(Boolean(limits) && limits.spaces >= limits.max_spaces);
  let storageFull = $derived(Boolean(limits) && limits.storage_bytes >= limits.max_storage_gb * GB);
  let atLimit = $derived(noSpacesLeft || storageFull);
  let limitText = $derived(
    !limits
      ? ''
      : limits.max_spaces === 0
        ? "You can't create spaces right now"
        : noSpacesLeft
          ? `${limits.spaces} of ${limits.max_spaces} spaces, delete one to make room`
          : storageFull
            ? `Your ${limits.max_storage_gb} GB of storage is full, delete a space to make room`
            : `${limits.spaces} of ${limits.max_spaces} spaces`,
  );
</script>

<div class="actions-bar">
  <SpaceFilters {types} bind:searchQuery bind:filterType bind:filterStatus />
  <div class="toolbar-end">
    <div class="view-switcher" role="group" aria-label="View">
      <button
        type="button"
        class="view-tab"
        class:active={viewMode === 'grid'}
        title="Grid"
        aria-label="Grid"
        aria-pressed={viewMode === 'grid'}
        onclick={() => (viewMode = 'grid')}
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect
            x="4"
            y="13"
            width="7"
            height="7"
            rx="1.5"
          /><rect x="13" y="13" width="7" height="7" rx="1.5" />
        </svg>
      </button>
      <button
        type="button"
        class="view-tab"
        class:active={viewMode === 'list'}
        title="List"
        aria-label="List"
        aria-pressed={viewMode === 'list'}
        onclick={() => (viewMode = 'list')}
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
        </svg>
      </button>
    </div>
    <button
      type="button"
      class="btn btn-icon"
      title="Refresh"
      aria-label={refreshing ? 'Refreshing spaces' : 'Refresh spaces'}
      aria-busy={refreshing}
      onclick={() => onrefresh?.()}
    >
      <svg
        class:icon-spinning={refreshing}
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" /><path d="M21 3v5h-5" />
      </svg>
    </button>
    {#if limitText}
      <span id="space-limit" class="space-limit" class:full={atLimit}>{limitText}</span>
    {:else if limitsLoading}
      <span class="space-limit" aria-hidden="true"><span class="placeholder">0 of 10 spaces</span></span>
    {/if}
    <button
      class="btn btn-primary"
      disabled={atLimit}
      aria-describedby={limitText ? 'space-limit' : undefined}
      onclick={() => oncreate?.()}
    >
      <svg
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path d="M12 5v14M5 12h14" />
      </svg>
      New space
    </button>
  </div>
</div>
