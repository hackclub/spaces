<script>
  let { label = 'More info', align = 'start', children } = $props();

  let open = $state(false);
  let root = $state();

  function closeOutside(event) {
    if (open && root && !root.contains(event.target)) open = false;
  }
</script>

<svelte:window onclick={closeOutside} onkeydown={(event) => event.key === 'Escape' && (open = false)} />

<span class="info" bind:this={root}>
  <button type="button" class="info-btn" aria-label={label} aria-expanded={open} onclick={() => (open = !open)}>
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
      <circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" />
    </svg>
  </button>
  {#if open}
    <span class="bubble" class:end={align === 'end'} role="note">{@render children?.()}</span>
  {/if}
</span>

<style>
  .info {
    position: relative;
    display: inline-flex;
    vertical-align: middle;
  }

  .info-btn {
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--ui-text-muted);
    cursor: pointer;
  }

  .info-btn:hover,
  .info-btn[aria-expanded='true'] {
    background: var(--ui-hover);
    color: var(--ui-text);
  }

  .info-btn:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: 2px;
  }

  .bubble {
    position: absolute;
    top: calc(100% + 6px);
    left: -8px;
    z-index: 20;
    width: max-content;
    max-width: min(320px, calc(100vw - 48px));
    padding: 10px 12px;
    border: 1px solid var(--ui-border);
    border-radius: 8px;
    background: var(--ui-surface);
    color: var(--ui-text);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.15);
    font-size: var(--font-size-sm);
    font-weight: normal;
    line-height: 1.45;
    white-space: normal;
    text-align: left;
  }

  .bubble.end {
    left: auto;
    right: -8px;
  }
</style>
