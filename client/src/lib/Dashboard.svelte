<script>
  import { createEventDispatcher, onMount, onDestroy } from "svelte";
  import { logoFor } from "./spaceTypeIcons.js";
  import { API_BASE, ERROR_MESSAGES } from "../config.js";
  import "../styles/dashboard.css";
  import { currentTheme } from "../stores/theme.js";
  import { themes } from "../themes.js";
  import FlagIcon from "../assets/flag.svg?raw";
  import ProgressNotice from "./ProgressNotice.svelte";
  import RepoPicker from "./RepoPicker.svelte";
  import { userData } from "../stores/user.svelte";
  import { confirmAction } from "./confirm.js";
  import { findLegacyGodotProjects, downloadLegacyGodotProjects } from "./godot-legacy.js";

  export let spaces = [];
  export let username = "";
  export let isAdmin = false;

  const dispatch = createEventDispatcher();

  let showCreateForm = false;
  let createDialog;
  let newSpaceType = "code-server";
  let newSpaceName = "";
  let newSpaceRepo = "";
  let nameFromRepo = "";
  let githubRepos = [];
  let githubReposFor = "";
  let githubReposLoading = false;
  let error = "";
  let loading = false;
  let actionLoading = {};
  let actionError = {};

  let createDone = false;
  let startDone = {};
  const holdFinishedBar = () => new Promise((resolve) => setTimeout(resolve, 800));

  const GUI_TYPES = ["kicad", "blender", "freecad", "godot", "renpy"];
  const WEB_TYPES = ["love2d"];
  $: kindOf = (type) => {
    const value = (type || "").toLowerCase();
    const known = spaceTypes.find((spaceType) => spaceType.value === value);
    return known?.kind ?? (GUI_TYPES.includes(value) ? "gui" : WEB_TYPES.includes(value) ? "web" : "editor");
  };
  $: isGuiType = (type) => kindOf(type) === "gui";
  $: isReadyType = (type) => Boolean(spaceTypes.find((spaceType) => spaceType.value === (type || "").toLowerCase())?.ready);
  $: createSteps = (type) =>
    kindOf(type) === "editor"
      ? ["Creating your machine...", "Installing VS Code...", "Starting VS Code..."]
      : kindOf(type) === "web"
        ? ["Creating your machine...", "Installing the editor...", "Starting the editor..."]
        : isReadyType(type)
          ? ["Creating your machine...", "Starting the desktop..."]
          : ["Creating your machine...", "Downloading the app, this is the slow part...", "Starting the desktop..."];
  let typeSearch = "";
  let typeCategory = "All";
  let searchQuery = "";
  let filterType = "all";
  let filterStatus = "all";
  let viewMode = "grid";

  let legacyGodotProjects = [];
  let legacyDownloading = false;
  let legacyMessage = "";

  onMount(() => {
    loadSpaces();
    loadSpaceTypes();
    findLegacyGodotProjects().then((projects) => (legacyGodotProjects = projects));
  });

  let spaceTypes = [
    { value: "code-server", label: "VS Code Server", description: "Web-based code editor", kind: "editor", category: "Code", tracksHackatime: true },
    { value: "blender", label: "Blender", description: "3D modeling and animation", kind: "gui", category: "CAD design" },
    { value: "kicad", label: "KiCad", description: "PCB design software", kind: "gui", category: "PCB design" },
    { value: "freecad", label: "FreeCAD", description: "CAD software", kind: "gui", category: "CAD design" },
  ];

  async function loadSpaceTypes() {
    try {
      const response = await fetch(`${API_BASE}/spaces/types`, {
        credentials: "include",
      });
      const data = await response.json();
      if (response.ok && Array.isArray(data.types) && data.types.length) {
        spaceTypes = data.types;
      }
    } catch (err) {
      console.error("Failed to load space types:", err);
    }
  }

  $: if (createDialog) {
    if (showCreateForm && !createDialog.open) createDialog.showModal();
    else if (!showCreateForm && createDialog.open) createDialog.close();
  }

  function closeCreateDialog() {
    if (!loading) showCreateForm = false;
  }

  function handleDialogCancel(event) {
    event.preventDefault();
    closeCreateDialog();
  }

  function handleDialogClick(event) {
    if (event.target === createDialog) closeCreateDialog();
  }

  const SEARCH_THRESHOLD = 6;

  $: typeCategories = [...new Set(spaceTypes.map((spaceType) => spaceType.category || "Other"))];
  $: if (typeCategory !== "All" && !typeCategories.includes(typeCategory)) typeCategory = "All";
  $: if (spaceTypes.length && !spaceTypes.some((spaceType) => spaceType.value === newSpaceType)) newSpaceType = spaceTypes[0].value;
  $: typeQuery = typeSearch.trim().toLowerCase();
  $: visibleTypes = spaceTypes
    .filter((spaceType) => typeCategory === "All" || (spaceType.category || "Other") === typeCategory)
    .filter((spaceType) => !typeQuery || [spaceType.label, spaceType.description, spaceType.category, spaceType.details]
      .some((text) => text?.toLowerCase().includes(typeQuery)));
  $: typeGroups = typeCategories
    .map((category) => ({ category, types: visibleTypes.filter((spaceType) => (spaceType.category || "Other") === category) }))
    .filter((group) => group.types.length);
  $: showTypeGroups = typeCategory === "All" && typeCategories.length > 1;

  $: createEstimate = kindOf(newSpaceType) === "web" ? 5 : !isGuiType(newSpaceType) ? 15 : isReadyType(newSpaceType) ? 10 : 60;
  let nameEditor = { spaceId: null, value: "", error: "", saving: false };

  function openNameEditor(space) {
    nameEditor = { spaceId: space.id, value: space.name || "", error: "", saving: false };
  }

  function closeNameEditor() {
    nameEditor = { spaceId: null, value: "", error: "", saving: false };
  }

  async function submitRename(spaceId) {
    const name = nameEditor.value.trim();
    if (!name) {
      nameEditor = { ...nameEditor, error: "Give your space a name." };
      return;
    }

    nameEditor = { ...nameEditor, saving: true, error: "" };

    try {
      const response = await fetch(`${API_BASE}/spaces/${spaceId}/rename`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name }),
      });
      const data = await response.json();

      if (response.ok) {
        spaces = spaces.map((s) =>
          s.id === spaceId ? { ...s, name: data.name } : s,
        );
        closeNameEditor();
      } else {
        nameEditor = {
          ...nameEditor,
          saving: false,
          error: data.error || "Failed to rename the space.",
        };
      }
    } catch (err) {
      nameEditor = {
        ...nameEditor,
        saving: false,
        error: ERROR_MESSAGES.NETWORK_ERROR,
      };
    }
  }

  let switchPromptSpace = null;
  let switchConnecting = false;
  let switchError = "";

  async function openSpace(space) {
    actionError[space.id] = "";
    actionError = actionError;
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;

    try {
      const response = await fetch(`${API_BASE}/spaces/${space.id}/open`, {
        method: "POST",
        credentials: "include",
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data.url) {
        tab?.close();
        if (data.reason === "needs_restart") {
          space.needs_restart = true;
          spaces = spaces;
          return;
        }
        actionError[space.id] = data.error || "Couldn't open this space. Please try again.";
        actionError = actionError;
        return;
      }

      space.last_opened_at = new Date().toISOString();
      spaces = spaces;
      if (tab) tab.location.href = data.url;
      else window.location.href = data.url;
    } catch (err) {
      tab?.close();
      actionError[space.id] = ERROR_MESSAGES.NETWORK_ERROR;
      actionError = actionError;
    }
  }

  function handleOpen(space) {
    if (userData.user?.hackatime_needs_switch) {
      switchError = "";
      switchPromptSpace = space;
      return;
    }
    openSpace(space);
  }

  function openWithoutSwitching() {
    const space = switchPromptSpace;
    switchPromptSpace = null;
    if (space) openSpace(space);
  }

  async function connectHackatimeFromPrompt() {
    switchError = "";
    switchConnecting = true;
    try {
      const response = await fetch(`${API_BASE}/oauth/hackatime/link`, {
        method: "POST",
        credentials: "include",
      });
      const data = await response.json();
      if (response.ok && data.url) {
        window.location.href = data.url;
        return;
      }
      switchError = data.message || "Couldn't start connecting Hackatime. Please try again.";
    } catch (err) {
      console.error(err);
      switchError = "Couldn't start connecting Hackatime. Please try again.";
    }
    switchConnecting = false;
  }

  let now = Date.now();
  const clock = setInterval(() => (now = Date.now()), 60 * 1000);
  onDestroy(() => clearInterval(clock));

  const plural = (count, unit) => `${count} ${unit}${count === 1 ? "" : "s"} ago`;
  const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

  function timeAgo(value, current) {
    const then = new Date(value);
    const at = new Date(current);
    const minutes = Math.floor((at - then) / 60000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return plural(minutes, "minute");
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return plural(hours, "hour");
    const days = Math.round((startOfDay(at) - startOfDay(then)) / 86400000);
    if (days <= 1) return "yesterday";
    if (days < 7) return `${days} days ago`;
    if (days < 14) return "last week";
    const months = (at.getFullYear() - then.getFullYear()) * 12 + at.getMonth() - then.getMonth() - (at.getDate() < then.getDate() ? 1 : 0);
    if (months < 1) return plural(Math.min(Math.floor(days / 7), 4), "week");
    if (months === 1) return "last month";
    if (months < 12) return `${months} months ago`;
    const years = Math.floor(months / 12);
    return years === 1 ? "last year" : `${years} years ago`;
  }

  const fullDate = (value) => new Date(value).toLocaleString(undefined, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });


  const typeLabel = (type) => logoFor(type)?.label || spaceTypes.find((t) => t.value === type)?.label || type;

  const focusOnMount = (node) => {
    node.focus();
    node.select();
  };
  async function toggleFavorite(spaceId) {
    try {
      const response = await fetch(`${API_BASE}/spaces/${spaceId}/favorite`, {
        method: "POST",
        credentials: "include",
      });
      const data = await response.json();
      if (data.success) {
        spaces = spaces.map((s) =>
          s.id === spaceId ? { ...s, is_favorite: data.is_favorite } : s,
        );
      }
    } catch (err) {
      console.error("Failed to toggle favorite:", err);
    }
  }

  function repoNameFrom(value) {
    const match = value.trim().match(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?[A-Za-z0-9-]+\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[/?#].*)?$/);
    return match ? match[1] : "";
  }

  $: if (showCreateForm && userData.user?.github_linked && githubReposFor !== userData.user.github_username) {
    loadGithubRepos(userData.user.github_username);
  }

  async function loadGithubRepos(login) {
    githubReposFor = login;
    githubReposLoading = true;
    try {
      const response = await fetch(`${API_BASE}/oauth/github/repos`, { credentials: "include" });
      const data = response.ok ? await response.json() : null;
      githubRepos = Array.isArray(data?.data) ? data.data : [];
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

  let runningConflict = [];
  let stoppingForCreate = null;
  $: if (!showCreateForm) runningConflict = [];

  const spaceLabel = (space) => space.name || space.type;

  async function stopAndCreate(space) {
    stoppingForCreate = space.id;
    await stopSpace(space.id);
    const stopError = actionError[space.id];
    stoppingForCreate = null;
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
    if (!isGuiType(newSpaceType)) {
      if (!newSpaceName.trim()) {
        error = "Give your space a name.";
        return;
      }
      body.name = newSpaceName.trim();
    }
    if (kindOf(newSpaceType) === "editor") {
      if (newSpaceRepo.trim()) body.repo = newSpaceRepo.trim();
    }

    loading = true;

    try {

      const response = await fetch(`${API_BASE}/spaces/create`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify(body),
      });

      const data = await response.json();

      if (response.ok) {
        createDone = true;
        await holdFinishedBar();
        showCreateForm = false;
        newSpaceName = "";
        newSpaceRepo = "";
        nameFromRepo = "";
        await loadSpaces();
      } else {
        if (
          response.status === 403 &&
          data.error?.includes("Maximum space limit")
        ) {
          error = data.error;
        } else {
          error = data.error || ERROR_MESSAGES.CREATE_FAILED;
        }
        if (data.reason === "running_limit") {
          await loadSpaces();
          runningConflict = spaces.filter((space) => space.running);
        }
      }
    } catch (err) {
      error = ERROR_MESSAGES.NETWORK_ERROR;
    } finally {
      loading = false;
      createDone = false;
    }
  }

  async function loadSpaces() {
    try {
      const response = await fetch(`${API_BASE}/spaces/list`, {
        credentials: "include",
      });

      const data = await response.json();

      if (response.ok) {
        spaces = data.spaces;
      }
    } catch (err) {
      console.error("Failed to load spaces:", err);
    }
  }

  async function startSpace(spaceId) {
    actionLoading[spaceId] = "starting";
    actionError[spaceId] = "";
    actionLoading = actionLoading;
    actionError = actionError;

    try {
      const response = await fetch(`${API_BASE}/spaces/start/${spaceId}`, {
        method: "POST",
        credentials: "include",
      });

      const data = await response.json();

      if (response.ok) {
        startDone[spaceId] = true;
        startDone = startDone;
        await holdFinishedBar();
        await loadSpaces();
      } else {
        if (data.error?.includes("only have one space running")) {
          actionError[spaceId] = data.error;
        } else {
          actionError[spaceId] = data.error || ERROR_MESSAGES.START_FAILED;
        }
        actionError = actionError;
      }
    } catch (err) {
      actionError[spaceId] = ERROR_MESSAGES.NETWORK_ERROR;
      actionError = actionError;
    } finally {
      delete actionLoading[spaceId];
      actionLoading = actionLoading;
      delete startDone[spaceId];
      startDone = startDone;
    }
  }

  async function stopSpace(spaceId) {
    actionLoading[spaceId] = "stopping";
    actionError[spaceId] = "";
    actionLoading = actionLoading;
    actionError = actionError;

    try {
      const response = await fetch(`${API_BASE}/spaces/stop/${spaceId}`, {
        method: "POST",
        credentials: "include",
      });

      const data = await response.json();

      if (response.ok) {
        await loadSpaces();
      } else {
        actionError[spaceId] = data.error || ERROR_MESSAGES.STOP_FAILED;
        actionError = actionError;
      }
    } catch (err) {
      actionError[spaceId] = ERROR_MESSAGES.NETWORK_ERROR;
      actionError = actionError;
    } finally {
      delete actionLoading[spaceId];
      actionLoading = actionLoading;
    }
  }

  async function refreshStatus(spaceId) {
    actionLoading[spaceId] = "refreshing";
    actionError[spaceId] = "";
    actionLoading = actionLoading;
    actionError = actionError;

    try {
      const response = await fetch(`${API_BASE}/spaces/status/${spaceId}`, {
        credentials: "include",
      });

      const data = await response.json();

      if (response.ok) {
        await loadSpaces();
      } else {
        actionError[spaceId] = data.error || ERROR_MESSAGES.STATUS_FAILED;
        actionError = actionError;
      }
    } catch (err) {
      actionError[spaceId] = ERROR_MESSAGES.NETWORK_ERROR;
      actionError = actionError;
    } finally {
      delete actionLoading[spaceId];
      actionLoading = actionLoading;
    }
  }

  let deletingId = null;

  async function askDelete(space) {
    const deleted = await confirmAction({
      icon: "trash",
      title: `Delete ${space.name || typeLabel(space.type)}?`,
      subtitle: `${typeLabel(space.type)} space #${space.id}`,
      message: "This deletes the space and everything in it, including your files, settings and anything you installed. Deleted spaces can't be recovered.",
      warning: space.running || space.status?.toLowerCase() === "running" ? "It's running right now and will be shut down." : "",
      confirmLabel: "Delete space",
      busyLabel: "Deleting…",
      action: () => deleteSpace(space),
    });
    if (!deleted) return;
    try {
      await loadSpaces();
    } finally {
      deletingId = null;
    }
  }

  async function deleteSpace(space) {
    deletingId = space.id;
    try {
      const response = await fetch(`${API_BASE}/spaces/delete/${space.id}`, {
        method: "DELETE",
        credentials: "include",
      }).catch(() => {
        throw new Error(ERROR_MESSAGES.NETWORK_ERROR);
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Couldn't delete this space. Try again in a moment.");
    } catch (err) {
      deletingId = null;
      throw err;
    }
  }

  function handleSignOut() {
    dispatch("signout");
  }

  const STATUS_LABELS = {
    running: "Running",
    starting: "Starting",
    stopping: "Stopping",
    stopped: "Stopped",
    deleting: "Deleting",
    locked: "Locked by Hack Club moderators",
    unknown: "Status unknown",
  };

  function statusOf(space, loading, deleting, stoppingId) {
    if (space.locked || space.status?.toLowerCase() === "locked") return "locked";
    if (deleting) return "deleting";
    if (loading === "starting") return "starting";
    if (loading === "stopping" || stoppingId === space.id) return "stopping";
    const status = space.status?.toLowerCase();
    if (space.running || status === "running") return "running";
    if (status === "stopped") return "stopped";
    return "unknown";
  }

  $: selectedType =
    spaceTypes.find((type) => type.value === newSpaceType) || spaceTypes[0];

  $: logoColor = (() => {
    const theme = themes[$currentTheme];
    if (theme && theme.colors["--red"]) {
      return theme.colors["--red"];
    }
    return "#ec3750";
  })();

  $: sortedSpaces = [...spaces].sort((a, b) => {
    if (a.is_favorite === b.is_favorite) return 0;
    return a.is_favorite ? -1 : 1;
  });

  $: uniqueTypes = [
    ...new Set(spaces.map((s) => s.type).filter(Boolean)),
  ].sort();

  $: filteredSpaces = sortedSpaces.filter((space) => {
    const q = searchQuery.trim().toLowerCase();
    const statusText = space.running ? "running" : "stopped";

    const matchesSearch =
      !q ||
      String(space.id).includes(q) ||
      space.name?.toLowerCase().includes(q) ||
      space.type?.toLowerCase().includes(q) ||
      statusText.includes(q);

    const matchesType =
      filterType === "all" ||
      space.type?.toLowerCase() === filterType.toLowerCase();

    const matchesStatus = filterStatus === "all" || statusText === filterStatus;

    return matchesSearch && matchesType && matchesStatus;
  });

  function handleSettings() {
    dispatch("settings");
  }

  function handleClubs() {
    dispatch("clubs");
  }

  async function downloadLegacyProjects() {
    legacyDownloading = true;
    legacyMessage = "";
    try {
      const count = await downloadLegacyGodotProjects();
      legacyMessage = `Downloaded ${count} file${count === 1 ? "" : "s"}.`;
    } catch (err) {
      legacyMessage = err.message || "Couldn't download your projects.";
    } finally {
      legacyDownloading = false;
    }
  }
</script>

<div class="dashboard">
  <header class="dashboard-header">
    <div class="header-content">
      <div class="dashboard-logo" style="color: {logoColor}">
        {@html FlagIcon}
      </div>
      <div>
        <h1 class="dashboard-title">Hack Club Spaces</h1>
        <p class="welcome-text">Welcome, {username}!</p>
      </div>
    </div>
    <div class="header-actions">
      {#if isAdmin}
        <button class="admin-button" on:click={() => dispatch("admin")}>Admin</button>
      {/if}
      <button class="clubs-button" on:click={handleClubs}>My Club</button>
      <button class="settings-button" on:click={handleSettings}>Settings</button
      >
      <button class="signout-button" on:click={handleSignOut}>Sign Out</button>
    </div>
  </header>

  <div class="dashboard-content">
    {#if legacyGodotProjects.length}
      <div class="legacy-notice">
        <span class="legacy-text">
          <strong>Your Godot projects:</strong> the Godot playground has been removed. {legacyGodotProjects.length === 1 ? "The project" : `The ${legacyGodotProjects.length} projects`}
          you made in it ({legacyGodotProjects.join(", ")}) {legacyGodotProjects.length === 1 ? "is" : "are"} still saved in this browser.
          Download them as a zip to keep working on them in a Godot space or on your computer.
        </span>
        <button class="legacy-download" on:click={downloadLegacyProjects} disabled={legacyDownloading}>
          {legacyDownloading ? "Preparing..." : "Download my Godot projects"}
        </button>
        {#if legacyMessage}<span class="legacy-text">{legacyMessage}</span>{/if}
      </div>
    {/if}
    <div class="actions-bar">
      <div class="left-actions">
        <div class="view-switcher">
          <button
            class="view-tab"
            class:active={viewMode === "grid"}
            on:click={() => (viewMode = "grid")}>Grid</button
          >
          <button
            class="view-tab"
            class:active={viewMode === "list"}
            on:click={() => (viewMode = "list")}>List</button
          >
        </div>
      </div>
      <div class="right-actions">
        <button
          class="btn-primary"
          on:click={() => (showCreateForm = true)}
        >
          + Create New Space
        </button>

        <button class="btn-secondary" on:click={loadSpaces}> Refresh </button>
      </div>
    </div>

    <dialog
      class="create-dialog"
      bind:this={createDialog}
      aria-labelledby="create-dialog-title"
      on:cancel={handleDialogCancel}
      on:close={() => (showCreateForm = false)}
      on:click={handleDialogClick}
    >
    {#if showCreateForm}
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
          <fieldset class="type-picker" disabled={loading}>
            <legend class="form-label">Space type</legend>

            {#if spaceTypes.length > SEARCH_THRESHOLD || typeCategories.length > 1}
              <div class="type-filters">
                {#if spaceTypes.length > SEARCH_THRESHOLD}
                  <input
                    class="form-input type-search"
                    type="search"
                    placeholder="Search space types"
                    aria-label="Search space types"
                    bind:value={typeSearch}
                  />
                {/if}
                {#if typeCategories.length > 1}
                  <div class="type-chips" role="group" aria-label="Filter by category">
                    {#each ["All", ...typeCategories] as category}
                      <button
                        type="button"
                        class="type-chip"
                        class:active={typeCategory === category}
                        aria-pressed={typeCategory === category}
                        on:click={() => (typeCategory = category)}
                      >
                        {category}
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>
            {/if}

            <div class="type-list">
              {#each typeGroups as group (group.category)}
                {#if showTypeGroups}
                  <p class="type-group-label">{group.category}</p>
                {/if}
                {#each group.types as spaceType (spaceType.value)}
                  <label class="type-option" class:selected={spaceType.value === newSpaceType}>
                    <input
                      class="visually-hidden"
                      type="radio"
                      name="space-type"
                      value={spaceType.value}
                      bind:group={newSpaceType}
                    />
                    <span class="type-option-text">
                      <span class="type-option-name">{spaceType.label}</span>
                      <span class="type-option-summary">{spaceType.description}</span>
                    </span>
                    {#if spaceType.beta}
                      <span class="type-option-tags"><span class="beta-badge">Beta</span></span>
                    {/if}
                  </label>
                {/each}
              {:else}
                <p class="type-empty">
                  No space types match{typeSearch.trim() ? ` "${typeSearch.trim()}"` : ""}.
                  <button type="button" class="type-reset" on:click={() => { typeSearch = ""; typeCategory = "All"; }}>Show all</button>
                </p>
              {/each}
            </div>
          </fieldset>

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
            {:else if selectedType.tracksHackatime && !userData.user.hackatime_api_key}
              <div class="warn-message">
                Hackatime tracking isn't set up for your account yet.
              </div>
            {:else if selectedType.tracksHackatime}
              <p class="type-summary-note">Time you spend in this space is tracked on Hackatime.</p>
            {/if}

            {#if !isGuiType(newSpaceType)}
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
                  placeholder="my-project"
                  aria-describedby="spaceNameHint"
                />
                <p class="form-hint" id="spaceNameHint">Letters, numbers, dashes, underscores and dots.</p>
              </div>
            {/if}

            {#if kindOf(newSpaceType) === "editor"}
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
                    Pick one of your repos, private ones too, or paste a link to any public repo. Your space can push to GitHub as you.
                  {:else if userData.user.github_available}
                    Public repos only. <button type="button" class="link-button" on:click={() => dispatch("settings")}>Connect GitHub in Settings</button> to use private repos and push your work.
                  {:else}
                    Public repos only. It's copied into your space so you can keep working on it.
                  {/if}
                </p>
              </div>
            {/if}

            {#if runningConflict.length}
              <div class="running-conflict" role="alert">
                <p class="running-conflict-title">{error}</p>
                <p class="running-conflict-note">
                  Stopping a space closes it. Files you've saved stay in it, but anything you haven't saved will be lost, so save your work there first.
                </p>
                <div class="running-conflict-actions">
                  {#each runningConflict as space (space.id)}
                    <button type="button" class="running-conflict-button" on:click={() => stopAndCreate(space)} disabled={loading || stoppingForCreate !== null}>
                      {stoppingForCreate === space.id ? `Stopping ${spaceLabel(space)}…` : `Stop ${spaceLabel(space)} and create`}
                    </button>
                  {/each}
                </div>
              </div>
            {:else if error}
              <div class="error-message">{error}</div>
            {/if}

            <button class="btn-primary type-create" on:click={createSpace} disabled={loading}>
              {loading ? "Creating..." : `Create ${selectedType.label} space`}
            </button>

            {#if loading}
              <ProgressNotice
                expectedSeconds={isGuiType(newSpaceType) ? (isReadyType(newSpaceType) ? 15 : 90) : kindOf(newSpaceType) === "web" ? 8 : 25}
                steps={createSteps(newSpaceType)}
                done={createDone}
                note={`~${createEstimate} seconds`}
              />
            {/if}
          </div>
        </div>
      </div>
    {/if}
    </dialog>

    <div class="spaces-list">
      <h3 class="section-title">Your Spaces</h3>

      <div class="search-bar">
        <input
          class="search-input"
          type="text"
          placeholder="Search by name, ID, type, or status..."
          bind:value={searchQuery}
        />

        <select class="filter-select" bind:value={filterType}>
          <option value="all">All Types</option>
          {#each uniqueTypes as t}
            <option value={t}>{t}</option>
          {/each}
        </select>

        <select class="filter-select" bind:value={filterStatus}>
          <option value="all">All Status</option>
          <option value="running">Running</option>
          <option value="stopped">Stopped</option>
        </select>

        {#if searchQuery || filterType !== "all" || filterStatus !== "all"}
          <button
            class="clear-btn"
            on:click={() => {
              searchQuery = "";
              filterType = "all";
              filterStatus = "all";
            }}
          >
            Clear
          </button>
        {/if}
      </div>

      {#if spaces.length === 0}
        <div class="empty-state">
          <p>No spaces yet. Create your first space to get started!</p>
        </div>
      {:else if filteredSpaces.length === 0}
        <div class="empty-state">
          <p>No spaces match your search.</p>
        </div>
      {:else}
        <div class="spaces-grid" class:list-view={viewMode === "list"}>
          {#each filteredSpaces as space}
            {@const status = statusOf(space, actionLoading[space.id], deletingId === space.id, stoppingForCreate)}
            <div class="space-card" class:list-mode={viewMode === "list"}>
              <div class="space-header" class:renaming={nameEditor.spaceId === space.id}>
                <div class="space-identity">
                  {#if logoFor(space.type)}
                    <img class="space-logo" src={logoFor(space.type).src} alt={typeLabel(space.type)} title={typeLabel(space.type)} width="36" height="36" />
                  {:else}
                    <span class="space-logo space-logo-fallback" title={typeLabel(space.type)}>{(typeLabel(space.type) || "?").slice(0, 1)}</span>
                  {/if}
                  {#if nameEditor.spaceId === space.id}
                    <form class="space-rename" on:submit|preventDefault={() => submitRename(space.id)}>
                      <input
                        class="space-rename-input"
                        type="text"
                        maxlength="64"
                        aria-label="Space name"
                        bind:value={nameEditor.value}
                        disabled={nameEditor.saving}
                        use:focusOnMount
                        on:keydown={(e) => e.key === "Escape" && closeNameEditor()}
                      />
                      <button type="submit" class="icon-btn save" title="Save name" aria-label="Save name" disabled={nameEditor.saving}>
                        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                      </button>
                      <button type="button" class="icon-btn" title="Cancel" aria-label="Cancel renaming" on:click={closeNameEditor} disabled={nameEditor.saving}>
                        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                      </button>
                    </form>
                  {:else}
                    <h4 class="space-name" title={space.name || typeLabel(space.type)}>{space.name || typeLabel(space.type)}</h4>
                    <button type="button" class="icon-btn rename-btn" title="Rename" aria-label={`Rename ${space.name || typeLabel(space.type)}`} on:click={() => openNameEditor(space)}>
                      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
                    </button>
                  {/if}
                </div>
                <div class="space-header-right">
                  <button
                    class="fav-btn"
                    class:active={space.is_favorite}
                    on:click={() => toggleFavorite(space.id)}
                    title={space.is_favorite
                      ? "Remove from favourites"
                      : "Add to Favourites"}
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
                        width="18"
                        height="18"
                        ><path
                          d="M14.6549 6.72548C15.2051 5.61061 16.7949 5.61061 17.3451 6.72548L19.1777 10.4387C19.3962 10.8814 19.8185 11.1883 20.3071 11.2593L24.4049 11.8547C25.6353 12.0335 26.1265 13.5455 25.2363 14.4133L22.271 17.3037C21.9175 17.6483 21.7562 18.1448 21.8396 18.6313L22.5396 22.7126C22.7498 23.938 21.4637 24.8724 20.3632 24.2939L16.698 22.367C16.261 22.1372 15.739 22.1372 15.302 22.367L11.6368 24.2939C10.5363 24.8724 9.2502 23.938 9.46036 22.7126L10.1604 18.6314C10.2438 18.1448 10.0825 17.6483 9.72896 17.3037L6.76375 14.4133C5.87347 13.5455 6.36474 12.0335 7.59507 11.8547L11.6929 11.2593C12.1815 11.1883 12.6038 10.8814 12.8223 10.4387L14.6549 6.72548Z"
                        /></svg
                      >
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
                        width="18"
                        height="18"
                        ><path
                          d="M16 8.51912L14.6158 11.3239C14.1059 12.3569 13.1205 13.0729 11.9805 13.2385L8.88523 13.6883L11.125 15.8715C11.9499 16.6756 12.3263 17.8341 12.1316 18.9695L11.6028 22.0522L14.3713 20.5967C15.3909 20.0607 16.609 20.0607 17.6287 20.5967L20.3971 22.0522L19.8684 18.9695C19.6737 17.8341 20.0501 16.6756 20.875 15.8715L23.1147 13.6883L20.0195 13.2385C18.8795 13.0729 17.894 12.3569 17.3842 11.3239L16 8.51912ZM17.3451 6.72549C16.7949 5.61063 15.2051 5.61063 14.6549 6.7255L12.8223 10.4387C12.6038 10.8815 12.1814 11.1883 11.6929 11.2593L7.59505 11.8548C6.36472 12.0335 5.87346 13.5455 6.76373 14.4133L9.72894 17.3037C10.0825 17.6483 10.2438 18.1448 10.1603 18.6314L9.46035 22.7126C9.25018 23.938 10.5363 24.8724 11.6368 24.2939L15.302 22.367C15.739 22.1372 16.261 22.1372 16.698 22.367L20.3632 24.2939C21.4636 24.8724 22.7498 23.938 22.5396 22.7126L21.8396 18.6314C21.7562 18.1448 21.9175 17.6483 22.271 17.3037L25.2362 14.4133C26.1265 13.5455 25.6352 12.0335 24.4049 11.8548L20.3071 11.2593C19.8185 11.1883 19.3962 10.8815 19.1777 10.4387L17.3451 6.72549Z"
                        /></svg
                      >
                    {/if}
                  </button>
                  <span class="status-dot status-{status}" role="img" aria-label={STATUS_LABELS[status]} title={STATUS_LABELS[status]}>
                    {#if status === "locked"}
                      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
                    {/if}
                  </span>
                </div>
              </div>

              {#if nameEditor.spaceId === space.id && (nameEditor.error || space.folder)}
                <div class="rename-notes">
                  {#if nameEditor.error}<p class="rename-error">{nameEditor.error}</p>{/if}
                  {#if space.folder}
                    <p class="rename-note">
                      This only changes the name on your dashboard. The folder in VS Code stays "{space.folder}", and Hackatime keeps tracking this project under that name.
                    </p>
                  {/if}
                </div>
              {/if}

              <p class="space-meta">
                {#if space.last_opened_at}
                  <span>Opened <time datetime={space.last_opened_at} title={fullDate(space.last_opened_at)}>{timeAgo(space.last_opened_at, now)}</time></span>
                {:else}
                  <span>Never opened</span>
                {/if}
                <span class="meta-dot" aria-hidden="true">·</span>
                <span title="Space ID">#{space.id}</span>
              </p>

              {#if space.needs_restart && !space.locked}
                <p class="restart-note">Restart this space once to open it with the new Spaces sign-in: stop it, then start it again.</p>
              {/if}

              {#if actionError[space.id]}
                <div class="error-message small">
                  {actionError[space.id]}
                </div>
              {/if}

              {#if actionLoading[space.id] === "starting"}
                <ProgressNotice
                  expectedSeconds={isGuiType(space.type) ? 30 : kindOf(space.type) === "web" ? 8 : 15}
                  steps={["Starting your machine...", isGuiType(space.type) ? "Starting the desktop..." : kindOf(space.type) === "web" ? "Starting the editor..." : "Starting VS Code..."]}
                  done={Boolean(startDone[space.id])}
                  note="Your space picks up right where you left it. This usually takes a few seconds."
                />
              {/if}

              <div class="space-actions">
                {#if space.locked}
                  <p class="locked-note">
                    Paused by Hack Club moderators{space.locked_reason ? `: ${space.locked_reason}` : '.'}
                    Contact Hack Club if you think this is a mistake.
                  </p>
                {:else if actionLoading[space.id]}
                  <button disabled class="action-btn busy">
                    <span class="btn-spinner" aria-hidden="true"></span>
                    {actionLoading[space.id]}…
                  </button>
                {:else}
                  <div class="primary-actions">
                    {#if space.running || space.status?.toLowerCase() === "running"}
                      {#if space.access_url}
                        <button type="button" class="action-btn open" on:click={() => handleOpen(space)}>
                          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4" /></svg>
                          Open
                        </button>
                      {/if}
                      <button type="button" class="action-btn stop" on:click={() => stopSpace(space.id)}>
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" stroke="none" /></svg>
                        Stop
                      </button>
                    {:else}
                      <button type="button" class="action-btn start" on:click={() => startSpace(space.id)}>
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l12-7.2a1 1 0 0 0 0-1.72l-12-7.2A1 1 0 0 0 7 4.8z" fill="currentColor" stroke="none" /></svg>
                        Start
                      </button>
                    {/if}
                  </div>
                  <div class="tool-actions">
                    <button type="button" class="icon-btn tool" on:click={() => refreshStatus(space.id)} title="Refresh status" aria-label="Refresh status">
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" /><path d="M21 3v5h-5" /></svg>
                    </button>
                    <button type="button" class="icon-btn tool danger" on:click={() => askDelete(space)} title="Delete space" aria-label={`Delete ${space.name || typeLabel(space.type)}`}>
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6M14 11v6" /></svg>
                    </button>
                  </div>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  </div>
</div>

<svelte:window on:keydown={(e) => e.key === "Escape" && switchPromptSpace && !switchConnecting && (switchPromptSpace = null)} />

{#if switchPromptSpace}
  <div class="switch-overlay" role="presentation" on:click|self={() => !switchConnecting && (switchPromptSpace = null)}>
    <div class="switch-modal" role="dialog" aria-modal="true" aria-labelledby="switch-title">
      <h2 id="switch-title">Connect Hackatime to keep tracking your time</h2>
      <p>
        Spaces now connects to Hackatime directly instead of using a pasted API key.
        It takes one click, and your key stays up to date by itself.
      </p>
      {#if switchError}<p class="error-message small">{switchError}</p>{/if}
      <div class="switch-actions">
        <button class="btn-secondary" on:click={openWithoutSwitching} disabled={switchConnecting}>Not now</button>
        <button class="btn-primary" on:click={connectHackatimeFromPrompt} disabled={switchConnecting}>
          {switchConnecting ? "Redirecting…" : "Connect Hackatime"}
        </button>
      </div>
    </div>
  </div>
{/if}
