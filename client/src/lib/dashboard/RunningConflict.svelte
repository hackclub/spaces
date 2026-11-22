<script>
  import { createEventDispatcher } from "svelte";
  import { spaceLabel } from "./spaceTypes.js";

  export let spaces = [];
  export let title = "";
  export let busy = false;
  export let stoppingId = null;

  const dispatch = createEventDispatcher();
</script>

<div class="running-conflict" role="alert">
  <p class="running-conflict-title">{title}</p>
  <p class="running-conflict-note">
    Stopping a space closes it. Files you've saved stay in it, but anything you haven't saved will be lost, so save your work there first.
  </p>
  <div class="running-conflict-actions">
    {#each spaces as space (space.id)}
      <button type="button" class="running-conflict-button" on:click={() => dispatch("stop", space)} disabled={busy || stoppingId !== null}>
        {stoppingId === space.id ? `Stopping ${spaceLabel(space)}…` : `Stop ${spaceLabel(space)} and create`}
      </button>
    {/each}
  </div>
</div>
