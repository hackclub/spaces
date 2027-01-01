<script>
  import { listSpaces } from '../api/admin.js';
  import { formatDay, formatTime } from '../dates.js';
  import { LOGIN_METHODS } from '../login-methods.js';
  import { actionLabel, describeAction } from './admin-actions.js';
  import { byDay, formatDuration, stopText } from './timeline-words.js';

  /**
   * @type {{
   *   timeline: import('./timeline.svelte.js').Timeline,
   *   onmoderate?: ((space: any) => void) | null,
   * }}
   */
  let { timeline, onmoderate = null } = $props();

  let days = $derived(byDay(timeline.entries ?? []));
  let opening = $state(false);
  let openError = $state({ key: '', text: '' });

  const lasted = ({ at, stopped_at: stoppedAt }) =>
    formatDuration((stoppedAt ? Date.parse(stoppedAt) : Date.now()) - Date.parse(at));

  async function open(entry) {
    if (opening) return;
    opening = true;
    openError = { key: '', text: '' };
    try {
      const [space] = (await listSpaces({ ids: String(entry.space.id) })).data;
      if (space) onmoderate?.(space);
      else openError = { key: entry.key, text: 'That space was deleted.' };
    } catch (err) {
      openError = { key: entry.key, text: err.message };
    } finally {
      opening = false;
    }
  }
</script>

{#snippet spaceName(entry)}
  {@const name = entry.space.name ?? entry.space.type ?? 'a space'}
  {#if onmoderate && entry.space.exists}
    <button type="button" class="link-button space" onclick={() => open(entry)}>{name} #{entry.space.id}</button>
  {:else}
    <span class="space">{name} #{entry.space.id}</span>
  {/if}
{/snippet}

{#snippet line(entry)}
  {#if entry.kind === 'account'}
    <p>Created their account</p>
  {:else if entry.kind === 'sign_in'}
    <p>Signed in{entry.method ? ` with ${LOGIN_METHODS[entry.method] ?? entry.method}` : ''}</p>
  {:else if entry.kind === 'space_created'}
    <p>Created {@render spaceName(entry)}</p>
  {:else if entry.kind === 'space_deleted'}
    <p>{@render spaceName(entry)} was deleted</p>
  {:else if entry.kind === 'run'}
    {#if entry.stopped_at}
      <p>Ran {@render spaceName(entry)} for {lasted(entry)}</p>
      <p class="more">{stopText(entry.stop_reason)}</p>
    {:else}
      <p>Running {@render spaceName(entry)} for {lasted(entry)}</p>
    {/if}
  {:else if entry.kind === 'hackatime'}
    <p>{formatDuration(entry.seconds * 1000)} on Hackatime</p>
  {:else}
    {@const details = describeAction(entry, { spaceShown: Boolean(entry.space) })}
    <p>
      <strong>{actionLabel(entry.action)}</strong>
      {#if entry.space}{@render spaceName(entry)}{/if}
      {#if entry.actor}by {entry.actor}{/if}
    </p>
    {#if details}<p class="more">{details}</p>{/if}
    {#if entry.reason}<p class="more">Reason: {entry.reason}</p>{/if}
  {/if}
  {#if openError.key === entry.key}<p class="error" role="alert">{openError.text}</p>{/if}
{/snippet}

{#if timeline.entries}
  {#each days as { day, entries } (day)}
    <section>
      <h3>{formatDay(day)}</h3>
      <ul>
        {#each entries as entry (entry.key)}
          <li>
            <span class="time">
              {#if entry.kind !== 'hackatime'}<time datetime={entry.at}>{formatTime(entry.at)}</time>{/if}
            </span>
            <div class="what">{@render line(entry)}</div>
          </li>
        {/each}
      </ul>
    </section>
  {/each}
{:else if timeline.busy}
  <p class="note" role="status">Loading timeline...</p>
{/if}

{#if timeline.error}
  <p class="error" role="alert">{timeline.error}</p>
{/if}
{#if timeline.error && !timeline.entries}
  <button class="btn btn-secondary try-again" onclick={() => timeline.load()}>Try again</button>
{:else if timeline.next}
  <button class="btn btn-quiet show-more" disabled={timeline.busy === 'more'} onclick={() => timeline.more()}>
    {timeline.busy === 'more' ? 'Loading...' : 'Show more'}
  </button>
{/if}

<style>
  section + section {
    margin-top: 18px;
  }

  h3 {
    margin: 0 0 4px;
    font-size: var(--font-size-md);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    gap: 12px;
    padding: 7px 0;
    border-top: 1px solid var(--ui-border-soft);
    font-size: var(--font-size-sm);
    line-height: 1.5;
  }

  .time {
    flex: 0 0 62px;
    color: var(--ui-text-muted);
    white-space: nowrap;
  }

  .what {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .what p {
    margin: 0;
  }

  .space {
    font-weight: bold;
  }

  .space.link-button {
    color: var(--ui-accent);
    text-align: left;
  }

  .what .more {
    color: var(--ui-text-muted);
  }

  .note {
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
  }

  .error {
    margin: 8px 0 0;
    font-size: var(--font-size-sm);
    color: var(--ui-danger);
  }

  .try-again {
    margin-top: 8px;
  }

  .show-more {
    display: flex;
    margin: 12px auto 0;
  }
</style>
