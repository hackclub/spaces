<script>
  import { onDestroy, tick } from 'svelte';
  import { errorMessage } from '../api/client.js';
  import { changeEmail, sendEmailCode, verifyEmail } from '../api/users.js';
  import { userData } from '../../stores/user.svelte.js';

  const RESEND_SECONDS = 60;

  let step = $state('start');
  let code = $state('');
  let newEmail = $state('');
  let busy = $state(false);
  let error = $state('');
  let done = $state(false);
  let cooldown = $state(0);
  let codeInput = $state();
  let emailInput = $state();
  let timer;

  const email = $derived(userData.user?.email ?? '');

  onDestroy(() => clearInterval(timer));

  function startCooldown() {
    clearInterval(timer);
    cooldown = RESEND_SECONDS;
    timer = setInterval(() => {
      cooldown -= 1;
      if (cooldown <= 0) clearInterval(timer);
    }, 1000);
  }

  async function send() {
    busy = true;
    error = '';
    try {
      await sendEmailCode();
      step = 'code';
      code = '';
      startCooldown();
      await tick();
      codeInput?.focus();
    } catch (err) {
      error = errorMessage(err, "Couldn't send a code. Please try again.");
    } finally {
      busy = false;
    }
  }

  async function verify() {
    busy = true;
    error = '';
    try {
      await verifyEmail(code.trim());
      done = true;
      await userData.refresh();
    } catch (err) {
      error = errorMessage(err, "Couldn't verify your email. Please try again.");
    } finally {
      busy = false;
    }
  }

  async function startChange() {
    step = 'change';
    newEmail = email;
    error = '';
    await tick();
    emailInput?.select();
  }

  async function saveEmail() {
    busy = true;
    error = '';
    try {
      await changeEmail(newEmail.trim());
      await userData.refresh();
      step = 'start';
    } catch (err) {
      error = errorMessage(err, "Couldn't change your email. Please try again.");
    } finally {
      busy = false;
    }
  }
</script>

{#if done}
  <div class="verify-banner verified" role="status">
    <p class="verify-text"><strong>Email verified.</strong> You can sign in with your username or email from now on.</p>
  </div>
{:else if userData.user && !userData.user.email_verified}
  <section class="verify-banner" aria-labelledby="verify-title">
    <div class="verify-copy">
      <h2 class="verify-title" id="verify-title">Verify your email</h2>
      {#if step === 'code'}
        <p class="verify-text">We sent a 6-digit code to <strong>{email}</strong>.</p>
      {:else if step === 'change'}
        <p class="verify-text">Fix your email, then we'll send the code there.</p>
      {:else}
        <p class="verify-text">
          It's how you sign in again later and keep your spaces. We'll send a code to <strong>{email}</strong>.
        </p>
      {/if}
    </div>

    {#if step === 'code'}
      <form
        class="verify-form"
        onsubmit={(event) => {
          event.preventDefault();
          verify();
        }}
      >
        <label class="visually-hidden" for="verify-code">Code</label>
        <input
          class="form-input code-input"
          id="verify-code"
          bind:this={codeInput}
          bind:value={code}
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="6"
          placeholder="6-digit code"
        />
        <button class="btn btn-primary" type="submit" disabled={busy || code.trim().length !== 6}>
          {busy ? 'Verifying...' : 'Verify'}
        </button>
        <button class="btn btn-quiet" type="button" onclick={send} disabled={busy || cooldown > 0}>
          {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
        </button>
      </form>
    {:else if step === 'change'}
      <form
        class="verify-form"
        onsubmit={(event) => {
          event.preventDefault();
          saveEmail();
        }}
      >
        <label class="visually-hidden" for="verify-email">Email</label>
        <input
          class="form-input"
          id="verify-email"
          type="email"
          bind:this={emailInput}
          bind:value={newEmail}
          autocomplete="email"
          required
        />
        <button class="btn btn-primary" type="submit" disabled={busy || !newEmail.trim()}>
          {busy ? 'Saving...' : 'Save'}
        </button>
        <button class="btn btn-quiet" type="button" onclick={() => (step = 'start')} disabled={busy}>Cancel</button>
      </form>
    {:else}
      <div class="verify-form">
        <button class="btn btn-primary" type="button" onclick={send} disabled={busy}>
          {busy ? 'Sending...' : 'Send code'}
        </button>
        <button class="btn btn-quiet" type="button" onclick={startChange}>Wrong email? Change it</button>
      </div>
    {/if}

    {#if error}<p class="verify-error" role="alert">{error}</p>{/if}
  </section>
{/if}

<style>
  .verify-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px 24px;
    margin-bottom: 20px;
    padding: 16px 20px;
    border: 1px solid color-mix(in srgb, var(--ui-accent) 45%, transparent);
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--ui-accent) 10%, var(--ui-panel));
  }

  .verify-banner.verified {
    border-color: color-mix(in srgb, var(--ui-success) 45%, transparent);
    background: color-mix(in srgb, var(--ui-success) 10%, var(--ui-panel));
  }

  .verify-copy {
    flex: 1 1 320px;
    min-width: 0;
  }

  .verify-title {
    margin: 0 0 4px;
    font-size: var(--font-size-lg);
  }

  .verify-text {
    margin: 0;
    font-size: var(--font-size-md);
    color: var(--ui-text-secondary);
    overflow-wrap: anywhere;
  }

  .verified .verify-text {
    color: var(--ui-text);
  }

  .verify-form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .verify-form .form-input {
    width: auto;
    min-width: 0;
    flex: 1 1 200px;
  }

  .code-input {
    max-width: 160px;
    letter-spacing: 0.12em;
    font-variant-numeric: tabular-nums;
  }

  .verify-error {
    flex-basis: 100%;
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--ui-danger);
  }
</style>
