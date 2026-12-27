<script>
  import { onMount } from 'svelte';
  import { confirmAction } from '../confirm.svelte.js';
  import { errorMessage } from '../api/client.js';
  import { deleteBlockedSignIn, listBlockedSignIns } from '../api/admin.js';
  import { formatDateTime } from './helpers.js';

  let blocks = $state([]);
  let error = $state('');

  onMount(async () => {
    try {
      blocks = (await listBlockedSignIns()).data;
    } catch (err) {
      error = errorMessage(err, "Couldn't load the deleted accounts that are blocked.");
    }
  });

  async function remove(block) {
    const done = await confirmAction({
      title: `Let ${block.label ?? 'them'} sign up again?`,
      message: 'The person behind this deleted account can make a new one. Their old spaces and files stay deleted.',
      confirmLabel: 'Remove block',
      busyLabel: 'Removing…',
      action: () => deleteBlockedSignIn(block.id),
    });
    if (done) blocks = blocks.filter((item) => item.id !== block.id);
  }
</script>

{#if error}
  <p class="note" role="alert">{error}</p>
{:else if blocks.length > 0}
  <section>
    <h2>Deleted while suspended</h2>
    <p class="note">
      These people can't sign up again. Only their HCA ID and a scrambled copy of their email are kept, so the list
      can't show who they are. The admin log has the username from when the account was deleted.
    </p>
    <div class="table-container">
      <table>
        <thead>
          <tr>
            <th>Account</th>
            <th>Reason</th>
            <th>Suspended</th>
            <th>By</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {#each blocks as block (block.id)}
            <tr>
              <td class="nowrap">{block.label ?? '—'}</td>
              <td>{block.reason ?? '—'}</td>
              <td class="nowrap">{formatDateTime(block.created_at)}</td>
              <td>{block.blocked_by ?? '—'}</td>
              <td><button class="btn btn-secondary btn-sm" onclick={() => remove(block)}>Remove block</button></td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
{/if}

<style>
  section {
    margin-top: 28px;
  }

  h2 {
    margin: 0 0 4px;
    font-size: var(--font-size-lg);
  }

  .note {
    margin: 0;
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

  .nowrap {
    white-space: nowrap;
  }
</style>
