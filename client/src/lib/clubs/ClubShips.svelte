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
                View Code →
              </a>
            {/if}
            {#if ship.playUrl}
              <a
                href={ship.playUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="ship-link"
              >
                Try It →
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
    color: var(--blue);
    text-decoration: none;
    font-size: 14px;
  }

  .ship-link:hover {
    text-decoration: underline;
  }
</style>
