<script>
  let { signedIn = false } = $props();

  import { onMount } from 'svelte';
  import { errorMessage } from './api/client.js';
  import { claimAccount } from './api/users.js';
  import { navigate } from './router.js';
  import AuthShell from './components/AuthShell.svelte';

  let phase = $state('working');
  let error = $state('');

  onMount(async () => {
    const token = new URLSearchParams(window.location.search).get('token') ?? '';
    history.replaceState(null, '', '/claim');
    if (!token) {
      phase = 'failed';
      error = 'This link is missing part of it. Open it straight from the email.';
      return;
    }
    try {
      await claimAccount(token);
      phase = 'done';
    } catch (err) {
      phase = 'failed';
      error = errorMessage(err, "Couldn't keep your account. Please try again.");
    }
  });
</script>

<AuthShell
  title={phase === 'done'
    ? 'Your account is yours to keep'
    : phase === 'failed'
      ? "This link didn't work"
      : 'Keeping your account'}
  banner={!signedIn}
>
  {#if phase === 'working'}
    <p class="info-message" role="status">Confirming your email...</p>
  {:else if phase === 'done'}
    <div class="success-message" role="status">Your email is confirmed and your spaces are safe.</div>
    <p class="info-message claim-next">
      You can now sign in with your username or email. To create and start spaces again, connect a Hack Club account
      from your dashboard.
    </p>
    <button
      class="btn btn-primary btn-lg btn-block primary-button"
      type="button"
      onclick={() => window.location.assign('/')}
    >
      Go to my spaces
    </button>
  {:else}
    <div class="error-message" role="alert">{error}</div>
    <button
      class="btn btn-primary btn-lg btn-block primary-button"
      type="button"
      onclick={() => navigate(signedIn ? '/' : '/signin')}
    >
      {signedIn ? 'Go to my spaces' : 'Sign in'}
    </button>
  {/if}
</AuthShell>

<style>
  .claim-next {
    text-align: left;
  }
</style>
