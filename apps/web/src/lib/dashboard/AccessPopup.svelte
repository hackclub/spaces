<script>
  import Modal from '../components/Modal.svelte';
  import { errorMessage } from '../api/client.js';
  import { linkHackClub, refreshVerification } from '../api/oauth.js';
  import { userData } from '../../stores/user.svelte.js';
  import { accessPopup } from '../../stores/access.svelte.js';
  import { formatDateTime } from '../dates.js';

  let busy = $state('');
  let error = $state('');
  let notice = $state('');

  const access = $derived(userData.user?.access);
  const event = $derived(access?.event ?? null);
  const pending = $derived(access?.verification_status === 'pending');

  const heading = $derived(
    access?.reason === 'needs_verification'
      ? pending
        ? 'Your ID is being reviewed'
        : 'Finish verifying with Hack Club'
      : event
        ? `Your access from ${event.name} has ended`
        : 'Connect your Hack Club account',
  );

  async function connect() {
    busy = 'connect';
    error = '';
    try {
      const data = await linkHackClub();
      window.location.href = data.url;
    } catch (err) {
      error = errorMessage(err, "Couldn't start connecting Hack Club. Please try again.");
      busy = '';
    }
  }

  async function checkAgain() {
    busy = 'check';
    error = '';
    notice = '';
    try {
      await refreshVerification();
      await userData.refresh();
      if (userData.user?.access?.ok) {
        accessPopup.open = false;
      } else {
        notice = 'Still not verified. It can take a little while after you finish at Hack Club.';
      }
    } catch (err) {
      error = errorMessage(err, "Couldn't check your verification. Please try again.");
    } finally {
      busy = '';
    }
  }
</script>

{#if access && !access.ok && (accessPopup.open || !accessPopup.dismissed)}
  <Modal label={heading} size="sm" busy={Boolean(busy)} onclose={() => accessPopup.dismiss()}>
    {#snippet title()}{heading}{/snippet}

    {#if access.reason === 'needs_verification'}
      {#if pending}
        <p class="dialog-text">
          Hack Club is checking the ID you sent. Once it's approved, you can create and start spaces. Your spaces and
          files are kept.
        </p>
      {:else}
        <p class="dialog-text">
          To create and start spaces, verify your identity at Hack Club. Your spaces and files are kept.
        </p>
      {/if}
    {:else if event}
      <p class="dialog-text">
        {event.name} gave you access until {formatDateTime(event.until)}. To keep creating and starting spaces, connect
        a Hack Club account and verify your identity. Your spaces and files are kept.
      </p>
    {:else}
      <p class="dialog-text">
        To create and start spaces, connect a Hack Club account and verify your identity. Your spaces and files are
        kept.
      </p>
    {/if}

    {#if notice}<p class="access-notice" role="status">{notice}</p>{/if}
    {#if error}<div class="error-message" role="alert">{error}</div>{/if}

    <div class="dialog-actions">
      <button class="btn btn-secondary" type="button" onclick={() => accessPopup.dismiss()} disabled={Boolean(busy)}
        >Not now</button
      >
      {#if access.reason === 'needs_verification'}
        <button class="btn btn-secondary" type="button" onclick={checkAgain} disabled={Boolean(busy)}>
          {busy === 'check' ? 'Checking...' : 'Check again'}
        </button>
        {#if !pending}
          <a class="btn btn-primary" href="https://auth.hackclub.com" target="_blank" rel="noopener noreferrer"
            >Verify at Hack Club</a
          >
        {/if}
      {:else}
        <button class="btn btn-primary" type="button" onclick={connect} disabled={Boolean(busy)}>
          {busy === 'connect' ? 'Opening Hack Club...' : 'Connect Hack Club'}
        </button>
      {/if}
    </div>
  </Modal>
{/if}

<style>
  .access-notice {
    margin: 0 0 12px;
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
  }
</style>
