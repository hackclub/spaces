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
        <span>{copied ? 'Copied' : 'Copy space ID'}</span>
        <span class="space-menu-hint">{space.id}</span>
      </button>
      <button type="button" class="space-menu-item danger" role="menuitem" onclick={remove}>Delete space</button>
    </div>
  {/if}
</div>
