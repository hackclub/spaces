<script>
  import { createEventDispatcher } from "svelte";

  export let viewMode = "grid";

  const dispatch = createEventDispatcher();
</script>

<div class="actions-bar">
  <div class="left-actions">
    <div class="view-switcher">
      <button
        class="view-tab"
        class:active={viewMode === "grid"}
        on:click={() => (viewMode = "grid")}>Grid</button
      >
      <button
        class="view-tab"
        class:active={viewMode === "list"}
        on:click={() => (viewMode = "list")}>List</button
      >
    </div>
  </div>
  <div class="right-actions">
    <button
      class="btn-primary"
      on:click={() => dispatch("create")}
    >
      + Create New Space
    </button>

    <button class="btn-secondary" on:click={() => dispatch("refresh")}> Refresh </button>
  </div>
</div>
