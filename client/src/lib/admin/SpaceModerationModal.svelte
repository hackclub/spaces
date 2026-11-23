<script>
  import { createEventDispatcher } from 'svelte';
  import { confirmAction } from '../confirm.js';
  import { errorMessage } from '../api/client.js';
  import * as moderationApi from '../api/moderation.js';
  import Modal from '../components/Modal.svelte';
  import ModerationFiles from './ModerationFiles.svelte';
  import { userData } from '../../stores/user.svelte';

  export let space;

  const me = userData.user;
  const can = (permission) => Boolean(me?.is_superadmin || me?.permissions?.includes(permission));

  const dispatch = createEventDispatcher();

  let explored = false;
  let accessReason = '';
  let access = null;
  let opening = false;
  let accessError = '';
  let lockReason = '';
  let unlockNote = '';
  let busy = '';
  let message = '';
  let error = '';

  async function moderate(name, path, body = {}) {
    busy = name;
    message = '';
    error = '';
    try {
      const data = await moderationApi.moderate(space.id, path, body);
      message = data.message || 'Done.';
      return data;
    } catch (err) {
      error = err.message;
      return null;
    } finally {
      busy = '';
    }
  }

  async function confirmModeration(name, path, body, prompt) {
    message = '';
    error = '';
    let data;
    const done = await confirmAction({
      ...prompt,
      action: async () => {
        busy = name;
        try {
          data = await moderationApi.moderate(space.id, path, body);
        } finally {
          busy = '';
        }
      }
    });
    if (done) message = data.message || 'Done.';
    return done;
  }

  async function setHackatimeExcluded(excluded) {
    if (await moderate('hackatime', 'hackatime-stats', { excluded })) {
      space = { ...space, hackatime_excluded: excluded };
      dispatch('changed');
    }
  }

  async function lock() {
    const reason = lockReason.trim();
    if (!reason) {
      error = 'Give a reason. The owner sees it on their dashboard.';
      return;
    }
    const locked = await confirmModeration('lock', 'lock', { reason }, {
      title: `Lock ${space.name ?? space.type}?`,
      subtitle: `${space.type} space #${space.id} · owned by ${space.username}`,
      message: "It stops now and everyone in it is signed out. The owner can't start, delete or change it until it's unlocked, and sees your reason on their dashboard.",
      warning: space.running ? "It's running right now, so anything unsaved in it is lost." : '',
      confirmLabel: 'Lock space',
      busyLabel: 'Locking…'
    });
    if (!locked) return;
    space = { ...space, running: false, locked_at: new Date().toISOString(), locked_reason: reason };
    lockReason = '';
    dispatch('changed');
  }

  async function unlock() {
    const unlocked = await confirmModeration('unlock', 'unlock', { reason: unlockNote.trim() || null }, {
      title: `Unlock ${space.name ?? space.type}?`,
      subtitle: `${space.type} space #${space.id} · owned by ${space.username}`,
      message: 'The owner gets it back and can start, change and delete it again.',
      confirmLabel: 'Unlock space',
      busyLabel: 'Unlocking…'
    });
    if (!unlocked) return;
    space = { ...space, locked_at: null, locked_reason: null };
    unlockNote = '';
    dispatch('changed');
  }

  async function fullAccess() {
    accessError = '';
    if (!accessReason.trim()) {
      accessError = 'Give a reason for the log.';
      return;
    }
    const tab = window.open('', '_blank');
    opening = true;
    try {
      access = (await moderationApi.openFullAccess(space.id, accessReason.trim())).data;
      explored = true;
      if (tab) {
        tab.opener = null;
        tab.location.href = access.open_url;
      } else {
        window.location.href = access.open_url;
      }
    } catch (err) {
      accessError = errorMessage(err, "Couldn't open the space.");
      tab?.close();
    } finally {
      opening = false;
    }
  }

  function close() {
    if (explored && !space.running) {
      moderationApi.release(space.id).catch(() => {});
    }
    dispatch('close');
  }
</script>

<Modal label="Moderate space {space.id}" wide on:close={close}>
  <svelte:fragment slot="title">{space.name ?? space.type} <span class="muted">#{space.id}</span></svelte:fragment>
  <svelte:fragment slot="sub">{space.type} · {space.username} ({space.email})</svelte:fragment>

  <div class="badges">
    {#if space.locked_at}
      <span class="badge locked">Locked</span>
    {:else}
      <span class="badge">{space.running ? 'Running' : 'Stopped'}</span>
    {/if}
    <span class="badge">Sandbox {space.sandbox_name ?? '—'}</span>
  </div>
  <p class="note">Only people with moderation permissions can see this. Everything here is written to the admin log, and owners aren't told.</p>

  {#if can('moderation.lock')}
  <section>
    <h3>Lock</h3>
    {#if space.locked_at}
      <p class="note">Locked {new Date(space.locked_at).toLocaleString()}{space.locked_reason ? `: ${space.locked_reason}` : ''}</p>
      <div class="row">
        <input type="text" placeholder="Note for the log (optional)" bind:value={unlockNote} maxlength="1000" />
        <button class="btn" disabled={busy !== ''} on:click={unlock}>{busy === 'unlock' ? 'Unlocking...' : 'Unlock'}</button>
      </div>
    {:else}
      <p class="note">Stops the space and signs everyone out of it. The owner can't start, delete or change it, and sees this reason on their dashboard.</p>
      <div class="row">
        <input type="text" placeholder="Reason (the owner sees this)" bind:value={lockReason} maxlength="1000" />
        <button class="lock-btn" disabled={busy !== ''} on:click={lock}>{busy === 'lock' ? 'Locking...' : 'Lock space'}</button>
      </div>
    {/if}
  </section>
  {/if}

  {#if me?.is_superadmin}
  <section>
    <h3>Hackatime stats</h3>
    {#if space.hackatime_excluded}
      <p class="note">This space's time is left out of the Hackatime tab. Hackatime itself still has it.</p>
      <button class="btn" disabled={busy !== ''} on:click={() => setHackatimeExcluded(false)}>{busy === 'hackatime' ? 'Saving...' : 'Count it again'}</button>
    {:else}
      <p class="note">Leave this space's time out of the Hackatime tab, for test spaces. Hackatime itself still keeps it.</p>
      <button class="btn" disabled={busy !== ''} on:click={() => setHackatimeExcluded(true)}>{busy === 'hackatime' ? 'Saving...' : 'Leave out of stats'}</button>
    {/if}
  </section>
  {/if}

  {#if can('moderation.files')}
  <ModerationFiles {space} bind:explored />
  {/if}

  {#if can('moderation.full_access')}
  <section>
    <h3>Full access</h3>
    <p class="note">Opens the space as if you were its owner, in a new tab. You can change anything, so use this only when the file explorer isn't enough. If the space is stopped or locked, only its app starts, for you, and it's stopped again when you close this window.</p>
    <div class="row">
      <input type="text" placeholder="Reason (for the log)" bind:value={accessReason} maxlength="1000" />
      <button class="btn" disabled={opening} on:click={fullAccess}>{opening ? 'Opening...' : 'Open space'}</button>
    </div>
    {#if opening}<p class="note">Starting the space if needed, this can take up to a minute...</p>{/if}
    {#if accessError}<p class="result error">{accessError}</p>{/if}
    {#if access}
      <p class="note login">Opened in a new tab. Each opening link works once, so press Open space again if you need another tab.</p>
      {#if access.credentials_removed}<p class="note">The owner's GitHub and Hackatime sign-ins were removed from this space before it opened. They come back the next time the owner starts it.</p>{/if}
    {/if}
  </section>
  {/if}

  {#if message}<p class="result">{message}</p>{/if}
  {#if error}<p class="result error">{error}</p>{/if}
</Modal>

<style>
  h3 {
    margin: 0 0 8px 0;
    font-size: var(--font-size-md);
    color: var(--ui-text-muted);
  }

  .muted {
    color: var(--ui-text-muted);
    font-weight: normal;
  }

  .btn,
  .lock-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 18px;
    border: 2px solid transparent;
    border-radius: 10px;
    font-family: Phantom Sans, sans-serif;
    font-size: var(--font-size-base);
    font-weight: bold;
    line-height: 1.2;
    white-space: nowrap;
    cursor: pointer;
    text-decoration: none;
    transition: background 0.15s ease-in-out, border-color 0.15s ease-in-out, color 0.15s ease-in-out, transform 0.1s ease-in-out;
    -webkit-tap-highlight-color: transparent;
  }

  .btn:active:not(:disabled),
  .lock-btn:active:not(:disabled) {
    transform: translateY(1px);
  }

  .btn:focus-visible,
  .lock-btn:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .btn:disabled,
  .lock-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 14px 0 4px;
  }

  .badge {
    font-size: var(--font-size-xs);
    padding: 3px 8px;
    border-radius: 4px;
    background: var(--ui-surface-alt);
  }

  .badge.locked {
    background: var(--btn-orange);
    color: var(--on-orange);
  }

  section {
    margin-top: 18px;
    border-top: 1px solid var(--ui-border-soft);
    padding-top: 14px;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }

  input[type="text"] {
    flex: 1;
    min-width: 200px;
    padding: 6px 8px;
    border: 1px solid var(--ui-border);
    border-radius: 4px;
  }

  .btn {
    background: transparent;
    border-color: var(--ui-border);
    color: var(--ui-text);
  }

  .btn:hover:not(:disabled) {
    background: var(--ui-hover);
  }

  .lock-btn {
    background: var(--btn-orange);
    border-color: transparent;
    color: var(--on-orange);
  }

  .lock-btn:hover:not(:disabled) {
    background: var(--btn-orange-hover);
  }

  .note {
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
    margin: 8px 0;
  }

  .result {
    margin: 16px 0 0 0;
    font-size: var(--font-size-sm);
    color: var(--ui-success);
  }

  .result.error {
    color: var(--ui-danger);
  }
</style>
