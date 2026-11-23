<script>
  import { createEventDispatcher } from 'svelte';

  export let label;
  export let wide = false;

  const dispatch = createEventDispatcher();
  const close = () => dispatch('close');
</script>

<svelte:window on:keydown={(e) => e.key === 'Escape' && close()} />

<div class="overlay" role="presentation" on:click|self={close}>
  <div class="modal" class:wide role="dialog" aria-modal="true" aria-label={label}>
    <div class="modal-header">
      <div>
        <h2><slot name="title" /></h2>
        <p class="sub"><slot name="sub" /></p>
      </div>
      <button class="btn btn-icon" on:click={close} aria-label="Close">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" /></svg>
      </button>
    </div>

    <slot />
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.4);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    z-index: 1000;
  }

  .modal {
    background: var(--ui-surface);
    color: var(--ui-text);
    border-radius: 8px;
    padding: 20px;
    width: 100%;
    max-width: 520px;
    max-height: 90vh;
    overflow-y: auto;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
  }

  .modal.wide {
    max-width: 720px;
  }

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
  }

  h2 {
    margin: 0;
    font-size: var(--font-size-2xl);
  }

  .sub {
    margin: 4px 0 0 0;
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
    word-break: break-all;
  }
</style>
