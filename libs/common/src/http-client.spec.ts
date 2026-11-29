import { backoffMs, HttpClient } from './http-client';
import { requestContext } from './context';
import { MicroConfig } from './config';

describe('HttpClient retry policy', () => {
  const originalFetch = global.fetch;
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
  it('bounds jitter and caps exponential backoff', () => {
    expect(backoffMs(0, () => 0)).toBe(50);
    expect(backoffMs(2, () => 1)).toBe(400);
    expect(backoffMs(10, () => 1)).toBe(2000);
  });
  it('retries transient GET failures and propagates request headers', async () => {
    const mock = jest
      .fn()
      .mockResolvedValueOnce(new Response('busy', { status: 503 }))
      .mockResolvedValueOnce(new Response('{"ok":true}', { status: 200 }));
    global.fetch = mock;
    const promise = requestContext.run(
      {
        requestId: 'req-1',
        authorization: 'Bearer token',
        idempotencyKey: 'key-1',
      },
      () => new HttpClient().request('http://menu/api/smoke'),
    );
    await jest.runAllTimersAsync();
    await expect(promise).resolves.toEqual({ ok: true });
    expect(mock).toHaveBeenCalledTimes(2);
    const headers = mock.mock.calls[1][1].headers as Headers;
    expect(headers.get('x-request-id')).toBe('req-1');
    expect(headers.get('authorization')).toBe('Bearer token');
    expect(headers.get('idempotency-key')).toBe('key-1');
  });
  it('never retries POST merely because a key is supplied', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue(new Response('busy', { status: 503 }));
    const response = await new HttpClient().requestRaw(
      'http://caja/api/pagos',
      {
        method: 'POST',
        idempotencyKey: 'payment-1',
      },
    );
    expect(response.status).toBe(503);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
  it('retries POST only when idempotency is explicitly guaranteed', async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(new Response('{}'));
    const promise = new HttpClient().request('http://caja/api/pagos', {
      method: 'POST',
      idempotent: true,
      idempotencyKey: 'payment-1',
    });
    await jest.runAllTimersAsync();
    await expect(promise).resolves.toEqual({});
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
  it('does not retry client errors', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue(new Response('bad', { status: 409 }));
    expect(
      (await new HttpClient().requestRaw('http://menu/api/smoke')).status,
    ).toBe(409);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
  it('adds the configured internal token only for explicit internal requests', async () => {
    const mock = jest.fn().mockImplementation(async () => new Response('{}'));
    global.fetch = mock;
    const client = new HttpClient({
      internalToken: 'trusted-service-secret',
    } as MicroConfig);
    await requestContext.run(
      { requestId: 'internal-request-1', authorization: 'Bearer user-jwt' },
      () =>
        client.request('http://caja/api/internal/invariantes', {
          internal: true,
          headers: {
            'x-internal-token': 'untrusted-override',
            Authorization: 'Bearer another-user-jwt',
          },
        }),
    );
    const internalHeaders = mock.mock.calls[0][1].headers as Headers;
    expect(internalHeaders.get('x-internal-token')).toBe(
      'trusted-service-secret',
    );
    expect(internalHeaders.get('authorization')).toBeNull();
    expect(internalHeaders.get('x-request-id')).toBe('internal-request-1');
    await client.request('http://menu/api/comidas');
    expect(
      (mock.mock.calls[1][1].headers as Headers).get('x-internal-token'),
    ).toBeNull();
  });
  it('rejects internal requests without configured credentials before sending them', async () => {
    global.fetch = jest.fn();
    await expect(
      new HttpClient().request('http://caja/api/internal/invariantes', {
        internal: true,
      }),
    ).rejects.toThrow('Missing configuration: INTERNAL_TOKEN');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
