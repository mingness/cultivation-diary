import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  NETWORK_ERROR,
  api,
  awaitCsrfToken,
  failedToLoad,
  errorFromResponse,
  setCsrfToken,
} from '../src/api/client.js';

afterEach(() => {
  vi.unstubAllGlobals();
  setCsrfToken(null);
});

describe('errorFromResponse', () => {
  it('reads the server error shape, including details', async () => {
    const response = Response.json(
      {
        code: 'limit_reached',
        message: 'x',
        requestId: 'req-1',
        details: { limit: 'submit', resetsAt: '2026-10-16T00:00:00+08:00' },
      },
      { status: 409, headers: { 'x-request-id': 'header-id' } },
    );
    const error = await errorFromResponse(response);
    expect(error).toMatchObject({ status: 409, code: 'limit_reached', requestId: 'req-1' });
    expect(error.details).toEqual({ limit: 'submit', resetsAt: '2026-10-16T00:00:00+08:00' });
  });

  it('falls back to the status and the header ID when a proxy answers with HTML', async () => {
    const response = new Response('<html>Bad Gateway</html>', {
      status: 502,
      headers: { 'x-request-id': 'header-id' },
    });
    expect(await errorFromResponse(response)).toMatchObject({
      status: 502,
      code: 'internal_error',
      requestId: 'header-id',
    });
    expect((await errorFromResponse(new Response('', { status: 429 }))).code).toBe('rate_limited');
  });
});

describe('ApiError.signedOut', () => {
  it('is true only for an ended session, not for a failed sign-in, which is also a 401', () => {
    expect(new ApiError(401, 'unauthorized', null).signedOut).toBe(true);
    expect(new ApiError(401, 'invalid_credentials', null).signedOut).toBe(false);
    expect(new ApiError(401, 'totp_invalid', null).signedOut).toBe(false);
  });
});

describe('failedToLoad', () => {
  const failed = (status: number, data?: unknown) =>
    failedToLoad({ isError: true, error: new ApiError(status, 'x', null), data });
  it('leaves what is on screen when the server can’t be reached, but not an entry that is gone', () => {
    expect(failed(0, {})).toBe(false);
    expect(failed(503, {})).toBe(false);
    expect(failed(404, {})).toBe(true);
    expect(failed(0)).toBe(true);
  });
});

describe('api', () => {
  it('finds a token before the first change when opened from the device, and sends nothing without one', async () => {
    const sent: (string | null)[] = [];
    vi.stubGlobal('fetch', async (_path: string, init: RequestInit) => {
      sent.push(new Headers(init.headers).get('x-csrf-token'));
      return Response.json({ ok: true });
    });
    awaitCsrfToken(async () => setCsrfToken('found'));
    await api('GET', '/api/documents/mine');
    await api('PUT', '/api/documents/1/draft', {});
    expect(sent).toEqual([null, 'found']);

    setCsrfToken(null);
    // The server said nobody is signed in any more.
    awaitCsrfToken(async () => setCsrfToken(null));
    await expect(api('PUT', '/api/documents/1/draft', {})).rejects.toMatchObject({
      signedOut: true,
    });
    expect(sent).toHaveLength(2);
  });

  it('sends the CSRF token on changes only, and the device’s time zone on every call', async () => {
    const fetch = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetch);
    setCsrfToken('token-1');

    await api('GET', '/api/me');
    await api('PUT', '/api/me', { theme: 'dark' });

    const headersOf = (call: number) =>
      (fetch.mock.calls[call] as unknown as [string, RequestInit])[1].headers as Record<
        string,
        string
      >;
    expect(headersOf(0)['x-csrf-token']).toBeUndefined();
    expect(headersOf(1)['x-csrf-token']).toBe('token-1');
    // The server dates entries and resets limits in this zone (D45); without it the user's day would be UTC's.
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect([headersOf(0)['x-time-zone'], headersOf(1)['x-time-zone']]).toEqual([zone, zone]);
  });

  it('turns a network failure into an ApiError the screens can show', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    await expect(api('GET', '/api/me')).rejects.toMatchObject({
      status: 0,
      code: NETWORK_ERROR,
      requestId: null,
    });
  });
});
