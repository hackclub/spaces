<script>
  import { createEventDispatcher } from "svelte";

  export let error = "";
  export let message = "";
  export let loading = false;
  export let email = "";

  const dispatch = createEventDispatcher();
</script>

<div class="no-club">
  <div class="no-club-row">
    <div class="no-club-text">
      <h3>No club connected</h3>
      <p>Connect your club to see its details and ships here. Club members can also create spaces without a verified Hack Club account.</p>
      <p class="hint">We'll look for <strong>{email}</strong> on club leader and member lists. <a href="/settings">Change email</a></p>
    </div>
    <button class="btn btn-primary" on:click={() => dispatch("connect")} disabled={loading}>
      {loading ? "Connecting…" : "Connect club"}
    </button>
  </div>

  {#if error}
    <div class="error">{error}</div>
  {/if}
  {#if message}
    <div class="success">{message}</div>
  {/if}
</div>

<style>
  .no-club {
    padding: 20px 24px;
    background: var(--snow);
    border-radius: 12px;
    border: 1px solid var(--smoke);
  }

  .no-club-row {
    display: flex;
    align-items: center;
    gap: 20px;
  }

  .no-club-text {
    flex: 1;
    min-width: 0;
  }

  .no-club h3 {
    margin: 0 0 4px;
    font-size: var(--font-size-xl);
    color: var(--ui-text);
  }

  .no-club p {
    margin: 0;
    font-size: var(--font-size-md);
    line-height: 1.45;
    color: var(--ui-text-muted);
  }

  .no-club .hint {
    margin-top: 4px;
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }

  .hint strong {
    color: var(--ui-text);
    font-weight: 600;
  }

  .hint a {
    margin-left: 4px;
    color: var(--ui-accent);
    white-space: nowrap;
  }

  @media (max-width: 560px) {
    .no-club-row {
      flex-direction: column;
      align-items: stretch;
      gap: 14px;
    }
  }

  .btn {
    flex-shrink: 0;
  }

  .error {
    color: var(--ui-danger);
    margin-top: 14px;
    font-size: var(--font-size-md);
    padding: 10px;
    background: color-mix(in srgb, var(--red) 10%, transparent);
    border-radius: 4px;
  }

  .success {
    color: var(--ui-success);
    margin-top: 14px;
    font-size: var(--font-size-md);
    padding: 10px;
    background: color-mix(in srgb, var(--green) 12%, transparent);
    border-radius: 4px;
  }
</style>
