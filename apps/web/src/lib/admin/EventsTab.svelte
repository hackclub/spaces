<script>
  import { onMount } from 'svelte';
  import { errorMessage } from '../api/client.js';
  import {
    createEvent,
    deleteEvent,
    listEventAttendees,
    listEvents,
    removeEventAttendee,
    restoreEventAttendee,
    updateEvent,
  } from '../api/admin.js';
  import { confirmAction } from '../confirm.svelte.js';
  import { formatDateTime } from '../dates.js';

  /** @typedef {'Upcoming' | 'Active' | 'Ended'} EventStatus */
  /** @type {EventStatus[]} */
  const STATUSES = ['Upcoming', 'Active', 'Ended'];

  let events = $state([]);
  let loading = $state(true);
  let error = $state('');
  let notice = $state('');
  let creating = $state(false);
  /** @returns {{ name: string, code: string, status: EventStatus, maxPeople: string }} */
  const emptyDraft = () => ({ name: '', code: '', status: 'Upcoming', maxPeople: '' });
  let draft = $state(emptyDraft());
  let saving = $state('');
  let editing = $state(null);
  let open = $state(null);
  let attendees = $state([]);
  let attendeesLoading = $state(false);
  let copied = $state('');
  let copiedTimer;

  const joinLink = (code) => `${window.location.origin}/join?code=${encodeURIComponent(code)}`;
  const capOf = (value) => {
    const number = Number(String(value).trim());
    return String(value).trim() && Number.isInteger(number) && number > 0 ? number : null;
  };

  const ORDER = { Active: 0, Upcoming: 1, Ended: 2 };
  const sorted = $derived(
    [...events].sort(
      (a, b) =>
        ORDER[a.status] - ORDER[b.status] ||
        (Date.parse(b.endedAt ?? '') || 0) - (Date.parse(a.endedAt ?? '') || 0) ||
        a.name.localeCompare(b.name),
    ),
  );

  function say(message) {
    notice = message;
    error = '';
  }

  function fail(err, fallback) {
    error = errorMessage(err, fallback);
    notice = '';
  }

  async function load() {
    try {
      events = (await listEvents()).data;
      error = '';
    } catch (err) {
      fail(err, "Couldn't load events.");
    } finally {
      loading = false;
    }
  }

  async function create() {
    saving = 'new';
    try {
      const body = { name: draft.name.trim(), status: draft.status };
      if (draft.code.trim()) body.code = draft.code.trim();
      if (capOf(draft.maxPeople)) body.maxPeople = capOf(draft.maxPeople);
      const result = await createEvent(body);
      events = [...events, result.data];
      say(`${result.data.name} created with code ${result.data.code}.`);
      draft = emptyDraft();
      creating = false;
    } catch (err) {
      fail(err, "Couldn't create the event.");
    } finally {
      saving = '';
    }
  }

  async function save(item, changes, message) {
    saving = item.id;
    try {
      const result = await updateEvent(item.id, changes);
      events = events.map((event) => (event.id === item.id ? { ...event, ...result.data } : event));
      say(message(result.data));
      return true;
    } catch (err) {
      fail(err, "Couldn't save the event.");
      return false;
    } finally {
      saving = '';
    }
  }

  function changeStatus(item, status) {
    save(item, { status }, (event) => {
      if (status === 'Active') return `${event.name} is active. Its code works now.`;
      if (status === 'Ended' && event.accessEndsAt) {
        return `${event.name} has ended. Its code no longer works, and people who joined keep access until ${formatDateTime(event.accessEndsAt)}.`;
      }
      return `${event.name} is ${status.toLowerCase()}. Its code no longer works.`;
    });
  }

  function startEditing(item) {
    editing = {
      id: item.id,
      name: item.name,
      code: item.code,
      maxPeople: item.maxPeople ? String(item.maxPeople) : '',
    };
  }

  async function saveEdit(item) {
    const changes = {};
    if (editing.name.trim() !== item.name) changes.name = editing.name.trim();
    if (editing.code.trim().toUpperCase() !== item.code) changes.code = editing.code.trim();
    if (capOf(editing.maxPeople) !== (item.maxPeople ?? null)) changes.maxPeople = capOf(editing.maxPeople);
    if (!Object.keys(changes).length) {
      editing = null;
      return;
    }
    if (await save(item, changes, (event) => `${event.name} saved.`)) editing = null;
  }

  async function toggleAttendees(item) {
    if (open === item.id) {
      open = null;
      return;
    }
    open = item.id;
    attendees = [];
    attendeesLoading = true;
    try {
      attendees = (await listEventAttendees(item.id)).data.attendees;
    } catch (err) {
      fail(err, "Couldn't load who joined.");
    } finally {
      attendeesLoading = false;
    }
  }

  async function remove(item, person) {
    await confirmAction({
      title: `Remove ${person.username} from ${item.name}?`,
      message:
        "They lose access from this event and can't use its code again unless you allow them back. Their account, spaces and sessions stay.",
      confirmLabel: 'Remove',
      busyLabel: 'Removing...',
      action: async () => {
        try {
          await removeEventAttendee(item.id, person.id);
        } catch (err) {
          throw new Error(errorMessage(err, 'Something went wrong. Try again in a moment.'), { cause: err });
        }
        attendees = attendees.map((attendee) =>
          attendee.id === person.id ? { ...attendee, removed_at: new Date().toISOString() } : attendee,
        );
        events = events.map((event) =>
          event.id === item.id ? { ...event, attendees: Math.max(0, event.attendees - 1) } : event,
        );
        say(`${person.username} removed from ${item.name}.`);
      },
    });
  }

  async function allowBack(item, person) {
    try {
      await restoreEventAttendee(item.id, person.id);
    } catch (err) {
      fail(err, "Couldn't allow them back.");
      return;
    }
    attendees = attendees.map((attendee) => (attendee.id === person.id ? { ...attendee, removed_at: null } : attendee));
    events = events.map((event) => (event.id === item.id ? { ...event, attendees: event.attendees + 1 } : event));
    say(`${person.username} can use ${item.name}'s code again.`);
  }

  async function removeEvent(item) {
    const people = item.attendees;
    await confirmAction({
      title: `Delete ${item.name}?`,
      message: people
        ? `Its code stops working, and the ${people} ${people === 1 ? 'person who joined loses' : 'people who joined lose'} access from it right away. Running spaces stop unless their owner has access another way. Accounts and spaces stay.`
        : 'Its code stops working.',
      warning: "This can't be undone.",
      confirmLabel: 'Delete event',
      busyLabel: 'Deleting...',
      action: async () => {
        try {
          await deleteEvent(item.id);
        } catch (err) {
          throw new Error(errorMessage(err, 'Something went wrong. Try again in a moment.'), { cause: err });
        }
        events = events.filter((event) => event.id !== item.id);
        if (open === item.id) open = null;
        say(`${item.name} deleted.`);
      },
    });
  }

  async function copyLink(item) {
    try {
      await navigator.clipboard.writeText(joinLink(item.code));
      copied = item.id;
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => (copied = ''), 1500);
    } catch {
      fail(null, "Couldn't copy the link.");
    }
  }

  onMount(() => {
    load();
    return () => clearTimeout(copiedTimer);
  });
</script>

<section class="events">
  <div class="head">
    <div>
      <h2>Events</h2>
      <p class="note">
        People join an active event with its code, then confirm their email with a code we send them. They can create
        and start spaces without HCA verification or a club until 2 days after the event ends. Codes only work while
        their event is Active. Events are kept in the Events table in Airtable.
      </p>
    </div>
    {#if !creating}
      <button class="btn btn-primary" onclick={() => (creating = true)}>New event</button>
    {/if}
  </div>

  {#if creating}
    <form
      class="new-event"
      onsubmit={(event) => {
        event.preventDefault();
        create();
      }}
    >
      <label class="field">
        <span class="field-label">Name</span>
        <input class="form-input" bind:value={draft.name} maxlength="100" required placeholder="Library workshop" />
      </label>
      <label class="field">
        <span class="field-label">Code <span class="optional">(optional)</span></span>
        <input
          class="form-input code-input"
          bind:value={draft.code}
          maxlength="64"
          autocomplete="off"
          spellcheck="false"
          placeholder="Made up for you"
        />
      </label>
      <label class="field">
        <span class="field-label">Max people <span class="optional">(optional)</span></span>
        <input
          class="form-input"
          type="number"
          min="1"
          max="100000"
          step="1"
          inputmode="numeric"
          bind:value={draft.maxPeople}
          placeholder="No limit"
        />
      </label>
      <label class="field">
        <span class="field-label">Status</span>
        <select class="form-input" bind:value={draft.status}>
          {#each STATUSES as status (status)}<option value={status}>{status}</option>{/each}
        </select>
      </label>
      <div class="form-actions">
        <button class="btn btn-primary" type="submit" disabled={saving === 'new' || !draft.name.trim()}>
          {saving === 'new' ? 'Creating...' : 'Create event'}
        </button>
        <button class="btn btn-secondary" type="button" onclick={() => (creating = false)}>Cancel</button>
      </div>
    </form>
  {/if}

  {#if notice}<p class="note result" role="status">{notice}</p>{/if}
  {#if error}<p class="note error" role="alert">{error}</p>{/if}

  {#if loading}
    <p class="note">Loading events...</p>
  {:else if !events.length}
    <p class="note empty">No events yet. Create one before a workshop and set it to Active when it starts.</p>
  {:else}
    <div class="table-wrap">
      <table>
        <colgroup>
          <col class="col-name" />
          <col class="col-code" />
          <col class="col-status" />
          <col class="col-people" />
          <col class="col-actions" />
        </colgroup>
        <thead>
          <tr>
            <th>Event</th>
            <th>Code</th>
            <th>Status</th>
            <th>People</th>
            <th><span class="visually-hidden">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {#each sorted as item (item.id)}
            <tr class:ended={item.status === 'Ended'}>
              {#if editing?.id === item.id}
                <td>
                  <input
                    class="form-input"
                    aria-label="Event name"
                    bind:value={editing.name}
                    maxlength="100"
                    required
                  />
                </td>
                <td>
                  <input
                    class="form-input code-input"
                    aria-label="Event code"
                    bind:value={editing.code}
                    maxlength="64"
                    spellcheck="false"
                  />
                </td>
              {:else}
                <td><strong>{item.name}</strong></td>
                <td>
                  <code class="code">{item.code}</code>
                  <button class="link-button copy" type="button" onclick={() => copyLink(item)}>
                    {copied === item.id ? 'Link copied' : 'Copy join link'}
                  </button>
                </td>
              {/if}
              <td>
                <select
                  class="form-input status-select status-{item.status.toLowerCase()}"
                  aria-label={`Status of ${item.name}`}
                  value={item.status}
                  disabled={saving === item.id}
                  onchange={(event) => changeStatus(item, event.currentTarget.value)}
                >
                  {#each STATUSES as status (status)}<option value={status}>{status}</option>{/each}
                </select>
                {#if item.status === 'Ended' && item.accessEndsAt}
                  <span class="access-until">
                    {Date.parse(item.accessEndsAt) > Date.now() ? 'Access until' : 'Access ended'}
                    {formatDateTime(item.accessEndsAt)}
                  </span>
                {/if}
              </td>
              <td>
                <button
                  class="link-button people"
                  type="button"
                  aria-expanded={open === item.id}
                  onclick={() => toggleAttendees(item)}
                >
                  {item.attendees}
                  {item.attendees === 1 ? 'person' : 'people'}
                </button>
                {#if editing?.id === item.id}
                  <label class="cap-edit">
                    <span>Max people</span>
                    <input
                      class="form-input cap-input"
                      type="number"
                      min="1"
                      max="100000"
                      step="1"
                      inputmode="numeric"
                      placeholder="No limit"
                      bind:value={editing.maxPeople}
                    />
                  </label>
                {:else if item.maxPeople}
                  <span class="cap" class:full={item.attendees + item.holds >= item.maxPeople}>
                    {item.attendees + item.holds >= item.maxPeople ? 'Full' : 'of'}
                    {item.maxPeople} max
                  </span>
                  {#if item.holds}
                    <span class="cap">{item.holds} {item.holds === 1 ? 'spot' : 'spots'} held</span>
                  {/if}
                {/if}
              </td>
              <td>
                <div class="actions">
                  {#if editing?.id === item.id}
                    <button
                      class="btn btn-primary btn-sm"
                      type="button"
                      disabled={saving === item.id || !editing.name.trim()}
                      onclick={() => saveEdit(item)}
                    >
                      {saving === item.id ? 'Saving...' : 'Save'}
                    </button>
                    <button class="btn btn-secondary btn-sm" type="button" onclick={() => (editing = null)}>
                      Cancel
                    </button>
                  {:else}
                    <button class="btn btn-secondary btn-sm" type="button" onclick={() => startEditing(item)}>
                      Edit
                    </button>
                    <button class="btn btn-secondary btn-sm" type="button" onclick={() => removeEvent(item)}>
                      Delete
                    </button>
                  {/if}
                </div>
              </td>
            </tr>
            {#if open === item.id}
              <tr class="attendees-row">
                <td colspan="5">
                  {#if attendeesLoading}
                    <p class="note">Loading who joined...</p>
                  {:else if !attendees.length}
                    <p class="note">Nobody has joined with this code yet.</p>
                  {:else}
                    <table class="attendees">
                      <thead>
                        <tr>
                          <th>Username</th>
                          <th>Email</th>
                          <th>Joined</th>
                          <th>Last signed in</th>
                          <th>Spaces</th>
                          <th><span class="visually-hidden">Actions</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        {#each attendees as person (person.id)}
                          <tr class:removed={person.removed_at}>
                            <td>
                              {person.username}
                              {#if person.removed_at}<span class="removed-tag">Removed</span>{/if}
                            </td>
                            <td class="email">{person.email}</td>
                            <td>{formatDateTime(person.first_signed_in_at)}</td>
                            <td>{formatDateTime(person.last_signed_in_at)}</td>
                            <td>{person.spaces}</td>
                            <td>
                              {#if person.removed_at}
                                <button
                                  class="btn btn-secondary btn-sm"
                                  type="button"
                                  onclick={() => allowBack(item, person)}
                                >
                                  Allow back
                                </button>
                              {:else}
                                <button
                                  class="btn btn-secondary btn-sm"
                                  type="button"
                                  onclick={() => remove(item, person)}
                                >
                                  Remove
                                </button>
                              {/if}
                            </td>
                          </tr>
                        {/each}
                      </tbody>
                    </table>
                  {/if}
                </td>
              </tr>
            {/if}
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
    margin: 8px 0;
    color: var(--ui-danger);
  }

  .note.empty {
    margin-top: 16px;
  }

  .new-event {
    display: grid;
    grid-template-columns: minmax(180px, 2fr) minmax(140px, 1fr) minmax(110px, 0.7fr) minmax(120px, 0.8fr) auto;
    align-items: end;
    gap: 12px;
    margin: 12px 0;
    padding: 16px;
    border: 1px solid var(--ui-border-soft);
    border-radius: var(--radius-lg);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .field-label {
    font-size: var(--font-size-sm);
    font-weight: bold;
  }

  .optional {
    font-weight: normal;
    color: var(--ui-text-muted);
  }

  .form-actions {
    display: flex;
    gap: 8px;
  }

  .code-input {
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .code-input::placeholder {
    text-transform: none;
    letter-spacing: normal;
  }

  .table-wrap {
    overflow-x: auto;
    margin-top: 12px;
  }

  table {
    width: 100%;
    min-width: 720px;
    table-layout: fixed;
    border-collapse: collapse;
    font-size: var(--font-size-md);
  }

  .col-name {
    width: 32%;
  }

  .col-code {
    width: 24%;
  }

  .col-status {
    width: 16%;
  }

  .col-people {
    width: 13%;
  }

  .col-actions {
    width: 15%;
  }

  th,
  td {
    text-align: left;
    vertical-align: middle;
    padding: 10px;
    border-bottom: 1px solid var(--ui-border-soft);
    overflow-wrap: anywhere;
  }

  tr.ended > td:not(:has(select)) {
    color: var(--ui-text-muted);
  }

  .code {
    display: block;
    font-size: var(--font-size-md);
    font-weight: bold;
    letter-spacing: 0.06em;
  }

  .copy {
    font-size: var(--font-size-xs);
  }

  .status-select {
    min-height: 32px;
    padding-block: 4px;
    font-weight: bold;
  }

  .status-active {
    color: var(--ui-success);
  }

  .status-ended {
    color: var(--ui-text-muted);
  }

  .people {
    font-variant-numeric: tabular-nums;
  }

  .cap,
  .access-until {
    display: block;
    margin-top: 4px;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  .cap.full {
    color: var(--ui-danger);
    font-weight: bold;
  }

  .cap-edit {
    display: grid;
    gap: 4px;
    margin-top: 6px;
    font-size: var(--font-size-xs);
    color: var(--ui-text-muted);
  }

  .cap-input {
    min-height: 32px;
    padding-block: 4px;
  }

  tr.removed td {
    color: var(--ui-text-muted);
  }

  .removed-tag {
    margin-left: 6px;
    font-size: var(--font-size-xs);
    font-weight: bold;
    color: var(--ui-danger);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .attendees-row > td {
    padding: 4px 10px 16px;
    background: color-mix(in srgb, var(--ui-text) 3%, transparent);
  }

  .attendees {
    min-width: 0;
    table-layout: auto;
    font-size: var(--font-size-sm);
  }

  .attendees th,
  .attendees td {
    padding: 8px;
  }

  .attendees .email {
    overflow-wrap: anywhere;
  }

  @media (max-width: 720px) {
    .new-event {
      grid-template-columns: 1fr;
    }
  }
</style>
