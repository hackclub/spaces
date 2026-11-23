<script>
  import { errorMessage } from '../api/client.js';
  import { linkHackatime } from '../api/oauth.js';
  import Modal from '../components/Modal.svelte';

  let { space = $bindable(null), oncontinue } = $props();

  let switchConnecting = $state(false);
  let switchError = $state('');

  $effect.pre(() => {
    if (space) switchError = '';
  });

  function openWithoutSwitching() {
    const chosen = space;
    space = null;
    if (chosen) oncontinue?.(chosen);
  }

  async function connectHackatimeFromPrompt() {
    switchError = '';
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
      switchError = errorMessage(
        err,
        "Couldn't start connecting Hackatime. Please try again.",
        "Couldn't start connecting Hackatime. Please try again.",
      );
    }
    switchConnecting = false;
  }
</script>

{#if space}
  <Modal size="sm" busy={switchConnecting} onclose={() => (space = null)}>
    {#snippet title()}
      Connect Hackatime to keep tracking your time
    {/snippet}
    <p class="dialog-text">
      Spaces now connects to Hackatime directly instead of using a pasted API key. It takes one click, and your key
      stays up to date by itself.
    </p>
    {#if switchError}<p class="error-message small" role="alert">{switchError}</p>{/if}
    <div class="dialog-actions">
      <button class="btn btn-secondary" onclick={openWithoutSwitching} disabled={switchConnecting}>Not now</button>
      <button class="btn btn-primary" onclick={connectHackatimeFromPrompt} disabled={switchConnecting}>
        {switchConnecting ? 'Redirecting…' : 'Connect Hackatime'}
      </button>
    </div>
  </Modal>
{/if}
