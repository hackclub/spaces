import { describe, expect, test } from 'vitest';
import { confirmAction, confirmState } from '../src/lib/confirm.svelte.js';

describe('confirmAction', () => {
  test('opens a request with defaults and resolves with the answer', async () => {
    const answer = confirmAction({ title: 'Delete the space?' });
    const { request } = confirmState;

    expect(request).toMatchObject({
      title: 'Delete the space?',
      confirmLabel: 'Confirm',
      icon: 'warning',
      action: null,
    });

    confirmState.settle(request, true);
    await expect(answer).resolves.toBe(true);
    expect(confirmState.request).toBeNull();
  });

  test('a new request cancels the one still open', async () => {
    const first = confirmAction({ title: 'First' });
    const second = confirmAction({ title: 'Second' });

    await expect(first).resolves.toBe(false);
    expect(confirmState.request.title).toBe('Second');

    confirmState.settle(confirmState.request, false);
    await expect(second).resolves.toBe(false);
  });

  test('settling an old request leaves the open one alone', async () => {
    const first = confirmAction({ title: 'First' });
    const stale = confirmState.request;
    const second = confirmAction({ title: 'Second' });

    confirmState.settle(stale, true);
    await expect(first).resolves.toBe(false);
    expect(confirmState.request.title).toBe('Second');

    confirmState.settle(confirmState.request, true);
    await expect(second).resolves.toBe(true);
  });
});
