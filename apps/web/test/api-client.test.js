import { afterEach, describe, expect, test, vi } from 'vitest';
import { ApiError, errorMessage, onUnauthorized, request, requestData } from '../src/lib/api/client.js';

const answer = (status, body) =>
  vi.fn(async () => new Response(body === undefined ? '' : JSON.stringify(body), { status }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('API client', () => {
  test('sends JSON to /api/v1 and returns the body', async () => {
    const fetch = answer(200, { success: true, data: { id: 1 } });
    vi.stubGlobal('fetch', fetch);

    await expect(request('/spaces', { method: 'POST', body: { name: 'game' } })).resolves.toEqual({
      success: true,
      data: { id: 1 },
    });
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe('/api/v1/spaces');
    expect(options).toMatchObject({ method: 'POST', body: '{"name":"game"}' });
    expect(options.headers['Content-Type']).toBe('application/json');
  });

  test('turns error answers into an ApiError with the server message', async () => {
    vi.stubGlobal('fetch', answer(409, { success: false, message: 'Name taken' }));

    const error = await request('/spaces').catch((err) => err);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(409);
    expect(error.message).toBe('Name taken');
    expect(errorMessage(error, 'Fallback')).toBe('Name taken');
  });

  test('uses the fallback message when the server gives none', async () => {
    vi.stubGlobal('fetch', answer(500));
    await expect(request('/spaces', { fallback: "Couldn't load spaces" })).rejects.toThrow("Couldn't load spaces");
  });

  test('marks network failures so screens can say so', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );

    const error = await request('/spaces').catch((err) => err);
    expect(error.network).toBe(true);
    expect(errorMessage(error, 'Fallback', 'You seem to be offline')).toBe('You seem to be offline');
  });

  test('tells every listener when the session has ended', async () => {
    const listener = vi.fn();
    const stop = onUnauthorized(listener);
    vi.stubGlobal('fetch', answer(401, { success: false, message: 'Sign in' }));

    await expect(request('/users/me')).rejects.toThrow('Sign in');
    expect(listener).toHaveBeenCalledOnce();
    stop();
  });

  test('requestData spreads object data next to the message', async () => {
    vi.stubGlobal('fetch', answer(200, { success: true, message: 'Saved', data: { id: 3 } }));
    await expect(requestData('/spaces/3')).resolves.toEqual({ success: true, message: 'Saved', id: 3 });
  });
});
