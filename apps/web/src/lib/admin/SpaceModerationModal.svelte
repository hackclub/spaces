<script>
  import { confirmAction } from '../confirm.svelte.js';
  import { errorMessage } from '../api/client.js';
  import * as moderationApi from '../api/moderation.js';
  import Modal from '../components/Modal.svelte';
  import { formatDateTime } from '../dates.js';
  import ModerationFiles from './ModerationFiles.svelte';
  import NotesPanel from './NotesPanel.svelte';
  import { asOneLine, LOCK_REASONS, wroteTheirOwn } from './lock-reasons.js';
  import { PersonNotes } from './person-notes.svelte.js';
  import { userData } from '../../stores/user.svelte.js';

  let { space = $bindable(), onchanged, onclose } = $props();

  const me = userData.user;
  const can = (permission) => Boolean(me?.is_superadmin || me?.permissions?.includes(permission));

  const notes = can('users.view') ? new PersonNotes(space.user_id, space.id) : null;
  notes?.load();

  let explored = $state(false);
  let accessReason = $state('');
  let access = $state(null);
  let opening = $state(false);
  let accessError = $state('');
  let lockReason = $state('');
  let unlockNote = $state('');
  let busy = $state('');
  let message = $state('');
  let error = $state('');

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
    /** @type {any} */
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
      },
    });
    if (done) message = data.message || 'Done.';
    return done;
  }

  async function setHackatimeExcluded(excluded) {
    if (await moderate('hackatime', 'hackatime-stats', { excluded })) {
      space = { ...space, hackatime_excluded: excluded };
      onchanged?.();
    }
  }

  async function pickReason(text) {
    if (wroteTheirOwn(lockReason)) {
      const replace = await confirmAction({
        title: 'Replace your reason with this one?',
        message: text,
        confirmLabel: 'Replace',
      });
      if (!replace) return;
    }
    lockReason = text;
    error = '';
  }

  async function lock() {
    const reason = asOneLine(lockReason);
    if (!reason) {
      error = 'Give a reason. The owner sees it on their dashboard.';
      return;
    }
    const locked = await confirmModeration(
      'lock',
      'lock',
      { reason },
      {
        title: `Lock ${space.name ?? space.type}?`,
        subtitle: `${space.type} space #${space.id} · owned by ${space.username}`,
        message:
          "It stops now and everyone in it is signed out. The owner can't start, delete or change it until it's unlocked, and sees your reason on their dashboard.",
        warning: space.running ? "It's running right now, so anything unsaved in it is lost." : '',
        confirmLabel: 'Lock space',
        busyLabel: 'Locking…',
      },
    );
    if (!locked) return;
    space = { ...space, running: false, locked_at: new Date().toISOString(), locked_reason: reason };
    lockReason = '';
    onchanged?.();
  }

  async function unlock() {
    const unlocked = await confirmModeration(
      'unlock',
      'unlock',
      { reason: unlockNote.trim() || null },
      {
        title: `Unlock ${space.name ?? space.type}?`,
        subtitle: `${space.type} space #${space.id} · owned by ${space.username}`,
        message: 'The owner gets it back and can start, change and delete it again.',
        confirmLabel: 'Unlock space',
        busyLabel: 'Unlocking…',
      },
    );
    if (!unlocked) return;
    space = { ...space, locked_at: null, locked_reason: null };
    unlockNote = '';
    onchanged?.();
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
    onclose?.();
  }
</script>

<Modal label="Moderate space {space.id}" size="lg" busy={busy !== '' || opening} onclose={close}>
  {#snippet title()}
    {space.name ?? space.type} <span class="muted">#{space.id}</span>
  {/snippet}
  {#snippet sub()}
    {space.type} · {space.username} ({space.email})
  {/snippet}

  <div class="badges">
    {#if space.locked_at}
      <span class="badge locked">Locked</span>
    {:else}
      <span class="badge">{space.running ? 'Running' : 'Stopped'}</span>
    {/if}
    <span class="badge">Sandbox {space.sandbox_name ?? '—'}</span>
  </div>
  <p class="note">
    Only people with moderation permissions can see this. Everything here is written to the admin log, and owners aren't
    told.
  </p>

  {#if can('moderation.lock')}
    <section>
      <h3>Lock</h3>
      {#if space.locked_at}
        <p class="note">
          Locked {formatDateTime(space.locked_at)}{space.locked_reason ? `: ${space.locked_reason}` : ''}
        </p>
        <div class="row">
          <input
            type="text"
            aria-label="Note for the log"
            placeholder="Note for the log (optional)"
            bind:value={unlockNote}
            maxlength="1000"
          />
          <button class="btn btn-secondary" disabled={busy !== ''} onclick={unlock}>
            {busy === 'unlock' ? 'Unlocking...' : 'Unlock'}
          </button>
        </div>
      {:else}
        <p class="note">
          Stops the space and signs everyone out of it. The owner can't start, delete or change it, and sees this reason
          on their dashboard.
        </p>
        <div class="row reasons">
          {#each LOCK_REASONS as { label, text } (label)}
            <button class="btn btn-secondary btn-sm" disabled={busy !== ''} onclick={() => pickReason(text)}>
              {label}
            </button>
          {/each}
        </div>
        <div class="row">
          <textarea
            rows="3"
            aria-label="Reason for locking"
            placeholder="Reason (the owner sees this)"
            bind:value={lockReason}
            maxlength="1000"></textarea>
          <button class="btn btn-warning" disabled={busy !== ''} onclick={lock}>
            {busy === 'lock' ? 'Locking...' : 'Lock space'}
          </button>
        </div>
      {/if}
    </section>
  {/if}

  {#if notes && !notes.hidden && (notes.items || notes.loadError)}
    <section>
      <h3>Notes about {space.username}</h3>
      <NotesPanel {notes} first={3} />
    </section>
  {/if}

  {#if me?.is_superadmin}
    <section>
      <h3>Hackatime stats</h3>
      {#if space.hackatime_excluded}
        <p class="note">This space's time is left out of the Hackatime tab. Hackatime itself still has it.</p>
        <button class="btn btn-secondary" disabled={busy !== ''} onclick={() => setHackatimeExcluded(false)}>
          {busy === 'hackatime' ? 'Saving...' : 'Count it again'}
        </button>
      {:else}
        <p class="note">
          Leave this space's time out of the Hackatime tab, for test spaces. Hackatime itself still keeps it.
        </p>
        <button class="btn btn-secondary" disabled={busy !== ''} onclick={() => setHackatimeExcluded(true)}>
          {busy === 'hackatime' ? 'Saving...' : 'Leave out of stats'}
        </button>
      {/if}
    </section>
  {/if}

  {#if can('moderation.files')}
    <ModerationFiles {space} bind:explored />
  {/if}

  {#if can('moderation.full_access')}
    <section>
      <h3>Full access</h3>
      <p class="note">
        Opens the space as if you were its owner, in a new tab. You can change anything, so use this only when the file
        explorer isn't enough. If the space is stopped or locked, only its app starts, for you, and it's stopped again
        when you close this window.
      </p>
      <div class="row">
        <input
          type="text"
          aria-label="Reason for full access"
          placeholder="Reason (for the log)"
          bind:value={accessReason}
          maxlength="1000"
        />
        <button class="btn btn-secondary" disabled={opening} onclick={fullAccess}>
          {opening ? 'Opening...' : 'Open space'}
        </button>
      </div>
      {#if opening}<p class="note">Starting the space if needed, this can take up to a minute...</p>{/if}
      {#if accessError}<p class="result error">{accessError}</p>{/if}
      {#if access}
        <p class="note login">
          Opened in a new tab. Each opening link works once, so press Open space again if you need another tab.
        </p>
        {#if access.credentials_removed}<p class="note">
            The owner's sign-ins were removed from this space before it opened. GitHub and Hackatime come back the next
            time the owner starts it. In a Slick space, they sign in to Slack again.
          </p>{/if}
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

  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0 0 4px;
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

  .reasons {
    margin-bottom: 8px;
  }

  input[type='text'],
  textarea {
    flex: 1;
    min-width: 200px;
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
