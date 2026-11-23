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
      {club.role === "leader" ? "Leader" : "Member"}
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
          <span class="label">Expected attendees:</span>
          <span class="value">{club.metadata.attendees}</span>
        </div>
      {/if}
      {#if club.metadata.meetingDays}
        <div class="detail-row">
          <span class="label">Meeting days:</span>
          <span class="value">{club.metadata.meetingDays}</span>
        </div>
      {/if}
    {/if}

    <div class="detail-row">
      <span class="label">Last verified:</span>
      <span class="value">{formatDate(club.lastVerifiedAt)}</span>
    </div>
  </div>

  <div class="club-actions">
    <button
      class="btn btn-secondary"
      on:click={() => dispatch("refresh")}
      disabled={loading}
    >
      Refresh
    </button>
    <button
      class="btn btn-quiet-danger"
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
  }

  .role-leader {
    background: color-mix(in srgb, var(--green) 15%, transparent);
    color: var(--ui-success);
  }

  .role-member {
    background: color-mix(in srgb, var(--ui-accent) 15%, transparent);
    color: var(--ui-accent);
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
    color: var(--ui-text-muted);
  }

  .status-badge {
    padding: 2px 8px;
    background: color-mix(in srgb, var(--orange) 15%, transparent);
    color: var(--ui-warning);
    border-radius: 4px;
    font-size: var(--font-size-xs);
  }

  .club-actions {
    display: flex;
    gap: 12px;
  }
</style>
