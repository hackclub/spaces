import { afterEach, describe, expect, test, vi } from 'vitest';
import { ApiError, api, errorMessage, flatten, onUnauthorized, unwrap } from '../src/lib/api/client.js';
import { createSpace } from '../src/lib/api/spaces.js';

const answer = (status, body) =>
  vi.fn(
    async () =>
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      }),
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('API client', () => {
  test('sends JSON to /api/v1 and returns the body', async () => {
    const fetch = answer(200, { success: true, data: { id: 1 } });
    vi.stubGlobal('fetch', fetch);

    await expect(unwrap(api.POST('/spaces', { body: { type: 'code-server', name: 'game' } }))).resolves.toEqual({
      success: true,
      data: { id: 1 },
    });
    /** @type {Request} */
    const sent = fetch.mock.calls[0][0];
    expect(new URL(sent.url).pathname).toBe('/api/v1/spaces');
    expect(sent.method).toBe('POST');
    expect(sent.headers.get('Content-Type')).toBe('application/json');
    await expect(sent.json()).resolves.toEqual({ type: 'code-server', name: 'game' });
  });

  test('fills in path parameters', async () => {
    const fetch = answer(200, { success: true, data: { status: 'running' } });
    vi.stubGlobal('fetch', fetch);

    await unwrap(api.GET('/spaces/{spaceId}/status', { params: { path: { spaceId: 42 } } }));
    expect(new URL(fetch.mock.calls[0][0].url).pathname).toBe('/api/v1/spaces/42/status');
  });

  test('turns error answers into an ApiError with the server message', async () => {
    vi.stubGlobal('fetch', answer(409, { success: false, message: 'Name taken' }));

    const error = await unwrap(api.GET('/spaces')).catch((err) => err);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(409);
    expect(error.message).toBe('Name taken');
    expect(errorMessage(error, 'Fallback')).toBe('Name taken');
  });

  test('uses the fallback message when the server gives none', async () => {
    vi.stubGlobal('fetch', answer(500));
    await expect(unwrap(api.GET('/spaces'), "Couldn't load spaces")).rejects.toThrow("Couldn't load spaces");
  });

  test('marks network failures so screens can say so', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );

    const error = await unwrap(api.GET('/spaces')).catch((err) => err);
    expect(error.network).toBe(true);
    expect(errorMessage(error, 'Fallback', 'You seem to be offline')).toBe('You seem to be offline');
  });

  test('tells every listener when the session has ended', async () => {
    const listener = vi.fn();
    const stop = onUnauthorized(listener);
    vi.stubGlobal('fetch', answer(401, { success: false, message: 'Sign in' }));

    await expect(unwrap(api.GET('/users/me'))).rejects.toThrow('Sign in');
    expect(listener).toHaveBeenCalledOnce();
    stop();
  });

  test('flatten spreads object data next to the message', async () => {
    await expect(flatten(Promise.resolve({ success: true, message: 'Saved', data: { id: 3 } }))).resolves.toEqual({
      success: true,
      message: 'Saved',
      id: 3,
    });
    await expect(flatten(Promise.resolve({ success: true, data: [1, 2] }))).resolves.toEqual({
      success: true,
      data: [1, 2],
    });
  });

  test('the helpers keep returning the shapes the screens use', async () => {
    vi.stubGlobal('fetch', answer(200, { success: true, message: 'Created', data: { space: { id: 9 } } }));
    await expect(createSpace({ type: 'code-server', name: 'game' })).resolves.toEqual({
      success: true,
      message: 'Created',
      space: { id: 9 },
    });
  });
});
