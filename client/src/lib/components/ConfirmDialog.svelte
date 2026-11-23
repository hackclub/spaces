<script>
  import { tick } from 'svelte';
  import { confirmRequest } from '../confirm.js';

  let dialog;
  let cancelButton;
  let request = null;
  let busy = false;
  let error = '';
  let confirmed = false;
  let pressedBackdrop = false;

  $: show($confirmRequest);

  async function show(next) {
    if (!next || next === request) return;
    request = next;
    busy = false;
    error = '';
    confirmed = false;
    await tick();
    if (!dialog.open) dialog.showModal();
    cancelButton?.focus();
  }

  function cancel() {
    if (busy || !dialog.open) return;
    confirmed = false;
    dialog.close();
  }

  async function confirm() {
    if (busy || !request) return;
    const current = request;
    if (current.action) {
      busy = true;
      error = '';
      try {
        await current.action();
      } catch (err) {
        if (request === current) {
          error = err?.message || 'Something went wrong. Try again in a moment.';
          busy = false;
          await tick();
          cancelButton?.focus();
        }
        return;
      }
      if (request !== current) return;
      busy = false;
    }
    confirmed = true;
    dialog.close();
  }

  function handleCancel(event) {
    if (busy) event.preventDefault();
    else confirmed = false;
  }

  function handleClose() {
    if (busy) {
      dialog.showModal();
      return;
    }
    const current = request;
    const result = confirmed;
    request = null;
    confirmed = false;
    confirmRequest.update((value) => (value === current ? null : value));
    current?.resolve(result);
  }

  function handleKeydown(event) {
    if (event.key === 'Escape') event.stopPropagation();
  }

  function handleMousedown(event) {
    pressedBackdrop = event.target === dialog;
  }

  function handleClick(event) {
    if (event.target === dialog && pressedBackdrop) cancel();
    pressedBackdrop = false;
  }
</script>

<dialog
  class="confirm"
  bind:this={dialog}
  aria-labelledby="confirm-title"
  aria-describedby={request?.message ? 'confirm-message' : undefined}
  aria-busy={busy}
  on:cancel={handleCancel}
  on:close={handleClose}
  on:keydown={handleKeydown}
  on:mousedown={handleMousedown}
  on:click={handleClick}
>
  {#if request}
    <div class="body">
      <div class="head">
        <span class="icon" aria-hidden="true">
          {#if request.icon === 'trash'}
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18" /><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6M14 11v6" /></svg>
          {:else}
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4" /><path d="M12 17h.01" /></svg>
          {/if}
        </span>
        <div class="titles">
          <h2 id="confirm-title">{request.title}</h2>
          {#if request.subtitle}<p class="sub">{request.subtitle}</p>{/if}
        </div>
      </div>
      {#if request.message}<p class="message" id="confirm-message">{request.message}</p>{/if}
      {#if request.warning}<p class="warn">{request.warning}</p>{/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="actions">
        <button type="button" class="btn outlined" bind:this={cancelButton} on:click={cancel} disabled={busy}>Cancel</button>
        <button type="button" class="btn danger" on:click={confirm} disabled={busy}>
          {#if busy}<span class="spinner" aria-hidden="true"></span>{request.busyLabel || request.confirmLabel}{:else}{request.confirmLabel}{/if}
        </button>
      </div>
    </div>
  {/if}
</dialog>

<style>
  .confirm {
    width: min(440px, calc(100vw - 32px));
    max-width: none;
    padding: 0;
    border: none;
    border-radius: 14px;
    background: var(--white);
    color: var(--black);
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.3);
  }

  .confirm::backdrop {
    background: rgba(18, 18, 23, 0.6);
  }

  .confirm[open] {
    animation: confirm-in 0.22s cubic-bezier(0.16, 1, 0.3, 1);
  }

  @keyframes confirm-in {
    from {
      opacity: 0;
      transform: translateY(12px) scale(0.98);
    }
  }

  .body {
    padding: 24px;
  }

  .head {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 16px;
  }

  .titles {
    min-width: 0;
  }

  .icon {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--red) 13%, transparent);
    color: var(--red);
  }

  h2 {
    margin: 0;
    color: var(--black);
    font-size: var(--font-size-2xl);
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  p {
    margin: 0 0 12px;
    color: var(--ui-text-secondary);
    font-size: var(--font-size-base);
    line-height: 1.5;
  }

  .sub {
    margin: 2px 0 0;
    color: var(--ui-text-muted);
    font-size: var(--font-size-md);
  }

  .warn {
    padding: 8px 12px;
    border-left: 3px solid var(--orange);
    border-radius: 6px;
    background: color-mix(in srgb, var(--orange) 12%, transparent);
    color: var(--black);
    font-size: var(--font-size-md);
  }

  .error {
    padding: 8px 12px;
    border: 2px solid var(--red);
    border-radius: 8px;
    background: color-mix(in srgb, var(--red) 10%, transparent);
    color: var(--red);
    font-size: var(--font-size-md);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 20px;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 18px;
    border: 2px solid transparent;
    border-radius: 10px;
    font-family: Phantom Sans, sans-serif;
    font-size: var(--font-size-base);
    font-weight: bold;
    line-height: 1.2;
    white-space: nowrap;
    cursor: pointer;
    transition: background 0.15s ease-in-out, border-color 0.15s ease-in-out, color 0.15s ease-in-out, transform 0.1s ease-in-out;
    -webkit-tap-highlight-color: transparent;
  }

  .btn:active:not(:disabled) {
    transform: translateY(1px);
  }

  .btn:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .outlined {
    background: transparent;
    border-color: var(--ui-border);
    color: var(--ui-text);
  }

  .outlined:hover:not(:disabled) {
    background: var(--ui-hover);
  }

  .danger {
    background: var(--btn-red);
    color: var(--on-red);
  }

  .danger:hover:not(:disabled) {
    background: var(--btn-red-hover);
  }

  .spinner {
    width: 14px;
    height: 14px;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: confirm-spin 0.8s linear infinite;
  }

  @keyframes confirm-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .confirm[open] {
      animation: none;
    }
  }
</style>
