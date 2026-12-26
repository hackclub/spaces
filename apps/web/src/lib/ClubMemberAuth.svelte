<script>
  let { onauthenticated, onback } = $props();

  import { onDestroy } from 'svelte';
  import { errorMessage } from './api/client.js';
  import { hackClubLoginUrl } from './api/oauth.js';
  import { login, requestLoginCode, signup } from './api/users.js';
  import AuthShell from './components/AuthShell.svelte';
  import { signupEmail } from './signupEmail.js';
  import FlagIcon from '../assets/flag.svg?raw';

  const RESEND_COOLDOWN_SECONDS = 60;

  let step = $state('email');
  let email = $state(signupEmail());
  let verificationCode = $state('');
  let error = $state('');
  let useHackClub = $state(false);
  let loading = $state(false);
  let resending = $state(false);
  let resendNotice = $state('');
  let resendCooldown = $state(0);
  let resendTimer;

  onDestroy(() => clearInterval(resendTimer));

  function loginWithHackClub() {
    window.location.href = hackClubLoginUrl();
  }

  function showError(err, fallback) {
    useHackClub = err?.data?.code === 'use_hackclub';
    error = errorMessage(err, fallback);
  }

  function startResendCooldown() {
    clearInterval(resendTimer);
    resendCooldown = RESEND_COOLDOWN_SECONDS;
    resendTimer = setInterval(() => {
      resendCooldown -= 1;
      if (resendCooldown <= 0) clearInterval(resendTimer);
    }, 1000);
  }

  async function sendCode() {
    error = '';
    useHackClub = false;
    resendNotice = '';
    loading = true;
    try {
      await requestLoginCode({ identifier: email });
      step = 'verify';
      startResendCooldown();
    } catch (err) {
      showError(err, "Couldn't send a code.");
    } finally {
      loading = false;
    }
  }

  async function resendCode() {
    if (resending || resendCooldown > 0) return;
    error = '';
    resendNotice = '';
    resending = true;
    try {
      await requestLoginCode({ identifier: email });
      resendNotice = 'Code sent';
      startResendCooldown();
    } catch (err) {
      showError(err, "Couldn't send a code.");
    } finally {
      resending = false;
    }
  }

  function useDifferentEmail() {
    step = 'email';
    error = '';
    useHackClub = false;
    resendNotice = '';
    verificationCode = '';
  }

  async function handleLogin() {
    error = '';
    useHackClub = false;
    loading = true;
    try {
      await login({ identifier: email, verificationCode: verificationCode.trim() });
      onauthenticated?.();
    } catch (err) {
      if (err.status === 404) {
        await handleSignup();
        return;
      }
      showError(err, "Couldn't sign you in.");
    } finally {
      loading = false;
    }
  }

  async function handleSignup() {
    error = '';
    useHackClub = false;
    loading = true;
    try {
      await signup({ email, verificationCode: verificationCode.trim() });
      onauthenticated?.();
    } catch (err) {
      showError(err, "Couldn't create your account.");
    } finally {
      loading = false;
    }
  }
</script>

<AuthShell title="Club member sign-in" subtitle="Use the same email as clubs.hackclub.com!" verify={step === 'verify'}>
  {#if step === 'email'}
    <form
      onsubmit={(event) => {
        event.preventDefault();
        sendCode();
      }}
    >
      <div class="form-group">
        <label class="form-label" for="email">Email</label>
        <input
          class="form-input"
          id="email"
          type="email"
          autocomplete="email"
          bind:value={email}
          oninput={() => {
            error = '';
            useHackClub = false;
          }}
          required
          placeholder="your@email.com"
        />
      </div>

      {#if error}
        <div class="error-message">{error}</div>
      {/if}

      {#if useHackClub}
        <button class="btn btn-primary btn-lg btn-block hackclub-button" type="button" onclick={loginWithHackClub}>
          <span class="hackclub-icon" aria-hidden="true">{@html FlagIcon}</span>
          Continue with HCA
        </button>
      {:else}
        <button class="btn btn-primary btn-lg btn-block primary-button" type="submit" disabled={loading || !email}>
          {loading ? 'Sending code...' : 'Email me a code'}
        </button>
      {/if}
    </form>
  {:else}
    <div class="verification-notice">
      <p class="verification-title">Check your email</p>
      <p class="verification-text">We sent a code to <strong>{email}</strong></p>
    </div>

    <form
      onsubmit={(event) => {
        event.preventDefault();
        handleLogin();
      }}
    >
      <div class="form-group">
        <label class="form-label" for="code">Code</label>
        <input
          class="form-input"
          id="code"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          bind:value={verificationCode}
          required
          maxlength="6"
          placeholder="6-digit code"
        />
      </div>

      {#if error}
        <div class="error-message">{error}</div>
        {#if useHackClub}
          <button class="btn btn-primary btn-lg btn-block hackclub-button" type="button" onclick={loginWithHackClub}>
            <span class="hackclub-icon" aria-hidden="true">{@html FlagIcon}</span>
            Continue with HCA
          </button>
        {/if}
      {/if}

      {#if !useHackClub}
        <button
          class="btn btn-primary btn-lg btn-block primary-button"
          type="submit"
          disabled={loading || !verificationCode}
        >
          {loading ? 'Signing in...' : 'Sign in'}
        </button>

        <button
          class="btn btn-secondary btn-lg btn-block secondary-button"
          type="button"
          onclick={resendCode}
          disabled={resending || resendCooldown > 0}
        >
          {resending ? 'Sending...' : resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend code'}
        </button>

        <p class="resend-status" role="status">{resendNotice}</p>
      {/if}

      <button class="btn btn-quiet btn-block quiet-button" type="button" onclick={useDifferentEmail}>
        Use a different email
      </button>
    </form>
  {/if}

  <div class="auth-mode-switch">
    <button type="button" class="link-button" onclick={() => onback?.()}>Back to sign-in</button>
  </div>
</AuthShell>
