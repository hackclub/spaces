<script>
  let { onauthenticated, onback } = $props();

  import { errorMessage } from './api/client.js';
  import { hackClubLoginUrl } from './api/oauth.js';
  import { checkClubMember, clubMemberLogin, clubMemberSignup, requestLoginCode } from './api/users.js';
  import AuthPhoto from './components/AuthPhoto.svelte';
  import '../styles/auth.css';
  import FlagIcon from '../assets/flag.svg?raw';

  let mode = $state('login');
  let step = $state('email');
  let email = $state('');
  let username = $state('');
  let password = $state('');
  let confirmPassword = $state('');
  let verificationCode = $state('');
  let error = $state('');
  let loading = $state(false);

  let title = $derived(mode === 'login' ? 'Club member sign-in' : 'New club member');
  let subtitle = $derived(
    mode === 'login'
      ? 'Use the email and password you signed up with.'
      : step === 'email'
        ? "We'll check that your email is on a club's member list."
        : step === 'verify'
          ? 'Confirm your email to set up your account.'
          : 'Choose a username and password to finish.',
  );

  function chooseMode(newMode) {
    mode = newMode;
    step = 'email';
    password = '';
    confirmPassword = '';
    verificationCode = '';
    error = '';
  }

  async function sendCode() {
    error = '';
    loading = true;
    verificationCode = '';

    try {
      await requestLoginCode({ email });
      step = 'verify';
    } catch (err) {
      error = errorMessage(err, 'Failed to send verification code');
    } finally {
      loading = false;
    }
  }

  async function checkMembership() {
    error = '';
    loading = true;

    try {
      const membershipInfo = (await checkClubMember({ email, verificationCode: verificationCode.trim() })).data;
      if (membershipInfo.hasExistingAccount) {
        if (membershipInfo.hasPasswordAuth) {
          chooseMode('login');
          error = 'You already have an account. Sign in with your password.';
        } else {
          error =
            'This email already has an account that signs in another way. Sign in with an email code or with Hack Club instead.';
        }
      } else if ('isLeader' in membershipInfo && membershipInfo.isLeader) {
        error = 'Club leaders sign in with their Hack Club account. Go back and choose Continue with Hack Club.';
      } else {
        step = 'signup';
      }
    } catch (err) {
      error = errorMessage(err, 'No club membership found for this email');
    } finally {
      loading = false;
    }
  }

  async function handleSignup() {
    error = '';

    if (password !== confirmPassword) {
      error = 'Passwords do not match';
      return;
    }

    if (password.length < 8) {
      error = 'Password must be at least 8 characters';
      return;
    }

    loading = true;

    try {
      await clubMemberSignup({ email, username, password, verificationCode: verificationCode.trim() });
      onauthenticated?.();
    } catch (err) {
      error = errorMessage(err, "Couldn't create your account.");
    } finally {
      loading = false;
    }
  }

  async function handleLogin() {
    error = '';
    loading = true;

    try {
      await clubMemberLogin({ email, password });
      onauthenticated?.();
    } catch (err) {
      error = errorMessage(err, "Couldn't sign you in.");
    } finally {
      loading = false;
    }
  }

  function loginWithHackClub() {
    window.location.href = hackClubLoginUrl();
  }

  function goBack() {
    onback?.();
  }
</script>

<div class="auth-page">
  <a href="https://hackclub.com/">
    <img class="flag-banner" src="https://assets.hackclub.com/flag-orpheus-top.svg" alt="Hack Club" />
  </a>

  <div class="auth-container">
    <div class="auth-panel auth-form-panel">
      <div class="auth-form-content">
        <div class="auth-header">
          <div class="auth-logo" role="img" aria-label="Hack Club">{@html FlagIcon}</div>
          <h1 class="auth-title">{title}</h1>
          <p class="auth-subtitle">{subtitle}</p>
        </div>

        {#if step === 'email'}
          <div class="method-tabs">
            <button
              type="button"
              class="method-tab"
              aria-pressed={mode === 'login'}
              onclick={() => chooseMode('login')}
            >
              I have a password
            </button>
            <button type="button" class="method-tab" aria-pressed={mode === 'new'} onclick={() => chooseMode('new')}>
              I'm new
            </button>
          </div>
        {/if}

        {#if mode === 'login'}
          <form
            onsubmit={(event) => {
              event.preventDefault();
              handleLogin();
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
                placeholder="your-club@email.com"
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="password"> Password </label>
              <input
                class="form-input"
                id="password"
                type="password"
                autocomplete="current-password"
                bind:value={password}
                required
                placeholder="Enter your password"
              />
            </div>

            {#if error}
              <div class="error-message">{error}</div>
            {/if}

            <button
              class="btn btn-primary btn-lg btn-block primary-button"
              type="submit"
              disabled={loading || !email || !password}
            >
              {loading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>
        {:else if step === 'email'}
          <form
            onsubmit={(event) => {
              event.preventDefault();
              sendCode();
            }}
          >
            <div class="form-group">
              <label class="form-label" for="email"> Club email </label>
              <input
                class="form-input"
                id="email"
                type="email"
                autocomplete="email"
                bind:value={email}
                required
                placeholder="your-club@email.com"
              />
            </div>

            {#if error}
              <div class="error-message">{error}</div>
            {/if}

            <button class="btn btn-primary btn-lg btn-block primary-button" type="submit" disabled={loading || !email}>
              {loading ? 'Sending code...' : 'Send code'}
            </button>

            <p class="method-hint">
              Club leader? <button type="button" class="link-button" onclick={loginWithHackClub}
                >Continue with Hack Club</button
              > instead.
            </p>
          </form>
        {:else if step === 'verify'}
          <div class="verification-notice">
            <p class="verification-title">Check your email</p>
            <p class="verification-text">We emailed a code to <strong>{email}</strong>. It expires in 5 minutes.</p>
          </div>

          <form
            onsubmit={(event) => {
              event.preventDefault();
              checkMembership();
            }}
          >
            <div class="form-group">
              <label class="form-label" for="verificationCode"> Verification code </label>
              <input
                class="form-input"
                id="verificationCode"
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
            {/if}

            <button
              class="btn btn-primary btn-lg btn-block primary-button"
              type="submit"
              disabled={loading || !verificationCode}
            >
              {loading ? 'Checking...' : 'Continue'}
            </button>

            <button
              class="btn btn-secondary btn-lg btn-block secondary-button"
              type="button"
              onclick={sendCode}
              disabled={loading}
            >
              Resend code
            </button>

            <button class="btn btn-quiet btn-block quiet-button" type="button" onclick={() => chooseMode('new')}>
              Use a different email
            </button>
          </form>
        {:else}
          <div class="verification-notice">
            <p class="verification-title">Club membership verified</p>
            <p class="verification-text">Your email is on a Hack Club club's member list.</p>
          </div>

          <form
            onsubmit={(event) => {
              event.preventDefault();
              handleSignup();
            }}
          >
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

            <div class="form-group">
              <label class="form-label" for="password"> Password </label>
              <input
                class="form-input"
                id="password"
                type="password"
                autocomplete="new-password"
                bind:value={password}
                required
                minlength="8"
                placeholder="At least 8 characters"
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="confirmPassword"> Confirm password </label>
              <input
                class="form-input"
                id="confirmPassword"
                type="password"
                autocomplete="new-password"
                bind:value={confirmPassword}
                required
                placeholder="Confirm your password"
              />
            </div>

            {#if error}
              <div class="error-message">{error}</div>
            {/if}

            <button
              class="btn btn-primary btn-lg btn-block primary-button"
              type="submit"
              disabled={loading || !verificationCode || !username || !password || !confirmPassword}
            >
              {loading ? 'Creating account...' : 'Create account'}
            </button>

            <button class="btn btn-quiet btn-block quiet-button" type="button" onclick={() => chooseMode('new')}>
              Use a different email
            </button>
          </form>
        {/if}

        <div class="auth-mode-switch">
          <button type="button" class="link-button" onclick={goBack}>Back to sign-in options</button>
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
