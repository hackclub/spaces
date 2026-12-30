<script>
  import { onDestroy } from 'svelte';
  import '../styles/dashboard.css';
  import { ERROR_MESSAGES } from '../config.js';
  import { errorMessage } from './api/client.js';
  import * as spacesApi from './api/spaces.js';
  import AccessPopup from './dashboard/AccessPopup.svelte';
  import { startSeconds, typeLabel } from './dashboard/spaceTypes.js';
  import SpaceTypeLogo from './components/SpaceTypeLogo.svelte';
  import { navigate } from './router.js';
  import { takeStartRequest } from './startRequest.js';
  import { accessPopup, isAccessError } from '../stores/access.svelte.js';
  import { userData } from '../stores/user.svelte.js';

  let { spaceId } = $props();

  const CHECK_AGAIN_MS = 3000;
  const GIVE_UP_MS = 5 * 60 * 1000;
  const TITLE = 'Hack Club Spaces';

  let space = $state(null);
  let step = $state('looking');
  let error = $state('');
  let retry = $state(true);
  let stepSeconds = $state(0);
  // svelte-ignore state_referenced_locally
  let startWanted = takeStartRequest(spaceId);
  let gone = false;

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  let name = $derived(space ? space.name || typeLabel([], space.type) : 'your space');
  let usualSeconds = $derived(startSeconds([], space?.type));
  let busy = $derived(!['stopped', 'failed'].includes(step));
  let heading = $derived(
    {
      looking: 'Finding your space',
      starting: `Starting ${name}`,
      elsewhere: `${name} is already starting`,
      stopping: `${name} is stopping`,
      opening: `Opening ${name}`,
      stopped: `${name} is stopped`,
      failed: space ? `Couldn't open ${name}` : "Couldn't open this space",
    }[step],
  );
  let note = $derived(
    {
      starting:
        stepSeconds > usualSeconds
          ? "Taking longer than usual, but it's still going."
          : `It opens in this tab when it's ready. That usually takes about ${usualSeconds} seconds.`,
      elsewhere: "It opens in this tab when it's ready.",
      stopping: startWanted ? 'It starts again as soon as it has stopped.' : 'Give it a moment.',
      stopped: 'Start it to open it in this tab.',
    }[step] ?? '',
  );

  $effect(() => {
    document.title = `${heading} · ${TITLE}`;
  });

  const clock = setInterval(() => (stepSeconds += 1), 1000);

  onDestroy(() => {
    gone = true;
    clearInterval(clock);
    document.title = TITLE;
  });

  function show(next) {
    if (step !== next) stepSeconds = 0;
    step = next;
  }

  function fail(message, { again = true } = {}) {
    error = message;
    retry = again;
    show('failed');
  }

  async function findSpace() {
    const { spaces } = await spacesApi.listSpaces();
    return spaces.find((listed) => String(listed.id) === String(spaceId)) ?? null;
  }

  async function openNow() {
    show('opening');
    const { url } = await spacesApi.openSpace(space.id);
    if (!gone) window.location.replace(url);
  }

  async function startNow() {
    show('starting');
    try {
      await spacesApi.startSpace(space.id);
      return true;
    } catch (err) {
      if (err.data?.code === 'space_busy') return false;
      throw err;
    }
  }

  async function goOn() {
    const giveUpAt = Date.now() + GIVE_UP_MS;
    while (!gone) {
      space = await findSpace();
      if (gone) return;
      if (!space) return fail('It may have been deleted, or it belongs to another account.', { again: false });
      if (space.locked) {
        const reason = space.locked_reason ? `: ${space.locked_reason.replace(/[.\s]+$/, '')}` : '';
        return fail(`Locked by Hack Club moderators${reason}. Contact Hack Club if you think this is a mistake.`, {
          again: false,
        });
      }
      if (space.status === 'deleting') return fail('This space is being deleted.', { again: false });
      if (space.status === 'running') return openNow();
      if (space.status === 'stopped') {
        if (!startWanted) return show('stopped');
        if (await startNow()) return gone ? undefined : openNow();
      } else {
        show(space.status === 'stopping' ? 'stopping' : 'elsewhere');
      }
      if (Date.now() > giveUpAt) return fail('This is taking too long. Try again in a minute.');
      await wait(CHECK_AGAIN_MS);
    }
  }

  async function run() {
    error = '';
    show('looking');
    try {
      await goOn();
    } catch (err) {
      if (gone) return;
      fail(errorMessage(err, ERROR_MESSAGES.START_FAILED));
      if (isAccessError(err)) {
        await userData.refresh();
        accessPopup.show();
      }
    }
  }

  function start() {
    startWanted = true;
    run();
  }

  run();
</script>

<AccessPopup />

<div class="page open-space">
  <div class="open-space-logo">
    {#if space}<SpaceTypeLogo type={space.type} size={56} />{/if}
  </div>
  <div class="open-space-text" role="status">
    <h1 class="open-space-title">{heading}</h1>
    {#if note}<p class="open-space-note">{note}</p>{/if}
  </div>

  {#if busy}
    <span class="spinner open-space-spinner" aria-hidden="true"></span>
  {:else}
    {#if step === 'failed'}<p class="error-message open-space-error" role="alert">{error}</p>{/if}
    <div class="open-space-actions">
      <button type="button" class="btn btn-secondary" onclick={() => navigate('/')}>Back to your spaces</button>
      {#if step === 'stopped'}
        <button type="button" class="btn btn-success" onclick={start}>Start and open</button>
      {:else if retry}
        <button type="button" class="btn btn-primary" onclick={run}>Try again</button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .open-space {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4);
    max-width: 560px;
    padding-top: 15vh;
    text-align: center;
  }

  .open-space-logo {
    height: 56px;
  }

  .open-space-title {
    margin: 0;
    font-size: var(--font-size-3xl);
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  .open-space-note {
    margin: 8px 0 0;
    font-size: var(--font-size-base);
    line-height: 1.5;
    color: var(--ui-text-secondary);
  }

  .open-space-spinner {
    width: 24px;
    height: 24px;
    border-width: 3px;
    color: var(--ui-accent);
  }

  .open-space-error {
    margin: 0;
  }

  .open-space-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-2);
  }
</style>
