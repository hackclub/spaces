<script>
  import { tick } from 'svelte';
  import { confirmAction } from '../confirm.svelte.js';
  import { formatDateTime } from '../dates.js';

  /** @type {{ notes: import('./person-notes.svelte.js').PersonNotes, first?: number }} */
  let { notes, first = Infinity } = $props();
  const uid = $props.id();
  const errorId = `note-error-${uid}`;

  let panel = $state();
  let everything = $state(false);
  let items = $derived(notes.items ?? []);
  let shown = $derived(everything ? items : items.slice(0, first));

  const authorOf = (note) => note.author ?? 'Deleted user';
  const spaceOf = ({ space }) => [space.name ?? space.type, `#${space.id}`].filter(Boolean).join(' ');

  async function remove(note) {
    const removed = await confirmAction({
      icon: 'trash',
      title: 'Delete this note?',
      subtitle: `${authorOf(note)} · ${formatDateTime(note.created_at)}`,
      message: "This can't be undone.",
      confirmLabel: 'Delete note',
      busyLabel: 'Deleting…',
      action: () => notes.remove(note),
    });
    if (!removed) return;
    await tick();
    panel?.focus();
  }
</script>

<div class="notes" bind:this={panel} tabindex="-1">
  {#if notes.loadError}
    <p class="error" role="alert">{notes.loadError}</p>
    <button class="btn btn-secondary" onclick={() => notes.load()}>Try again</button>
  {:else if notes.items}
    <form
      onsubmit={(event) => {
        event.preventDefault();
        notes.add();
      }}
    >
      <textarea
        rows="3"
        aria-label="Note"
        aria-invalid={notes.addError ? 'true' : undefined}
        aria-describedby={notes.addError ? errorId : undefined}
        placeholder="Note (only staff see this)"
        bind:value={notes.draft}></textarea>
      <div class="send">
        <button class="btn btn-secondary" disabled={notes.adding}>{notes.adding ? 'Adding...' : 'Add note'}</button>
        {#if notes.addError}<p class="error" id={errorId} role="alert">{notes.addError}</p>{/if}
      </div>
    </form>

    {#if shown.length > 0}
      <ul>
        {#each shown as note (note.id)}
          <li>
            <div class="head">
              <p class="about">
                <strong>{authorOf(note)}</strong>
                {#if note.space}<span>about {spaceOf(note)}</span>{/if}
                <span class="time">{formatDateTime(note.created_at)}</span>
              </p>
              {#if note.can_delete}
                <button
                  class="btn btn-quiet btn-sm"
                  aria-label="Delete the note from {authorOf(note)}, {formatDateTime(note.created_at)}"
                  onclick={() => remove(note)}
                >
                  Delete
                </button>
              {/if}
            </div>
            <p class="text">{note.text}</p>
          </li>
        {/each}
      </ul>
      {#if shown.length < items.length}
        <button class="btn btn-quiet" onclick={() => (everything = true)}>Show all {items.length}</button>
      {/if}
    {/if}
  {/if}
</div>

<style>
  .notes:focus {
    outline: none;
  }

  textarea {
    display: block;
    width: 100%;
    resize: vertical;
  }

  .send {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    margin-top: 8px;
  }

  .error {
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--ui-danger);
  }

  .error + .btn {
    margin-top: 8px;
  }

  ul {
    margin: 14px 0 0;
    padding: 0;
    list-style: none;
  }

  li {
    padding: 10px 0;
    border-top: 1px solid var(--ui-border-soft);
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 32px;
  }

  .about {
    display: flex;
    flex-wrap: wrap;
    column-gap: 6px;
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--ui-text-secondary);
    overflow-wrap: anywhere;
  }

  .about strong {
    color: var(--ui-text);
  }

  .time {
    color: var(--ui-text-muted);
  }

  .head .btn {
    flex-shrink: 0;
    margin-right: -12px;
  }

  .text {
    margin: 2px 0 0;
    font-size: var(--font-size-md);
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
