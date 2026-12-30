<script>
  import { logoFor } from '../spaceTypeIcons.js';
  import ProgressNotice from '../components/ProgressNotice.svelte';
  import SpaceRenameForm from './SpaceRenameForm.svelte';
  import SpaceMenu from './SpaceMenu.svelte';
  import Tooltip from '../components/Tooltip.svelte';
  import { formatDate, formatFullDate, timeAgo } from '../dates.js';
  import { isChanging, isGuiType, kindOf, regionName, startSeconds, typeLabel } from './spaceTypes.js';

  let {
    space,
    spaceTypes = [],
    regions = [],
    now = Date.now(),
    listMode = false,
    loading = null,
    error = '',
    started = false,
    deleting = false,
    stoppingId = null,
    editor = null,
    onrename,
    onrenamecancel,
    onopen,
    onrenamestart,
    onfavorite,
    onstart,
    onrefresh,
    ondelete,
    onstop,
    onrestart,
  } = $props();

  let keyboardFocus = $state(false);
  let confirming = $state(null);

  const focusOnMount = (node) => node.focus();

  function confirmAction() {
    const action = confirming;
    confirming = null;
    (action === 'restart' ? onrestart : onstop)?.();
  }

  const STATUS_LABELS = {
    running: 'Running',
    starting: 'Starting',
    stopping: 'Stopping',
    stopped: 'Stopped',
    deleting: 'Deleting',
    locked: 'Locked',
    unknown: 'Status unknown',
  };

  function statusOf(space, loading, deleting, stoppingId) {
    if (space.locked || space.status?.toLowerCase() === 'locked') return 'locked';
    if (deleting) return 'deleting';
    if (loading === 'starting') return 'starting';
    if (loading === 'stopping' || stoppingId === space.id) return 'stopping';
    const status = space.status?.toLowerCase();
    if (isChanging(space)) return status;
    if (space.running || status === 'running') return 'running';
    if (status === 'stopped') return 'stopped';
    return 'unknown';
  }

  let label = $derived(typeLabel(spaceTypes, space.type));
  let status = $derived(statusOf(space, loading, deleting, stoppingId));
  $effect.pre(() => {
    if (status !== 'running') confirming = null;
  });
  const MINUTE = 60 * 1000;
  const LIMIT_WARNING_MS = 30 * MINUTE;
  const IDLE_WARNING_MS = 10 * MINUTE;
  const minutes = (ms) => {
    const count = Math.max(1, Math.ceil(ms / MINUTE));
    return `${count} minute${count === 1 ? '' : 's'}`;
  };

  function stopNoticeFor(space, status, now) {
    if (status !== 'running') return '';
    const limitAt = space.limit_stop_at ? Date.parse(space.limit_stop_at) : NaN;
    const idleAt = space.idle_stop_at ? Date.parse(space.idle_stop_at) : NaN;
    if (limitAt - now <= LIMIT_WARNING_MS) {
      return limitAt > now
        ? `This space reaches its time limit and stops in ${minutes(limitAt - now)}. Save your work.`
        : 'This space reached its time limit and is stopping.';
    }
    if (idleAt - now <= IDLE_WARNING_MS) {
      return idleAt > now
        ? `Nobody has used this space for a while, so it stops in ${minutes(idleAt - now)}. Open it to keep it running.`
        : 'Nobody has used this space for a while, so it is stopping.';
    }
    return '';
  }

  let stopNotice = $derived(stopNoticeFor(space, status, now));
  let refreshing = $derived(loading === 'refreshing');
  let busyWith = $derived(loading && !refreshing ? loading : isChanging(space) ? space.status : null);
  let canOpen = $derived(status === 'running' && Boolean(space.access_url) && !space.needs_restart);
</script>

<div
  class="space-card"
  class:list-mode={listMode}
  class:refreshing
  aria-busy={refreshing}
  onfocusin={(e) => (keyboardFocus = e.target instanceof Element && e.target.matches(':focus-visible'))}
  onfocusout={() => (keyboardFocus = false)}
>
  <div class="space-header" class:renaming={editor}>
    <div class="space-identity">
      {#if logoFor(space.type)}
        <Tooltip text={label} align="start" labelled>
          <img class="space-logo" src={logoFor(space.type).src} alt={label} width="32" height="32" />
        </Tooltip>
      {:else}
        <Tooltip text={label} align="start">
          <span class="space-logo space-logo-fallback" aria-hidden="true">{(label || '?').slice(0, 1)}</span>
        </Tooltip>
      {/if}
      {#if editor}
        <SpaceRenameForm
          initial={space.name || ''}
          saving={editor.saving}
          onsubmit={(detail) => onrename?.(detail)}
          oncancel={() => onrenamecancel?.()}
        />
      {:else}
        <h2 class="space-name" title={space.name || label}>
          {#if canOpen}
            <button
              type="button"
              class="space-name-button"
              aria-label={`Open ${space.name || label}`}
              onclick={() => onopen?.()}
            >
              {space.name || label}
            </button>
          {:else}
            {space.name || label}
          {/if}
        </h2>
        <Tooltip text="Rename" labelled>
          <button
            type="button"
            class="btn btn-icon btn-sm"
            aria-label={`Rename ${space.name || label}`}
            onclick={() => onrenamestart?.()}
          >
            <svg
              viewBox="0 0 24 24"
              width="17"
              height="17"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path
                d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"
              />
            </svg>
          </button>
        </Tooltip>
      {/if}
    </div>
    <div class="space-header-right">
      <button
        type="button"
        class="btn btn-icon btn-sm fav-btn"
        class:active={space.is_favorite}
        aria-pressed={Boolean(space.is_favorite)}
        aria-label={`Favorite ${space.name || label}`}
        onclick={() => onfavorite?.()}
      >
        {#if space.is_favorite}
          <svg
            fill-rule="evenodd"
            clip-rule="evenodd"
            stroke-linejoin="round"
            stroke-miterlimit="1.414"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 32 32"
            preserveAspectRatio="xMidYMid meet"
            fill="currentColor"
            width="22"
            height="22"
          >
            <path
              d="M14.6549 6.72548C15.2051 5.61061 16.7949 5.61061 17.3451 6.72548L19.1777 10.4387C19.3962 10.8814 19.8185 11.1883 20.3071 11.2593L24.4049 11.8547C25.6353 12.0335 26.1265 13.5455 25.2363 14.4133L22.271 17.3037C21.9175 17.6483 21.7562 18.1448 21.8396 18.6313L22.5396 22.7126C22.7498 23.938 21.4637 24.8724 20.3632 24.2939L16.698 22.367C16.261 22.1372 15.739 22.1372 15.302 22.367L11.6368 24.2939C10.5363 24.8724 9.2502 23.938 9.46036 22.7126L10.1604 18.6314C10.2438 18.1448 10.0825 17.6483 9.72896 17.3037L6.76375 14.4133C5.87347 13.5455 6.36474 12.0335 7.59507 11.8547L11.6929 11.2593C12.1815 11.1883 12.6038 10.8814 12.8223 10.4387L14.6549 6.72548Z"
            />
          </svg>
        {:else}
          <svg
            fill-rule="evenodd"
            clip-rule="evenodd"
            stroke-linejoin="round"
            stroke-miterlimit="1.414"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 32 32"
            preserveAspectRatio="xMidYMid meet"
            fill="currentColor"
            width="22"
            height="22"
          >
            <path
              d="M16 8.51912L14.6158 11.3239C14.1059 12.3569 13.1205 13.0729 11.9805 13.2385L8.88523 13.6883L11.125 15.8715C11.9499 16.6756 12.3263 17.8341 12.1316 18.9695L11.6028 22.0522L14.3713 20.5967C15.3909 20.0607 16.609 20.0607 17.6287 20.5967L20.3971 22.0522L19.8684 18.9695C19.6737 17.8341 20.0501 16.6756 20.875 15.8715L23.1147 13.6883L20.0195 13.2385C18.8795 13.0729 17.894 12.3569 17.3842 11.3239L16 8.51912ZM17.3451 6.72549C16.7949 5.61063 15.2051 5.61063 14.6549 6.7255L12.8223 10.4387C12.6038 10.8815 12.1814 11.1883 11.6929 11.2593L7.59505 11.8548C6.36472 12.0335 5.87346 13.5455 6.76373 14.4133L9.72894 17.3037C10.0825 17.6483 10.2438 18.1448 10.1603 18.6314L9.46035 22.7126C9.25018 23.938 10.5363 24.8724 11.6368 24.2939L15.302 22.367C15.739 22.1372 16.261 22.1372 16.698 22.367L20.3632 24.2939C21.4636 24.8724 22.7498 23.938 22.5396 22.7126L21.8396 18.6314C21.7562 18.1448 21.9175 17.6483 22.271 17.3037L25.2362 14.4133C26.1265 13.5455 25.6352 12.0335 24.4049 11.8548L20.3071 11.2593C19.8185 11.1883 19.3962 10.8815 19.1777 10.4387L17.3451 6.72549Z"
            />
          </svg>
        {/if}
      </button>
      <span class="visually-hidden">{STATUS_LABELS[status]}</span>
      <Tooltip text={STATUS_LABELS[status]} align="end" open={keyboardFocus} labelled>
        <span class="status-dot status-{status}" aria-hidden="true">
          {#if status === 'locked'}
            <svg
              viewBox="0 0 24 24"
              width="13"
              height="13"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          {/if}
        </span>
      </Tooltip>
    </div>
  </div>

  {#if editor && (editor.error || space.folder)}
    <div class="rename-notes">
      {#if editor.error}<p class="rename-error">{editor.error}</p>{/if}
      {#if space.folder}
        <p class="rename-note">
          This only changes the name on your dashboard. The folder in VS Code stays "{space.folder}", and Hackatime
          keeps tracking this project under that name.
        </p>
      {/if}
    </div>
  {/if}

  <p class="space-meta">
    {#if space.last_opened_at}
      <span>
        Opened
        <Tooltip text={formatFullDate(space.last_opened_at)} align="start" labelled>
          <time datetime={space.last_opened_at}>{timeAgo(space.last_opened_at, now)}</time>
        </Tooltip>
        <span class="visually-hidden">({formatFullDate(space.last_opened_at)})</span>
      </span>
    {:else}
      <span>Never opened</span>
    {/if}
    {#if space.region}
      <span class="space-region" aria-hidden="true">·</span>
      <span class="space-region">{regionName(regions, space.region)}</span>
    {/if}
    {#if space.created_at}
      <span class="space-created">
        Created
        <Tooltip text={formatFullDate(space.created_at)} align="start" labelled>
          <time datetime={space.created_at}>{formatDate(space.created_at)}</time>
        </Tooltip>
        <span class="visually-hidden">({formatFullDate(space.created_at)})</span>
      </span>
    {/if}
  </p>

  {#if stopNotice && !space.locked}
    <p class="restart-note" role="status">{stopNotice}</p>
  {/if}

  {#if space.update_ready && !space.locked && status === 'running' && !confirming}
    <div class="update-note" role="status">
      <span>An update for this app is ready. Restart to start using it.</span>
      <button type="button" class="btn btn-secondary btn-sm" onclick={() => (confirming = 'restart')}>
        Restart to update
      </button>
    </div>
  {/if}

  {#if space.needs_restart && !space.locked && status === 'running'}
    <p class="restart-note">Restart this space once to open it with the new Spaces sign-in.</p>
  {/if}

  {#if error}
    <div class="error-message small">
      {error}
    </div>
  {/if}

  {#if loading === 'starting'}
    <ProgressNotice
      expectedSeconds={startSeconds(spaceTypes, space.type)}
      steps={[
        'Starting your machine...',
        isGuiType(spaceTypes, space.type)
          ? 'Starting the desktop...'
          : kindOf(spaceTypes, space.type) === 'web'
            ? 'Starting the editor...'
            : 'Starting VS Code...',
      ]}
      done={started}
    />
  {/if}

  <div class="space-actions">
    {#if space.locked}
      <p class="locked-note">
        Locked by Hack Club moderators{space.locked_reason ? `: ${space.locked_reason}` : '.'}
        Contact Hack Club if you think this is a mistake.
      </p>
    {:else if confirming}
      <div class="stop-confirm" role="group" aria-label={confirming === 'restart' ? 'Confirm restart' : 'Confirm stop'}>
        <p class="stop-confirm-text">
          {confirming === 'restart' ? 'Restart' : 'Stop'} this space? Anything you haven't saved in it will be lost.
        </p>
        <div class="stop-confirm-actions">
          <button type="button" class="btn btn-danger action-btn" onclick={confirmAction}>
            {confirming === 'restart' ? 'Restart' : 'Stop'}
          </button>
          <button
            type="button"
            class="btn btn-secondary action-btn"
            use:focusOnMount
            onclick={() => (confirming = null)}
            onkeydown={(e) => e.key === 'Escape' && (confirming = null)}
          >
            Cancel
          </button>
        </div>
      </div>
    {:else if busyWith}
      <button disabled class="btn action-btn busy">
        <span class="spinner" aria-hidden="true"></span>
        {busyWith}…
      </button>
    {:else}
      <div class="primary-actions" inert={refreshing}>
        {#if space.running || space.status?.toLowerCase() === 'running'}
          {#if space.needs_restart}
            <button type="button" class="btn btn-accent action-btn" onclick={() => (confirming = 'restart')}>
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" /><path d="M21 3v5h-5" />
              </svg>
              Restart
            </button>
          {:else if space.access_url}
            <button type="button" class="btn btn-accent action-btn" onclick={() => onopen?.()}>
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path
                  d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4"
                />
              </svg>
              Open
            </button>
          {/if}
          <button type="button" class="btn btn-secondary action-btn" onclick={() => (confirming = 'stop')}>
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" stroke="none" />
            </svg>
            Stop
          </button>
        {:else}
          <button type="button" class="btn btn-success action-btn" onclick={() => onopen?.()}>
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path
                d="M7 4.8v14.4a1 1 0 0 0 1.5.86l12-7.2a1 1 0 0 0 0-1.72l-12-7.2A1 1 0 0 0 7 4.8z"
                fill="currentColor"
                stroke="none"
              />
            </svg>
            Start and open
          </button>
        {/if}
      </div>
      <div class="tool-actions">
        <Tooltip text="Refresh status" labelled>
          <button
            type="button"
            class="btn btn-icon"
            onclick={() => onrefresh?.()}
            disabled={refreshing}
            aria-label={refreshing ? 'Refreshing status' : 'Refresh status'}
          >
            <svg
              class:icon-spinning={refreshing}
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" /><path d="M21 3v5h-5" />
            </svg>
          </button>
        </Tooltip>
        <SpaceMenu {space} label={space.name || label} onstart={status === 'stopped' ? onstart : null} {ondelete} />
      </div>
    {/if}
  </div>
</div>
