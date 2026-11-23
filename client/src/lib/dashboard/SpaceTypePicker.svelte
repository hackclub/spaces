<script>
  export let spaceTypes = [];
  export let value;
  export let search = "";
  export let chosen = "All";
  export let disabled = false;

  const SEARCH_THRESHOLD = 6;

  $: typeCategories = [...new Set(spaceTypes.map((spaceType) => spaceType.category || "Other"))];
  $: if (chosen !== "All" && !typeCategories.includes(chosen)) chosen = "All";
  $: typeQuery = search.trim().toLowerCase();
  $: visibleTypes = spaceTypes
    .filter((spaceType) => chosen === "All" || (spaceType.category || "Other") === chosen)
    .filter((spaceType) => !typeQuery || [spaceType.label, spaceType.description, spaceType.category, spaceType.details]
      .some((text) => text?.toLowerCase().includes(typeQuery)));
  $: typeGroups = typeCategories
    .map((category) => ({ category, types: visibleTypes.filter((spaceType) => (spaceType.category || "Other") === category) }))
    .filter((group) => group.types.length);
  $: showTypeGroups = chosen === "All" && typeCategories.length > 1;
</script>

<fieldset class="type-picker" {disabled}>
  <legend class="form-label">Space type</legend>

  {#if spaceTypes.length > SEARCH_THRESHOLD || typeCategories.length > 1}
    <div class="type-filters">
      {#if spaceTypes.length > SEARCH_THRESHOLD}
        <input
          class="form-input type-search"
          type="search"
          placeholder="Search space types"
          aria-label="Search space types"
          bind:value={search}
        />
      {/if}
      {#if typeCategories.length > 1}
        <div class="type-chips" role="group" aria-label="Filter by category">
          {#each ["All", ...typeCategories] as category}
            <button
              type="button"
              class="type-chip"
              class:active={category === chosen}
              aria-pressed={category === chosen}
              on:click={() => (chosen = category)}
            >
              {category}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}

  <div class="type-list">
    {#each typeGroups as group (group.category)}
      {#if showTypeGroups}
        <p class="type-group-label">{group.category}</p>
      {/if}
      {#each group.types as spaceType (spaceType.value)}
        <label class="type-option" class:selected={spaceType.value === value}>
          <input
            class="visually-hidden"
            type="radio"
            name="space-type"
            value={spaceType.value}
            bind:group={value}
          />
          <span class="type-option-text">
            <span class="type-option-name">{spaceType.label}</span>
            <span class="type-option-summary">{spaceType.description}</span>
          </span>
          {#if spaceType.beta}
            <span class="type-option-tags"><span class="beta-badge">Beta</span></span>
          {/if}
        </label>
      {/each}
    {:else}
      <p class="type-empty">
        No space types match{search.trim() ? ` "${search.trim()}"` : ""}.
        <button type="button" class="link-button" on:click={() => { search = ""; chosen = "All"; }}>Show all</button>
      </p>
    {/each}
  </div>
</fieldset>
