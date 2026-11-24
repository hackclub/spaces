<script>
  import { untrack } from 'svelte';
  import { confirmAction } from '../confirm.svelte.js';
  import { errorMessage } from '../api/client.js';
  import * as oauthApi from '../api/oauth.js';

  let { user, refreshUser, params, primary = false } = $props();

  const GITHUB_ERRORS = {
    denied: 'You cancelled connecting GitHub.',
    invalid_state: "That GitHub link didn't start in this browser. Please try again.",
    state_expired: 'Connecting GitHub took too long. Please try again.',
    user_mismatch:
      "You're signed in to a different Spaces account than the one that started connecting. Sign in again and retry.",
    token_failed: "GitHub didn't accept the sign-in. Please try again.",
    account_failed: "Couldn't read your GitHub account. Please try again.",
    failed: 'Something went wrong connecting GitHub. Please try again.',
  };

  const GITHUB_MESSAGES = {
    linked:
      'GitHub connected. Spaces you create with "Sign this space in to GitHub" turned on can clone and push to your public repos.',
  };

  const errorCode = untrack(() => params.get('github_error'));
  let githubMessage = $state(untrack(() => GITHUB_MESSAGES[params.get('github')]) || '');
  let githubError = $state(errorCode ? GITHUB_ERRORS[errorCode] || GITHUB_ERRORS.failed : '');
  let githubLoading = $state(false);

  async function connectGithub() {
    githubError = '';
    githubMessage = '';
    githubLoading = true;
    try {
      const data = await oauthApi.linkGithub();
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      githubError = data.message || "Couldn't start connecting GitHub.";
    } catch (err) {
      console.error(err);
      githubError = errorMessage(
        err,
        "Couldn't start connecting GitHub.",
        "Couldn't start connecting GitHub. Please try again.",
      );
    }
    githubLoading = false;
  }

  async function disconnectGithub() {
    githubError = '';
    githubMessage = '';
    const disconnected = await confirmAction({
      title: 'Disconnect GitHub?',
      message: user.github_username
        ? `Your spaces lose access to your repos right away, so they can't clone or push as @${user.github_username} anymore. You can connect again any time.`
        : 'Your spaces lose access to your repos right away. You can connect again any time.',
      confirmLabel: 'Disconnect GitHub',
      busyLabel: 'Disconnecting…',
      action: oauthApi.unlinkGithub,
    });
    if (!disconnected) return;
    githubMessage = 'GitHub disconnected.';
    await refreshUser();
  }
  let isGithubLinked = $derived(!!user.github_linked);
  let needsReconnect = $derived(!isGithubLinked && !!user.github_reconnect);
</script>

<div class="row">
  <div class="row-main">
    <span class="row-icon row-icon-glyph row-icon-github" aria-hidden="true">
      <svg viewBox="0 0 16 16" width="20" height="20" fill="currentColor"
        ><path
          d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"
        /></svg
      >
    </span>
    <div class="row-text">
      <div class="row-title">
        GitHub
        {#if isGithubLinked}
          <span class="badge status-verified">Connected</span>
        {:else if needsReconnect}
          <span class="badge status-pending">Needs reconnecting</span>
        {/if}
      </div>
      <p class="row-detail">
        {#if isGithubLinked}
          Signed in as <strong>@{user.github_username}</strong>. Spaces you create with "Sign this space in to GitHub"
          turned on can clone and push to your public repos.
        {:else if needsReconnect}
          Your GitHub connection was revoked or needs renewing. Reconnect it so your spaces can use your repos again.
        {:else if user.github_available}
          Connect it so your VS Code, Godot and Ren'Py spaces can clone and push to your public repos.
        {:else}
          Connecting GitHub isn't available yet.
        {/if}
      </p>
    </div>
  </div>
  <div class="row-actions">
    {#if needsReconnect && user.github_available}
      <button
        class={primary ? 'btn btn-primary' : 'btn btn-secondary'}
        onclick={connectGithub}
        disabled={githubLoading}
      >
        {githubLoading ? 'Redirecting…' : 'Reconnect GitHub'}
      </button>
    {/if}
    {#if isGithubLinked || needsReconnect}
      <button class="btn btn-quiet-danger" onclick={disconnectGithub} disabled={githubLoading}>Disconnect</button>
    {:else if user.github_available}
      <button
        class={primary ? 'btn btn-primary' : 'btn btn-secondary'}
        onclick={connectGithub}
        disabled={githubLoading}
      >
        {githubLoading ? 'Redirecting…' : 'Connect GitHub'}
      </button>
    {/if}
  </div>

  {#if githubMessage}<p class="notice notice-success row-full" role="status">{githubMessage}</p>{/if}
  {#if githubError}<p class="notice notice-error row-full" role="alert">{githubError}</p>{/if}
</div>
