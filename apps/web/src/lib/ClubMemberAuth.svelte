<script>
  let { onauthenticated, onback } = $props();

  import { onDestroy } from 'svelte';
  import { errorMessage } from './api/client.js';
  import { hackClubLoginUrl } from './api/oauth.js';
  import { login, requestLoginCode, signup } from './api/users.js';
  import AuthPhoto from './components/AuthPhoto.svelte';
  import '../styles/auth.css';
  import FlagIcon from '../assets/flag.svg?raw';

  const RESEND_COOLDOWN_SECONDS = 60;

  let step = $state('email');
  let email = $state('');
  let username = $state('');
  let verificationCode = $state('');
  let error = $state('');
  let useHackClub = $state(false);
  let loading = $state(false);
  let needsAccount = $state(false);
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
      await requestLoginCode({ email });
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
      await requestLoginCode({ email });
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
    needsAccount = false;
  }

  async function handleLogin() {
    error = '';
    useHackClub = false;
    loading = true;
    try {
      await login({ email, verificationCode: verificationCode.trim() });
      onauthenticated?.();
    } catch (err) {
      if (err.status === 404) {
        needsAccount = true;
      } else {
        showError(err, "Couldn't sign you in.");
      }
    } finally {
      loading = false;
    }
  }

  async function handleSignup() {
    error = '';
    useHackClub = false;
    loading = true;
    try {
      await signup({ email, username, verificationCode: verificationCode.trim() });
      onauthenticated?.();
    } catch (err) {
      showError(err, "Couldn't create your account.");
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
          <h1 class="auth-title">Club member sign-in</h1>
          <p class="auth-subtitle">
            For club members without a Hack Club account. Use the email your club leader added you with.
          </p>
        </div>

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
                required
                placeholder="your@email.com"
              />
            </div>

            {#if error}
              <div class="error-message">{error}</div>
            {/if}

            <button class="btn btn-primary btn-lg btn-block primary-button" type="submit" disabled={loading || !email}>
              {loading ? 'Sending code...' : 'Email me a code'}
            </button>
          </form>
        {:else}
          <div class="verification-notice">
            {#if needsAccount}
              <p class="verification-title">Create your account</p>
              <p class="verification-text">
                No account uses <strong>{email}</strong> yet. Choose a username to finish.
              </p>
            {:else}
              <p class="verification-title">Check your email</p>
              <p class="verification-text">We sent a code to <strong>{email}</strong></p>
            {/if}
          </div>

          <form
            onsubmit={(event) => {
              event.preventDefault();
              (needsAccount ? handleSignup : handleLogin)();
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

            {#if needsAccount}
              <div class="form-group">
                <label class="form-label" for="username">Username</label>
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
              {#if useHackClub}
                <button
                  class="btn btn-primary btn-lg btn-block hackclub-button"
                  type="button"
                  onclick={loginWithHackClub}
                >
                  <span class="hackclub-icon" aria-hidden="true">{@html FlagIcon}</span>
                  Continue with Hack Club
                </button>
              {/if}
            {/if}

            {#if !useHackClub}
              <button
                class="btn btn-primary btn-lg btn-block primary-button"
                type="submit"
                disabled={loading || !verificationCode || (needsAccount && !username)}
              >
                {#if needsAccount}
                  {loading ? 'Creating account...' : 'Create account'}
                {:else}
                  {loading ? 'Signing in...' : 'Sign in'}
                {/if}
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
