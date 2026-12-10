<script>
  import { tick } from 'svelte';
  import Modal from '../components/Modal.svelte';
  import { errorMessage } from '../api/client.js';
  import { linkHackClub, refreshVerification } from '../api/oauth.js';
  import { addEventCode } from '../api/users.js';
  import { userData } from '../../stores/user.svelte.js';
  import { accessPopup } from '../../stores/access.svelte.js';
  import { formatDateTime } from '../dates.js';

  let busy = $state('');
  let error = $state('');
  let notice = $state('');
  let codeOpen = $state(false);
  let code = $state('');
  let codeError = $state('');
  let codeInput = $state();

  const access = $derived(userData.user?.access);
  const event = $derived(access?.event ?? null);
  const pending = $derived(access?.verification_status === 'pending');

  const heading = $derived(
    access?.reason === 'needs_verification'
      ? pending
        ? 'Your ID is being reviewed'
        : 'Finish verifying with HCA'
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

  async function openCode() {
    codeOpen = true;
    await tick();
    codeInput?.focus();
  }

  async function addCode() {
    busy = 'code';
    codeError = '';
    try {
      await addEventCode(code.trim());
      await userData.refresh();
      code = '';
      codeOpen = false;
      accessPopup.open = false;
    } catch (err) {
      codeError = errorMessage(err, "Couldn't add that event code. Please try again.");
    } finally {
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
        notice = 'Still not verified. It can take a little while after you finish at HCA.';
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
          HCA is checking the ID you sent. Once it's approved, you can create and start spaces. Your spaces and files
          are kept.
        </p>
      {:else}
        <p class="dialog-text">
          To create and start spaces, verify your identity at HCA. Your spaces and files are kept.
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

    {#if codeOpen}
      <form
        class="event-code"
        onsubmit={(submit) => {
          submit.preventDefault();
          addCode();
        }}
      >
        <label class="form-label" for="access-event-code">Event code</label>
        <div class="event-code-row">
          <input
            class="form-input"
            id="access-event-code"
            bind:this={codeInput}
            bind:value={code}
            oninput={() => (codeError = '')}
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            maxlength="32"
            aria-invalid={codeError ? 'true' : undefined}
            aria-describedby={codeError ? 'access-event-code-error' : undefined}
          />
          <button class="btn btn-secondary" type="submit" disabled={Boolean(busy) || !code.trim()}>
            {busy === 'code' ? 'Adding...' : 'Add'}
          </button>
        </div>
        {#if codeError}
          <p class="event-code-error" id="access-event-code-error" role="alert">{codeError}</p>
        {/if}
      </form>
    {:else}
      <button class="link-button event-code-toggle" type="button" onclick={openCode} disabled={Boolean(busy)}>
        At an event? Add its code
      </button>
    {/if}

    {#if notice}<p class="access-notice" role="status">{notice}</p>{/if}
    {#if error}<div class="error-message" role="alert">{error}</div>{/if}

    <div class="dialog-actions access-actions">
      <button class="btn btn-secondary" type="button" onclick={() => accessPopup.dismiss()} disabled={Boolean(busy)}
        >Not now</button
      >
      {#if access.reason === 'needs_verification'}
        <button class="btn btn-secondary" type="button" onclick={checkAgain} disabled={Boolean(busy)}>
          {busy === 'check' ? 'Checking...' : 'Check again'}
        </button>
        {#if !pending}
          <a class="btn btn-primary" href="https://auth.hackclub.com" target="_blank" rel="noopener noreferrer"
            >Verify at HCA</a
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
  .event-code-toggle {
    margin: 0 0 16px;
    font-size: var(--font-size-sm);
  }

  .event-code {
    margin: 0 0 16px;
  }

  .event-code-row {
    display: flex;
    gap: 8px;
  }

  .event-code-row .form-input {
    flex: 1;
    min-width: 0;
    font-family: var(--font-mono, monospace);
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .event-code-error {
    margin: 6px 0 0;
    font-size: var(--font-size-sm);
    color: var(--ui-danger);
  }

  .access-actions {
    flex-wrap: nowrap;
  }

  .access-actions > :global(.btn) {
    white-space: nowrap;
  }

  @media (max-width: 480px) {
    .access-actions {
      gap: 6px;
    }

    .access-actions > :global(.btn) {
      flex: 1 1 auto;
      min-width: 0;
      padding-inline: 10px;
      font-size: var(--font-size-sm);
    }
  }

  .access-notice {
    margin: 0 0 12px;
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
  }
</style>
