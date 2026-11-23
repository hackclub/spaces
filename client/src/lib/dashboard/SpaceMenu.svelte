<script>
  import { createEventDispatcher, onDestroy, tick } from "svelte";

  export let space;
  export let label = "";

  const dispatch = createEventDispatcher();

  let open = false;
  let copied = false;
  let root;
  let button;
  let firstItem;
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
    dispatch("delete");
  }

  onDestroy(() => clearTimeout(copiedTimer));
</script>

<svelte:window
  on:click={(e) => open && !root.contains(e.target) && close()}
  on:keydown={(e) => open && e.key === "Escape" && close(true)}
/>

<div class="space-menu" bind:this={root}>
  <button
    type="button"
    class="btn btn-icon"
    aria-label={`More actions for ${label}`}
    aria-haspopup="menu"
    aria-expanded={open}
    bind:this={button}
    on:click={toggle}
  >
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
  </button>
  {#if open}
    <div class="space-menu-list" role="menu" aria-label={`Actions for ${label}`}>
      <button type="button" class="space-menu-item" role="menuitem" bind:this={firstItem} on:click={copyId}>
        <span>{copied ? "Copied" : "Copy space ID"}</span>
        <span class="space-menu-hint">{space.id}</span>
      </button>
      <button type="button" class="space-menu-item danger" role="menuitem" on:click={remove}>Delete space</button>
    </div>
  {/if}
</div>
