<script>
  import { untrack } from 'svelte';

  let { initial = '', saving = false, onsubmit, oncancel } = $props();

  let value = $state(untrack(() => initial));

  const focusOnMount = (node) => {
    node.focus();
    node.select();
  };
</script>

<form
  class="space-rename"
  onsubmit={(event) => {
    event.preventDefault();
    onsubmit?.(value);
  }}
>
  <input
    class="space-rename-input"
    type="text"
    maxlength="64"
    aria-label="Space name"
    bind:value
    disabled={saving}
    use:focusOnMount
    onkeydown={(e) => e.key === 'Escape' && oncancel?.()}
  />
  <button type="submit" class="btn btn-icon btn-sm save" title="Save name" aria-label="Save name" disabled={saving}>
    <svg
      viewBox="0 0 24 24"
      width="17"
      height="17"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  </button>
  <button
    type="button"
    class="btn btn-icon btn-sm"
    title="Cancel"
    aria-label="Cancel renaming"
    onclick={() => oncancel?.()}
    disabled={saving}
  >
    <svg
      viewBox="0 0 24 24"
      width="17"
      height="17"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  </button>
</form>
