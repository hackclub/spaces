<script>
  let { onclubmember } = $props();

  import { onMount } from 'svelte';
  import { hackClubLoginUrl } from './api/oauth.js';
  import AuthPhoto from './components/AuthPhoto.svelte';
  import '../styles/auth.css';
  import FlagIcon from '../assets/flag.svg?raw';

  let oauthError = $state('');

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
          <h1 class="auth-title">Sign in to Spaces</h1>
          <p class="auth-subtitle">New here? Signing in creates your account.</p>
        </div>

        {#if oauthError}
          <div class="error-message">{oauthError}</div>
        {/if}

        <button class="btn btn-primary btn-lg btn-block hackclub-button" type="button" onclick={loginWithHackClub}>
          <span class="hackclub-icon" aria-hidden="true">{@html FlagIcon}</span>
          Continue with Hack Club
        </button>

        <p class="auth-mode-switch">
          <a
            href="/signin/club"
            class="link-button"
            onclick={(event) => {
              event.preventDefault();
              onclubmember?.();
            }}>Are you a club member without a Hack Club account?</a
          >
        </p>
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
