<script>
  import { onDestroy } from 'svelte';
  import { searchAdmin } from '../api/admin.js';
  import { JumpSearch, keyOf } from './jump-search.svelte.js';

  let { onperson, onspace } = $props();
  const uid = $props.id();
  const listId = `jump-results-${uid}`;
  const errorId = `jump-error-${uid}`;

  const jump = new JumpSearch(
    async (text) => (await searchAdmin(text)).data,
    (result) => (result.kind === 'person' ? onperson?.(result.user) : onspace?.(result.space)),
  );
  onDestroy(() => jump.leave());

  let listEl = $state();
  $effect(() => {
    listEl?.children[jump.active]?.scrollIntoView({ block: 'nearest' });
  });

  const KEYS = {
    ArrowDown: () => jump.move(1),
    ArrowUp: () => jump.move(-1),
    Enter: () => jump.enter(),
    Escape: () => jump.escape(),
  };

  function onkeydown(event) {
    if (event.isComposing || !Object.hasOwn(KEYS, event.key)) return;
    event.preventDefault();
    KEYS[event.key]();
  }
</script>

<div class="jump">
  <input
    type="text"
    role="combobox"
    aria-label="Go to a person or space"
    aria-autocomplete="list"
    aria-expanded={jump.open}
    aria-controls={listId}
    aria-activedescendant={jump.open && jump.active >= 0 ? `${listId}-${jump.active}` : undefined}
    aria-invalid={jump.error ? 'true' : undefined}
    aria-describedby={jump.error ? errorId : undefined}
    placeholder="Go to a person or space..."
    autocomplete="off"
    autocapitalize="off"
    spellcheck="false"
    enterkeyhint="go"
    maxlength="254"
    value={jump.text}
    oninput={(event) => jump.type(event.currentTarget.value)}
    onfocus={() => jump.focus()}
    onblur={() => jump.leave()}
    {onkeydown}
  />
  <p class="visually-hidden" role="status">
    {#if jump.open}{jump.results.length} {jump.results.length === 1 ? 'result' : 'results'}{/if}
  </p>
  {#if jump.open}
    <ul
      class="results"
      id={listId}
      role="listbox"
      aria-label="People and spaces"
      bind:this={listEl}
      onmousedown={(event) => event.preventDefault()}
    >
      {#each jump.results as result, index (keyOf(result))}
        <li
          id="{listId}-{index}"
          class="result"
          class:active={index === jump.active}
          role="option"
          aria-selected={index === jump.active}
          onmousedown={(event) => {
            if (event.button === 0) jump.choose(result);
          }}
          onmousemove={() => (jump.active = index)}
        >
          <span class="text">
            {#if result.kind === 'person'}
              <span class="name">{result.user.username} <span class="id">#{result.user.id}</span></span>
              <span class="detail">{result.user.email}</span>
            {:else}
              <span class="name">
                {result.space.name ?? result.space.type}
                <span class="id">#{result.space.id}</span>
              </span>
              <span class="detail">{result.space.type} · {result.space.username}</span>
            {/if}
          </span>
          <span class="kind">{result.kind === 'person' ? 'Person' : 'Space'}</span>
        </li>
      {/each}
    </ul>
  {/if}
  {#if jump.error}<p class="error" id={errorId} role="alert">{jump.error}</p>{/if}
</div>

<style>
  .jump {
    position: relative;
    width: min(360px, 100%);
  }

  input {
    width: 100%;
  }

  .results {
    position: absolute;
    z-index: 20;
    top: calc(100% + 6px);
    left: 0;
    right: 0;
    max-height: min(480px, 60vh);
    margin: 0;
    padding: 6px;
    overflow-y: auto;
    list-style: none;
    border: 1px solid var(--ui-border);
    border-radius: var(--radius-lg);
    background: var(--ui-surface);
    box-shadow: var(--shadow-popover);
  }

  .result {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }

  .result.active {
    background: var(--ui-hover);
  }

  .text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .name {
    font-weight: bold;
    overflow-wrap: anywhere;
  }

  .id {
    font-weight: normal;
    color: var(--ui-text-muted);
  }

  .detail {
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
    overflow-wrap: anywhere;
  }

  .kind {
    flex-shrink: 0;
    margin-top: 3px;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  .error {
    margin: 6px 0 0;
    font-size: var(--font-size-sm);
    color: var(--ui-danger);
  }

  @media (max-width: 768px) {
    .jump {
      width: 100%;
    }
  }
</style>
