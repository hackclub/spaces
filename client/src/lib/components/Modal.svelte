<script context="module">
  let count = 0;
</script>

<script>
  import { createEventDispatcher, onMount, tick } from 'svelte';

  export let label = '';
  export let size = 'md';
  export let busy = false;
  export let initialFocus = null;

  const dispatch = createEventDispatcher();
  const titleId = `modal-title-${++count}`;

  let dialog;
  let pressedBackdrop = false;

  function close() {
    if (!busy) dispatch('close');
  }

  function handleCancel(event) {
    event.preventDefault();
    close();
  }

  function handleMousedown(event) {
    pressedBackdrop = event.target === dialog;
  }

  function handleClick(event) {
    if (event.target === dialog && pressedBackdrop) close();
    pressedBackdrop = false;
  }

  onMount(() => {
    const opener = document.activeElement;
    dialog.showModal();
    dialog.focus();
    tick().then(() => initialFocus?.focus());
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  });
</script>

<dialog
  class="dialog dialog-{size}"
  bind:this={dialog}
  tabindex="-1"
  aria-labelledby={$$slots.title ? titleId : undefined}
  aria-label={$$slots.title ? undefined : label}
  aria-busy={busy}
  on:cancel={handleCancel}
  on:mousedown={handleMousedown}
  on:click={handleClick}
>
  <div class="dialog-body">
    {#if $$slots.title}
      <div class="dialog-head">
        <div class="dialog-titles">
          <h2 class="dialog-title" id={titleId}><slot name="title" /></h2>
          {#if $$slots.sub}<p class="dialog-sub"><slot name="sub" /></p>{/if}
        </div>
        <button type="button" class="btn btn-icon" on:click={close} disabled={busy} aria-label="Close">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" /></svg>
        </button>
      </div>
    {/if}

    <slot />
  </div>
</dialog>
