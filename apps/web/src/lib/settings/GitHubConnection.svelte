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
      'GitHub connected. Spaces you create with "Sign this space in to GitHub" turned on can clone and push to the repositories you chose.',
    installed: 'Repository access updated on GitHub.',
    requested:
      "GitHub sent your request to the organization's owners. Their repositories show up here once they approve it.",
  };

  const PREVIEW_COUNT = 5;

  const errorCode = untrack(() => params.get('github_error'));
  let githubMessage = $state(untrack(() => GITHUB_MESSAGES[params.get('github')]) || '');
  let githubError = $state(errorCode ? GITHUB_ERRORS[errorCode] || GITHUB_ERRORS.failed : '');
  let githubLoading = $state(false);
  let access = $state(null);
  let accessLoading = $state(false);
  let accessFor = $state('');

  async function loadAccess(login) {
    accessFor = login;
    accessLoading = true;
    try {
      const data = await oauthApi.githubAccess();
      access = data.data || null;
    } catch (err) {
      console.error(err);
      access = null;
    }
    accessLoading = false;
  }

  const repoCount = (installation) => installation.repository_count ?? installation.repositories.length;

  const installationLabel = (installation) => {
    if (installation.all_repositories) return 'All repositories';
    const count = repoCount(installation);
    return count === 1 ? '1 repository' : `${count} repositories`;
  };

  const repoPreview = (installation) => {
    const shown = installation.repositories
      .slice(0, PREVIEW_COUNT)
      .map((name) => name.split('/').slice(1).join('/') || name);
    const more = repoCount(installation) - shown.length;
    return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(', ');
  };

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
        ? `Your spaces lose access to your repos right away, so they can't clone or push as @${user.github_username} anymore. The Spaces app stays installed on GitHub until you uninstall it there. You can connect again any time.`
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
  $effect.pre(() => {
    if (!isGithubLinked) {
      access = null;
      accessFor = '';
    }
  });
  $effect.pre(() => {
    if (isGithubLinked && accessFor !== user.github_username) loadAccess(user.github_username);
  });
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
          turned on can clone and push to the repositories below.
        {:else if needsReconnect}
          Your GitHub connection expired or was revoked. Reconnect it so your spaces can use your repositories again.
        {:else if user.github_available}
          Connect it, then choose which repositories your VS Code, Godot and Ren'Py spaces can clone and push to,
          private ones too.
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

  {#if isGithubLinked}
    <div class="github-access row-full" aria-live="polite">
      <h3 class="access-title">Repositories the Spaces app can reach</h3>
      {#if accessLoading && !access}
        <p class="access-note">Checking GitHub…</p>
      {:else if !access || !access.installations}
        <p class="access-note">Couldn't check which repositories the Spaces app can reach. Try again later.</p>
      {:else if !access.installations.length}
        <p class="access-note">The Spaces app isn't installed on any of your repositories yet.</p>
        <a class="btn btn-secondary access-action" href={access.install_url}>Choose repositories on GitHub</a>
      {:else}
        <ul class="access-list">
          {#each access.installations as installation (installation.id)}
            <li class="access-item">
              <div class="access-text">
                <span class="access-head">
                  <span class="access-account">@{installation.account}</span>
                  <span class="access-scope">{installationLabel(installation)}</span>
                </span>
                {#if !installation.all_repositories && installation.repositories.length}
                  <span class="access-repos">{repoPreview(installation)}</span>
                {/if}
              </div>
              {#if installation.manage_url}
                <a class="access-link" href={installation.manage_url}>Change on GitHub</a>
              {/if}
            </li>
          {/each}
        </ul>
        <a class="access-link" href={access.install_url}>Add another account or organization</a>
      {/if}
      <p class="access-note">
        Spaces can't push changes to files in <code>.github/workflows</code>, because the Spaces app doesn't ask for
        permission to edit GitHub Actions workflows.
      </p>
    </div>
  {/if}

  {#if githubMessage}<p class="notice notice-success row-full" role="status">{githubMessage}</p>{/if}
  {#if githubError}<p class="notice notice-error row-full" role="alert">{githubError}</p>{/if}
</div>

<style>
  .github-access {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding: 14px 16px;
    border: 1px solid var(--ui-border-soft);
    border-radius: 8px;
    background: var(--ui-surface-alt);
  }

  .access-title {
    margin: 0;
    font-size: var(--font-size-md);
    font-weight: 700;
  }

  .access-note {
    margin: 0;
    font-size: var(--font-size-md);
    line-height: 1.5;
    color: var(--ui-text-secondary);
  }

  .access-note code {
    font-size: var(--font-size-sm);
  }

  .access-list {
    align-self: stretch;
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .access-item {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline;
    gap: 4px 16px;
  }

  .access-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    font-size: var(--font-size-md);
  }

  .access-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 8px;
  }

  .access-account {
    font-weight: 700;
    color: var(--ui-text);
  }

  .access-scope {
    color: var(--ui-text-secondary);
  }

  .access-repos {
    color: var(--ui-text-secondary);
    overflow-wrap: anywhere;
  }

  .access-link {
    font-size: var(--font-size-md);
    font-weight: 700;
    color: var(--ui-text);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .access-action {
    text-decoration: none;
  }
</style>
