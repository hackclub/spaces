<script>
  import { tick } from 'svelte';
  import { confirmState } from '../confirm.svelte.js';
  import Modal from './Modal.svelte';

  let cancelButton = $state();
  let confirmButton = $state();
  let busy = $state(false);
  let error = $state('');
  let request = $derived(confirmState.request);

  $effect.pre(() => {
    if (request) {
      busy = false;
      error = '';
    }
  });

  function cancel() {
    if (!busy) confirmState.settle(request, false);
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
    confirmState.settle(current, true);
  }
</script>

{#if request}
  {#key request}
    <Modal
      size="sm"
      label={request.title}
      {busy}
      initialFocus={request.focusConfirm ? confirmButton : cancelButton}
      onclose={cancel}
    >
      <div class="head">
        <span class="icon" aria-hidden="true">
          {#if request.icon === 'trash'}
            <svg
              viewBox="0 0 24 24"
              width="22"
              height="22"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M3 6h18" /><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" /><path
                d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"
              /><path d="M10 11v6M14 11v6" />
            </svg>
          {:else}
            <svg
              viewBox="0 0 24 24"
              width="22"
              height="22"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path
                d="M12 9v4"
              /><path d="M12 17h.01" />
            </svg>
          {/if}
        </span>
        <div class="titles">
          <h2 class="dialog-title">{request.title}</h2>
          {#if request.subtitle}<p class="dialog-sub">{request.subtitle}</p>{/if}
        </div>
      </div>
      {#if request.message}<p class="dialog-text">{request.message}</p>{/if}
      {#if request.items.length}
        <ul class="items">
          {#each request.items as item (item.id)}
            <li>
              <span class="item-name">{item.name}</span>
              <span class="item-detail">{item.detail}</span>
            </li>
          {/each}
        </ul>
      {/if}
      {#if request.warning}<p class="warn">{request.warning}</p>{/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="dialog-actions">
        <button type="button" class="btn btn-secondary" bind:this={cancelButton} onclick={cancel} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          class="btn btn-danger"
          class:default-action={request.focusConfirm}
          bind:this={confirmButton}
          onclick={confirm}
          disabled={busy}
        >
          {#if busy}<span class="spinner" aria-hidden="true"></span>{request.busyLabel ||
              request.confirmLabel}{:else}{request.confirmLabel}{/if}
        </button>
      </div>
    </Modal>
  {/key}
{/if}

<style>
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

  .default-action:focus {
    outline: 2px solid var(--ui-focus);
    outline-offset: 2px;
  }

  .items {
    max-height: min(240px, 34vh);
    margin: 0 0 12px;
    padding: 0;
    overflow-y: auto;
    border: 1px solid var(--ui-border);
    border-radius: 8px;
    list-style: none;
    font-size: var(--font-size-md);
  }

  .items:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: 2px;
  }

  .items li {
    padding: 8px 12px;
  }

  .items li + li {
    border-top: 1px solid var(--ui-border-soft);
  }

  .item-name,
  .item-detail {
    display: block;
    overflow-wrap: anywhere;
  }

  .item-name {
    font-weight: bold;
  }

  .item-detail {
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
  }

  .warn {
    margin: 0 0 12px;
    padding: 8px 12px;
    border-left: 3px solid var(--orange);
    border-radius: 6px;
    background: color-mix(in srgb, var(--orange) 12%, transparent);
    color: var(--black);
    font-size: var(--font-size-md);
  }

  .error {
    margin: 0 0 12px;
    padding: 8px 12px;
    border: 2px solid var(--red);
    border-radius: 8px;
    background: color-mix(in srgb, var(--red) 10%, transparent);
    color: var(--ui-danger);
    font-size: var(--font-size-md);
  }
</style>
