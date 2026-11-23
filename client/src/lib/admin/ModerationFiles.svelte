<script>
  import { errorMessage } from '../api/client.js';
  import * as moderationApi from '../api/moderation.js';

  export let space;
  export let explored = false;

  const SHORTCUTS = [
    { label: 'Workspace', path: '/vercel/sandbox' }
  ];

  let explorer = null;
  let pathInput = '/vercel/sandbox';
  let filesLoading = false;
  let filesError = '';
  let preview = null;

  async function browse(dir) {
    filesLoading = true;
    filesError = '';
    preview = null;
    explored = true;
    try {
      explorer = (await moderationApi.listFiles(space.id, dir)).data;
      pathInput = explorer.path;
    } catch (err) {
      filesError = errorMessage(err, "Couldn't list that folder.");
    } finally {
      filesLoading = false;
    }
  }

  const childPath = (name) => `${explorer.path === '/' ? '' : explorer.path}/${name}`;

  async function openFile(file) {
    filesLoading = true;
    filesError = '';
    try {
      preview = (await moderationApi.readFile(space.id, file)).data;
    } catch (err) {
      filesError = errorMessage(err, "Couldn't open that file.");
    } finally {
      filesLoading = false;
    }
  }

  async function download(file) {
    filesError = '';
    try {
      const url = URL.createObjectURL(await moderationApi.downloadFile(space.id, file));
      const link = document.createElement('a');
      link.href = url;
      link.download = file.split('/').pop() || 'file';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      filesError = errorMessage(err, "Couldn't download that file.");
    }
  }

  function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }
</script>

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
        <button class="file-row" on:click={() => browse(explorer.parent)}><span><svg class="icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>..</span><span></span></button>
      {/if}
      {#each explorer.entries as entry (entry.name)}
        {#if entry.type === 'folder'}
          <button class="file-row" on:click={() => browse(childPath(entry.name))}><span><svg class="icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>{entry.name}</span><span class="muted">{new Date(entry.modified).toLocaleDateString()}</span></button>
        {:else}
          <div class="file-row">
            <button class="file-name" on:click={() => openFile(childPath(entry.name))}>{#if entry.type === 'link'}<svg class="icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></svg>{:else}<svg class="icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>{/if}{entry.name}</button>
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
  .link:active:not(:disabled) {
    transform: translateY(1px);
  }

  .btn:focus-visible,
  .link:focus-visible {
    outline: 2px solid var(--blue);
    outline-offset: 2px;
  }

  .btn:disabled,
  .link:disabled {
    opacity: 0.6;
    cursor: not-allowed;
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
    font-size: var(--font-size-sm);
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

  .icon {
    flex-shrink: 0;
    margin-right: 6px;
    vertical-align: -3px;
    color: var(--ui-text-muted);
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
    font-size: var(--font-size-sm);
    word-break: break-all;
  }

  pre {
    margin: 0;
    padding: 10px;
    max-height: 360px;
    overflow: auto;
    font-size: var(--font-size-xs);
    white-space: pre-wrap;
    word-break: break-word;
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
