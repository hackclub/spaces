<script>
  import { errorMessage } from '../api/client.js';
  import { refreshClub } from '../api/clubs.js';

  let { user, refreshUser } = $props();

  let checking = $state(false);
  let message = $state('');
  let error = $state('');

  async function checkAgain() {
    checking = true;
    message = '';
    error = '';
    try {
      const { data } = await refreshClub();
      await refreshUser();
      message = data.club
        ? `You're in ${data.club.displayName} as a ${data.club.role}.`
        : `${user.email} isn't on any club's leader or member list.`;
    } catch (err) {
      error = errorMessage(err, "Couldn't check your club.", "Couldn't check your club. Please try again.");
    } finally {
      checking = false;
    }
  }
</script>

<div class="row">
  <div class="row-main">
    <span class="row-icon row-icon-glyph" aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path
          d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"
        />
      </svg>
    </span>
    <div class="row-text">
      <div class="row-title">Club</div>
      <p class="row-detail">
        {#if user.club}
          {user.club.display_name}&nbsp;·&nbsp;{user.club.role === 'leader' ? 'Leader' : 'Member'}
        {:else}
          Not in a club. Spaces looks for your club by your email each time you sign in.
        {/if}
      </p>
    </div>
  </div>
  <div class="row-actions">
    <button class="btn btn-secondary" onclick={checkAgain} disabled={checking}>
      {checking ? 'Checking…' : 'Check again'}
    </button>
  </div>
  {#if message}<p class="notice notice-success row-full" role="status">{message}</p>{/if}
  {#if error}<p class="notice notice-error row-full" role="alert">{error}</p>{/if}
</div>
