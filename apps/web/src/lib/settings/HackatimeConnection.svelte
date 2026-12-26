<script>
  import { untrack } from 'svelte';
  import { confirmAction } from '../confirm.svelte.js';
  import { errorMessage } from '../api/client.js';
  import * as oauthApi from '../api/oauth.js';

  let { user, refreshUser, params, primary = false } = $props();

  const HACKATIME_ERRORS = {
    denied: 'You cancelled connecting Hackatime.',
    invalid_state: "That Hackatime link didn't start in this browser. Please try again.",
    state_expired: 'Connecting Hackatime took too long. Please try again.',
    user_mismatch:
      "You're signed in to a different Spaces account than the one that started connecting. Sign in again and retry.",
    token_failed: "Hackatime didn't accept the sign-in. Please try again.",
    key_failed: "Couldn't get your API key from Hackatime. Please try again.",
    failed: 'Something went wrong connecting Hackatime. Please try again.',
  };

  const errorCode = untrack(() => params.get('hackatime_error'));
  let hackatimeMessage = $state(
    untrack(() => params.get('hackatime')) === 'linked'
      ? 'Hackatime connected. New and restarted spaces will track your time.'
      : '',
  );
  let hackatimeError = $state(errorCode ? HACKATIME_ERRORS[errorCode] || HACKATIME_ERRORS.failed : '');
  let hackatimeLoading = $state(false);
  let isHackatimeLinked = $derived(!!user.hackatime_linked);

  async function connectHackatime() {
    hackatimeError = '';
    hackatimeMessage = '';
    hackatimeLoading = true;
    try {
      const data = await oauthApi.linkHackatime();
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      hackatimeError = 'Failed to start connecting Hackatime';
    } catch (err) {
      console.error(err);
      hackatimeError = errorMessage(
        err,
        'Failed to start connecting Hackatime',
        'An error occurred. Please try again.',
      );
    }
    hackatimeLoading = false;
  }

  async function disconnectHackatime() {
    hackatimeError = '';
    hackatimeMessage = '';
    const disconnected = await confirmAction({
      title: 'Disconnect Hackatime?',
      message:
        'Your key is removed from your running spaces now, and from the others when they next start, so they stop logging your coding time. The time already logged stays on Hackatime, and you can connect it again any time.',
      confirmLabel: 'Disconnect Hackatime',
      busyLabel: 'Disconnecting…',
      action: oauthApi.unlinkHackatime,
    });
    if (!disconnected) return;
    hackatimeMessage = 'Hackatime disconnected.';
    await refreshUser();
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
        <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
      </svg>
    </span>
    <div class="row-text">
      <div class="row-title">
        Hackatime
        {#if isHackatimeLinked}<span class="badge status-verified">Connected</span>{/if}
      </div>
      <p class="row-detail">
        {#if isHackatimeLinked}
          Your spaces log your coding time automatically.
        {:else if user.hackatime_available}
          Connect it so your spaces log your coding time.
        {:else}
          Connecting Hackatime isn't available yet.
        {/if}
      </p>
    </div>
  </div>
  <div class="row-actions">
    {#if isHackatimeLinked}
      <button class="btn btn-quiet-danger" onclick={disconnectHackatime} disabled={hackatimeLoading}>Disconnect</button>
    {:else if user.hackatime_available}
      <button
        class={primary ? 'btn btn-primary' : 'btn btn-secondary'}
        onclick={connectHackatime}
        disabled={hackatimeLoading}
      >
        {hackatimeLoading ? 'Redirecting…' : 'Connect Hackatime'}
      </button>
    {/if}
  </div>
  {#if hackatimeMessage}<p class="notice notice-success row-full" role="status">{hackatimeMessage}</p>{/if}
  {#if hackatimeError}<p class="notice notice-error row-full" role="alert">{hackatimeError}</p>{/if}
</div>
