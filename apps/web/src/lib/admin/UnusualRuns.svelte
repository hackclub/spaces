<script>
  import { errorMessage } from '../api/client.js';
  import { checkUnusualRuns } from '../api/admin.js';
  import { formatBytes } from '../bytes.js';
  import { formatDateTime, formatHours } from './helpers.js';

  let { unusual, onshowspaces, onchecked } = $props();

  let checking = $state(null);
  let message = $state('');
  let error = $state('');

  async function check(space) {
    checking = space.space_id;
    message = '';
    error = '';
    try {
      message = (await checkUnusualRuns(space.space_id)).message;
      await onchecked?.();
    } catch (err) {
      error = errorMessage(err, "Couldn't mark it as checked.");
    } finally {
      checking = null;
    }
  }
</script>

<section aria-labelledby="unusual-runs">
  <h2 id="unusual-runs">Unusual runs</h2>
  <p class="note">
    Runs in the last {unusual.days} days that used at least {unusual.limits.cpu_hours} hours of processor time or sent at
    least
    {formatBytes(unusual.limits.sent_bytes)}. It can be mining, scanning or a proxy, or just a big project. Nothing is
    stopped automatically.
  </p>
  {#if message}<p class="note" role="status">{message}</p>{/if}
  {#if error}<p class="note" role="alert">{error}</p>{/if}
  {#if unusual.spaces.length > 0}
    <div class="table-container">
      <table>
        <thead>
          <tr>
            <th>Username</th>
            <th>Space</th>
            <th>Unusual runs</th>
            <th>Processor time</th>
            <th>Sent</th>
            <th>Received</th>
            <th>Last started</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {#each unusual.spaces as space (space.space_id)}
            <tr>
              <td>
                <button
                  class="btn btn-link btn-sm"
                  onclick={() => onshowspaces?.({ id: space.user_id, username: space.username, email: space.email })}
                >
                  {space.username}
                </button>
                <span class="detail">{space.email}</span>
              </td>
              <td>
                {space.space_name ?? '—'} #{space.space_id}{space.space_exists ? '' : ' (deleted)'}<span class="detail">
                  {space.type ?? ''}
                </span>
              </td>
              <td>{space.runs}</td>
              <td class="nowrap" class:over={space.cpu_hours >= unusual.limits.cpu_hours}>
                {formatHours(space.cpu_hours)}
              </td>
              <td class="nowrap" class:over={space.sent_bytes >= unusual.limits.sent_bytes}>
                {formatBytes(space.sent_bytes)}
              </td>
              <td class="nowrap">{formatBytes(space.received_bytes)}</td>
              <td>{formatDateTime(space.last_started)}</td>
              <td>
                <button
                  class="btn btn-secondary btn-sm nowrap"
                  disabled={checking !== null}
                  aria-label="Mark {space.space_name ?? 'space'} #{space.space_id} as checked"
                  onclick={() => check(space)}
                >
                  {checking === space.space_id ? 'Saving...' : 'Mark as checked'}
                </button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="note">
      The numbers are the highest of one run. A space marked as checked stays off this list for {unusual.days} days.
    </p>
  {:else}
    <p class="note">None left to check.</p>
  {/if}
</section>

<style>
  section {
    margin-bottom: 28px;
  }

  h2 {
    margin: 0;
    font-size: var(--font-size-lg);
  }

  .note {
    margin: 6px 0 0 0;
    font-size: var(--font-size-sm);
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

  .detail {
    display: block;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  td .btn-link {
    padding-left: 0;
  }

  .over {
    font-weight: bold;
  }

  .nowrap {
    white-space: nowrap;
  }
</style>
