<script>
  import { createEventDispatcher, onMount, onDestroy } from 'svelte';
  import { API_BASE, ERROR_MESSAGES } from '../config.js';
  import '../styles/auth.css';
  import FlagIcon from '../assets/flag.svg?raw';

  const dispatch = createEventDispatcher();

  let mode = 'login';
  let authIntent = 'login';
  let email = '';
  let username = '';
  let verificationCode = '';
  let error = '';
  let loading = false;
  let message = '';
  let displayMode = 'login';
  let needsAccount = false;
  let resending = false;
  let resendNotice = '';
  let resendCooldown = 0;
  let resendTimer;

  const RESEND_COOLDOWN_SECONDS = 30;

  onMount(() => {
    const hash = window.location.hash.startsWith('#') 
      ? window.location.hash.slice(1) 
      : window.location.hash;
    const hashParams = new URLSearchParams(hash);
    const queryParams = new URLSearchParams(window.location.search);
    
    if (hashParams.get('oauth_success') === 'true') {
      const userData = hashParams.get('user_data');
      if (userData) {
        try {
          const parsed = JSON.parse(decodeURIComponent(userData));
          dispatch('authenticated', {
            authorization: parsed.authorization,
            username: parsed.username,
            email: parsed.email,
            is_admin: parsed.is_admin,
            hackatime_api_key: parsed.hackatime_api_key,
            hackclub_id: parsed.hackclub_id,
            hackclub_verification_status: parsed.hackclub_verification_status
          });
          window.history.replaceState({}, '', window.location.pathname);
        } catch (e) {
          console.error('Failed to parse OAuth user data:', e);
        }
      }
    }
    
    const oauthError = queryParams.get('error');
    if (oauthError) {
      const errorMessages = {
        'oauth_denied': 'Authorization was denied. Please try again.',
        'oauth_invalid_state': 'Invalid session. Please try again.',
        'oauth_state_expired': 'Session expired. Please try again.',
        'oauth_token_failed': 'Failed to complete authorization. Please try again.',
        'oauth_hackclub_already_linked': 'This Hack Club account is already linked to another user.',
        'oauth_link_user_mismatch': 'You are logged into a different Spaces account than the one that started linking. Log in again and retry.',
        'oauth_callback_failed': 'Something went wrong. Please try again.',
        'oauth_rate_limited': 'Too many sign-in attempts from your network. Please try again in a few minutes.'
      };
      error = errorMessages[oauthError] || 'OAuth error. Please try again.';
      window.history.replaceState({}, '', window.location.pathname);
    }
  });

  function loginWithHackClub() {
    window.location.href = `${API_BASE}/oauth/hackclub/login`;
  }

  onDestroy(() => clearInterval(resendTimer));

  async function requestCode() {
    try {
      const response = await fetch(`${API_BASE}/users/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email, mode: authIntent }),
      });

      const data = await response.json();

      return response.ok ? '' : data.message || 'Failed to send verification code';
    } catch (err) {
      return ERROR_MESSAGES.NETWORK_ERROR;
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
    message = '';
    resendNotice = '';
    loading = true;

    const failure = await requestCode();
    loading = false;

    if (failure) {
      error = failure;
    } else {
      message = 'Verification code sent to your email!';
      mode = 'verify';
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
    resendNotice = '';
    switchMode(authIntent);
  }

  async function handleLogin() {
    error = '';
    loading = true;

    try {
      const response = await fetch(`${API_BASE}/users/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({ email, verificationCode: parseInt(verificationCode) }),
      });

      const data = await response.json();

      if (response.ok) {
        dispatch('authenticated', {
          username: data.data.username,
          email: data.data.email,
          is_admin: data.data.is_admin,
          hackatime_api_key: data.data.hackatime_api_key
        });
      } else if (response.status === 404) {
        needsAccount = true;
        error = data.message || 'No account uses this email yet. Choose a username to create one.';
      } else {
        error = data.message || 'Login failed';
      }
    } catch (err) {
      error = ERROR_MESSAGES.NETWORK_ERROR;
    } finally {
      loading = false;
    }
  }

  async function handleSignup() {
    error = '';
    loading = true;

    try {
      const response = await fetch(`${API_BASE}/users/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({ email, username, verificationCode: parseInt(verificationCode) }),
      });

      const data = await response.json();

      if (response.ok) {
        dispatch('authenticated', {
          username: data.data.username,
          email: data.data.email,
          is_admin: data.data.is_admin,
          hackatime_api_key: data.data.hackatime_api_key
        });
      } else {
        error = data.message || 'Signup failed';
      }
    } catch (err) {
      error = ERROR_MESSAGES.NETWORK_ERROR;
    } finally {
      loading = false;
    }
  }

  function switchMode(newMode) {
    error = '';
    message = '';
    verificationCode = '';
    needsAccount = false;
    authIntent = newMode; // Update the auth intent
    setTimeout(() => {
      mode = newMode;
    }, 400);
    setTimeout(() => {
      displayMode = newMode;
    }, 800);
  }
</script>



<div class="auth-page">
<a href="https://hackclub.com/">
  <img class="flag-banner" src="https://assets.hackclub.com/flag-orpheus-top.svg" alt="Hack Club"/>
</a>

<div class="auth-container" class:signup-mode={authIntent === 'signup'} class:verify-mode={mode === 'verify' && authIntent === 'login'}>
  <div class="auth-panel auth-form-panel">
    <div class="auth-form-content">
      <div class="auth-header">
        <div class="auth-logo" role="img" aria-label="Hack Club">{@html FlagIcon}</div>
        <h2 class="auth-title">{displayMode === 'signup' ? 'Join Hack Club Spaces' : 'Welcome Back'}</h2>
        <p class="auth-subtitle">Build amazing projects in the cloud</p>
      </div>

      {#if mode === 'login' || mode === 'signup'}
        <form on:submit|preventDefault={sendVerificationCode}>
          <div class="form-group">
            <label class="form-label" for="email">
              Email
            </label>
            <input
              class="form-input"
              id="email"
              type="email"
              bind:value={email}
              required
              placeholder="your@email.com"
            />
          </div>

          <div class="form-group username-field" class:show={mode === 'signup'}>
            <label class="form-label" for="username">
              Username
            </label>
            <input
              class="form-input"
              id="username"
              type="text"
              bind:value={username}
              required={mode === 'signup'}
              maxlength="100"
              placeholder="Choose a username"
            />
          </div>

          {#if error}
            <div class="error-message">{error}</div>
          {/if}

          {#if message}
            <div class="success-message">{message}</div>
          {/if}

          <button class="primary-button" type="submit" disabled={loading || !email || (mode === 'signup' && !username)}>
            {loading ? 'Sending...' : 'Send Verification Code'}
          </button>

          <div class="divider">
            <span>or</span>
          </div>

          <button class="hackclub-button" type="button" on:click={loginWithHackClub}>
            <img src="https://assets.hackclub.com/icon-rounded.svg" alt="" class="hackclub-icon" />
            Continue with Hack Club
          </button>

          <button class="hackclub-button club-member-button" type="button" on:click={() => dispatch('clubmember')}>
            <svg class="hackclub-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
              <circle cx="9" cy="7" r="4"/>
              <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
              <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
            </svg>
            Log in as Club Member
          </button>
        </form>

        <div class="auth-mode-switch">
          {#if mode === 'login'}
            Don't have an account? <span class="auth-mode-link" on:click={() => switchMode('signup')} on:keypress={(e) => e.key === 'Enter' && switchMode('signup')} role="button" tabindex="0">Sign up</span>
          {:else}
            Already have an account? <span class="auth-mode-link" on:click={() => switchMode('login')} on:keypress={(e) => e.key === 'Enter' && switchMode('login')} role="button" tabindex="0">Log in</span>
          {/if}
        </div>
      {/if}

      {#if authIntent === 'signup'}
        <div class="verification-code-section" class:show={mode === 'verify'}>
            <div class="verification-notice">
              <p class="verification-title">Check your email</p>
              <p class="verification-text">We sent a verification code to <strong>{email}</strong></p>
            </div>

            <form on:submit|preventDefault={handleSignup}>
              <div class="form-group">
                <label class="form-label" for="code">
                  Verification Code
                </label>
                <input
                  class="form-input"
                  id="code"
                  type="text"
                  bind:value={verificationCode}
                  required
                  placeholder="Enter code from email"
                />
              </div>

              {#if error}
                <div class="error-message">{error}</div>
              {/if}

              <button class="primary-button" type="submit" disabled={loading || !verificationCode}>
                {loading ? 'Verifying...' : 'Complete Sign Up'}
              </button>

              <button class="secondary-button" type="button" on:click={resendCode} disabled={resending || resendCooldown > 0}>
                {resending ? 'Sending...' : resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend code'}
              </button>

              <p class="resend-status" role="status">{resendNotice}</p>

              <button class="quiet-button" type="button" on:click={useDifferentEmail}>
                Use a different email
              </button>
            </form>
        </div>
      {/if}

      {#if mode === 'verify' && authIntent === 'login'}
        <div class="verification-notice">
          <p class="verification-title">Check your email</p>
          <p class="verification-text">We sent a verification code to <strong>{email}</strong></p>
        </div>

        <form on:submit|preventDefault={needsAccount ? handleSignup : handleLogin}>
          <div class="form-group">
            <label class="form-label" for="code">
              Verification Code
            </label>
            <input
              class="form-input"
              id="code"
              type="text"
              bind:value={verificationCode}
              required
              placeholder="Enter code from email"
            />
          </div>

          {#if needsAccount}
            <div class="form-group">
              <label class="form-label" for="login-username">
                Username
              </label>
              <input
                class="form-input"
                id="login-username"
                type="text"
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
            <button class="primary-button" type="submit" disabled={loading || !verificationCode || !username}>
              {loading ? 'Creating account...' : 'Create Account'}
            </button>
          {:else}
            <button class="primary-button" type="submit" disabled={loading || !verificationCode}>
              {loading ? 'Verifying...' : 'Login'}
            </button>
          {/if}

          <button class="secondary-button" type="button" on:click={resendCode} disabled={resending || resendCooldown > 0}>
            {resending ? 'Sending...' : resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend code'}
          </button>

          <p class="resend-status" role="status">{resendNotice}</p>

          <button class="quiet-button" type="button" on:click={useDifferentEmail}>
            Use a different email
          </button>
        </form>
      {/if}
    </div>
  </div>

  <div class="auth-panel auth-image-panel">
    <div class="auth-image-content">
      <img class="auth-image" src="/group-photo.jpg" alt="Hack Club Shipwrecked" />
      <div class="image-caption">
        Hackers at <a href="https://shipwrecked.hackclub.com" target="_blank" rel="noopener noreferrer">Shipwrecked</a>, 2025
      </div>
    </div>
  </div>
</div>
</div>
