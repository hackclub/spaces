<script>
  /**
   * @type {{
   *   tabs: { key: string, label: string, count?: number }[],
   *   active: string,
   *   panelId: string,
   *   onselect: (key: string) => void,
   * }}
   */
  let { tabs, active, panelId, onselect } = $props();

  /** @type {HTMLElement | undefined} */
  let list = $state();

  const STEPS = { ArrowRight: 1, ArrowLeft: -1 };

  function onkeydown(event) {
    const last = tabs.length - 1;
    const current = tabs.findIndex((tab) => tab.key === active);
    const next = { Home: 0, End: last }[event.key] ?? (current + STEPS[event.key] + tabs.length) % tabs.length;
    if (Number.isNaN(next)) return;
    event.preventDefault();
    onselect(tabs[next].key);
    /** @type {HTMLElement | undefined} */ (list?.children[next])?.focus();
  }
</script>

<div class="tabs" role="tablist" bind:this={list}>
  {#each tabs as tab (tab.key)}
    <button
      type="button"
      role="tab"
      class="tab"
      id="{panelId}-{tab.key}"
      aria-selected={tab.key === active}
      aria-controls={panelId}
      tabindex={tab.key === active ? 0 : -1}
      onclick={() => onselect(tab.key)}
      {onkeydown}
    >
      {tab.label}{#if tab.count}<span class="count">{tab.count}</span>{/if}
    </button>
  {/each}
</div>

<style>
  .tabs {
    display: flex;
    gap: 4px;
    margin-top: 14px;
    border-bottom: 1px solid var(--ui-border);
  }

  .tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 40px;
    margin-bottom: -1px;
    padding: 0 12px;
    border: 0;
    border-bottom: 2px solid transparent;
    background: none;
    color: var(--ui-text-muted);
    font: inherit;
    font-size: var(--font-size-md);
    cursor: pointer;
  }

  .tab:hover {
    color: var(--ui-text);
  }

  .tab:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: -2px;
    border-radius: var(--radius-sm);
  }

  .tab[aria-selected='true'] {
    border-bottom-color: var(--ui-accent);
    color: var(--ui-text);
    font-weight: bold;
  }

  .count {
    min-width: 20px;
    padding: 1px 6px;
    border-radius: 10px;
    background: var(--ui-surface-alt);
    color: var(--ui-text);
    font-size: var(--font-size-xs);
    font-weight: normal;
    text-align: center;
  }
</style>
