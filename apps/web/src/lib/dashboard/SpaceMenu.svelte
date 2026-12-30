<script>
  import { onDestroy, tick } from 'svelte';

  let { space, label = '', onstart = null, ondelete } = $props();

  let open = $state(false);
  let copied = $state(false);
  let root = $state();
  let button = $state();
  let list = $state();
  let copiedTimer;

  const items = () => [...(list?.querySelectorAll('[role="menuitem"]') ?? [])];

  async function openMenu(focus = 'first') {
    open = true;
    copied = false;
    await tick();
    const all = items();
    (focus === 'last' ? all.at(-1) : all[0])?.focus();
  }

  function toggle() {
    if (open) close();
    else openMenu();
  }

  function close(returnFocus = false) {
    open = false;
    copied = false;
    if (returnFocus) button?.focus();
  }

  function onButtonKeydown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openMenu(event.key === 'ArrowUp' ? 'last' : 'first');
    }
  }

  function onMenuKeydown(event) {
    const all = items();
    const index = all.indexOf(document.activeElement);
    const moves = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: all.length - 1 };
    if (event.key in moves && all.length) {
      event.preventDefault();
      all[(moves[event.key] + all.length) % all.length].focus();
    } else if (event.key === 'Delete') {
      event.preventDefault();
      remove();
    } else if (event.key === 'Tab') {
      close(true);
    }
  }

  function onFocusOut(event) {
    if (open && event.relatedTarget && !root.contains(event.relatedTarget)) close();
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

  function start() {
    close(true);
    onstart?.();
  }

  function remove() {
    close(true);
    ondelete?.({ focusConfirm: true });
  }

  onDestroy(() => clearTimeout(copiedTimer));
</script>

<svelte:window
  onclick={(e) => open && !root.contains(e.target) && close()}
  onkeydown={(e) => open && e.key === 'Escape' && close(true)}
/>

<div class="space-menu" bind:this={root} onfocusout={onFocusOut}>
  <button
    type="button"
    class="btn btn-icon"
    aria-label={`More actions for ${label}`}
    aria-haspopup="menu"
    aria-expanded={open}
    bind:this={button}
    onclick={toggle}
    onkeydown={onButtonKeydown}
  >
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
    </svg>
  </button>
  {#if open}
    <div
      class="space-menu-list"
      role="menu"
      tabindex="-1"
      aria-label={`Actions for ${label}`}
      bind:this={list}
      onkeydown={onMenuKeydown}
    >
      {#if onstart}
        <button type="button" class="space-menu-item" role="menuitem" tabindex="-1" onclick={start}>
          <span class="space-menu-label">
            <svg class="space-menu-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l12-7.2a1 1 0 0 0 0-1.72l-12-7.2A1 1 0 0 0 7 4.8z" />
            </svg>Start without opening
          </span>
        </button>
      {/if}
      <button type="button" class="space-menu-item" role="menuitem" tabindex="-1" onclick={copyId}>
        <span class="space-menu-label">
          <svg class="space-menu-icon" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="9" y="9" width="12" height="12" rx="2" /><path
              d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"
            />
          </svg>{copied ? 'Copied' : 'Copy space ID'}
        </span>
        <span class="space-menu-hint">{space.id}</span>
      </button>
      <button
        type="button"
        class="space-menu-item danger"
        role="menuitem"
        tabindex="-1"
        aria-keyshortcuts="Delete"
        onclick={remove}
      >
        <span class="space-menu-label">
          <svg class="space-menu-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path
              d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
            /><path d="M10 11v6" /><path d="M14 11v6" />
          </svg>Delete space
        </span>
        <kbd class="space-menu-hint" aria-hidden="true">Del</kbd>
      </button>
    </div>
  {/if}
</div>
