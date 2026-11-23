<script>
  import { createEventDispatcher } from "svelte";
  import { ERROR_MESSAGES } from "../../config.js";
  import { errorMessage } from "../api/client.js";
  import * as spacesApi from "../api/spaces.js";
  import { listGithubRepos } from "../api/oauth.js";
  import { userData } from "../../stores/user.svelte";
  import ProgressNotice from "../components/ProgressNotice.svelte";
  import RepoPicker from "../components/RepoPicker.svelte";
  import SpaceTypePicker from "./SpaceTypePicker.svelte";
  import RunningConflict from "./RunningConflict.svelte";
  import { createSeconds, isGuiType, isReadyType, kindOf, spaceLabel } from "./spaceTypes.js";

  export let open = false;
  export let spaceTypes = [];
  export let spaces = [];
  export let stoppingId = null;
  export let loadSpaces;
  export let stopSpace;

  const dispatch = createEventDispatcher();

  let createDialog;
  let newSpaceType = "code-server";
  let newSpaceName = "";
  let newSpaceRepo = "";
  let nameFromRepo = "";
  let nameFromType = "";
  let githubRepos = [];
  let githubReposFor = "";
  let githubReposLoading = false;
  let githubSignIn = false;
  let githubSignInChosen = false;
  let error = "";
  let loading = false;
  let createDone = false;
  let typeSearch = "";
  let typeCategory = "All";
  let runningConflict = [];

  const holdFinishedBar = () => new Promise((resolve) => setTimeout(resolve, 800));

  const createSteps = (spaceTypes, type) =>
    kindOf(spaceTypes, type) === "editor"
      ? ["Creating your machine...", "Installing VS Code...", "Starting VS Code..."]
      : kindOf(spaceTypes, type) === "web"
        ? ["Creating your machine...", "Installing the editor...", "Starting the editor..."]
        : isReadyType(spaceTypes, type)
          ? ["Creating your machine...", "Starting the desktop..."]
          : ["Creating your machine...", "Downloading the app, this is the slow part...", "Starting the desktop..."];

  $: if (createDialog) {
    if (open && !createDialog.open) createDialog.showModal();
    else if (!open && createDialog.open) createDialog.close();
  }

  function closeCreateDialog() {
    if (!loading) open = false;
  }

  function handleDialogCancel(event) {
    event.preventDefault();
    closeCreateDialog();
  }

  function handleDialogClick(event) {
    if (event.target === createDialog) closeCreateDialog();
  }

  $: if (spaceTypes.length && !spaceTypes.some((spaceType) => spaceType.value === newSpaceType)) newSpaceType = spaceTypes[0].value;

  $: selectedType = spaceTypes.find((type) => type.value === newSpaceType) || spaceTypes[0];
  $: showGithubSignIn = Boolean(selectedType?.github && userData.user?.github_linked);
  $: if (!githubSignInChosen) githubSignIn = kindOf(spaceTypes, newSpaceType) === "editor" && Boolean(newSpaceRepo.trim());

  function defaultGuiName(type) {
    const label = spaceTypes.find((spaceType) => spaceType.value === type)?.label || type;
    const taken = new Set(spaces.map((space) => space.name));
    if (!taken.has(label)) return label;
    let number = 2;
    while (taken.has(`${label} ${number}`)) number++;
    return `${label} ${number}`;
  }

  $: if (open) applyTypeName(newSpaceType);

  function applyTypeName(type) {
    const untouched = !newSpaceName.trim() || newSpaceName === nameFromType;
    if (!untouched) return;
    nameFromType = isGuiType(spaceTypes, type) ? defaultGuiName(type) : "";
    newSpaceName = nameFromType;
  }

  function repoNameFrom(value) {
    const match = value.trim().match(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?[A-Za-z0-9-]+\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[/?#].*)?$/);
    return match ? match[1] : "";
  }

  $: if (open && userData.user?.github_linked && githubReposFor !== userData.user.github_username) {
    loadGithubRepos(userData.user.github_username);
  }

  async function loadGithubRepos(login) {
    githubReposFor = login;
    githubReposLoading = true;
    try {
      const data = await listGithubRepos();
      githubRepos = Array.isArray(data.data) ? data.data : [];
    } catch (err) {
      githubRepos = [];
    }
    githubReposLoading = false;
  }

  function handleRepoInput() {
    const repoName = repoNameFrom(newSpaceRepo);
    if (!newSpaceName.trim() || newSpaceName === nameFromRepo) {
      newSpaceName = repoName;
      nameFromRepo = repoName;
    }
  }

  $: if (!open) runningConflict = [];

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
    error = "";
    runningConflict = [];

    const body = { type: newSpaceType };
    if (!newSpaceName.trim()) {
      error = "Give your space a name.";
      return;
    }
    body.name = newSpaceName.trim();
    if (kindOf(spaceTypes, newSpaceType) === "editor") {
      if (newSpaceRepo.trim()) body.repo = newSpaceRepo.trim();
    }
    if (selectedType?.github) {
      body.github = showGithubSignIn && githubSignIn;
    }

    loading = true;

    try {
      await spacesApi.createSpace(body);
      createDone = true;
      await holdFinishedBar();
      open = false;
      newSpaceName = "";
      newSpaceRepo = "";
      nameFromRepo = "";
      githubSignInChosen = false;
      nameFromType = "";
      await loadSpaces();
    } catch (err) {
      error = errorMessage(err, ERROR_MESSAGES.CREATE_FAILED);
      if (err.data?.reason === "running_limit") {
        await loadSpaces();
        runningConflict = spaces.filter((space) => space.running);
      }
    } finally {
      loading = false;
      createDone = false;
    }
  }
</script>

<dialog
  class="create-dialog"
  bind:this={createDialog}
  aria-labelledby="create-dialog-title"
  on:cancel={handleDialogCancel}
  on:close={() => (open = false)}
  on:click={handleDialogClick}
>
{#if open}
  <div class="create-form">
    <div class="create-dialog-head">
      <h3 class="create-form-title" id="create-dialog-title">Create a new space</h3>
      <button
        type="button"
        class="create-dialog-close"
        on:click={closeCreateDialog}
        disabled={loading}
        aria-label="Close"
      >
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" /></svg>
      </button>
    </div>

    <div class="create-layout">
      <SpaceTypePicker bind:value={newSpaceType} bind:search={typeSearch} bind:chosen={typeCategory} {spaceTypes} disabled={loading} />

      <div class="type-summary" aria-live="polite">
        <div class="type-summary-head">
          <h4 class="type-summary-title">{selectedType.label}</h4>
          {#if selectedType.version}<span class="type-version">v{selectedType.version.replace(/^v/, "")}</span>{/if}
          {#if selectedType.beta}<span class="beta-badge">Beta</span>{/if}
        </div>
        <p class="type-summary-text">{selectedType.details && selectedType.details !== selectedType.label && selectedType.details !== selectedType.description ? selectedType.details : selectedType.description}</p>

        {#if selectedType.beta}
          <p class="type-summary-note">This space type is in beta, so things may still change or break.</p>
        {/if}

        {#if selectedType.tracksHackatime && userData.user.hackatime_available && !userData.user.hackatime_linked}
          <div class="warn-message">
            Connect Hackatime in Settings to track the time you spend in this space.
          </div>
        {:else if selectedType.tracksHackatime && !userData.user.has_hackatime_key}
          <div class="warn-message">
            Hackatime tracking isn't set up for your account yet.
          </div>
        {:else if selectedType.tracksHackatime}
          <p class="type-summary-note">Time you spend in this space is tracked on Hackatime.</p>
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
            placeholder={isGuiType(spaceTypes, newSpaceType) ? selectedType.label : "my-project"}
            aria-describedby="spaceNameHint"
          />
          <p class="form-hint" id="spaceNameHint">
            {isGuiType(spaceTypes, newSpaceType) ? "Shown on your dashboard. You can change it later." : "Letters, numbers, dashes, underscores and dots."}
          </p>
        </div>

        {#if kindOf(spaceTypes, newSpaceType) === "editor"}
          <div class="form-group">
            <label class="form-label" for="spaceRepo">Start from a GitHub repo <span class="optional-mark">(optional)</span></label>
            <RepoPicker
              id="spaceRepo"
              describedby="spaceRepoHint"
              bind:value={newSpaceRepo}
              repos={userData.user.github_linked ? githubRepos : []}
              loading={userData.user.github_linked && githubReposLoading}
              disabled={loading}
              placeholder={userData.user.github_linked ? `Search your repos or paste a link` : "https://github.com/you/project"}
              on:input={handleRepoInput}
            />
            <p class="form-hint" id="spaceRepoHint">
              {#if userData.user.github_linked}
                Pick a repo you gave the Spaces app on GitHub, private ones too, or paste a link to any public repo.
              {:else if userData.user.github_reconnect && userData.user.github_available}
                Public repos only. <button type="button" class="link-button" on:click={() => dispatch("settings")}>Reconnect GitHub in Settings</button> to use private repos and push your work.
              {:else if userData.user.github_available}
                Public repos only. <button type="button" class="link-button" on:click={() => dispatch("settings")}>Connect GitHub in Settings</button> to use private repos and push your work.
              {:else}
                Public repos only. It's copied into your space so you can keep working on it.
              {/if}
            </p>
          </div>
        {/if}

        {#if showGithubSignIn}
          <div class="form-group">
            <label class="github-sign-in">
              <input type="checkbox" bind:checked={githubSignIn} on:change={() => (githubSignInChosen = true)} disabled={loading} aria-describedby="githubSignInHint" />
              <span>Sign this space in to GitHub</span>
            </label>
            <p class="form-hint" id="githubSignInHint">
              Lets git and gh in this space push as @{userData.user.github_username} to the repos you gave the Spaces app. Anything you run in the space can use that access, so leave it off for code you don't trust.
            </p>
          </div>
        {/if}
      </div>
    </div>

    <div class="create-footer">
      {#if runningConflict.length}
        <RunningConflict spaces={runningConflict} title={error} busy={loading} {stoppingId} on:stop={(e) => stopAndCreate(e.detail)} />
      {:else if error}
        <div class="error-message">{error}</div>
      {/if}

      {#if loading}
        <ProgressNotice
          expectedSeconds={createSeconds(spaceTypes, newSpaceType)}
          steps={createSteps(spaceTypes, newSpaceType)}
          done={createDone}
        />
      {/if}

      <button class="btn-primary type-create" on:click={createSpace} disabled={loading}>
        {loading ? "Creating..." : `Create ${selectedType.label} space`}
      </button>
    </div>
  </div>
{/if}
</dialog>

<style>
  .github-sign-in {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: var(--font-size-lg);
    font-weight: bold;
    color: var(--black);
    cursor: pointer;
  }

  .github-sign-in input {
    width: 18px;
    height: 18px;
    margin: 0;
    accent-color: var(--ui-accent);
    cursor: pointer;
  }

  .github-sign-in input:disabled {
    cursor: not-allowed;
  }
</style>
