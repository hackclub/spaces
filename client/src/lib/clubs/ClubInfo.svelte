<script>
  import { createEventDispatcher } from "svelte";

  export let club;
  export let loading = false;
  export let busy = false;

  const dispatch = createEventDispatcher();

  function getRoleBadgeClass(role) {
    return role === "leader" ? "role-leader" : "role-member";
  }

  function formatDate(dateString) {
    if (!dateString) return "Unknown";
    return new Date(dateString).toLocaleDateString();
  }
</script>

<div class="club-info-card">
  <div class="club-header">
    <h3>{club.displayName || club.name}</h3>
    <span class="role-badge {getRoleBadgeClass(club.role)}">
      {club.role}
    </span>
  </div>

  <div class="club-details">
    {#if club.country}
      <div class="detail-row">
        <span class="label">Country:</span>
        <span class="value">{club.country}</span>
      </div>
    {/if}

    {#if club.metadata}
      {#if club.metadata.status}
        <div class="detail-row">
          <span class="label">Status:</span>
          <span class="value status-badge"
            >{club.metadata.status}</span
          >
        </div>
      {/if}
      {#if club.metadata.level}
        <div class="detail-row">
          <span class="label">Level:</span>
          <span class="value">{club.metadata.level}</span>
        </div>
      {/if}
      {#if club.metadata.attendees}
        <div class="detail-row">
          <span class="label">Est. Attendees:</span>
          <span class="value">{club.metadata.attendees}</span>
        </div>
      {/if}
      {#if club.metadata.meetingDays}
        <div class="detail-row">
          <span class="label">Meeting Days:</span>
          <span class="value">{club.metadata.meetingDays}</span>
        </div>
      {/if}
    {/if}

    <div class="detail-row">
      <span class="label">Last Verified:</span>
      <span class="value">{formatDate(club.lastVerifiedAt)}</span>
    </div>
  </div>

  <div class="club-actions">
    <button
      class="btn-secondary"
      on:click={() => dispatch("refresh")}
      disabled={loading}
    >
      Refresh
    </button>
    <button
      class="btn-danger"
      on:click={() => dispatch("disconnect")}
      disabled={busy}
    >
      Disconnect
    </button>
  </div>
</div>

<style>
  .club-info-card {
    background: var(--snow);
    border: 1px solid var(--smoke);
    border-radius: 12px;
    padding: 24px;
  }

  .club-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 20px;
    padding-bottom: 16px;
    border-bottom: 1px solid var(--smoke);
  }

  .club-header h3 {
    margin: 0;
    color: var(--ui-text);
    font-size: var(--font-size-3xl);
  }

  .role-badge {
    padding: 6px 16px;
    border-radius: 20px;
    font-size: var(--font-size-xs);
    font-weight: 600;
    text-transform: uppercase;
  }

  .role-leader {
    background: rgba(51, 214, 166, 0.15);
    color: var(--green);
  }

  .role-member {
    background: rgba(90, 95, 255, 0.15);
    color: var(--blue);
  }

  .club-details {
    display: grid;
    gap: 12px;
    margin-bottom: 24px;
  }

  .detail-row {
    display: flex;
    gap: 12px;
  }

  .detail-row .label {
    font-weight: 500;
    color: var(--ui-text);
    min-width: 120px;
  }

  .detail-row .value {
    color: var(--muted);
  }

  .status-badge {
    padding: 2px 8px;
    background: rgba(246, 173, 85, 0.15);
    color: var(--orange);
    border-radius: 4px;
    font-size: var(--font-size-xs);
  }

  .club-actions {
    display: flex;
    gap: 12px;
  }

  .btn-secondary,
  .btn-danger {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 18px;
    border: 2px solid transparent;
    border-radius: 10px;
    font-family: Phantom Sans, sans-serif;
    font-size: var(--font-size-base);
    font-weight: bold;
    line-height: 1.2;
    white-space: nowrap;
    cursor: pointer;
    transition: background 0.15s ease-in-out, border-color 0.15s ease-in-out, color 0.15s ease-in-out, transform 0.1s ease-in-out;
    -webkit-tap-highlight-color: transparent;
  }

  .btn-secondary:active:not(:disabled),
  .btn-danger:active:not(:disabled) {
    transform: translateY(1px);
  }

  .btn-secondary:focus-visible,
  .btn-danger:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .btn-secondary:disabled,
  .btn-danger:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .btn-secondary {
    background: transparent;
    border-color: var(--ui-border);
    color: var(--ui-text);
  }

  .btn-secondary:hover:not(:disabled) {
    background: var(--ui-hover);
  }

  .btn-danger {
    background: transparent;
    border-color: var(--ui-border);
    color: var(--ui-text);
  }

  .btn-danger:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--red) 70%, transparent);
    background: color-mix(in srgb, var(--red) 8%, transparent);
    color: var(--red);
  }
</style>
