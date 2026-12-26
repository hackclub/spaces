<script>
  import { onMount } from 'svelte';
  import * as usersApi from '../api/users.js';
  import { GB, formatBytes } from '../bytes.js';

  let limits = $state(null);
  let limitsError = $state('');

  async function loadLimits() {
    try {
      limits = (await usersApi.getLimits()).data;
    } catch (err) {
      console.error(err);
      limitsError = "Couldn't load your limits.";
    }
  }

  onMount(loadLimits);

  let rows = $derived(
    limits
      ? [
          {
            label: 'Spaces',
            used: limits.spaces,
            max: limits.max_spaces,
            full: 'Delete a space to make a new one.',
          },
          {
            label: 'Running at once',
            used: limits.running,
            max: limits.max_running,
            full: 'Stop a running space to start another.',
          },
          {
            label: 'Storage',
            used: limits.storage_bytes,
            max: limits.max_storage_gb * GB,
            show: formatBytes,
            full: 'Your spaces keep working. Delete one to make a new one.',
          },
        ]
      : [],
  );
</script>

<section class="settings-section" aria-labelledby="limits-heading">
  <div class="section-intro">
    <h2 id="limits-heading">Limits</h2>
    <p>How many spaces you can have, how many can run at the same time, and how much they can store.</p>
  </div>

  <div class="settings-panel">
    {#if limitsError}
      <div class="row"><p class="notice notice-error row-full" role="alert">{limitsError}</p></div>
    {:else if !limits}
      <div class="row"><p class="row-detail row-full">Loading…</p></div>
    {:else}
      {#each rows as limit (limit.label)}
        <div class="row row-stack">
          <div class="meter-head">
            <span class="row-label">{limit.label}</span>
            <span class="meter-count">
              <strong>{limit.show?.(limit.used) ?? limit.used}</strong> of {limit.show?.(limit.max) ?? limit.max}
            </span>
          </div>
          <div
            class="meter"
            class:full={limit.used >= limit.max}
            role="meter"
            aria-label={limit.label}
            aria-valuemin="0"
            aria-valuemax={limit.max}
            aria-valuenow={Math.min(limit.used, limit.max)}
            aria-valuetext={limit.show ? `${limit.show(limit.used)} of ${limit.show(limit.max)}` : undefined}
          >
            <span style="width: {Math.min(100, (limit.used / Math.max(limit.max, 1)) * 100)}%"></span>
          </div>
          {#if limit.used >= limit.max}<p class="row-detail">You're at the limit. {limit.full}</p>{/if}
        </div>
      {/each}
    {/if}
  </div>
</section>

<style>
  .meter-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }

  .meter-count {
    font-size: var(--font-size-md);
    color: var(--ui-text-secondary);
    font-variant-numeric: tabular-nums;
  }

  .meter-count strong {
    color: var(--ui-text);
  }

  .meter {
    height: 8px;
    border-radius: 999px;
    background: var(--ui-surface-alt);
    overflow: hidden;
  }

  .meter span {
    display: block;
    height: 100%;
    min-width: 4px;
    border-radius: inherit;
    background: var(--ui-accent);
    transition: width 0.3s ease;
  }

  .meter.full span {
    background: var(--ui-warning);
  }
</style>
