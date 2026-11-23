<script>
  import { onMount, tick } from 'svelte';

  /**
   * @type {{
   *   label?: string,
   *   size?: string,
   *   busy?: boolean,
   *   initialFocus?: HTMLElement | null,
   *   title?: import('svelte').Snippet,
   *   sub?: import('svelte').Snippet,
   *   children?: import('svelte').Snippet,
   *   onclose?: () => void,
   * }}
   */
  let { label = '', size = 'md', busy = false, initialFocus = null, title, sub, children, onclose } = $props();
  const uid = $props.id();
  const titleId = `modal-title-${uid}`;

  let dialog = $state();
  let pressedBackdrop = false;

  function close() {
    if (!busy) onclose?.();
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
  aria-labelledby={title ? titleId : undefined}
  aria-label={title ? undefined : label}
  aria-busy={busy}
  oncancel={handleCancel}
  onmousedown={handleMousedown}
  onclick={handleClick}
>
  <div class="dialog-body">
    {#if title}
      <div class="dialog-head">
        <div class="dialog-titles">
          <h2 class="dialog-title" id={titleId}>{@render title?.()}</h2>
          {#if sub}<p class="dialog-sub">{@render sub?.()}</p>{/if}
        </div>
        <button type="button" class="btn btn-icon" onclick={close} disabled={busy} aria-label="Close">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"
            ><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" /></svg
          >
        </button>
      </div>
    {/if}

    {@render children?.()}
  </div>
</dialog>
