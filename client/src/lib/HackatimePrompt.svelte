<script>
  import { createEventDispatcher, onDestroy } from "svelte";
  import { errorMessage } from "./api/client.js";
  import { linkHackatime } from "./api/oauth.js";
  import { answerHackatimePrompt } from "./api/users.js";
  import Modal from "./components/Modal.svelte";

  const dispatch = createEventDispatcher();

  let step = "ask";
  let loading = false;
  let error = "";
  let toastTimer;

  const markAnswered = () =>
    answerHackatimePrompt().catch((err) => console.error("Failed to save Hackatime prompt answer:", err));

  async function connect() {
    error = "";
    loading = true;
    try {
      await markAnswered();
      const data = await linkHackatime();
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      error = data.message || "Couldn't start connecting Hackatime. You can try again from Settings.";
    } catch (err) {
      console.error(err);
      error = errorMessage(err, "Couldn't start connecting Hackatime. You can try again from Settings.", "Couldn't start connecting Hackatime. You can try again from Settings.");
    }
    loading = false;
  }

  function later() {
    if (loading) return;
    step = "toast";
    markAnswered();
    toastTimer = setTimeout(() => dispatch("close"), 5000);
  }

  onDestroy(() => clearTimeout(toastTimer));
</script>

{#if step === "ask"}
  <Modal size="sm" busy={loading} on:close={() => dispatch("close")}>
    <svelte:fragment slot="title">Track your time with Hackatime?</svelte:fragment>
    <p class="dialog-text">
      Connect Hackatime and your spaces will log your coding time automatically,
      so it counts toward Hack Club's You Ship, We Ship programs.
    </p>
    {#if error}<p class="error-message small" role="alert">{error}</p>{/if}
    <div class="dialog-actions">
      <button class="btn btn-secondary" on:click={later} disabled={loading}>Maybe later</button>
      <button class="btn btn-primary" on:click={connect} disabled={loading}>
        {loading ? "Redirecting…" : "Yes, connect Hackatime"}
      </button>
    </div>
  </Modal>
{:else}
  <div class="toast" role="status">
    You can always set up your Hackatime connection in <strong>Settings</strong>.
  </div>
{/if}

<style>
  .toast {
    position: fixed;
    bottom: 24px;
    left: 50%;
    transform: translateX(-50%);
    background: var(--white);
    color: var(--ui-text);
    border: 1px solid var(--muted);
    border-radius: 8px;
    padding: 12px 18px;
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.2);
    z-index: 1000;
    max-width: calc(100% - 32px);
  }
</style>
