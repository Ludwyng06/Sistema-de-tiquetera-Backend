import { HttpClient, InternalRequest } from '@app/common';
import { DomainClient } from './domain-client';

describe('saga read coalescing', () => {
  it('shares concurrent metadata reads without retaining stale results', async () => {
    let complete: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      complete = resolve;
    });
    const requestRaw = jest
      .fn()
      .mockReturnValueOnce(pending)
      .mockImplementation(async () => new Response('[{"id":"new"}]'));
    const client = new DomainClient({ requestRaw } as unknown as HttpClient);
    const first = client.menu('mesas');
    const second = client.menu('mesas');
    expect(requestRaw).toHaveBeenCalledTimes(1);
    complete(new Response('[{"id":"old"}]'));
    await expect(first).resolves.toEqual([{ id: 'old' }]);
    await expect(second).resolves.toEqual([{ id: 'old' }]);
    await expect(client.menu('mesas')).resolves.toEqual([{ id: 'new' }]);
    expect(requestRaw).toHaveBeenCalledTimes(2);
  });

  it('never coalesces debit writes with distinct idempotency keys', async () => {
    const requestRaw = jest.fn(
      async (_url: string, _options: InternalRequest) =>
        new Response('{"movimientoId":"movement"}'),
    );
    const client = new DomainClient({ requestRaw } as unknown as HttpClient);
    await Promise.all([
      client.consume('wallet', 1, 'order-a', 'key-a'),
      client.consume('wallet', 1, 'order-b', 'key-b'),
    ]);
    expect(requestRaw).toHaveBeenCalledTimes(2);
    expect(requestRaw.mock.calls.map((call) => call[1].idempotencyKey)).toEqual(
      ['key-a', 'key-b'],
    );
  });
});
