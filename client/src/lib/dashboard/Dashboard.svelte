<script>
  import { onMount } from "svelte";
  import { ERROR_MESSAGES } from "../../config.js";
  import { errorMessage } from "../api/client.js";
  import * as spacesApi from "../api/spaces.js";
  import "../../styles/dashboard.css";
  import { userData } from "../../stores/user.svelte";
  import { confirmAction } from "../confirm.js";
  import DashboardToolbar from "./DashboardToolbar.svelte";
  import CreateSpaceDialog from "./CreateSpaceDialog.svelte";
  import SpaceList from "./SpaceList.svelte";
  import HackatimeSwitchPrompt from "./HackatimeSwitchPrompt.svelte";
  import { typeLabel } from "./spaceTypes.js";

  export let spaces = [];

  let showCreateForm = false;
  let actionLoading = {};
  let actionError = {};
  let startDone = {};
  let viewMode = "grid";
  let stoppingForCreate = null;
  let switchPromptSpace = null;
  let deletingId = null;
  let nameEditor = { spaceId: null, error: "", saving: false };
  let searchQuery = "";
  let filterType = "all";
  let filterStatus = "all";

  $: spaceTypeOptions = [...new Set(spaces.map((s) => s.type).filter(Boolean))]
    .map((value) => ({ value, label: typeLabel(spaceTypes, value) }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const holdFinishedBar = () => new Promise((resolve) => setTimeout(resolve, 800));

  onMount(() => {
    loadSpaces();
    loadSpaceTypes();
  });

  let spaceTypes = [
    { value: "code-server", label: "VS Code", description: "Web-based code editor", kind: "editor", category: "Code", tracksHackatime: true },
    { value: "blender", label: "Blender", description: "3D modeling and animation", kind: "gui", category: "CAD design" },
    { value: "kicad", label: "KiCad", description: "PCB design software", kind: "gui", category: "PCB design" },
    { value: "freecad", label: "FreeCAD", description: "CAD software", kind: "gui", category: "CAD design" },
  ];

  async function loadSpaceTypes() {
    try {
      const data = await spacesApi.listSpaceTypes();
      if (Array.isArray(data.types) && data.types.length) {
        spaceTypes = data.types;
      }
    } catch (err) {
      console.error("Failed to load space types:", err);
    }
  }

  function openNameEditor(space) {
    nameEditor = { spaceId: space.id, error: "", saving: false };
  }

  function closeNameEditor() {
    nameEditor = { spaceId: null, error: "", saving: false };
  }

  async function submitRename(spaceId, value) {
    const name = value.trim();
    if (!name) {
      nameEditor = { ...nameEditor, error: "Give your space a name." };
      return;
    }

    nameEditor = { ...nameEditor, saving: true, error: "" };

    try {
      const data = await spacesApi.renameSpace(spaceId, name);
      spaces = spaces.map((s) =>
        s.id === spaceId ? { ...s, name: data.name } : s,
      );
      closeNameEditor();
    } catch (err) {
      nameEditor = {
        ...nameEditor,
        saving: false,
        error: errorMessage(err, "Failed to rename the space."),
      };
    }
  }

  async function openSpace(space) {
    actionError[space.id] = "";
    actionError = actionError;
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;

    let data;
    try {
      data = await spacesApi.openSpace(space.id);
    } catch (err) {
      if (err.network) {
        tab?.close();
        actionError[space.id] = ERROR_MESSAGES.NETWORK_ERROR;
        actionError = actionError;
        return;
      }
      data = err.data;
    }

    if (!data.url) {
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
  }

  const SWITCH_ASKED_KEY = "hackatime-switch-asked";
  let switchAsked = false;

  function askedForSwitch() {
    try {
      return switchAsked || sessionStorage.getItem(SWITCH_ASKED_KEY) === "1";
    } catch {
      return switchAsked;
    }
  }

  function rememberSwitchAsked() {
    switchAsked = true;
    try {
      sessionStorage.setItem(SWITCH_ASKED_KEY, "1");
    } catch {}
  }

  function handleOpen(space) {
    if (userData.user?.hackatime_needs_switch && !askedForSwitch()) {
      rememberSwitchAsked();
      switchPromptSpace = space;
      return;
    }
    openSpace(space);
  }

  async function toggleFavorite(spaceId) {
    try {
      const data = await spacesApi.toggleFavorite(spaceId);
      if (data.success) {
        spaces = spaces.map((s) =>
          s.id === spaceId ? { ...s, is_favorite: data.is_favorite } : s,
        );
      }
    } catch (err) {
      console.error("Failed to toggle favorite:", err);
    }
  }

  async function loadSpaces() {
    try {
      spaces = (await spacesApi.listSpaces()).spaces;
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
      await spacesApi.startSpace(spaceId);
      startDone[spaceId] = true;
      startDone = startDone;
      await holdFinishedBar();
      await loadSpaces();
    } catch (err) {
      actionError[spaceId] = errorMessage(err, ERROR_MESSAGES.START_FAILED);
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
      await spacesApi.stopSpace(spaceId);
      await loadSpaces();
    } catch (err) {
      actionError[spaceId] = errorMessage(err, ERROR_MESSAGES.STOP_FAILED);
      actionError = actionError;
    } finally {
      delete actionLoading[spaceId];
      actionLoading = actionLoading;
    }
  }

  async function restartSpace(spaceId) {
    await stopSpace(spaceId);
    if (!actionError[spaceId]) await startSpace(spaceId);
  }

  async function stopForCreate(spaceId) {
    await stopSpace(spaceId);
    return actionError[spaceId];
  }

  async function refreshStatus(spaceId) {
    actionLoading[spaceId] = "refreshing";
    actionError[spaceId] = "";
    actionLoading = actionLoading;
    actionError = actionError;

    try {
      await spacesApi.getSpaceStatus(spaceId);
      await loadSpaces();
    } catch (err) {
      actionError[spaceId] = errorMessage(err, ERROR_MESSAGES.STATUS_FAILED);
      actionError = actionError;
    } finally {
      delete actionLoading[spaceId];
      actionLoading = actionLoading;
    }
  }

  async function askDelete(space) {
    const deleted = await confirmAction({
      icon: "trash",
      title: `Delete ${space.name || typeLabel(spaceTypes, space.type)}?`,
      subtitle: `${typeLabel(spaceTypes, space.type)} space`,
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
      await spacesApi.deleteSpace(space.id);
    } catch (err) {
      deletingId = null;
      throw err;
    }
  }
</script>

<div class="dashboard">
  <div class="dashboard-content">
    <h1 class="visually-hidden">Your spaces</h1>

    <DashboardToolbar
      bind:viewMode
      bind:searchQuery
      bind:filterType
      bind:filterStatus
      types={spaceTypeOptions}
      on:create={() => (showCreateForm = true)}
      on:refresh={loadSpaces}
    />

    <CreateSpaceDialog
      bind:open={showCreateForm}
      bind:stoppingId={stoppingForCreate}
      {spaceTypes}
      {spaces}
      {loadSpaces}
      stopSpace={stopForCreate}
      on:settings
    />

    <SpaceList
      {spaces}
      {spaceTypes}
      {viewMode}
      {actionLoading}
      {actionError}
      {startDone}
      {deletingId}
      stoppingId={stoppingForCreate}
      {nameEditor}
      {searchQuery}
      {filterType}
      {filterStatus}
      on:open={(e) => handleOpen(e.detail)}
      on:start={(e) => startSpace(e.detail.id)}
      on:stop={(e) => stopSpace(e.detail.id)}
      on:restart={(e) => restartSpace(e.detail.id)}
      on:refresh={(e) => refreshStatus(e.detail.id)}
      on:delete={(e) => askDelete(e.detail)}
      on:favorite={(e) => toggleFavorite(e.detail.id)}
      on:renamestart={(e) => openNameEditor(e.detail)}
      on:renamecancel={closeNameEditor}
      on:rename={(e) => submitRename(e.detail.space.id, e.detail.name)}
    />
  </div>
</div>

<HackatimeSwitchPrompt bind:space={switchPromptSpace} on:continue={(e) => openSpace(e.detail)} />
