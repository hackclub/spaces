<script>
  import { onMount } from 'svelte';
  import { errorMessage } from '../api/client.js';
  import * as usersApi from '../api/users.js';
  import { formatDate } from '../dates.js';

  let { user = null } = $props();

  const LOGIN_METHODS = {
    hackclub: 'Hack Club',
    email: 'an email code',
    event: 'an event code',
    password: 'a club password',
  };

  let sessions = $state([]);
  let sessionsLoading = $state(true);
  let sessionsError = $state('');
  let sessionsMessage = $state('');
  let endingSession = $state(null);
  let otherSessions = $derived(sessions.filter((session) => !session.current));

  async function loadSessions() {
    try {
      sessions = (await usersApi.listSessions()).data;
    } catch (err) {
      console.error(err);
      sessionsError = "Couldn't load where you're signed in.";
    }
    sessionsLoading = false;
  }

  async function endSession(id) {
    sessionsError = '';
    sessionsMessage = '';
    endingSession = id;
    try {
      await usersApi.endSession(id);
      sessions = sessions.filter((session) => session.id !== id);
      sessionsMessage = 'Signed out.';
    } catch (err) {
      sessionsError = errorMessage(err, "Couldn't sign that session out.");
    }
    endingSession = null;
  }

  async function endOtherSessions() {
    sessionsError = '';
    sessionsMessage = '';
    endingSession = 'others';
    try {
      const data = await usersApi.endOtherSessions();
      sessions = sessions.filter((session) => session.current);
      const { ended, mcp_tokens: tokens } = data.data;
      const revoked = tokens ? ` and revoked ${tokens} MCP token${tokens === 1 ? '' : 's'}` : '';
      sessionsMessage = `Signed out ${ended} other session${ended === 1 ? '' : 's'}${revoked}.`;
    } catch (err) {
      sessionsError = errorMessage(err, "Couldn't sign out your other sessions.");
    }
    endingSession = null;
  }

  onMount(loadSessions);
</script>

<section class="settings-section" aria-labelledby="sessions-heading">
  <div class="section-intro">
    <h2 id="sessions-heading">Sessions</h2>
    <p>Everywhere you're signed in to Spaces. Each sign-in lasts a week. If you don't recognise one, sign it out.</p>
    {#if user?.is_admin}<p>Signing out everywhere else also revokes your MCP tokens.</p>{/if}
  </div>

  <div class="settings-panel">
    {#if sessionsLoading}
      <div class="row"><p class="row-detail row-full">Loading…</p></div>
    {:else}
      {#each sessions as session (session.id)}
        <div class="row">
          <div class="row-text">
            <div class="row-title">
              {session.device || 'Unknown device'}
              {#if session.current}<span class="badge status-verified">This device</span>{/if}
            </div>
            <p class="row-detail">
              {#if session.method}Signed in with {LOGIN_METHODS[session.method] || session.method} ·
              {/if}{formatDate(session.created_at)} · ends {formatDate(session.expires_at)}
            </p>
          </div>
          {#if !session.current}
            <div class="row-actions">
              <button
                class="btn btn-quiet-danger"
                onclick={() => endSession(session.id)}
                disabled={endingSession !== null}
              >
                {endingSession === session.id ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          {/if}
        </div>
      {/each}
    {/if}
    {#if sessionsError || sessionsMessage || otherSessions.length}
      <div class="panel-footer">
        <div class="footer-status">
          {#if sessionsMessage}<span class="text-success" role="status">{sessionsMessage}</span>{/if}
          {#if sessionsError}<span class="text-error" role="alert">{sessionsError}</span>{/if}
        </div>
        {#if otherSessions.length}
          <button class="btn btn-secondary" onclick={endOtherSessions} disabled={endingSession !== null}>
            {endingSession === 'others' ? 'Signing out…' : 'Sign out everywhere else'}
          </button>
        {/if}
      </div>
    {/if}
  </div>
</section>
