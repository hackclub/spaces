<script>
  let { onauthenticated } = $props();

  import { onDestroy, onMount } from 'svelte';
  import { errorMessage } from './api/client.js';
  import { hackClubLoginUrl } from './api/oauth.js';
  import { login, requestLoginCode } from './api/users.js';
  import { navigate } from './router.js';
  import { rememberSignupEmail } from './signupEmail.js';
  import AuthShell from './components/AuthShell.svelte';
  import FlagIcon from '../assets/flag.svg?raw';

  const RESEND_COOLDOWN_SECONDS = 60;
  const OAUTH_ERRORS = {
    oauth_denied: 'Authorization was denied. Please try again.',
    oauth_invalid_state: 'Invalid session. Please try again.',
    oauth_state_expired: 'Session expired. Please try again.',
    oauth_token_failed: 'Failed to complete authorization. Please try again.',
    oauth_hackclub_already_linked: 'This Hack Club account is already linked to another user.',
    oauth_link_user_mismatch:
      'You are signed in to a different Spaces account than the one that started linking. Sign in again and retry.',
    oauth_callback_failed: 'Something went wrong. Please try again.',
    oauth_account_suspended: "This account is suspended, so you can't sign in.",
    oauth_rate_limited: 'Too many sign-in attempts from your network. Please try again in a few minutes.',
  };

  let step = $state('start');
  let identifier = $state('');
  let sentTo = $state('');
  let verificationCode = $state('');
  let error = $state('');
  let errorCode = $state('');
  let loading = $state(false);
  let resending = $state(false);
  let resendNotice = $state('');
  let resendCooldown = $state(0);
  let resendTimer;

  onMount(() => {
    const code = new URLSearchParams(window.location.search).get('error');
    if (code) {
      error = OAUTH_ERRORS[code] || 'OAuth error. Please try again.';
      window.history.replaceState({}, '', window.location.pathname);
    }
  });

  onDestroy(() => clearInterval(resendTimer));

  function go(event, path) {
    event.preventDefault();
    navigate(path);
  }

  function showError(err, fallback) {
    errorCode = err?.data?.code ?? '';
    error = errorMessage(err, fallback);
  }

  function clearError() {
    error = '';
    errorCode = '';
  }

  function startResendCooldown() {
    clearInterval(resendTimer);
    resendCooldown = RESEND_COOLDOWN_SECONDS;
    resendTimer = setInterval(() => {
      resendCooldown -= 1;
      if (resendCooldown <= 0) clearInterval(resendTimer);
    }, 1000);
  }

  async function send() {
    const result = (await requestLoginCode({ identifier: identifier.trim() })).data;
    if (!result) sentTo = identifier.trim();
    else sentTo = 'masked_email' in result ? result.masked_email : result.email;
  }

  async function sendCode() {
    clearError();
    resendNotice = '';
    loading = true;
    try {
      await send();
      step = 'code';
      startResendCooldown();
    } catch (err) {
      showError(err, "Couldn't send a code.");
    } finally {
      loading = false;
    }
  }

  async function resendCode() {
    if (resending || resendCooldown > 0) return;
    clearError();
    resendNotice = '';
    resending = true;
    try {
      await send();
      resendNotice = 'Code sent';
      startResendCooldown();
    } catch (err) {
      showError(err, "Couldn't send a code.");
    } finally {
      resending = false;
    }
  }

  function startOver() {
    step = 'start';
    clearError();
    resendNotice = '';
    verificationCode = '';
  }

  async function signIn() {
    clearError();
    loading = true;
    try {
      await login({ identifier: identifier.trim(), verificationCode: verificationCode.trim() });
      onauthenticated?.();
    } catch (err) {
      showError(err, "Couldn't sign you in.");
    } finally {
      loading = false;
    }
  }
</script>

<AuthShell
  title="Sign in to Spaces"
  subtitle={step === 'start' ? 'Use Hack Club, or get a code at your email.' : ''}
  verify={step === 'code'}
>
  {#if step === 'start'}
    <button
      class="btn btn-primary btn-lg btn-block hackclub-button"
      type="button"
      onclick={() => (window.location.href = hackClubLoginUrl())}
    >
      <span class="hackclub-icon" aria-hidden="true">{@html FlagIcon}</span>
      Continue with HCA
    </button>

    <div class="divider"><span>or</span></div>

    <form
      onsubmit={(event) => {
        event.preventDefault();
        sendCode();
      }}
    >
      <div class="form-group">
        <label class="form-label" for="identifier">Email or username</label>
        <input
          class="form-input"
          id="identifier"
          autocomplete="username"
          autocapitalize="off"
          spellcheck="false"
          bind:value={identifier}
          oninput={clearError}
          required
        />
      </div>

      {#if error}<div class="error-message" role="alert">{error}</div>{/if}

      <button
        class="btn btn-secondary btn-lg btn-block secondary-button"
        type="submit"
        disabled={loading || !identifier.trim()}
      >
        {loading ? 'Sending code...' : 'Email me a code'}
      </button>
    </form>

    <ul class="auth-links">
      <li><a class="link-button" href="/join" onclick={(event) => go(event, '/join')}>Have an event code?</a></li>
      <li>
        <a class="link-button" href="/signin/club" onclick={(event) => go(event, '/signin/club')}>
          Club member without a Hack Club account?
        </a>
      </li>
    </ul>

    <p class="auth-mode-switch">
      New to Spaces? <a class="link-button" href="/signup" onclick={(event) => go(event, '/signup')}>
        Create an account
      </a>
    </p>
  {:else}
    <div class="verification-notice">
      <p class="verification-title">Check your email</p>
      <p class="verification-text">We sent a code to <strong>{sentTo}</strong></p>
    </div>

    <form
      onsubmit={(event) => {
        event.preventDefault();
        signIn();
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
        <div class="error-message" role="alert">
          {error}
          {#if errorCode === 'no_account'}
            <a
              class="link-button"
              href="/signup"
              onclick={(event) => {
                rememberSignupEmail(identifier.trim());
                go(event, '/signup');
              }}
            >
              Create an account
            </a>
          {/if}
        </div>
      {/if}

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

      <button class="btn btn-quiet btn-block quiet-button" type="button" onclick={startOver}>
        Use a different email or username
      </button>
    </form>
  {/if}
</AuthShell>
