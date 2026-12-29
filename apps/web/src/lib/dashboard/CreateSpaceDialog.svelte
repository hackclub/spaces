<script>
  import { ERROR_MESSAGES } from '../../config.js';
  import { errorMessage } from '../api/client.js';
  import * as spacesApi from '../api/spaces.js';
  import { listGithubRepos } from '../api/oauth.js';
  import { userData } from '../../stores/user.svelte.js';
  import { accessPopup, isAccessError } from '../../stores/access.svelte.js';
  import Modal from '../components/Modal.svelte';
  import ProgressNotice from '../components/ProgressNotice.svelte';
  import RepoPicker from '../components/RepoPicker.svelte';
  import SpaceTypePicker from './SpaceTypePicker.svelte';
  import SpaceTypeLogo from '../components/SpaceTypeLogo.svelte';
  import Tooltip from '../components/Tooltip.svelte';

  const TRACKING_TIP = 'The time you spend in this space is tracked on Hackatime automatically.';
  const BETA_TIP = 'This space type is in beta, so things may still change or break.';
  const TIP_WIDTH = 260;
  const versionText = (version) => (/^v?\d/.test(version) ? `v${version.replace(/^v/, '')}` : version);
  import RunningConflict from './RunningConflict.svelte';
  import { createSeconds, isGuiType, isReadyType, kindOf, regionName, spaceLabel } from './spaceTypes.js';

  let {
    open = $bindable(false),
    spaceTypes = [],
    regions = [],
    suggestedRegion = '',
    spaces = [],
    stoppingId = $bindable(null),
    loadSpaces,
    stopSpace,
    onsettings,
  } = $props();

  let offeredRegions = $derived(regions.filter((region) => region.offered));

  let newSpaceType = $state('code-server');
  let newSpaceName = $state('');
  let newSpaceRepo = $state('');
  let newSpaceRegion = $state('');
  let effectiveRegion = $derived(newSpaceRegion || suggestedRegion || null);
  let nameFromRepo = '';
  let nameFromType = '';
  let githubRepos = $state([]);
  let githubReposFor = $state('');
  let githubReposLoading = $state(false);
  let error = $state('');
  let loading = $state(false);
  let createDone = $state(false);
  let typeSearch = $state('');
  let typeCategory = $state('All');
  let runningConflict = $state([]);
  let tipAlign = $state({ track: 'start', beta: 'start' });

  function placeTip(key, event) {
    const badge = event.currentTarget.getBoundingClientRect();
    const panel = event.currentTarget.closest('.type-summary')?.getBoundingClientRect();
    if (!panel) return;
    const middle = badge.left + badge.width / 2;
    tipAlign[key] =
      badge.left + TIP_WIDTH <= panel.right
        ? 'start'
        : badge.right - TIP_WIDTH >= panel.left
          ? 'end'
          : middle - TIP_WIDTH / 2 >= panel.left && middle + TIP_WIDTH / 2 <= panel.right
            ? 'center'
            : 'start';
  }

  const holdFinishedBar = () => new Promise((resolve) => setTimeout(resolve, 800));

  const createSteps = (spaceTypes, type, region) =>
    kindOf(spaceTypes, type) === 'editor'
      ? ['Creating your machine...', 'Installing VS Code...', 'Starting VS Code...']
      : kindOf(spaceTypes, type) === 'web'
        ? ['Creating your machine...', 'Installing the editor...', 'Starting the editor...']
        : isReadyType(spaceTypes, type, region)
          ? ['Creating your machine...', 'Starting the desktop...']
          : ['Creating your machine...', 'Downloading the app, this is the slow part...', 'Starting the desktop...'];

  function closeCreateDialog() {
    if (!loading) open = false;
  }

  function defaultGuiName(type) {
    const label = spaceTypes.find((spaceType) => spaceType.value === type)?.label || type;
    const taken = new Set(spaces.map((space) => space.name));
    if (!taken.has(label)) return label;
    let number = 2;
    while (taken.has(`${label} ${number}`)) number++;
    return `${label} ${number}`;
  }

  function applyTypeName(type) {
    const untouched = !newSpaceName.trim() || newSpaceName === nameFromType;
    if (!untouched) return;
    nameFromType = isGuiType(spaceTypes, type) ? defaultGuiName(type) : '';
    newSpaceName = nameFromType;
  }

  function repoNameFrom(value) {
    const match = value
      .trim()
      .match(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?[A-Za-z0-9-]+\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[/?#].*)?$/);
    return match ? match[1] : '';
  }

  async function loadGithubRepos(login) {
    githubReposFor = login;
    githubReposLoading = true;
    try {
      const data = await listGithubRepos();
      githubRepos = Array.isArray(data.data) ? data.data : [];
    } catch {
      githubRepos = [];
    }
    githubReposLoading = false;
  }

  function handleRepoInput() {
    const repoName = repoNameFrom(newSpaceRepo);
    if (!newSpaceName.trim() || newSpaceName === nameFromRepo || newSpaceName === nameFromType) {
      newSpaceName = repoName || nameFromType;
      nameFromRepo = repoName;
    }
  }

  async function stopAndCreate(space) {
    stoppingId = space.id;
    const stopError = await stopSpace(space.id);
    stoppingId = null;
    if (stopError) {
      error = `Couldn't stop ${spaceLabel(space)}: ${stopError}`;
      runningConflict = [];
      return;
    }
    await createSpace();
  }

  async function createSpace() {
    error = '';
    runningConflict = [];

    const body = { type: newSpaceType };
    if (!newSpaceName.trim()) {
      error = 'Give your space a name.';
      return;
    }
    body.name = newSpaceName.trim();
    if (newSpaceRegion) body.region = newSpaceRegion;
    if (acceptsRepo && newSpaceRepo.trim()) body.repo = newSpaceRepo.trim();

    loading = true;

    try {
      await spacesApi.createSpace(body);
      createDone = true;
      await holdFinishedBar();
      open = false;
      newSpaceName = '';
      newSpaceRepo = '';
      nameFromRepo = '';
      nameFromType = '';
      await loadSpaces();
    } catch (err) {
      if (isAccessError(err)) {
        open = false;
        await userData.refresh();
        accessPopup.show();
        return;
      }
      error = errorMessage(err, ERROR_MESSAGES.CREATE_FAILED);
      if (err.data?.reason === 'running_limit') {
        await loadSpaces();
        runningConflict = spaces.filter((space) => space.running && err.data.can_stop.includes(space.id));
      }
    } finally {
      loading = false;
      createDone = false;
    }
  }
  $effect.pre(() => {
    if (spaceTypes.length && !spaceTypes.some((spaceType) => spaceType.value === newSpaceType))
      newSpaceType = spaceTypes[0].value;
  });
  let selectedType = $derived(spaceTypes.find((type) => type.value === newSpaceType) || spaceTypes[0]);
  let acceptsRepo = $derived(selectedType?.repo ?? kindOf(spaceTypes, newSpaceType) === 'editor');
  $effect.pre(() => {
    if (open) applyTypeName(newSpaceType);
  });
  $effect.pre(() => {
    if (open && userData.user?.github_linked && githubReposFor !== userData.user.github_username) {
      loadGithubRepos(userData.user.github_username);
    }
  });
  $effect.pre(() => {
    if (!open) runningConflict = [];
  });
</script>

{#if open}
  <Modal size="xl" busy={loading} onclose={closeCreateDialog}>
    {#snippet title()}
      Create a new space
    {/snippet}

    <div class="create-layout">
      <SpaceTypePicker
        bind:value={newSpaceType}
        bind:search={typeSearch}
        bind:chosen={typeCategory}
        {spaceTypes}
        disabled={loading}
      />

      <div class="type-summary" aria-live="polite">
        <div class="type-summary-head">
          <SpaceTypeLogo type={selectedType.value} size={40} />
          <h3 class="type-summary-title">{selectedType.label}</h3>
          {#if selectedType.version}<span class="type-version">{versionText(selectedType.version)}</span>{/if}
          {#if selectedType.tracksHackatime}
            <Tooltip text={TRACKING_TIP} align={tipAlign.track} labelled>
              <button
                type="button"
                class="tracking-badge"
                aria-label={`Tracks your time. ${TRACKING_TIP}`}
                onpointerenter={(event) => placeTip('track', event)}
                onfocus={(event) => placeTip('track', event)}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
                </svg>Tracks time
              </button>
            </Tooltip>
          {/if}
          {#if selectedType.beta}
            <Tooltip text={BETA_TIP} align={tipAlign.beta} labelled>
              <button
                type="button"
                class="beta-badge badge-button"
                aria-label={`Beta. ${BETA_TIP}`}
                onpointerenter={(event) => placeTip('beta', event)}
                onfocus={(event) => placeTip('beta', event)}
              >
                Beta
              </button>
            </Tooltip>
          {/if}
        </div>
        <p class="type-summary-text">
          {selectedType.details &&
          selectedType.details !== selectedType.label &&
          selectedType.details !== selectedType.description
            ? selectedType.details
            : selectedType.description}
        </p>
        {#if isGuiType(spaceTypes, newSpaceType)}
          <p class="type-summary-hint">
            To save files to your computer, open the side panel from the small tab on the left edge of the desktop, then
            choose Files and Download Files.
          </p>
        {/if}

        {#if selectedType.tracksHackatime && userData.user.hackatime_available && !userData.user.hackatime_linked}
          <div class="warn-message">Connect Hackatime in Settings to track the time you spend in this space.</div>
        {:else if selectedType.tracksHackatime && !userData.user.has_hackatime_key}
          <div class="warn-message">Hackatime tracking isn't set up for your account yet.</div>
        {/if}

        <div class="form-group">
          <label class="form-label" for="spaceName">Name <span class="required-mark" aria-hidden="true">*</span></label>
          <input
            class="form-input"
            id="spaceName"
            type="text"
            maxlength="64"
            required
            disabled={loading}
            bind:value={newSpaceName}
            placeholder={isGuiType(spaceTypes, newSpaceType) ? selectedType.label : 'my-project'}
            aria-describedby="spaceNameHint"
          />
          <p class="form-hint" id="spaceNameHint">
            {isGuiType(spaceTypes, newSpaceType)
              ? 'Shown on your dashboard. You can change it later.'
              : 'Letters, numbers, dashes, underscores and dots.'}
          </p>
        </div>

        {#if offeredRegions.length > 1}
          <div class="form-group">
            <label class="form-label" for="spaceRegion">Server location</label>
            <select
              class="form-input"
              id="spaceRegion"
              bind:value={newSpaceRegion}
              disabled={loading}
              aria-describedby="spaceRegionHint"
            >
              <option value="">Automatic ({regionName(regions, suggestedRegion)})</option>
              {#each offeredRegions as region (region.id)}
                <option value={region.id}>{region.label} ({region.place})</option>
              {/each}
            </select>
            <p class="form-hint" id="spaceRegionHint">
              A server near you makes the space feel faster. The space stays in this location.
            </p>
          </div>
        {/if}

        {#if acceptsRepo}
          <div class="form-group">
            <label class="form-label" for="spaceRepo">
              Start from a GitHub repo <span class="optional-mark">(optional)</span>
            </label>
            <RepoPicker
              id="spaceRepo"
              describedby="spaceRepoHint"
              bind:value={newSpaceRepo}
              repos={userData.user.github_linked ? githubRepos : []}
              loading={userData.user.github_linked && githubReposLoading}
              disabled={loading}
              placeholder={userData.user.github_linked
                ? `Search your repos or paste a link`
                : 'https://github.com/you/project'}
              oninput={handleRepoInput}
            />
            <p class="form-hint" id="spaceRepoHint">
              {#if userData.user.github_linked}
                Pick one of your repos or paste a link to any public repo. Private repos aren't supported.
              {:else if userData.user.github_reconnect && userData.user.github_available}
                Public repos only. <button type="button" class="link-button" onclick={() => onsettings?.()}>
                  Reconnect GitHub in Settings
                </button> to push your work.
              {:else if userData.user.github_available}
                Public repos only. <button type="button" class="link-button" onclick={() => onsettings?.()}>
                  Connect GitHub in Settings
                </button> to push your work.
              {:else}
                Public repos only. It's copied into your space so you can keep working on it.
              {/if}
              {#if isGuiType(spaceTypes, newSpaceType)}
                It shows up in the Project Manager, ready to open.
              {/if}
            </p>
          </div>
        {/if}
      </div>
    </div>

    <div class="create-footer">
      {#if runningConflict.length}
        <RunningConflict
          spaces={runningConflict}
          title={error}
          busy={loading}
          {stoppingId}
          onstop={(detail) => stopAndCreate(detail)}
        />
      {:else if error}
        <div class="error-message">{error}</div>
      {/if}

      {#if loading}
        <ProgressNotice
          expectedSeconds={createSeconds(spaceTypes, newSpaceType, effectiveRegion)}
          steps={createSteps(spaceTypes, newSpaceType, effectiveRegion)}
          done={createDone}
        />
      {/if}

      <button class="btn btn-primary type-create" onclick={createSpace} disabled={loading}>
        {loading ? 'Creating...' : `Create ${selectedType.label} space`}
      </button>
    </div>
  </Modal>
{/if}
