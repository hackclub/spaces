<script>
  import { onMount } from 'svelte';
  import { ERROR_MESSAGES } from '../../config.js';
  import { errorMessage } from '../api/client.js';
  import * as spacesApi from '../api/spaces.js';
  import { getLimits } from '../api/users.js';
  import '../../styles/dashboard.css';
  import { userData } from '../../stores/user.svelte.js';
  import AccessPopup from './AccessPopup.svelte';
  import { accessPopup, isAccessError } from '../../stores/access.svelte.js';
  import { confirmAction } from '../confirm.svelte.js';
  import DashboardToolbar from './DashboardToolbar.svelte';
  import CreateSpaceDialog from './CreateSpaceDialog.svelte';
  import SpaceList from './SpaceList.svelte';
  import HackatimeSwitchPrompt from './HackatimeSwitchPrompt.svelte';
  import { isChanging, typeLabel } from './spaceTypes.js';
  import { navigate } from '../router.js';
  import { openPath, startInNewTab } from '../startRequest.js';

  let { spaces = $bindable([]), loaded = $bindable(false), onsettings } = $props();

  let showCreateForm = $state(false);
  let actionLoading = $state({});
  let actionError = $state({});
  let startDone = $state({});
  let viewMode = $state('grid');
  let stoppingForCreate = $state(null);
  let switchPromptSpace = $state(null);
  let deletingId = $state(null);
  let nameEditor = $state({ spaceId: null, error: '', saving: false });
  let searchQuery = $state('');
  let filterType = $state('all');
  let filterStatus = $state('all');

  const holdFinishedBar = () => new Promise((resolve) => setTimeout(resolve, 800));

  // A running space's card warns before it stops by itself, so keep its stop
  // times fresh: reload when the tab comes back, and now and then while open.
  const RUNNING_RELOAD_MS = 2 * 60 * 1000;
  const CHANGING_RELOAD_MS = 5 * 1000;

  onMount(() => {
    loadSpaces();
    loadSpaceTypes();

    const reloadIfVisible = () => {
      if (document.visibilityState === 'visible') loadSpaces();
    };
    const timer = setInterval(() => {
      if (spaces.some((space) => space.running)) reloadIfVisible();
    }, RUNNING_RELOAD_MS);
    document.addEventListener('visibilitychange', reloadIfVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', reloadIfVisible);
    };
  });

  $effect(() => {
    if (!spaces.some(isChanging)) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') loadSpaces();
    }, CHANGING_RELOAD_MS);
    return () => clearInterval(timer);
  });

  let spaceTypes = $state([
    {
      value: 'code-server',
      label: 'VS Code',
      description: 'Web-based code editor',
      kind: 'editor',
      category: 'Code',
      tracksHackatime: true,
    },
    {
      value: 'blender',
      label: 'Blender',
      description: '3D modeling and animation',
      kind: 'gui',
      category: 'CAD design',
    },
    { value: 'kicad', label: 'KiCad', description: 'PCB design software', kind: 'gui', category: 'PCB design' },
    { value: 'freecad', label: 'FreeCAD', description: 'CAD software', kind: 'gui', category: 'CAD design' },
  ]);

  let limits = $state(null);
  let limitsLoading = $state(true);
  let loadFailed = $state(false);
  let createWaiting = $state(false);
  let regions = $state([]);
  let suggestedRegion = $state('');

  async function loadSpaceTypes() {
    try {
      const data = await spacesApi.listSpaceTypes();
      if (Array.isArray(data.types) && data.types.length) {
        spaceTypes = data.types;
      }
      if (Array.isArray(data.regions)) regions = data.regions;
      if (data.suggestedRegion) suggestedRegion = data.suggestedRegion;
    } catch (err) {
      console.error('Failed to load space types:', err);
    }
  }

  function openNameEditor(space) {
    nameEditor = { spaceId: space.id, error: '', saving: false };
  }

  function closeNameEditor() {
    nameEditor = { spaceId: null, error: '', saving: false };
  }

  async function submitRename(spaceId, value) {
    const name = value.trim();
    if (!name) {
      nameEditor = { ...nameEditor, error: 'Give your space a name.' };
      return;
    }

    nameEditor = { ...nameEditor, saving: true, error: '' };

    try {
      const data = await spacesApi.renameSpace(spaceId, name);
      spaces = spaces.map((s) => (s.id === spaceId ? { ...s, name: data.name } : s));
      closeNameEditor();
    } catch (err) {
      nameEditor = {
        ...nameEditor,
        saving: false,
        error: errorMessage(err, 'Failed to rename the space.'),
      };
    }
  }

  async function openSpace(space) {
    actionError[space.id] = '';
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;

    let data;
    try {
      data = await spacesApi.openSpace(space.id);
    } catch (err) {
      if (err.network) {
        tab?.close();
        actionError[space.id] = ERROR_MESSAGES.NETWORK_ERROR;
        return;
      }
      data = err.data;
    }

    if (!data.url) {
      tab?.close();
      if (data.reason === 'needs_restart') {
        space.needs_restart = true;
        return;
      }
      actionError[space.id] = data.error || "Couldn't open this space. Please try again.";
      return;
    }

    space.last_opened_at = new Date().toISOString();
    if (tab) tab.location.href = data.url;
    else window.location.href = data.url;
  }

  function startAndOpen(space) {
    actionError[space.id] = '';
    if (startInNewTab(space.id)) space.status = 'starting';
    else navigate(openPath(space.id));
  }

  const openOrStart = (space) => (space.running ? openSpace(space) : startAndOpen(space));

  const SWITCH_ASKED_KEY = 'hackatime-switch-asked';
  let switchAsked = false;

  function askedForSwitch() {
    try {
      return switchAsked || sessionStorage.getItem(SWITCH_ASKED_KEY) === '1';
    } catch {
      return switchAsked;
    }
  }

  function rememberSwitchAsked() {
    switchAsked = true;
    try {
      sessionStorage.setItem(SWITCH_ASKED_KEY, '1');
    } catch {}
  }

  function handleOpen(space) {
    if (!space.running && userData.user?.access && !userData.user.access.ok) {
      accessPopup.show();
      return;
    }
    if (userData.user?.hackatime_needs_switch && !askedForSwitch()) {
      rememberSwitchAsked();
      switchPromptSpace = space;
      return;
    }
    openOrStart(space);
  }

  const favoriteClicks = new Map();
  const favoriteQueue = new Map();

  const setFavorite = (spaceId, value) => {
    spaces = spaces.map((s) => (s.id === spaceId ? { ...s, is_favorite: value } : s));
  };

  function toggleFavorite(spaceId) {
    const before = Boolean(spaces.find((s) => s.id === spaceId)?.is_favorite);
    const click = (favoriteClicks.get(spaceId) ?? 0) + 1;
    favoriteClicks.set(spaceId, click);
    setFavorite(spaceId, !before);

    const queued = (favoriteQueue.get(spaceId) ?? Promise.resolve()).then(async () => {
      try {
        const data = await spacesApi.toggleFavorite(spaceId);
        if (favoriteClicks.get(spaceId) === click && data.success) setFavorite(spaceId, data.is_favorite);
      } catch (err) {
        if (favoriteClicks.get(spaceId) === click) setFavorite(spaceId, before);
        console.error('Failed to toggle favorite:', err);
      }
    });
    favoriteQueue.set(spaceId, queued);
  }

  let refreshingAll = $state(false);

  async function refreshAll() {
    if (refreshingAll) return;
    refreshingAll = true;
    try {
      await Promise.all([loadSpaces(), new Promise((resolve) => setTimeout(resolve, 600))]);
    } finally {
      refreshingAll = false;
    }
  }

  async function loadLimits() {
    try {
      limits = (await getLimits()).data;
    } catch (err) {
      console.error('Failed to load limits:', err);
    } finally {
      limitsLoading = false;
    }
  }

  function retryLoad() {
    loadFailed = false;
    loadSpaces();
  }

  function openCreateForm() {
    createWaiting = !userData.user;
    if (createWaiting) return;
    if (userData.user.access && !userData.user.access.ok) accessPopup.show();
    else showCreateForm = true;
  }

  $effect(() => {
    if (createWaiting && userData.user) openCreateForm();
  });

  async function loadSpaces() {
    const limitsLoaded = loadLimits();
    try {
      spaces = (await spacesApi.listSpaces()).spaces;
      loaded = true;
      loadFailed = false;
    } catch (err) {
      loadFailed = true;
      console.error('Failed to load spaces:', err);
    }
    await limitsLoaded;
  }

  async function startSpace(spaceId) {
    actionLoading[spaceId] = 'starting';
    actionError[spaceId] = '';

    try {
      await spacesApi.startSpace(spaceId);
      startDone[spaceId] = true;
      await holdFinishedBar();
      await loadSpaces();
    } catch (err) {
      if (isAccessError(err)) {
        await userData.refresh();
        accessPopup.show();
      } else {
        actionError[spaceId] = errorMessage(err, ERROR_MESSAGES.START_FAILED);
      }
    } finally {
      delete actionLoading[spaceId];
      delete startDone[spaceId];
    }
  }

  async function stopSpace(spaceId) {
    actionLoading[spaceId] = 'stopping';
    actionError[spaceId] = '';

    try {
      await spacesApi.stopSpace(spaceId);
      await loadSpaces();
    } catch (err) {
      actionError[spaceId] = errorMessage(err, ERROR_MESSAGES.STOP_FAILED);
    } finally {
      delete actionLoading[spaceId];
    }
  }

  async function restartSpace(spaceId) {
    if (userData.user?.access && !userData.user.access.ok) {
      accessPopup.show();
      return;
    }
    await stopSpace(spaceId);
    if (!actionError[spaceId]) await startSpace(spaceId);
  }

  async function stopForCreate(spaceId) {
    await stopSpace(spaceId);
    return actionError[spaceId];
  }

  async function refreshStatus(spaceId) {
    if (actionLoading[spaceId]) return;
    actionLoading[spaceId] = 'refreshing';
    actionError[spaceId] = '';

    try {
      await Promise.all([
        spacesApi.getSpaceStatus(spaceId).then(loadSpaces),
        new Promise((resolve) => setTimeout(resolve, 600)),
      ]);
    } catch (err) {
      actionError[spaceId] = errorMessage(err, ERROR_MESSAGES.STATUS_FAILED);
    } finally {
      delete actionLoading[spaceId];
    }
  }

  async function askDelete(space, { focusConfirm = false } = {}) {
    const deleted = await confirmAction({
      icon: 'trash',
      title: `Delete ${space.name || typeLabel(spaceTypes, space.type)}?`,
      subtitle: `${typeLabel(spaceTypes, space.type)} space`,
      message:
        "This deletes the space and everything in it, including your files, settings and anything you installed. Deleted spaces can't be recovered.",
      warning:
        space.running || space.status?.toLowerCase() === 'running'
          ? "It's running right now and will be shut down."
          : '',
      confirmLabel: 'Delete space',
      busyLabel: 'Deleting…',
      focusConfirm,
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
  let spaceTypeOptions = $derived(
    [...new Set(spaces.map((s) => s.type).filter(Boolean))]
      .map((value) => ({ value, label: typeLabel(spaceTypes, value) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  );
</script>

<div class="page">
  <h1 class="visually-hidden">Your spaces</h1>

  <AccessPopup />

  <DashboardToolbar
    bind:viewMode
    bind:searchQuery
    bind:filterType
    bind:filterStatus
    types={spaceTypeOptions}
    {limits}
    {limitsLoading}
    oncreate={openCreateForm}
    onrefresh={refreshAll}
    refreshing={refreshingAll}
  />

  <CreateSpaceDialog
    bind:open={showCreateForm}
    bind:stoppingId={stoppingForCreate}
    {spaceTypes}
    {regions}
    {suggestedRegion}
    {spaces}
    {loadSpaces}
    stopSpace={stopForCreate}
    {onsettings}
  />

  <SpaceList
    {spaces}
    {loaded}
    loadFailed={loadFailed && Boolean(userData.user)}
    onretry={retryLoad}
    {spaceTypes}
    {regions}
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
    onopen={(detail) => handleOpen(detail)}
    onstart={(detail) => startSpace(detail.id)}
    onstop={(detail) => stopSpace(detail.id)}
    onrestart={(detail) => restartSpace(detail.id)}
    onrefresh={(detail) => refreshStatus(detail.id)}
    ondelete={(detail, options) => askDelete(detail, options)}
    onfavorite={(detail) => toggleFavorite(detail.id)}
    onrenamestart={(detail) => openNameEditor(detail)}
    onrenamecancel={closeNameEditor}
    onrename={(detail) => submitRename(detail.space.id, detail.name)}
  />
</div>

<HackatimeSwitchPrompt bind:space={switchPromptSpace} oncontinue={(detail) => openOrStart(detail)} />
