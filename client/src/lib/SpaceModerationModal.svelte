<script>
  import { createEventDispatcher } from 'svelte';
  import { API_BASE } from '../config.js';
  import { confirmAction, requestOrThrow } from './confirm.js';
  import { userData } from '../stores/user.svelte';

  export let space;

  const me = userData.user;
  const can = (permission) => Boolean(me?.is_superadmin || me?.permissions?.includes(permission));

  const dispatch = createEventDispatcher();

  const SHORTCUTS = [
    { label: 'Workspace', path: '/vercel/sandbox' }
  ];

  let explorer = null;
  let explored = false;
  let pathInput = '/vercel/sandbox';
  let filesLoading = false;
  let filesError = '';
  let preview = null;
  let accessReason = '';
  let access = null;
  let opening = false;
  let accessError = '';
  let lockReason = '';
  let unlockNote = '';
  let busy = '';
  let message = '';
  let error = '';

  function moderateRequest(path, body = {}) {
    return requestOrThrow(`${API_BASE}/admin/moderation/spaces/${space.id}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }, 'Something went wrong.');
  }

  async function moderate(name, path, body = {}) {
    busy = name;
    message = '';
    error = '';
    try {
      const data = await moderateRequest(path, body);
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
          data = await moderateRequest(path, body);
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

  async function post(path, body) {
    return fetch(`${API_BASE}/admin/moderation/spaces/${space.id}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body)
    });
  }

  async function browse(dir) {
    filesLoading = true;
    filesError = '';
    preview = null;
    explored = true;
    try {
      const response = await post('files', { path: dir });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        filesError = data.message || "Couldn't list that folder.";
        return;
      }
      explorer = data.data;
      pathInput = explorer.path;
    } catch (err) {
      filesError = 'Network error. Please try again.';
    } finally {
      filesLoading = false;
    }
  }

  const childPath = (name) => `${explorer.path === '/' ? '' : explorer.path}/${name}`;

  async function openFile(file) {
    filesLoading = true;
    filesError = '';
    try {
      const response = await post('file', { path: file });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        filesError = data.message || "Couldn't open that file.";
        return;
      }
      preview = data.data;
    } catch (err) {
      filesError = 'Network error. Please try again.';
    } finally {
      filesLoading = false;
    }
  }

  async function download(file) {
    filesError = '';
    try {
      const response = await post('file', { path: file, download: true });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        filesError = data.message || "Couldn't download that file.";
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = file.split('/').pop() || 'file';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      filesError = 'Network error. Please try again.';
    }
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
      const response = await post('full-access', { reason: accessReason.trim() });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        accessError = data.message || "Couldn't open the space.";
        tab?.close();
        return;
      }
      access = data.data;
      explored = true;
      if (tab) {
        tab.opener = null;
        tab.location.href = access.open_url;
      } else {
        window.location.href = access.open_url;
      }
    } catch (err) {
      accessError = 'Network error. Please try again.';
      tab?.close();
    } finally {
      opening = false;
    }
  }

  function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  function close() {
    if (explored && !space.running) {
      post('release', {}).catch(() => {});
    }
    dispatch('close');
  }
</script>

<svelte:window on:keydown={(e) => e.key === 'Escape' && close()} />

<div class="overlay" role="presentation" on:click|self={close}>
  <div class="modal" role="dialog" aria-modal="true" aria-label="Moderate space {space.id}">
    <div class="modal-header">
      <div>
        <h2>{space.name ?? space.type} <span class="muted">#{space.id}</span></h2>
        <p class="sub">{space.type} · {space.username} ({space.email})</p>
      </div>
      <button class="close-btn" on:click={close} aria-label="Close">×</button>
    </div>

    <div class="badges">
      {#if space.locked_at}
        <span class="badge locked">Locked</span>
      {:else}
        <span class="badge">{space.running ? 'Running' : 'Stopped'}</span>
      {/if}
      <span class="badge">Sandbox {space.container_id ?? '—'}</span>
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
    <section>
      <h3>Files</h3>
      {#if !explorer}
        <p class="note">Browse and download this space's files without opening it. A stopped space wakes up for this and is stopped again when you close this window.</p>
      {/if}
      <div class="row">
        {#each SHORTCUTS as shortcut}
          <button class="btn" disabled={filesLoading} on:click={() => browse(shortcut.path)}>{shortcut.label}</button>
        {/each}
      </div>
      <form class="row path-row" on:submit|preventDefault={() => browse(pathInput)}>
        <input type="text" bind:value={pathInput} aria-label="Folder path" />
        <button class="btn" type="submit" disabled={filesLoading}>Go</button>
      </form>
      {#if filesLoading}
        <p class="note">{explorer ? 'Loading...' : 'Waking the space up, this can take a few seconds...'}</p>
      {/if}
      {#if filesError}<p class="result error">{filesError}</p>{/if}
      {#if explorer}
        <div class="files">
          {#if explorer.parent}
            <button class="file-row" on:click={() => browse(explorer.parent)}><span>📁 ..</span><span></span></button>
          {/if}
          {#each explorer.entries as entry (entry.name)}
            {#if entry.type === 'folder'}
              <button class="file-row" on:click={() => browse(childPath(entry.name))}><span>📁 {entry.name}</span><span class="muted">{new Date(entry.modified).toLocaleDateString()}</span></button>
            {:else}
              <div class="file-row">
                <button class="file-name" on:click={() => openFile(childPath(entry.name))}>{entry.type === 'link' ? '🔗' : '📄'} {entry.name}</button>
                <span class="muted">{formatSize(entry.size)} · {new Date(entry.modified).toLocaleDateString()}
                  <button class="link" on:click={() => download(childPath(entry.name))}>Download</button>
                </span>
              </div>
            {/if}
          {:else}
            <p class="note">This folder is empty.</p>
          {/each}
        </div>
      {/if}
      {#if preview}
        <div class="preview">
          <div class="preview-head">
            <strong>{preview.path}</strong>
            <span>
              <button class="link" on:click={() => download(preview.path)}>Download</button>
              <button class="link" on:click={() => (preview = null)}>Close</button>
            </span>
          </div>
          {#if preview.binary}
            <p class="note">Not a text file ({formatSize(preview.size)}). Download it to look inside.</p>
          {:else}
            <pre>{preview.text}</pre>
          {/if}
        </div>
      {/if}
    </section>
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
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.4);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    z-index: 1000;
  }

  .modal {
    background: var(--ui-surface);
    color: var(--ui-text);
    border-radius: 8px;
    padding: 20px;
    width: 100%;
    max-width: 720px;
    max-height: 90vh;
    overflow-y: auto;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
  }

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
  }

  h2 {
    margin: 0;
    font-size: 20px;
  }

  h3 {
    margin: 0 0 8px 0;
    font-size: 14px;
    color: var(--ui-text-muted);
  }

  .muted {
    color: var(--ui-text-muted);
    font-weight: normal;
  }

  .sub {
    margin: 4px 0 0 0;
    font-size: 13px;
    color: var(--ui-text-muted);
    word-break: break-all;
  }

  .btn,
  .lock-btn,
  .close-btn,
  .link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 18px;
    border: 2px solid transparent;
    border-radius: 10px;
    font-family: Phantom Sans, sans-serif;
    font-size: 15px;
    font-weight: bold;
    line-height: 1.2;
    white-space: nowrap;
    cursor: pointer;
    text-decoration: none;
    transition: background 0.15s ease-in-out, border-color 0.15s ease-in-out, color 0.15s ease-in-out, transform 0.1s ease-in-out;
    -webkit-tap-highlight-color: transparent;
  }

  .btn:active:not(:disabled),
  .lock-btn:active:not(:disabled),
  .close-btn:active:not(:disabled),
  .link:active:not(:disabled) {
    transform: translateY(1px);
  }

  .btn:focus-visible,
  .lock-btn:focus-visible,
  .close-btn:focus-visible,
  .link:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .btn:disabled,
  .lock-btn:disabled,
  .close-btn:disabled,
  .link:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .close-btn {
    width: 40px;
    height: 40px;
    min-height: 40px;
    padding: 0;
    flex-shrink: 0;
    background: transparent;
    border-color: transparent;
    color: var(--ui-text-muted);
    font-size: 24px;
    line-height: 1;
  }

  .close-btn:hover:not(:disabled) {
    background: var(--ui-hover);
    color: var(--ui-text);
  }

  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 14px 0 4px;
  }

  .badge {
    font-size: 12px;
    padding: 3px 8px;
    border-radius: 4px;
    background: var(--ui-surface-alt);
  }

  .badge.locked {
    background: #e67e22;
    color: #fff;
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

  .path-row {
    margin-top: 8px;
  }

  .files {
    margin-top: 10px;
    border: 1px solid var(--ui-border-soft);
    border-radius: 6px;
    max-height: 320px;
    overflow-y: auto;
  }

  .file-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 6px 10px;
    background: none;
    border: none;
    border-bottom: 1px solid var(--ui-border-soft);
    font: inherit;
    font-size: 13px;
    text-align: left;
    color: inherit;
  }

  button.file-row {
    cursor: pointer;
  }

  button.file-row:hover,
  .file-name:hover {
    background: var(--ui-surface-alt);
  }

  .file-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 0;
    background: none;
    border: none;
    font: inherit;
    text-align: left;
    color: inherit;
    cursor: pointer;
  }

  .link {
    padding: 0 12px;
    background: transparent;
    border-color: transparent;
    color: var(--ui-accent);
    min-height: 32px;
    margin-left: 8px;
    font-size: 14px;
    border-radius: 8px;
  }

  .link:hover:not(:disabled) {
    background: var(--ui-hover);
  }

  .preview {
    margin-top: 12px;
    border: 1px solid var(--ui-border-soft);
    border-radius: 6px;
  }

  .preview-head {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--ui-border-soft);
    font-size: 13px;
    word-break: break-all;
  }

  pre {
    margin: 0;
    padding: 10px;
    max-height: 360px;
    overflow: auto;
    font-size: 12px;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .note {
    font-size: 13px;
    color: var(--ui-text-muted);
    margin: 8px 0;
  }

  .result {
    margin: 16px 0 0 0;
    font-size: 13px;
    color: var(--ui-success);
  }

  .result.error {
    color: var(--ui-danger);
  }
</style>
