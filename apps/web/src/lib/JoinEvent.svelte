<script>
  let { signedIn = false, onauthenticated = undefined } = $props();

  import { onMount } from 'svelte';
  import { errorMessage } from './api/client.js';
  import { addEventCode, checkEventCode, joinEvent } from './api/users.js';
  import { navigate, rememberReturn } from './router.js';
  import { userData } from '../stores/user.svelte.js';
  import AuthShell from './components/AuthShell.svelte';
  import UsernameField from './components/UsernameField.svelte';

  const linkCode = new URLSearchParams(window.location.search).get('code') ?? '';
  let code = $state(linkCode);
  let eventName = $state('');
  let username = $state('');
  let usernameReady = $state(false);
  let email = $state('');
  let error = $state('');
  let errorCode = $state('');
  let loading = $state(false);
  let checkingLink = $state(Boolean(linkCode.trim()));

  const title = $derived(eventName ? `Join ${eventName}` : 'Join an event');

  onMount(() => {
    if (linkCode.trim()) checkCode();
  });

  function showError(err, fallback) {
    errorCode = err?.data?.code ?? '';
    error = errorMessage(err, fallback);
  }

  function clearError() {
    error = '';
    errorCode = '';
  }

  async function checkCode() {
    clearError();
    loading = true;
    try {
      eventName = (await checkEventCode(code.trim())).data.name;
    } catch (err) {
      showError(err, "Couldn't check that code.");
    } finally {
      loading = false;
      checkingLink = false;
    }
  }

  function changeCode() {
    eventName = '';
    clearError();
  }

  async function join() {
    clearError();
    loading = true;
    try {
      await joinEvent({ code: code.trim(), username: username.trim(), email: email.trim() });
      await onauthenticated?.();
      navigate('/', { replace: true });
    } catch (err) {
      showError(err, "Couldn't create your account.");
    } finally {
      loading = false;
    }
  }

  async function addToAccount() {
    clearError();
    loading = true;
    try {
      await addEventCode(code.trim());
      await userData.refresh();
      navigate('/', { replace: true });
    } catch (err) {
      showError(err, "Couldn't add the event.");
    } finally {
      loading = false;
    }
  }

  function signInFirst() {
    rememberReturn(`/join?code=${encodeURIComponent(code.trim())}`);
    navigate('/signin');
  }
</script>

<AuthShell
  {title}
  banner={!signedIn}
  subtitle={eventName
    ? ''
    : signedIn
      ? "Enter the code your event's organizers gave you to add it to your account."
      : "Enter the code your event's organizers gave you."}
>
  {#if checkingLink}
    <p class="info-message" role="status">Checking your event code...</p>
  {:else if !eventName}
    <form
      onsubmit={(event) => {
        event.preventDefault();
        checkCode();
      }}
    >
      <div class="form-group">
        <label class="form-label" for="event-code">Event code</label>
        <input
          class="form-input event-code-input"
          id="event-code"
          bind:value={code}
          oninput={clearError}
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          maxlength="32"
          required
        />
      </div>

      {#if error}<div class="error-message" role="alert">{error}</div>{/if}

      <button class="btn btn-primary btn-lg btn-block primary-button" type="submit" disabled={loading || !code.trim()}>
        {loading ? 'Checking...' : 'Continue'}
      </button>
    </form>
  {:else if signedIn}
    <div class="event-found">
      You're signed in as <strong>{userData.user?.username}</strong>
    </div>
    <p class="info-message join-explainer">
      Adding {eventName} lets this account create and start spaces while the event runs, and for 2 days after it ends.
    </p>

    {#if error}<div class="error-message" role="alert">{error}</div>{/if}

    <button
      class="btn btn-primary btn-lg btn-block primary-button"
      type="button"
      onclick={addToAccount}
      disabled={loading}
    >
      {loading ? 'Adding...' : `Add ${eventName} to my account`}
    </button>
    <button class="btn btn-quiet btn-block quiet-button" type="button" onclick={() => navigate('/')} disabled={loading}>
      Go to my dashboard
    </button>
  {:else}
    <form
      onsubmit={(event) => {
        event.preventDefault();
        join();
      }}
    >
      <UsernameField id="join-username" bind:value={username} bind:ready={usernameReady} large />

      <div class="form-group">
        <label class="form-label" for="join-email">Email</label>
        <input
          class="form-input"
          id="join-email"
          type="email"
          autocomplete="email"
          bind:value={email}
          oninput={clearError}
          required
          placeholder="your@email.com"
        />
        <p class="field-hint">
          You'll confirm it from your dashboard. Then you can sign in anywhere and keep your spaces after the event.
        </p>
      </div>

      {#if error}
        <div class="error-message" role="alert">{error}</div>
        {#if errorCode === 'email_has_account'}
          <button class="btn btn-primary btn-lg btn-block primary-button" type="button" onclick={signInFirst}>
            Sign in
          </button>
        {/if}
      {/if}

      {#if errorCode !== 'email_has_account'}
        <button
          class="btn btn-primary btn-lg btn-block primary-button"
          type="submit"
          disabled={loading || !usernameReady || !email.trim()}
        >
          {loading ? 'Joining...' : `Join ${eventName}`}
        </button>
      {/if}
    </form>

    <button class="btn btn-quiet btn-block quiet-button" type="button" onclick={changeCode} disabled={loading}>
      Use a different code
    </button>
  {/if}

  {#if !signedIn}
    <p class="auth-mode-switch">
      Already have an account? <a
        class="link-button"
        href="/signin"
        onclick={(event) => {
          event.preventDefault();
          if (eventName) signInFirst();
          else navigate('/signin');
        }}>Sign in</a
      >
    </p>
  {/if}
</AuthShell>

<style>
  .event-code-input {
    font-family: var(--font-mono, monospace);
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .join-explainer {
    text-align: left;
  }
</style>
