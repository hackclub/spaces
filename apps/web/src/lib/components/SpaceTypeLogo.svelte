<script>
  import { logoFor } from '../spaceTypeIcons.js';

  let { type, size = 32 } = $props();

  let logo = $derived(logoFor(type));
</script>

{#if logo}
  <img class="space-type-logo" src={logo.src} alt="" width={size} height={size} />
{:else}
  <span
    class="space-type-logo space-type-logo-fallback"
    style:width="{size}px"
    style:height="{size}px"
    aria-hidden="true"
  >
    <svg
      viewBox="0 0 24 24"
      width={size * 0.6}
      height={size * 0.6}
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" />
    </svg>
  </span>
{/if}

<style>
  .space-type-logo {
    display: block;
    flex: none;
    object-fit: contain;
  }

  .space-type-logo-fallback {
    display: inline-grid;
    place-items: center;
    border-radius: 22%;
    background: var(--ui-surface-alt);
    border: 1px solid var(--ui-border-soft);
    color: var(--ui-text-secondary);
  }
</style>
