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
      <button class="close-btn" on:click={close} aria-label="Close">×</button>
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

  .close-btn {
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
    text-decoration: none;
    transition: background 0.15s ease-in-out, border-color 0.15s ease-in-out, color 0.15s ease-in-out, transform 0.1s ease-in-out;
    -webkit-tap-highlight-color: transparent;
  }

  .close-btn:active:not(:disabled) {
    transform: translateY(1px);
  }

  .close-btn:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .close-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .close-btn {
    width: 40px;
    height: 40px;
    min-height: 40px;
    padding: 0;
    flex-shrink: 0;
    background: transparent;
    border-color: transparent;
    color: var(--ui-text-muted);
    font-size: var(--font-size-3xl);
    line-height: 1;
  }

  .close-btn:hover:not(:disabled) {
    background: var(--ui-hover);
    color: var(--ui-text);
  }
</style>
