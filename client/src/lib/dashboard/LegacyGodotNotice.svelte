<script>
  import { onMount } from "svelte";
  import { findLegacyGodotProjects, downloadLegacyGodotProjects } from "../godot-legacy.js";

  let legacyGodotProjects = [];
  let legacyDownloading = false;
  let legacyMessage = "";

  onMount(() => {
    findLegacyGodotProjects().then((projects) => (legacyGodotProjects = projects));
  });

  async function downloadProjects() {
    legacyDownloading = true;
    legacyMessage = "";
    try {
      const count = await downloadLegacyGodotProjects();
      legacyMessage = `Downloaded ${count} file${count === 1 ? "" : "s"}.`;
    } catch (err) {
      legacyMessage = err.message || "Couldn't download your projects.";
    } finally {
      legacyDownloading = false;
    }
  }
</script>

{#if legacyGodotProjects.length}
  <div class="legacy-notice">
    <span class="legacy-text">
      <strong>Your Godot projects:</strong> the Godot playground has been removed. {legacyGodotProjects.length === 1 ? "The project" : `The ${legacyGodotProjects.length} projects`}
      you made in it ({legacyGodotProjects.join(", ")}) {legacyGodotProjects.length === 1 ? "is" : "are"} still saved in this browser.
      Download them as a zip to keep working on them in a Godot space or on your computer.
    </span>
    <button class="legacy-download" on:click={downloadProjects} disabled={legacyDownloading}>
      {legacyDownloading ? "Preparing..." : "Download my Godot projects"}
    </button>
    {#if legacyMessage}<span class="legacy-text">{legacyMessage}</span>{/if}
  </div>
{/if}
