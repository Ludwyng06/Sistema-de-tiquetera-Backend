import { Registry } from 'prom-client';
import { MenuCache } from './menu-cache';

function fixture() {
  const values = new Map<string, string>();
  const redis = {
    get: jest.fn(async (key: string) => values.get(key) ?? null),
    set: jest.fn(async (key: string, value: string) => {
      values.set(key, value);
      return 'OK';
    }),
    incr: jest.fn(async (key: string) => {
      const n = Number(values.get(key) ?? 0) + 1;
      values.set(key, String(n));
      return n;
    }),
  };
  const cache = new MenuCache(
    redis as never,
    { registry: new Registry() } as never,
  );
  return { cache, redis };
}
describe('menu shared Redis cache', () => {
  it('marks a miss, stores for 30 seconds, then marks a hit', async () => {
    const { cache, redis } = fixture();
    const load = jest.fn(async () => [{ id: 1 }]);
    const header = jest.fn();
    expect(await cache.read('comidas', load, header)).toEqual([{ id: 1 }]);
    expect(header).toHaveBeenLastCalledWith('MISS');
    expect(redis.set).toHaveBeenCalledWith(
      'menu:0:comidas',
      '[{"id":1}]',
      'EX',
      30,
    );
    expect(await cache.read('comidas', load, header)).toEqual([{ id: 1 }]);
    expect(header).toHaveBeenLastCalledWith('HIT');
    expect(load).toHaveBeenCalledTimes(1);
  });
  it('invalidates list and detail keys across two replicas', async () => {
    const { cache, redis } = fixture();
    const replica = new MenuCache(
      redis as never,
      { registry: new Registry() } as never,
    );
    const load = jest.fn(async () => ({ precio: 10 }));
    const header = jest.fn();
    await cache.read('list', load, header);
    await cache.read('detail/1', load, header);
    await replica.invalidate();
    await cache.read('list', load, header);
    expect(header).toHaveBeenLastCalledWith('MISS');
    await replica.read('detail/1', load, header);
    expect(header).toHaveBeenLastCalledWith('MISS');
    expect(load).toHaveBeenCalledTimes(4);
  });
  it('does not reuse a stale in-flight read after invalidation', async () => {
    const { cache } = fixture();
    let finish: (value: number) => void;
    let started: () => void;
    const loading = new Promise<void>((resolve) => {
      started = resolve;
    });
    const old = cache.read(
      'item',
      () => {
        started();
        return new Promise<number>((resolve) => {
          finish = resolve;
        });
      },
      jest.fn(),
    );
    await loading;
    await cache.invalidate();
    finish(1);
    await old;
    expect(await cache.read('item', async () => 2, jest.fn())).toBe(2);
  });
});
