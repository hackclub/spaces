<script>
  import { createEventDispatcher } from "svelte";
  import { errorMessage } from "../api/client.js";
  import { linkHackatime } from "../api/oauth.js";

  export let space = null;

  const dispatch = createEventDispatcher();

  let switchConnecting = false;
  let switchError = "";

  $: if (space) switchError = "";

  function openWithoutSwitching() {
    const chosen = space;
    space = null;
    if (chosen) dispatch("continue", chosen);
  }

  async function connectHackatimeFromPrompt() {
    switchError = "";
    switchConnecting = true;
    try {
      const data = await linkHackatime();
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      switchError = data.message || "Couldn't start connecting Hackatime. Please try again.";
    } catch (err) {
      console.error(err);
      switchError = errorMessage(err, "Couldn't start connecting Hackatime. Please try again.", "Couldn't start connecting Hackatime. Please try again.");
    }
    switchConnecting = false;
  }
</script>

<svelte:window on:keydown={(e) => e.key === "Escape" && space && !switchConnecting && (space = null)} />

{#if space}
  <div class="switch-overlay" role="presentation" on:click|self={() => !switchConnecting && (space = null)}>
    <div class="switch-modal" role="dialog" aria-modal="true" aria-labelledby="switch-title">
      <h2 id="switch-title">Connect Hackatime to keep tracking your time</h2>
      <p>
        Spaces now connects to Hackatime directly instead of using a pasted API key.
        It takes one click, and your key stays up to date by itself.
      </p>
      {#if switchError}<p class="error-message small">{switchError}</p>{/if}
      <div class="switch-actions">
        <button class="btn btn-secondary" on:click={openWithoutSwitching} disabled={switchConnecting}>Not now</button>
        <button class="btn btn-primary" on:click={connectHackatimeFromPrompt} disabled={switchConnecting}>
          {switchConnecting ? "Redirecting…" : "Connect Hackatime"}
        </button>
      </div>
    </div>
  </div>
{/if}
