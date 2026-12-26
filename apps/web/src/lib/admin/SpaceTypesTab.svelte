<script>
  import { onMount } from 'svelte';
  import { errorMessage } from '../api/client.js';
  import {
    countOrphanSnapshots,
    deleteOrphanSnapshots,
    getDesktopImages,
    listSpaceTypes,
    setDesktopImagesForEveryone,
    setSpaceTypeBeta,
    setSpaceTypePrebuiltImage,
  } from '../api/admin.js';
  import { confirmAction } from '../confirm.svelte.js';
  import { formatDateTime } from '../dates.js';
  import { templateRebuild, rebuildTemplate } from '../../stores/templateRebuild.svelte.js';

  let { canSetBeta = false, canCleanSnapshots = false } = $props();

  let types = $state([]);
  let loading = $state(true);
  let error = $state('');
  let betaMessage = $state('');
  let orphans = $state(null);
  let orphanMessage = $state('');
  let orphanError = $state('');
  let desktopImages = $state(null);

  async function loadOrphans() {
    orphans = null;
    orphanError = '';
    try {
      orphans = (await countOrphanSnapshots()).data;
    } catch (err) {
      orphanError = errorMessage(err, "Couldn't count orphan snapshots.");
    }
  }

  async function cleanOrphans() {
    await confirmAction({
      title: `Delete ${orphans.count} orphan ${orphans.count === 1 ? 'snapshot' : 'snapshots'}?`,
      message: `They use ${formatBytes(orphans.bytes)}. No sandbox or template uses them: they were left behind by deleted spaces. This can't be undone.`,
      confirmLabel: 'Delete',
      busyLabel: 'Deleting...',
      icon: 'warning',
      action: async () => {
        try {
          const { deleted, failed, bytes, remaining } = (await deleteOrphanSnapshots()).data;
          orphanMessage = `Deleted ${deleted} (${formatBytes(bytes)})${failed ? `, ${failed} failed` : ''}${remaining ? `, ${remaining} left: run it again` : ''}.`;
          loadOrphans();
        } catch (err) {
          throw new Error(errorMessage(err, 'Something went wrong. Try again in a moment.'), { cause: err });
        }
      },
    });
  }

  $effect(() => {
    if (templateRebuild.types) {
      types = templateRebuild.types;
      templateRebuild.types = null;
    }
  });

  const KIND_LABELS = { editor: 'Code editor', gui: 'Desktop app', web: 'Web app' };
  /** @type {Intl.DateTimeFormatOptions} */
  const SHORT_DATE = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };

  function formatBytes(bytes) {
    if (!bytes) return '—';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit += 1;
    }
    return `${value.toFixed(unit ? 1 : 0)} ${units[unit]}`;
  }

  const shortDate = (value) => new Date(value).toLocaleString(undefined, SHORT_DATE);

  const builtTemplates = $derived(
    types.flatMap((item) => (item.templates ?? []).filter((template) => template.builtAt)),
  );
  const totalTemplateBytes = $derived(types.reduce((total, item) => total + (item.template?.sizeBytes ?? 0), 0));

  function versionText(item, version) {
    if (version.current) return version.current;
    if (!version.fromTemplate) return 'always the newest';
    if (item.template?.current) return 'not recorded yet, rebuild to see it';
    return 'unknown until the template is built';
  }

  const regionStatus = (template) => (template.current ? 'Ready' : template.builtAt ? 'Outdated' : 'Not built');

  function templateStatus(template) {
    if (template.current) return 'Ready';
    return template.builtAt ? 'Outdated, using the slow path' : 'Not built, using the slow path';
  }

  async function load() {
    try {
      const [listed, images] = await Promise.all([listSpaceTypes(), getDesktopImages()]);
      types = listed.data;
      desktopImages = images.data;
      error = '';
    } catch (err) {
      error = err.message;
    } finally {
      loading = false;
    }
  }

  async function togglePrebuiltImage(item) {
    const enabled = !item.prebuiltImage.enabled;
    await confirmAction({
      title: enabled ? `Start new ${item.title} spaces from the image?` : `Stop using the ${item.title} image?`,
      message: enabled
        ? item.kind === 'gui'
          ? `New ${item.title} spaces made by ${desktopImages?.forEveryone ? 'everyone' : 'people with beta access'} will run straight from ${item.prebuiltImage.image}, with their files on a Drive instead of a saved machine. Their older ${item.title} spaces move over the next time they start.`
          : `New ${item.title} spaces will boot from ${item.prebuiltImage.image}, which already has code-server installed. If that fails, they install everything as before. Spaces people already have don't change.`
        : `New ${item.title} spaces will install everything when they're created, as before. Spaces people already have don't change.`,
      confirmLabel: enabled ? 'Use the image' : 'Stop using it',
      busyLabel: 'Saving...',
      icon: 'warning',
      action: async () => {
        try {
          const result = await setSpaceTypePrebuiltImage(item.type, enabled);
          types = result.data;
          betaMessage = result.message;
        } catch (err) {
          throw new Error(errorMessage(err, 'Something went wrong. Try again in a moment.'), { cause: err });
        }
      },
    });
  }

  async function toggleDesktopImages() {
    const enabled = !desktopImages.forEveryone;
    await confirmAction({
      title: enabled ? 'Give everyone desktop images?' : 'Only beta testers get desktop images?',
      message: enabled
        ? "Everyone's new desktop spaces will run straight from the image for every type whose prebuilt image is on, and their older spaces of those types move over the next time they start. That can't be undone for a space once it has moved."
        : 'Only people with beta access will get desktop spaces from the image. Spaces that already moved stay on the image.',
      confirmLabel: enabled ? 'Give everyone' : 'Beta testers only',
      busyLabel: 'Saving...',
      icon: 'warning',
      action: async () => {
        try {
          const result = await setDesktopImagesForEveryone(enabled);
          desktopImages = result.data;
          betaMessage = result.message;
        } catch (err) {
          throw new Error(errorMessage(err, 'Something went wrong. Try again in a moment.'), { cause: err });
        }
      },
    });
  }

  async function toggleBeta(item) {
    const beta = !item.beta;
    betaMessage = '';
    await confirmAction({
      title: beta ? `Make ${item.title} beta?` : `Launch ${item.title} for everyone?`,
      message: beta
        ? `Only beta testers will see ${item.title} when they create a space. Spaces people already have keep working.`
        : `Everyone will see ${item.title} when they create a space, not only beta testers.`,
      confirmLabel: beta ? 'Make beta' : 'Launch',
      busyLabel: beta ? 'Making beta...' : 'Launching...',
      icon: 'warning',
      action: async () => {
        try {
          const result = await setSpaceTypeBeta(item.type, beta);
          types = result.data;
          betaMessage = result.message;
        } catch (err) {
          throw new Error(errorMessage(err, 'Something went wrong. Try again in a moment.'), { cause: err });
        }
      },
    });
  }

  onMount(() => {
    load();
    if (canCleanSnapshots) loadOrphans();
  });
</script>

<section class="space-types">
  <div class="head">
    <div>
      <h2>Space types</h2>
      <p class="note">
        Desktop apps start from templates, so they skip installing and downloading the app. Each server location keeps
        its own copy, and a space created where its template isn't ready takes the slow path. Templates rebuild by
        themselves once a week, or within a day when a type's image changes.
      </p>
    </div>
    <button class="btn btn-secondary" onclick={() => rebuildTemplate()} disabled={templateRebuild.running !== ''}>
      {templateRebuild.running === 'all' ? 'Rebuilding all, this takes a few minutes...' : 'Rebuild all templates'}
    </button>
  </div>

  {#if templateRebuild.message}<p class="note result">{templateRebuild.message}</p>{/if}
  {#if betaMessage}<p class="note result" role="status">{betaMessage}</p>{/if}

  {#if loading}
    <p class="note">Loading space types...</p>
  {:else if error}
    <p class="note error">{error}</p>
  {:else}
    <p class="storage-total">
      <span class="storage-label">Template storage</span>
      <strong>{totalTemplateBytes ? formatBytes(totalTemplateBytes) : 'None yet'}</strong>
      {#if builtTemplates.length}
        <span class="sub">
          {builtTemplates.length}
          {builtTemplates.length === 1 ? 'template' : 'templates'} across every server location
        </span>
      {/if}
    </p>
    {#if desktopImages}
      <p class="storage-total">
        <span class="storage-label">Desktop images</span>
        <strong>{desktopImages.forEveryone ? 'Everyone' : 'Beta testers only'}</strong>
        <span class="sub">who gets desktop types whose prebuilt image is on</span>
        <button class="btn btn-secondary btn-sm" onclick={toggleDesktopImages}>
          {desktopImages.forEveryone ? 'Beta testers only' : 'Give everyone'}
        </button>
      </p>
    {/if}
    {#if canCleanSnapshots && orphanError}
      <p class="note error">{orphanError}</p>
    {:else if canCleanSnapshots && !orphans}
      <p class="storage-total">
        <span class="storage-label">Orphan snapshots</span>
        <span class="sub">Counting, this takes a little while...</span>
      </p>
    {:else if canCleanSnapshots && orphans}
      <p class="storage-total">
        <span class="storage-label">Orphan snapshots</span>
        <strong>{orphans.count ? formatBytes(orphans.bytes) : 'None'}</strong>
        {#if orphans.count}
          <span class="sub">{orphans.count} left behind by deleted spaces</span>
          <button class="btn btn-secondary btn-sm" onclick={cleanOrphans}>Delete them</button>
        {/if}
      </p>
    {/if}
    {#if orphanMessage}<p class="note result" role="status">{orphanMessage}</p>{/if}
    <div class="table-wrap">
      <table>
        <colgroup>
          <col class="col-type" />
          <col class="col-versions" />
          <col class="col-template" />
          <col class="col-actions" />
        </colgroup>
        <thead>
          <tr>
            <th>Type</th>
            <th>Versions</th>
            <th>Template</th>
            <th><span class="visually-hidden">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {#each types as item (item.type)}
            <tr>
              <td>
                <div class="type-name">
                  <strong>{item.title}</strong>
                  {#if item.beta}<span class="tag beta">Beta</span>{/if}
                </div>
                <span class="sub">{item.category} · {KIND_LABELS[item.kind] ?? item.kind}</span>
                {#if item.source}<code title={item.source}>{item.source}</code>{/if}
              </td>
              <td>
                <ul class="versions">
                  {#each item.versions as version}
                    <li>
                      <span class="version-name">{version.name}</span>
                      <span class="version-value" class:muted={!version.current}>{versionText(item, version)}</span>
                      <a href={version.latestUrl} target="_blank" rel="noopener noreferrer" class="latest-link">
                        Latest <svg
                          viewBox="0 0 24 24"
                          width="13"
                          height="13"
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
                      </a>
                      {#if version.note}<span class="sub">{version.note}</span>{/if}
                    </li>
                  {/each}
                </ul>
              </td>
              <td>
                {#if item.templates?.length}
                  <ul class="region-templates">
                    {#each item.templates as template (template.region)}
                      <li>
                        <span class="region-id">{template.region}</span>
                        <span class:ok={template.current} class="status">{regionStatus(template)}</span>
                        {#if template.builtAt}
                          <span class="sub" title={formatDateTime(template.builtAt)}>
                            {shortDate(template.builtAt)}
                          </span>
                          <span class="sub">{formatBytes(template.sizeBytes)}</span>
                        {/if}
                      </li>
                    {/each}
                  </ul>
                {:else if item.template}
                  <span class:ok={item.template.current} class="status">{templateStatus(item.template)}</span>
                  <span class="sub">Built {formatDateTime(item.template.builtAt)}</span>
                  <span class="sub">{formatBytes(item.template.sizeBytes)}</span>
                {:else if item.prebuiltImage}
                  <span class:ok={item.prebuiltImage.enabled} class="status">
                    {item.prebuiltImage.enabled ? 'Prebuilt image' : 'Installs fresh each time'}
                  </span>
                  <span class="sub">{item.prebuiltImage.image}{item.prebuiltImage.enabled ? '' : ' is off'}</span>
                {:else}
                  <span class="sub">No template, installs fresh each time</span>
                {/if}
              </td>
              <td>
                <div class="actions">
                  {#if item.template}
                    <button
                      class="btn btn-secondary btn-sm"
                      onclick={() => rebuildTemplate(item.type, item.title)}
                      disabled={templateRebuild.running !== ''}
                    >
                      {templateRebuild.running === item.type ? 'Rebuilding...' : 'Rebuild'}
                    </button>
                  {/if}
                  {#if item.prebuiltImage && !item.prebuiltImage.required}
                    <button class="btn btn-secondary btn-sm" onclick={() => togglePrebuiltImage(item)}>
                      {item.prebuiltImage.enabled ? 'Stop using the image' : 'Use prebuilt image'}
                    </button>
                  {/if}
                  {#if canSetBeta}
                    <button class="btn btn-secondary btn-sm" onclick={() => toggleBeta(item)}>
                      {item.beta ? 'Launch for everyone' : 'Make beta'}
                    </button>
                  {/if}
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</section>

<style>
  .head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }

  h2 {
    margin: 0 0 6px 0;
    font-size: var(--font-size-xl);
  }

  .note {
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--ui-text-muted);
    max-width: 70ch;
  }

  .note.result {
    margin: 8px 0;
    color: var(--ui-success);
  }

  .note.error {
    color: var(--ui-danger);
  }

  .storage-total {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 10px;
    margin: 12px 0 0;
    font-size: var(--font-size-md);
  }

  .storage-total strong {
    font-variant-numeric: tabular-nums;
  }

  .storage-total .sub {
    margin-top: 0;
  }

  .storage-label {
    color: var(--ui-text-secondary);
  }

  .table-wrap {
    overflow-x: auto;
    margin-top: 12px;
  }

  table {
    width: 100%;
    min-width: 820px;
    table-layout: fixed;
    border-collapse: collapse;
    font-size: var(--font-size-md);
  }

  .col-type {
    width: 24%;
  }

  .col-versions {
    width: 34%;
  }

  .col-template {
    width: 26%;
  }

  .col-actions {
    width: 16%;
  }

  th,
  td {
    text-align: left;
    vertical-align: top;
    padding: 10px 10px;
    border-bottom: 1px solid var(--ui-border-soft);
  }

  .type-name {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .sub {
    display: block;
    margin-top: 2px;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  code {
    display: block;
    margin-top: 4px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--font-size-xs);
  }

  .tag {
    padding: 1px 6px;
    border-radius: 4px;
    font-size: var(--font-size-2xs);
    font-weight: bold;
  }

  .tag.beta {
    background: var(--btn-purple);
    color: var(--on-purple);
  }

  .versions {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .version-name {
    font-weight: bold;
    margin-right: 6px;
  }

  .version-value {
    font-variant-numeric: tabular-nums;
    margin-right: 8px;
  }

  .version-value.muted {
    color: var(--ui-text-muted);
    font-style: italic;
  }

  .versions a {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: var(--ui-accent);
    font-size: var(--font-size-sm);
    white-space: nowrap;
  }

  .status {
    font-weight: bold;
    color: var(--ui-warning);
  }

  .status.ok {
    color: var(--ui-success);
  }

  .region-templates {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
    gap: 8px 12px;
  }

  .region-templates li {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .region-templates .sub {
    margin-top: 0;
    white-space: nowrap;
  }

  .region-id {
    font-family: var(--font-mono, monospace);
    font-size: var(--font-size-sm);
    color: var(--ui-text-secondary);
  }

  .actions {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }

  .actions .btn {
    padding-block: 6px;
    white-space: normal;
    text-align: center;
  }
</style>
