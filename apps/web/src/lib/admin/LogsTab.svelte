<script>
  import { onMount } from 'svelte';
  import { errorMessage } from '../api/client.js';
  import { getLogs } from '../api/admin.js';
  import { formatDateTime } from '../dates.js';

  const LABELS = {
    'user.limits': 'Changed limits',
    'user.roles': 'Changed roles',
    'user.superadmin': 'Changed superadmin',
    'role.create': 'Created role',
    'role.update': 'Edited role',
    'role.delete': 'Deleted role',
    'user.beta': 'Changed beta access',
    'user.sign_out': 'Signed out everywhere',
    'mcp_token.create': 'Created MCP token',
    'mcp_token.revoke': 'Revoked MCP token',
    'sign_in_emails.nearly_used': 'Sign-in emails nearly used up',
    'user.stop_spaces': 'Stopped running spaces',
    'user.suspend': 'Suspended account',
    'user.unsuspend': 'Lifted suspension',
    'user.unblock': 'Let a deleted account sign up again',
    'user.delete': 'Deleted user',
    'user.note_add': 'Added a note',
    'user.note_delete': 'Deleted a note',
    'space.delete': 'Deleted space',
    'space.usage_check': 'Checked unusual runs',
    'space.lock': 'Locked space',
    'space.unlock': 'Unlocked space',
    'space.hackatime_exclude': 'Left space out of Hackatime stats',
    'hackatime.recalculate': 'Recalculated Hackatime time',
    'space.hackatime_include': 'Counted space in Hackatime stats again',
    'space.browse': 'Browsed files',
    'space.read': 'Opened file',
    'space.download': 'Downloaded file',
    'space.full_access': 'Opened space (full access)',
    'space.release': 'Stopped space after moderation',
    'hackatime.import': 'Imported old server Hackatime time',
    rebuild_templates: 'Rebuilt space type templates',
    'space_type.beta': 'Changed whether a space type is beta',
    'space_type.prebuilt_image': 'Changed whether a space type starts from its prebuilt image',
    'event.create': 'Created event',
    'event.update': 'Edited event',
    'event.remove_attendee': 'Removed someone from an event',
    'event.delete': 'Deleted event',
    'event.restore_attendee': 'Allowed someone back into an event',
  };

  let entries = $state([]);
  let actions = $state([]);
  let action = $state('');
  let search = $state('');
  let hasMore = $state(false);
  let loading = $state(false);
  let error = $state('');
  let searchTimer;

  const label = (name) => LABELS[name] || name;

  const roleText = (roles) => (roles?.is_superadmin ? 'superadmin' : roles?.is_admin ? 'admin' : 'user');

  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const spaceName = (d) => [d.type, d.name].filter(Boolean).join(' · ');
  const joined = (...parts) => parts.filter(Boolean).join(', ');

  function fallback(d) {
    return Object.entries(d)
      .filter(([, value]) => value !== null && value !== undefined && typeof value !== 'object')
      .map(([key, value]) => `${key.replaceAll('_', ' ')}: ${value === true ? 'yes' : value === false ? 'no' : value}`)
      .join(', ');
  }

  const LIMIT_NAMES = { max_spaces: 'max spaces', max_running: 'running at once', max_storage_gb: 'storage in GB' };

  function describe(entry) {
    const d = entry.details || {};
    switch (entry.action) {
      case 'user.limits':
        return Object.entries(d)
          .map(([field, change]) => `${LIMIT_NAMES[field] ?? field} from ${change.from} to ${change.to}`)
          .join(', ');
      case 'user.roles':
        return d.from
          ? `from ${roleText(d.from)} to ${roleText(d.to)}`
          : joined(
              [...(d.added ?? []).map((name) => `+${name}`), ...(d.removed ?? []).map((name) => `−${name}`)].join(', '),
              d.waiting_for_login && 'when they first sign in',
            );
      case 'user.superadmin':
        return d.to ? 'made superadmin' : 'superadmin removed';
      case 'role.create':
        return `${d.name}: ${plural((d.permissions ?? []).length, 'permission')}`;
      case 'role.update':
        return joined(
          [
            d.renamed_from ? `renamed from ${d.renamed_from} to ${d.name}` : d.name,
            ...(d.added ?? []).map((key) => `+${key}`),
            ...(d.removed ?? []).map((key) => `−${key}`),
          ].join(', '),
          d.grants && 'changed which roles it can give',
        );
      case 'role.delete':
        return d.name;
      case 'user.beta':
        return d.to ? 'given' : 'removed';
      case 'user.sign_out':
        return joined(plural(d.sessions ?? 0, 'device'), d.mcp_tokens && plural(d.mcp_tokens, 'MCP token'));
      case 'sign_in_emails.nearly_used':
        return `${d.used} of ${d.limit} sent that hour`;
      case 'mcp_token.create':
        return joined(d.name, d.read_only === true && 'read-only', d.read_only === false && 'full powers');
      case 'mcp_token.revoke':
        return d.names ? d.names.join(', ') : fallback(d);
      case 'user.stop_spaces':
        return d.spaces?.length ? d.spaces.map((id) => `#${id}`).join(', ') : 'none running';
      case 'user.delete':
        return joined(
          d.username,
          plural(d.spaces?.length ?? 0, 'space'),
          d.sign_in_blocked && "suspended, so they can't sign up again",
        );
      case 'user.suspend':
        return joined(
          `signed out of ${plural(d.sessions ?? 0, 'device')}`,
          `stopped ${plural(d.spaces?.length ?? 0, 'space')}`,
          d.failed_spaces?.length && `couldn't stop ${d.failed_spaces.map((id) => `#${id}`).join(', ')} right away`,
        );
      case 'user.note_delete':
        return d.author ? `written by ${d.author}` : '';
      case 'user.unsuspend':
        return d.suspended_reason ? `had been suspended for: ${d.suspended_reason}` : '';
      case 'user.unblock':
        return joined(d.label, d.blocked_for && `had been blocked for: ${d.blocked_for}`);
      case 'space.delete':
        return spaceName(d);
      case 'space.usage_check':
        return joined(spaceName(d), `#${d.space_id}`, plural(d.runs ?? 0, 'run'));
      case 'space.lock':
        return joined(spaceName(d), d.was_running && 'was running');
      case 'space.unlock':
        return joined(spaceName(d), d.locked_reason && `had been locked for: ${d.locked_reason}`);
      case 'space.full_access':
        return joined(spaceName(d), d.was_running && 'was running', d.locked && 'locked');
      case 'space.hackatime_exclude':
      case 'space.hackatime_include':
        return spaceName(d);
      case 'space.browse':
      case 'space.read':
      case 'space.download':
        return d.path ?? '';
      case 'space.release':
      case 'hackatime.recalculate':
        return '';
      case 'hackatime.import':
        return `${d.users ?? 0} ${d.users === 1 ? 'person' : 'people'} to import`;
      case 'event.create':
        return `${d.name} (${[d.code, d.status, d.maxPeople && `max ${d.maxPeople} people`].filter(Boolean).join(', ')})`;
      case 'event.update':
        return [
          d.name,
          ...Object.entries(d.changes ?? {}).map(
            ([key, change]) =>
              `${key === 'maxPeople' ? 'max people' : key} ${change.from ?? 'none'} → ${change.to ?? 'none'}`,
          ),
        ].join(', ');
      case 'event.remove_attendee':
        return `${d.username} from ${d.name}`;
      case 'event.restore_attendee':
        return `${d.username} into ${d.name}`;
      case 'event.delete':
        return `${d.name} (${d.code}), ${d.attendees ?? 0} ${d.attendees === 1 ? 'person' : 'people'} lost access${d.stopped ? `, ${d.stopped} running ${d.stopped === 1 ? 'space' : 'spaces'} stopped` : ''}`;
      case 'space_type.beta':
        return `${d.title ?? d.type}: ${d.to ? 'made beta' : 'launched for everyone'}`;
      case 'space_type.prebuilt_image':
        return `${d.title ?? d.type}: ${d.to ? `starts from ${d.image}` : 'installs everything when created'}`;
      case 'rebuild_templates':
        return (d.templates ?? [])
          .map((template) => {
            const name = template.region ? `${template.type} (${template.region})` : template.type;
            return template.ok ? name : `${name} failed: ${template.error}`;
          })
          .join(', ');
      default:
        return fallback(d);
    }
  }

  function target(entry) {
    const parts = [];
    if (entry.target_email) parts.push(entry.target_email);
    if (entry.target_space_id)
      parts.push(`space #${entry.target_space_id}${entry.target_space_name ? ` (${entry.target_space_name})` : ''}`);
    return parts.join(' · ') || '—';
  }

  async function load(more = false) {
    loading = true;
    error = '';
    try {
      const data = await getLogs({
        action: action || null,
        search: search || null,
        before: more && entries.length ? entries[entries.length - 1].id : null,
      });
      entries = more ? [...entries, ...data.data.entries] : data.data.entries;
      actions = data.data.actions;
      hasMore = data.data.hasMore;
    } catch (err) {
      error = errorMessage(err, "Couldn't load the log.", "Couldn't load the log.");
    } finally {
      loading = false;
    }
  }

  function searchChanged() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => load(), 300);
  }

  onMount(() => load());
</script>

<div class="spaces-controls">
  <input
    type="text"
    class="search-input"
    aria-label="Search the log"
    placeholder="Search by email or space ID..."
    bind:value={search}
    oninput={searchChanged}
  />
  <select class="sort-select" aria-label="Action" bind:value={action} onchange={() => load()}>
    <option value="">All actions</option>
    {#each actions as name}
      <option value={name}>{label(name)}</option>
    {/each}
  </select>
</div>
<p class="stat-sub">
  Changes made in this panel, and every space and file opened while moderating. Superadmins and roles with “Read the
  admin log” can see it.
</p>

{#if error}
  <p class="stat-sub">{error}</p>
{:else if loading && entries.length === 0}
  <p class="loading-note">Loading log...</p>
{:else}
  <div class="table-container">
    <table>
      <thead>
        <tr>
          <th>When</th>
          <th>Who</th>
          <th>Action</th>
          <th>Target</th>
          <th>Details</th>
          <th>Reason</th>
        </tr>
      </thead>
      <tbody>
        {#each entries as entry (entry.id)}
          <tr>
            <td class="nowrap">{formatDateTime(entry.created_at)}</td>
            <td>{entry.actor_email ?? '—'}</td>
            <td>{label(entry.action)}</td>
            <td>{target(entry)}</td>
            <td class="details">{describe(entry) || '—'}</td>
            <td>{entry.reason ?? '—'}</td>
          </tr>
        {:else}
          <tr><td colspan="6">Nothing logged yet.</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if hasMore}
    <button class="btn btn-quiet show-more" disabled={loading} onclick={() => load(true)}>
      {loading ? 'Loading...' : 'Show older'}
    </button>
  {/if}
{/if}

<style>
  .spaces-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-bottom: 15px;
  }

  .search-input {
    flex: 1;
    min-width: 200px;
  }

  .stat-sub {
    margin: 6px 0 0 0;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  .loading-note {
    color: var(--ui-text-muted);
  }

  .table-container {
    overflow-x: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 10px;
  }

  th,
  td {
    padding: 10px;
    text-align: left;
    border-bottom: 1px solid var(--ui-border);
  }

  th {
    background-color: var(--ui-surface-alt);
    font-weight: bold;
  }

  .nowrap {
    white-space: nowrap;
  }

  .details {
    font-size: var(--font-size-sm);
    word-break: break-word;
  }

  .show-more {
    display: flex;
    margin: 15px auto 0;
  }
</style>
