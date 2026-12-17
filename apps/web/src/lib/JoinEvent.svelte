<script>
  let { signedIn = false, onauthenticated = undefined } = $props();

  import { onDestroy, onMount } from 'svelte';
  import { errorMessage } from './api/client.js';
  import { addEventCode, checkEventCode, joinEvent, requestLoginCode, updateUser } from './api/users.js';
  import { navigate, rememberReturn } from './router.js';
  import { userData } from '../stores/user.svelte.js';
  import { suggestedUsername } from './usernames.js';
  import { signupEmail } from './signupEmail.js';
  import AuthShell from './components/AuthShell.svelte';
  import UsernameField from './components/UsernameField.svelte';

  const RESEND_COOLDOWN_SECONDS = 60;

  const linkCode = new URLSearchParams(window.location.search).get('code') ?? '';
  let step = $state('code');
  let code = $state(linkCode);
  let eventName = $state('');
  let email = $state(signupEmail());
  let sentTo = $state('');
  let verificationCode = $state('');
  let username = $state('');
  let placeholder = $state('');
  let usernameReady = $state(false);
  let error = $state('');
  let loading = $state(false);
  let checkingLink = $state(Boolean(linkCode.trim()));
  let hold = $state(/** @type {string | null} */ (null));
  let resending = $state(false);
  let resendNotice = $state('');
  let resendCooldown = $state(0);
  let resendTimer;

  const title = $derived(
    step === 'username' ? 'Choose your username' : eventName ? `Join ${eventName}` : 'Join an event',
  );
  const subtitle = $derived.by(() => {
    if (step === 'code') {
      return signedIn
        ? "Enter the code your event's organizers gave you to add it to your account."
        : "Enter the code your event's organizers gave you.";
    }
    if (step === 'email') return "Enter your email and we'll send you a code.";
    if (step === 'username') return 'You can change it once later.';
    return '';
  });

  const holdKey = () => `spaces-event-hold:${code.toUpperCase().replace(/[^A-Z0-9]/g, '')}`;

  function savedHold() {
    try {
      return localStorage.getItem(holdKey());
    } catch {
      return null;
    }
  }

  function keepHold(token) {
    try {
      if (token) localStorage.setItem(holdKey(), token);
      else localStorage.removeItem(holdKey());
    } catch {
      return;
    }
  }

  onMount(() => {
    if (linkCode.trim()) checkCode();
  });

  onDestroy(() => clearInterval(resendTimer));

  function clearError() {
    error = '';
  }

  function startResendCooldown() {
    clearInterval(resendTimer);
    resendCooldown = RESEND_COOLDOWN_SECONDS;
    resendTimer = setInterval(() => {
      resendCooldown -= 1;
      if (resendCooldown <= 0) clearInterval(resendTimer);
    }, 1000);
  }

  async function checkCode() {
    clearError();
    loading = true;
    try {
      const found = (await checkEventCode(code.trim(), signedIn ? {} : { reserve: true, hold: savedHold() })).data;
      eventName = found.name;
      hold = found.hold;
      if (!signedIn) keepHold(hold);
      step = signedIn ? 'add' : 'email';
    } catch (err) {
      error = errorMessage(err, "Couldn't check that code.");
    } finally {
      loading = false;
      checkingLink = false;
    }
  }

  function changeCode() {
    eventName = '';
    step = 'code';
    clearError();
  }

  async function send() {
    const result = (await requestLoginCode({ identifier: email.trim(), event: code.trim() })).data;
    sentTo = result && 'email' in result ? result.email : email.trim();
  }

  async function sendCode() {
    clearError();
    resendNotice = '';
    loading = true;
    try {
      await send();
      verificationCode = '';
      step = 'verify';
      startResendCooldown();
    } catch (err) {
      error = errorMessage(err, "Couldn't send a code.");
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
      error = errorMessage(err, "Couldn't send a code.");
    } finally {
      resending = false;
    }
  }

  function changeEmail() {
    step = 'email';
    clearError();
    resendNotice = '';
  }

  async function finish() {
    await onauthenticated?.();
    navigate('/', { replace: true });
  }

  async function join() {
    clearError();
    loading = true;
    try {
      const joined = (
        await joinEvent({ code: code.trim(), email: email.trim(), verificationCode: verificationCode.trim(), hold })
      ).data;
      keepHold(null);
      if (joined.new_account) {
        placeholder = joined.username;
        username = suggestedUsername(joined.username);
        step = 'username';
      } else {
        await finish();
      }
    } catch (err) {
      error = errorMessage(err, "Couldn't add you to the event.");
    } finally {
      loading = false;
    }
  }

  async function saveUsername() {
    if (!usernameReady) return;
    clearError();
    loading = true;
    try {
      await updateUser({ username: username.trim() });
      await finish();
    } catch (err) {
      error = errorMessage(err, "Couldn't save your username. Please try again.");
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
      error = errorMessage(err, "Couldn't add the event.");
    } finally {
      loading = false;
    }
  }
</script>

<AuthShell {title} {subtitle} banner={!signedIn} verify={step === 'verify'}>
  {#if checkingLink}
    <p class="info-message" role="status">Checking your event code...</p>
  {:else if step === 'code'}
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
  {:else if step === 'add'}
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
  {:else if step === 'email'}
    <form
      onsubmit={(event) => {
        event.preventDefault();
        sendCode();
      }}
    >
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
      </div>

      {#if error}<div class="error-message" role="alert">{error}</div>{/if}

      <button class="btn btn-primary btn-lg btn-block primary-button" type="submit" disabled={loading || !email.trim()}>
        {loading ? 'Sending code...' : 'Email me a code'}
      </button>
    </form>

    <button class="btn btn-quiet btn-block quiet-button" type="button" onclick={changeCode} disabled={loading}>
      Use a different event code
    </button>
  {:else if step === 'verify'}
    <div class="verification-notice">
      <p class="verification-title">Check your email</p>
      <p class="verification-text">We sent a code to <strong>{sentTo}</strong></p>
    </div>

    <form
      onsubmit={(event) => {
        event.preventDefault();
        join();
      }}
    >
      <div class="form-group">
        <label class="form-label" for="join-code">Code</label>
        <input
          class="form-input"
          id="join-code"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          bind:value={verificationCode}
          oninput={clearError}
          required
          maxlength="6"
          placeholder="6-digit code"
        />
      </div>

      {#if error}<div class="error-message" role="alert">{error}</div>{/if}

      <button
        class="btn btn-primary btn-lg btn-block primary-button"
        type="submit"
        disabled={loading || !verificationCode.trim()}
      >
        {loading ? 'Joining...' : `Join ${eventName}`}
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

      <button class="btn btn-quiet btn-block quiet-button" type="button" onclick={changeEmail} disabled={loading}>
        Use a different email
      </button>
    </form>
  {:else}
    <form
      onsubmit={(event) => {
        event.preventDefault();
        saveUsername();
      }}
    >
      <UsernameField id="join-username" bind:value={username} bind:ready={usernameReady} current={placeholder} large />

      {#if error}<div class="error-message" role="alert">{error}</div>{/if}

      <button
        class="btn btn-primary btn-lg btn-block primary-button"
        type="submit"
        disabled={loading || !usernameReady}
      >
        {loading ? 'Saving...' : 'Continue'}
      </button>
    </form>
  {/if}

  {#if !signedIn && (step === 'code' || step === 'email')}
    <p class="auth-mode-switch">
      Already have an account? <a
        class="link-button"
        href="/signin"
        onclick={(event) => {
          event.preventDefault();
          if (eventName) rememberReturn(`/join?code=${encodeURIComponent(code.trim())}`);
          navigate('/signin');
        }}
      >
        Sign in
      </a>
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
