<script>
  export let types = [];
  export let searchQuery = "";
  export let filterType = "all";
  export let filterStatus = "all";
</script>

<div class="search-bar">
  <input
    class="search-input"
    type="text"
    placeholder="Search by name, ID, type, or status..."
    bind:value={searchQuery}
  />

  <select class="filter-select" bind:value={filterType}>
    <option value="all">All Types</option>
    {#each types as t}
      <option value={t}>{t}</option>
    {/each}
  </select>

  <select class="filter-select" bind:value={filterStatus}>
    <option value="all">All Status</option>
    <option value="running">Running</option>
    <option value="stopped">Stopped</option>
  </select>

  {#if searchQuery || filterType !== "all" || filterStatus !== "all"}
    <button
      class="clear-btn"
      on:click={() => {
        searchQuery = "";
        filterType = "all";
        filterStatus = "all";
      }}
    >
      Clear
    </button>
  {/if}
</div>
