<script>
  let {
    types = [],
    searchQuery = $bindable(''),
    filterType = $bindable('all'),
    filterStatus = $bindable('all'),
  } = $props();
</script>

<input
  class="search-input"
  type="search"
  aria-label="Search spaces"
  placeholder="Search spaces"
  bind:value={searchQuery}
/>

<select class="filter-select" aria-label="Type" bind:value={filterType}>
  <option value="all">All types</option>
  {#each types as type (type.value)}
    <option value={type.value}>{type.label}</option>
  {/each}
</select>

<select class="filter-select" aria-label="Status" bind:value={filterStatus}>
  <option value="all">Any status</option>
  <option value="running">Running</option>
  <option value="stopped">Stopped</option>
</select>

{#if searchQuery || filterType !== 'all' || filterStatus !== 'all'}
  <button
    class="btn btn-secondary"
    onclick={() => {
      searchQuery = '';
      filterType = 'all';
      filterStatus = 'all';
    }}
  >
    Clear
  </button>
{/if}
