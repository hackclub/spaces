<script>
  export let ships = [];
  export let loading = false;
  export let error = "";
</script>

<div class="ships-section">
  {#if loading}
    <div class="loading">Loading ships...</div>
  {:else if error}
    <div class="empty-state">
      <p>{error}</p>
    </div>
  {:else if ships.length === 0}
    <div class="empty-state">
      <p>No ships found for your club yet.</p>
    </div>
  {:else}
    <div class="ships-grid">
      {#each ships as ship (ship.id)}
        <div class="ship-card">
          <div class="ship-name">{ship.ysws || "Project"}</div>
          <div class="ship-links">
            {#if ship.codeUrl}
              <a
                href={ship.codeUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="ship-link"
              >
                View code
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4" /></svg>
              </a>
            {/if}
            {#if ship.playUrl}
              <a
                href={ship.playUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="ship-link"
              >
                Try it
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4" /></svg>
              </a>
            {/if}
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .ships-section {
    background: var(--snow);
    border: 1px solid var(--smoke);
    border-radius: 12px;
    padding: 24px;
  }

  .loading {
    text-align: center;
    padding: 40px;
    color: var(--muted);
  }

  .empty-state {
    text-align: center;
    padding: 40px;
    color: var(--muted);
  }

  .ships-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 16px;
  }

  .ship-card {
    background: var(--white);
    border: 1px solid var(--smoke);
    border-radius: 8px;
    padding: 16px;
  }

  .ship-name {
    font-weight: 600;
    color: var(--text);
    margin-bottom: 8px;
  }

  .ship-links {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }

  .ship-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--blue);
    text-decoration: none;
    font-size: 14px;
  }

  .ship-link:hover {
    text-decoration: underline;
  }
</style>
