<script>
  import { createEventDispatcher } from "svelte";

  export let error = "";
  export let message = "";
  export let loading = false;

  const dispatch = createEventDispatcher();
</script>

<div class="no-club">
  <div class="no-club-icon">🏫</div>
  <h3>No Club Linked</h3>
  <p>
    Link your club to see its details and ships here. Club members can also
    create spaces without a verified Hack Club account.
  </p>
  <p class="info-text">
    We find your club from the email you signed in with, as a leader or a member.
  </p>

  {#if error}
    <div class="error">{error}</div>
  {/if}
  {#if message}
    <div class="success">{message}</div>
  {/if}

  <button class="btn-primary" on:click={() => dispatch("link")} disabled={loading}>
    {loading ? "Linking..." : "Link My Club"}
  </button>
</div>

<style>
  .no-club {
    text-align: center;
    padding: 60px 20px;
    background: var(--snow);
    border-radius: 12px;
    border: 1px solid var(--smoke);
  }

  .no-club-icon {
    font-size: 64px;
    margin-bottom: 20px;
  }

  .no-club h3 {
    margin-bottom: 10px;
    color: var(--text);
  }

  .no-club p {
    color: var(--muted);
    margin-bottom: 10px;
  }

  .info-text {
    font-size: 14px;
    font-style: italic;
  }

  .btn-primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 18px;
    border: 2px solid transparent;
    border-radius: 10px;
    font-family: Phantom Sans, sans-serif;
    font-size: 15px;
    font-weight: bold;
    line-height: 1.2;
    white-space: nowrap;
    cursor: pointer;
    transition: background 0.15s ease-in-out, border-color 0.15s ease-in-out, color 0.15s ease-in-out, transform 0.1s ease-in-out;
    -webkit-tap-highlight-color: transparent;
  }

  .btn-primary:active:not(:disabled) {
    transform: translateY(1px);
  }

  .btn-primary:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .btn-primary:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .btn-primary {
    background: var(--btn-red);
    color: var(--on-red);
  }

  .btn-primary:hover:not(:disabled) {
    background: var(--btn-red-hover);
  }

  .error {
    color: var(--red);
    margin-bottom: 15px;
    padding: 10px;
    background: rgba(236, 55, 80, 0.1);
    border-radius: 4px;
  }

  .success {
    color: var(--green);
    margin-bottom: 15px;
    padding: 10px;
    background: rgba(51, 214, 166, 0.1);
    border-radius: 4px;
  }
</style>
