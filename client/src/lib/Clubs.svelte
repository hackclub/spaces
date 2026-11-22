<script>
  import { onMount } from "svelte";
  import { API_BASE } from "../config.js";
  import { confirmAction, requestOrThrow } from "./confirm.js";

  let clubData = null;
  let ships = [];
  let loading = true;
  let linkLoading = false;
  let shipsLoading = false;
  let shipsError = "";
  let error = "";
  let message = "";
  let activeTab = "info";

  onMount(() => {
    loadClubData();
  });

  async function loadClubData() {
    loading = true;
    error = "";

    try {
      const response = await fetch(`${API_BASE}/clubs/me`, {
        credentials: "include",
      });

      const data = await response.json();

      if (response.ok && data.success) {
        clubData = data.data.club;
        if (clubData) {
          loadShips();
        }
      } else {
        error = data.message || "Failed to load club data";
      }
    } catch (err) {
      error = "Network error. Please try again.";
      console.error(err);
    } finally {
      loading = false;
    }
  }

  async function loadShips() {
    shipsLoading = true;
    shipsError = "";

    try {
      const response = await fetch(`${API_BASE}/clubs/me/ships`, {
        credentials: "include",
      });

      const data = await response.json();

      if (response.ok && data.success) {
        ships = data.data.ships || [];
      } else {
        shipsError = data.message || "Couldn't load your club's ships.";
      }
    } catch (err) {
      console.error("Failed to load ships:", err);
      shipsError = "Couldn't load your club's ships.";
    } finally {
      shipsLoading = false;
    }
  }

  async function linkClub() {
    linkLoading = true;
    error = "";
    message = "";

    try {
      const response = await fetch(`${API_BASE}/clubs/link`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
      });

      const data = await response.json();

      if (response.ok && data.success) {
        message = "Successfully linked to your club!";
        await loadClubData();
      } else {
        error = data.message || "Failed to link club";
      }
    } catch (err) {
      error = "Network error. Please try again.";
      console.error(err);
    } finally {
      linkLoading = false;
    }
  }

  async function unlinkClub() {
    error = "";
    message = "";
    const clubName = clubData.displayName || clubData.name;
    const unlinked = await confirmAction({
      title: `Unlink ${clubName}?`,
      message: `You stop being a ${clubData.role === "leader" ? "leader" : "member"} of ${clubName} on Spaces, and this page stops showing its info and ships. You can link it again with your registered email.`,
      warning: "Without a club, you can only create new spaces if your Hack Club account is linked and verified.",
      confirmLabel: "Unlink club",
      busyLabel: "Unlinking…",
      action: () => requestOrThrow(`${API_BASE}/clubs/unlink`, { method: "POST" }, "Failed to unlink club"),
    });
    if (!unlinked) return;
    message = "Successfully unlinked from club";
    clubData = null;
    ships = [];
  }

  function getRoleBadgeClass(role) {
    return role === "leader" ? "role-leader" : "role-member";
  }

  function formatDate(dateString) {
    if (!dateString) return "Unknown";
    return new Date(dateString).toLocaleDateString();
  }
</script>

<div class="clubs-container">
  <h2>My Club</h2>

  {#if loading}
    <div class="loading">Loading club information...</div>
  {:else if !clubData}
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

      <button class="btn-primary" on:click={linkClub} disabled={linkLoading}>
        {linkLoading ? "Linking..." : "Link My Club"}
      </button>
    </div>
  {:else}
    <div class="club-tabs">
      <button
        class="tab-btn"
        class:active={activeTab === "info"}
        on:click={() => (activeTab = "info")}
      >
        Club Info
      </button>
      <button
        class="tab-btn"
        class:active={activeTab === "ships"}
        on:click={() => (activeTab = "ships")}
      >
        Ships ({ships.length})
      </button>
    </div>

    {#if error}
      <div class="error">{error}</div>
    {/if}
    {#if message}
      <div class="success">{message}</div>
    {/if}

    {#if activeTab === "info"}
      <div class="club-info-card">
        <div class="club-header">
          <h3>{clubData.displayName || clubData.name}</h3>
          <span class="role-badge {getRoleBadgeClass(clubData.role)}">
            {clubData.role}
          </span>
        </div>

        <div class="club-details">
          {#if clubData.country}
            <div class="detail-row">
              <span class="label">Country:</span>
              <span class="value">{clubData.country}</span>
            </div>
          {/if}

          {#if clubData.metadata}
            {#if clubData.metadata.status}
              <div class="detail-row">
                <span class="label">Status:</span>
                <span class="value status-badge"
                  >{clubData.metadata.status}</span
                >
              </div>
            {/if}
            {#if clubData.metadata.level}
              <div class="detail-row">
                <span class="label">Level:</span>
                <span class="value">{clubData.metadata.level}</span>
              </div>
            {/if}
            {#if clubData.metadata.attendees}
              <div class="detail-row">
                <span class="label">Est. Attendees:</span>
                <span class="value">{clubData.metadata.attendees}</span>
              </div>
            {/if}
            {#if clubData.metadata.meetingDays}
              <div class="detail-row">
                <span class="label">Meeting Days:</span>
                <span class="value">{clubData.metadata.meetingDays}</span>
              </div>
            {/if}
          {/if}

          <div class="detail-row">
            <span class="label">Last Verified:</span>
            <span class="value">{formatDate(clubData.lastVerifiedAt)}</span>
          </div>
        </div>

        <div class="club-actions">
          <button
            class="btn-secondary"
            on:click={loadClubData}
            disabled={loading}
          >
            Refresh
          </button>
          <button
            class="btn-danger"
            on:click={unlinkClub}
            disabled={linkLoading}
          >
            Unlink Club
          </button>
        </div>
      </div>
    {:else if activeTab === "ships"}
      <div class="ships-section">
        {#if shipsLoading}
          <div class="loading">Loading ships...</div>
        {:else if shipsError}
          <div class="empty-state">
            <p>{shipsError}</p>
          </div>
        {:else if ships.length === 0}
          <div class="empty-state">
            <p>No ships found for your club yet.</p>
          </div>
        {:else}
          <div class="ships-grid">
            {#each ships as ship (ship.id)}
              <div class="ship-card">
                <div class="ship-name">{ship.ysws || "Project"}</div>
                <div class="ship-links">
                  {#if ship.codeUrl}
                    <a
                      href={ship.codeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="ship-link"
                    >
                      View Code →
                    </a>
                  {/if}
                  {#if ship.playUrl}
                    <a
                      href={ship.playUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="ship-link"
                    >
                      Try It →
                    </a>
                  {/if}
                </div>
              </div>
            {/each}
          </div>
        {/if}
      </div>

    {/if}
  {/if}
</div>

<style>
  .clubs-container {
    max-width: 900px;
    margin: 0 auto;
    padding: 20px;
  }

  h2 {
    margin-bottom: 20px;
    color: var(--text);
  }

  .loading {
    text-align: center;
    padding: 40px;
    color: var(--muted);
  }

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

.club-tabs {
    display: flex;
    gap: 4px;
    margin-bottom: 20px;
    padding: 4px;
    background: var(--ui-surface-alt);
    border: 1px solid var(--ui-border-soft);
    border-radius: 12px;
  }

  .tab-btn {
    flex: 1;
    min-height: 36px;
    padding: 0 16px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--ui-text-muted);
    font-family: Phantom Sans, sans-serif;
    font-size: 14px;
    font-weight: bold;
    cursor: pointer;
    transition: background 0.15s ease-in-out, color 0.15s ease-in-out;
  }

  .tab-btn:hover:not(.active) {
    color: var(--ui-text);
  }

  .tab-btn:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .tab-btn.active {
    background: var(--white);
    color: var(--ui-text);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
  }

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
    color: var(--text);
    font-size: 24px;
  }

  .role-badge {
    padding: 6px 16px;
    border-radius: 20px;
    font-size: 12px;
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
    color: var(--text);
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
    font-size: 12px;
  }

  .club-actions {
    display: flex;
    gap: 12px;
  }

.btn-primary,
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
    font-size: 15px;
    font-weight: bold;
    line-height: 1.2;
    white-space: nowrap;
    cursor: pointer;
    transition: background 0.15s ease-in-out, border-color 0.15s ease-in-out, color 0.15s ease-in-out, transform 0.1s ease-in-out;
    -webkit-tap-highlight-color: transparent;
  }

  .btn-primary:active:not(:disabled),
  .btn-secondary:active:not(:disabled),
  .btn-danger:active:not(:disabled) {
    transform: translateY(1px);
  }

  .btn-primary:focus-visible,
  .btn-secondary:focus-visible,
  .btn-danger:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .btn-primary:disabled,
  .btn-secondary:disabled,
  .btn-danger:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .btn-primary {
    background: var(--red);
    color: var(--ui-on-accent);
  }

  .btn-primary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--red) 86%, var(--black));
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

  .ships-section {
    background: var(--snow);
    border: 1px solid var(--smoke);
    border-radius: 12px;
    padding: 24px;
  }

  .empty-state {
    text-align: center;
    padding: 40px;
    color: var(--muted);
  }


  .ships-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 16px;
  }

  .ship-card {
    background: var(--white);
    border: 1px solid var(--smoke);
    border-radius: 8px;
    padding: 16px;
  }

  .ship-name {
    font-weight: 600;
    color: var(--text);
    margin-bottom: 8px;
  }

  .ship-links {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }

  .ship-link {
    color: var(--blue);
    text-decoration: none;
    font-size: 14px;
  }

  .ship-link:hover {
    text-decoration: underline;
  }











</style>
