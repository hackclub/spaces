<script>
  import * as adminApi from '../api/admin.js';
  import { apiUrl, errorMessage } from '../api/client.js';
  import { formatDate, formatDateTime } from './helpers.js';

  /** @type {(7 | 30 | 90)[]} */
  const PERIODS = [7, 30, 90];
  const mcpUrl = new URL(apiUrl('/mcp'), globalThis.location?.origin ?? 'http://localhost').href;

  let tokens = $state(null);
  let name = $state('');
  /** @type {7 | 30 | 90} */
  let days = $state(30);
  let busy = $state('');
  let error = $state('');
  let created = $state(null);
  let copied = $state('');

  let command = $derived(
    created
      ? `claude mcp add --scope user --transport http spaces-admin ${mcpUrl} --header "Authorization: Bearer ${created.token}"`
      : '',
  );

  async function load() {
    try {
      tokens = (await adminApi.listMcpTokens()).data;
    } catch (err) {
      error = errorMessage(err, "Couldn't load your tokens.");
    }
  }

  $effect.pre(() => {
    load();
  });

  async function create() {
    busy = 'create';
    error = '';
    copied = '';
    try {
      created = (await adminApi.createMcpToken({ name: name.trim(), days })).data;
      name = '';
      await load();
    } catch (err) {
      error = errorMessage(err, "Couldn't create the token.");
    } finally {
      busy = '';
    }
  }

  async function revoke(token) {
    busy = `revoke-${token.id}`;
    error = '';
    try {
      await adminApi.revokeMcpToken(token.id);
      if (created?.id === token.id) created = null;
      await load();
    } catch (err) {
      error = errorMessage(err, "Couldn't revoke the token.");
    } finally {
      busy = '';
    }
  }

  async function copy(text, what) {
    try {
      await navigator.clipboard.writeText(text);
      copied = what;
    } catch {
      copied = '';
    }
  }
</script>

<div class="mcp">
  <h2>MCP access</h2>
  <p class="note">
    Tokens let Claude Code use the Spaces admin MCP as you. Each call has your permissions at that moment and is written
    to the admin log. Answers never include emails, sign-in links or secrets. Anyone with a token can act as you, so
    keep it private and revoke it when you're done.
  </p>

  <form
    class="row"
    onsubmit={(event) => {
      event.preventDefault();
      create();
    }}
  >
    <input bind:value={name} maxlength="100" placeholder="Laptop" aria-label="Token name" autocomplete="off" />
    <select bind:value={days} aria-label="Expires after">
      {#each PERIODS as period (period)}
        <option value={period}>{period} days</option>
      {/each}
    </select>
    <button class="btn btn-primary" type="submit" disabled={busy !== '' || !name.trim()}>
      {busy === 'create' ? 'Creating...' : 'Create token'}
    </button>
  </form>
  {#if error}<p class="result error" role="alert">{error}</p>{/if}

  {#if created}
    <div class="created" role="status">
      <p><strong>Copy this now. It won't be shown again.</strong></p>
      <code class="secret">{created.token}</code>
      <div class="row">
        <button class="btn btn-secondary btn-sm" onclick={() => copy(created.token, 'token')}>
          {copied === 'token' ? 'Copied' : 'Copy token'}
        </button>
        <button class="btn btn-secondary btn-sm" onclick={() => copy(command, 'command')}>
          {copied === 'command' ? 'Copied' : 'Copy Claude Code command'}
        </button>
        <button class="btn btn-link btn-sm" onclick={() => (created = null)}>Done</button>
      </div>
      <p class="note">
        Or add <code>{mcpUrl}</code> as an HTTP MCP server with the header <code>Authorization: Bearer</code> and the token.
      </p>
    </div>
  {/if}

  <h3>Your tokens</h3>
  {#if tokens === null}
    <p class="note">Loading...</p>
  {:else if tokens.length}
    <ul class="tokens">
      {#each tokens as token (token.id)}
        <li>
          <span>
            {token.name}
            <span class="meta">
              Created {formatDate(token.created_at)} · expires {formatDate(token.expires_at)} · last used {formatDateTime(
                token.last_used_at,
                'never',
              )}
            </span>
          </span>
          <button class="btn btn-secondary btn-sm" disabled={busy !== ''} onclick={() => revoke(token)}>
            {busy === `revoke-${token.id}` ? 'Revoking...' : 'Revoke'}
          </button>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="note">You have no tokens.</p>
  {/if}
</div>

<style>
  .mcp {
    max-width: 680px;
  }

  h2 {
    margin: 0 0 6px 0;
    font-size: var(--font-size-xl);
  }

  h3 {
    margin: 24px 0 8px 0;
    font-size: var(--font-size-md);
    color: var(--ui-text-muted);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 12px;
  }

  input {
    flex: 1 1 220px;
    min-width: 0;
  }

  .created {
    margin-top: 16px;
    padding: 12px;
    border: 1px solid var(--ui-border);
    border-radius: 8px;
    background-color: var(--ui-surface-alt);
  }

  .created p {
    margin: 0 0 8px 0;
  }

  .secret {
    display: block;
    padding: 8px;
    word-break: break-all;
    user-select: all;
  }

  .tokens {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
  }

  .tokens li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    font-size: var(--font-size-md);
    padding: 8px 0;
    border-bottom: 1px solid var(--ui-border-soft);
  }

  .meta {
    display: block;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  .note {
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
    margin: 4px 0;
  }

  .result {
    margin: 12px 0 0 0;
    font-size: var(--font-size-sm);
  }

  .result.error {
    color: var(--ui-danger);
  }
</style>
