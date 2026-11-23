<script>
  import { onMount } from 'svelte';
  import { listSpaceTypes, rebuildTemplates } from '../api/admin.js';
  import { formatDateTime } from '../dates.js';

  let types = $state([]);
  let loading = $state(true);
  let error = $state('');
  let rebuilding = $state('');
  let message = $state('');

  const KIND_LABELS = { editor: 'Code editor', gui: 'Desktop app', web: 'Web app' };

  function formatBytes(bytes) {
    if (!bytes) return '—';
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit += 1;
    }
    return `${value.toFixed(unit ? 1 : 0)} ${units[unit]}`;
  }

  function versionText(item, version) {
    if (version.current) return version.current;
    if (!version.fromTemplate) return 'always the newest';
    if (item.template?.current) return 'not recorded yet, rebuild to see it';
    return 'unknown until the template is built';
  }

  function templateStatus(template) {
    if (template.current) return 'Ready';
    return template.builtAt ? 'Outdated, using the slow path' : 'Not built, using the slow path';
  }

  async function load() {
    try {
      types = (await listSpaceTypes()).data;
      error = '';
    } catch (err) {
      error = err.message;
    } finally {
      loading = false;
    }
  }

  async function rebuild(type = null) {
    rebuilding = type ?? 'all';
    message = '';
    try {
      let data;
      let ok = true;
      try {
        data = await rebuildTemplates(type);
      } catch (err) {
        if (err.network) throw err;
        data = err.data;
        ok = false;
      }
      if (data.data?.types) types = data.data.types;
      const failed = (data.data?.results || []).filter((result) => !result.ok);
      message =
        ok && !failed.length
          ? type
            ? `${types.find((item) => item.type === type)?.title ?? type} template rebuilt.`
            : 'All templates rebuilt.'
          : failed.length
            ? `Couldn't rebuild ${failed.map((result) => result.type).join(', ')}: ${failed[0].error}`
            : data.message || 'Failed to rebuild';
    } catch (err) {
      message = 'Failed to rebuild';
    } finally {
      rebuilding = '';
    }
  }

  onMount(load);
</script>

<section class="space-types">
  <div class="head">
    <div>
      <h2>Space types</h2>
      <p class="note">
        Desktop apps start from templates, so they skip installing and downloading the app. Templates rebuild by
        themselves once a week, or within a day when a type's image changes. Rebuilding picks up the newest version of
        linuxserver images.
      </p>
    </div>
    <button class="btn btn-secondary" onclick={() => rebuild()} disabled={rebuilding !== ''}>
      {rebuilding === 'all' ? 'Rebuilding all, this takes a few minutes...' : 'Rebuild all templates'}
    </button>
  </div>

  {#if message}<p class="note result">{message}</p>{/if}

  {#if loading}
    <p class="note">Loading space types...</p>
  {:else if error}
    <p class="note error">{error}</p>
  {:else}
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Type</th>
            <th>Versions</th>
            <th>Template</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {#each types as item (item.type)}
            <tr>
              <td>
                <strong>{item.title}</strong>
                {#if item.beta}<span class="tag beta">Beta</span>{/if}
                <span class="sub">{item.category} · {KIND_LABELS[item.kind] ?? item.kind}</span>
                {#if item.source}<code>{item.source}</code>{/if}
              </td>
              <td>
                <ul class="versions">
                  {#each item.versions as version}
                    <li>
                      <span class="version-name">{version.name}</span>
                      <span class="version-value" class:muted={!version.current}>{versionText(item, version)}</span>
                      <a href={version.latestUrl} target="_blank" rel="noopener noreferrer" class="latest-link"
                        >Latest <svg
                          viewBox="0 0 24 24"
                          width="13"
                          height="13"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          aria-hidden="true"
                          ><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path
                            d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4"
                          /></svg
                        ></a
                      >
                      {#if version.note}<span class="sub">{version.note}</span>{/if}
                    </li>
                  {/each}
                </ul>
              </td>
              <td>
                {#if item.template}
                  <span class:ok={item.template.current} class="status">{templateStatus(item.template)}</span>
                  <span class="sub">Built {formatDateTime(item.template.builtAt)}</span>
                  <span class="sub">{formatBytes(item.template.sizeBytes)}</span>
                {:else}
                  <span class="sub">No template, installs fresh each time</span>
                {/if}
              </td>
              <td>
                {#if item.template}
                  <button
                    class="btn btn-secondary btn-sm"
                    onclick={() => rebuild(item.type)}
                    disabled={rebuilding !== ''}
                  >
                    {rebuilding === item.type ? 'Rebuilding...' : 'Rebuild'}
                  </button>
                {/if}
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

  .table-wrap {
    overflow-x: auto;
    margin-top: 12px;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--font-size-md);
  }

  th,
  td {
    text-align: left;
    vertical-align: top;
    padding: 12px 10px;
    border-bottom: 1px solid var(--ui-border-soft);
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
    font-size: var(--font-size-xs);
  }

  .tag {
    margin-left: 6px;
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
    gap: 8px;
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
</style>
