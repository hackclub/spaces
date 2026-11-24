<script>
  import { onDestroy, tick } from 'svelte';

  let { space, label = '', ondelete } = $props();

  let open = $state(false);
  let copied = $state(false);
  let root = $state();
  let button = $state();
  let firstItem = $state();
  let copiedTimer;

  async function toggle() {
    open = !open;
    copied = false;
    if (open) {
      await tick();
      firstItem?.focus();
    }
  }

  function close(returnFocus = false) {
    open = false;
    copied = false;
    if (returnFocus) button?.focus();
  }

  async function copyId() {
    try {
      await navigator.clipboard.writeText(String(space.id));
      copied = true;
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => close(true), 1200);
    } catch {
      copied = false;
    }
  }

  function remove() {
    close(true);
    ondelete?.();
  }

  onDestroy(() => clearTimeout(copiedTimer));
</script>

<svelte:window
  onclick={(e) => open && !root.contains(e.target) && close()}
  onkeydown={(e) => open && e.key === 'Escape' && close(true)}
/>

<div class="space-menu" bind:this={root}>
  <button
    type="button"
    class="btn btn-icon"
    aria-label={`More actions for ${label}`}
    aria-haspopup="menu"
    aria-expanded={open}
    bind:this={button}
    onclick={toggle}
  >
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"
      ><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg
    >
  </button>
  {#if open}
    <div class="space-menu-list" role="menu" aria-label={`Actions for ${label}`}>
      <button type="button" class="space-menu-item" role="menuitem" bind:this={firstItem} onclick={copyId}>
        <span class="space-menu-label"
          ><svg class="space-menu-icon" viewBox="0 0 24 24" aria-hidden="true"
            ><rect x="9" y="9" width="12" height="12" rx="2" /><path
              d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"
            /></svg
          >{copied ? 'Copied' : 'Copy space ID'}</span
        >
        <span class="space-menu-hint">{space.id}</span>
      </button>
      <button type="button" class="space-menu-item danger" role="menuitem" onclick={remove}>
        <span class="space-menu-label"
          ><svg class="space-menu-icon" viewBox="0 0 24 24" aria-hidden="true"
            ><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path
              d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
            /><path d="M10 11v6" /><path d="M14 11v6" /></svg
          >Delete space</span
        >
      </button>
    </div>
  {/if}
</div>
