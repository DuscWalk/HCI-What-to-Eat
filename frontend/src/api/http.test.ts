// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { ApiError, apiRequest, ensureSession } from './http';

function stubFetch() {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('apiRequest', () => {
  it('uses the same-origin API prefix, sends credentials, and unwraps data for GET', async () => {
    const fetch = stubFetch().mockResolvedValueOnce(Response.json({ data: { items: [] } }));

    await expect(apiRequest<{ items: string[] }>('/shops?page=1')).resolves.toEqual({ items: [] });
    expect(fetch.mock.calls).toStrictEqual([['/api/v1/shops?page=1', { method: 'GET', credentials: 'include' }]]);
  });

  it('sends a serialized JSON body and media type only when given a body', async () => {
    const fetch = stubFetch().mockResolvedValueOnce(Response.json({ data: null }, { status: 201 }));
    const body = { settings: { autoPopupAfterSeconds: null } };

    await expect(apiRequest<null>('/me/settings', { method: 'PATCH', body })).resolves.toBeNull();
    expect(fetch.mock.calls).toStrictEqual([['/api/v1/me/settings', {
      method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }]]);
  });

  it('does not set a body or media type for DELETE and never parses a 204 body', async () => {
    const response = new Response(null, { status: 204 });
    const json = vi.spyOn(response, 'json');
    const fetch = stubFetch().mockResolvedValueOnce(response);

    await expect(apiRequest('/candidates', { method: 'DELETE' })).resolves.toBeUndefined();
    expect(fetch.mock.calls).toStrictEqual([['/api/v1/candidates', { method: 'DELETE', credentials: 'include' }]]);
    expect(json).not.toHaveBeenCalled();
  });

  it('preserves the status and public contract code, message and details as an ApiError', async () => {
    const error = {
      code: 'VALIDATION_ERROR', message: 'Invalid request.', details: [{ path: 'settings.candidateLimit', code: 'TOO_BIG' }],
    };
    stubFetch().mockResolvedValueOnce(Response.json({ error }, { status: 400 }));

    const result = await apiRequest('/me/settings').catch((caught: unknown) => caught);
    expect(result).toBeInstanceOf(ApiError);
    expect(result).toMatchObject({ name: 'ApiError', status: 400, ...error });
  });

  it('accepts contract errors without details', async () => {
    stubFetch().mockResolvedValueOnce(Response.json({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, { status: 404 }));

    await expect(apiRequest('/candidates')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND', details: undefined });
  });

  it('uses a safe fallback for non-JSON errors and bad success envelopes', async () => {
    stubFetch().mockResolvedValueOnce(new Response('<p>private proxy trace</p>', { status: 502 }))
      .mockResolvedValueOnce(Response.json({ result: 'private' }));

    await expect(apiRequest('/me/settings')).rejects.toMatchObject({ status: 502, code: 'HTTP_ERROR', message: '请求失败（HTTP 502），请重试。' });
    await expect(apiRequest('/me/settings')).rejects.toMatchObject({ status: 200, code: 'INVALID_RESPONSE', message: '服务响应格式异常，请重试。' });
  });

  it('maps fetch rejections without exposing the original exception', async () => {
    stubFetch().mockRejectedValueOnce(new TypeError('private connection trace'));

    await expect(apiRequest('/session')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR', message: '无法连接服务，请重试。' });
  });

  it.each(['https://example.com/settings', '//example.com/settings', '/../../settings'])('rejects paths outside the API: %s', async (path) => {
    const fetch = stubFetch();

    await expect(apiRequest(path)).rejects.toMatchObject({ code: 'INVALID_PATH' });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('ensureSession', () => {
  const session = { expiresAt: '2026-12-29T00:00:00.000Z' };

  it('reuses the same in-flight POST and rechecks the server after it settles', async () => {
    let finish!: (response: Response) => void;
    const fetch = stubFetch().mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));

    const first = ensureSession();
    const second = ensureSession();
    finish(Response.json({ data: session }));
    await expect(Promise.all([first, second])).resolves.toEqual([session, session]);
    expect(second).toBe(first);
    expect(fetch.mock.calls).toStrictEqual([['/api/v1/session', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: '{}',
    }]]);

    fetch.mockResolvedValueOnce(Response.json({ data: session }));
    await expect(ensureSession()).resolves.toEqual(session);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('makes a new POST when retrying a failed bootstrap', async () => {
    const fetch = stubFetch().mockRejectedValueOnce(new TypeError('disconnected'))
      .mockResolvedValueOnce(Response.json({ data: session }));

    await expect(ensureSession()).rejects.toBeInstanceOf(ApiError);
    await expect(ensureSession()).resolves.toEqual(session);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
