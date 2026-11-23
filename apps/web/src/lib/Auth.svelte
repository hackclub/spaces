<script>
  let { onauthenticated, onclubmember } = $props();

  import { onMount, onDestroy } from 'svelte';
  import { errorMessage } from './api/client.js';
  import { hackClubLoginUrl } from './api/oauth.js';
  import { login, requestLoginCode, signup } from './api/users.js';
  import AuthPhoto from './components/AuthPhoto.svelte';
  import '../styles/auth.css';
  import FlagIcon from '../assets/flag.svg?raw';

  let step = $state('email');
  let email = $state('');
  let username = $state('');
  let verificationCode = $state('');
  let error = $state('');
  let oauthError = $state('');
  let loading = $state(false);
  let needsAccount = $state(false);
  let resending = $state(false);
  let resendNotice = $state('');
  let resendCooldown = $state(0);
  let resendTimer;

  const RESEND_COOLDOWN_SECONDS = 60;

  onMount(() => {
    const queryParams = new URLSearchParams(window.location.search);
    const oauthErrorCode = queryParams.get('error');
    if (oauthErrorCode) {
      const errorMessages = {
        oauth_denied: 'Authorization was denied. Please try again.',
        oauth_invalid_state: 'Invalid session. Please try again.',
        oauth_state_expired: 'Session expired. Please try again.',
        oauth_token_failed: 'Failed to complete authorization. Please try again.',
        oauth_hackclub_already_linked: 'This Hack Club account is already linked to another user.',
        oauth_link_user_mismatch:
          'You are signed in to a different Spaces account than the one that started linking. Sign in again and retry.',
        oauth_callback_failed: 'Something went wrong. Please try again.',
        oauth_rate_limited: 'Too many sign-in attempts from your network. Please try again in a few minutes.',
      };
      oauthError = errorMessages[oauthErrorCode] || 'OAuth error. Please try again.';
      window.history.replaceState({}, '', window.location.pathname);
    }
  });

  function loginWithHackClub() {
    window.location.href = hackClubLoginUrl();
  }

  onDestroy(() => clearInterval(resendTimer));

  async function requestCode() {
    try {
      await requestLoginCode({ email });
      return '';
    } catch (err) {
      return errorMessage(err, 'Failed to send verification code');
    }
  }

  function startResendCooldown() {
    clearInterval(resendTimer);
    resendCooldown = RESEND_COOLDOWN_SECONDS;
    resendTimer = setInterval(() => {
      resendCooldown -= 1;
      if (resendCooldown <= 0) clearInterval(resendTimer);
    }, 1000);
  }

  async function sendVerificationCode() {
    error = '';
    resendNotice = '';
    loading = true;

    const failure = await requestCode();
    loading = false;

    if (failure) {
      error = failure;
    } else {
      step = 'verify';
      startResendCooldown();
    }
  }

  async function resendCode() {
    if (resending || resendCooldown > 0) return;
    error = '';
    resendNotice = '';
    resending = true;

    const failure = await requestCode();
    resending = false;

    if (failure) {
      error = failure;
    } else {
      resendNotice = 'Code sent';
      startResendCooldown();
    }
  }

  function useDifferentEmail() {
    step = 'email';
    error = '';
    resendNotice = '';
    verificationCode = '';
    needsAccount = false;
  }

  async function handleLogin() {
    error = '';
    loading = true;

    try {
      await login({ email, verificationCode: parseInt(verificationCode) });
      onauthenticated?.();
    } catch (err) {
      if (err.status === 404) {
        needsAccount = true;
      } else {
        error = errorMessage(err, "Couldn't sign you in.");
      }
    } finally {
      loading = false;
    }
  }

  async function handleSignup() {
    error = '';
    loading = true;

    try {
      await signup({ email, username, verificationCode: parseInt(verificationCode) });
      onauthenticated?.();
    } catch (err) {
      error = errorMessage(err, "Couldn't create your account.");
    } finally {
      loading = false;
    }
  }
</script>

<div class="auth-page">
  <a href="https://hackclub.com/">
    <img class="flag-banner" src="https://assets.hackclub.com/flag-orpheus-top.svg" alt="Hack Club" />
  </a>

  <div class="auth-container" class:verify-mode={step === 'verify'}>
    <div class="auth-panel auth-form-panel">
      <div class="auth-form-content">
        <div class="auth-header">
          <div class="auth-logo" role="img" aria-label="Hack Club">{@html FlagIcon}</div>
          <h1 class="auth-title">Sign in to Spaces</h1>
          <p class="auth-subtitle">New here? Signing in creates your account.</p>
        </div>

        {#if step === 'email'}
          {#if oauthError}
            <div class="error-message">{oauthError}</div>
          {/if}

          <button class="btn btn-primary btn-lg btn-block hackclub-button" type="button" onclick={loginWithHackClub}>
            <span class="hackclub-icon" aria-hidden="true">{@html FlagIcon}</span>
            Continue with Hack Club
          </button>
          <p class="method-hint">Recommended. You need a verified Hack Club account to create spaces.</p>

          <div class="divider">
            <span>or</span>
          </div>

          <form
            onsubmit={(event) => {
              event.preventDefault();
              sendVerificationCode();
            }}
          >
            <div class="form-group">
              <label class="form-label" for="email"> Email </label>
              <input
                class="form-input"
                id="email"
                type="email"
                autocomplete="email"
                bind:value={email}
                required
                placeholder="your@email.com"
              />
            </div>

            {#if error}
              <div class="error-message">{error}</div>
            {/if}

            <button class="btn btn-secondary btn-lg btn-block" type="submit" disabled={loading || !email}>
              {loading ? 'Sending code...' : 'Continue with email'}
            </button>
          </form>

          <div class="auth-mode-switch">
            Club member? <button type="button" class="link-button" onclick={() => onclubmember?.()}
              >Use club member sign-in</button
            >
          </div>
        {:else}
          <div class="verification-notice">
            {#if needsAccount}
              <p class="verification-title">Create your account</p>
              <p class="verification-text">
                No account uses <strong>{email}</strong> yet. Choose a username to finish.
              </p>
            {:else}
              <p class="verification-title">Check your email</p>
              <p class="verification-text">We sent a verification code to <strong>{email}</strong></p>
            {/if}
          </div>

          <form
            onsubmit={(event) => {
              event.preventDefault();
              (needsAccount ? handleSignup : handleLogin)();
            }}
          >
            <div class="form-group">
              <label class="form-label" for="code"> Verification code </label>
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

            {#if needsAccount}
              <div class="form-group">
                <label class="form-label" for="username"> Username </label>
                <input
                  class="form-input"
                  id="username"
                  type="text"
                  autocomplete="username"
                  bind:value={username}
                  required
                  maxlength="100"
                  placeholder="Choose a username"
                />
              </div>
            {/if}

            {#if error}
              <div class="error-message">{error}</div>
            {/if}

            {#if needsAccount}
              <button
                class="btn btn-primary btn-lg btn-block primary-button"
                type="submit"
                disabled={loading || !verificationCode || !username}
              >
                {loading ? 'Creating account...' : 'Create account'}
              </button>
            {:else}
              <button
                class="btn btn-primary btn-lg btn-block primary-button"
                type="submit"
                disabled={loading || !verificationCode}
              >
                {loading ? 'Signing in...' : 'Sign in'}
              </button>
            {/if}

            <button
              class="btn btn-secondary btn-lg btn-block secondary-button"
              type="button"
              onclick={resendCode}
              disabled={resending || resendCooldown > 0}
            >
              {resending ? 'Sending...' : resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend code'}
            </button>

            <p class="resend-status" role="status">{resendNotice}</p>

            <button class="btn btn-quiet btn-block quiet-button" type="button" onclick={useDifferentEmail}>
              Use a different email
            </button>
          </form>
        {/if}
      </div>
    </div>

    <div class="auth-panel auth-image-panel">
      <div class="auth-image-content">
        <AuthPhoto />
        <div class="image-caption">
          Hackers at <a href="https://shipwrecked.hackclub.com" target="_blank" rel="noopener noreferrer">Shipwrecked</a
          >, 2025
        </div>
      </div>
    </div>
  </div>
</div>
