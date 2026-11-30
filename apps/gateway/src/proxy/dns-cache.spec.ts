import { cachedLookup } from '@app/common';
describe('upstream DNS cache', () => {
  it('coalesces a burst and refreshes after TTL', async () => {
    const resolve = jest.fn(async () => [{ address: '10.0.0.1', family: 4 }]);
    const lookup = cachedLookup(10, resolve);
    const call = () =>
      new Promise((accept, reject) => {
        lookup('tiqueteras-1', { all: true }, (error, address) =>
          error ? reject(error) : accept(address),
        );
      });
    const results = await Promise.all(Array.from({ length: 1000 }, call));
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(results[0]).toEqual([{ address: '10.0.0.1', family: 4 }]);
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 20);
    try {
      await call();
      expect(resolve).toHaveBeenCalledTimes(2);
    } finally {
      now.mockRestore();
    }
  });
  it('does not cache DNS failures and preserves single-address callback shape', async () => {
    const resolve = jest
      .fn()
      .mockRejectedValueOnce(new Error('ENOTFOUND'))
      .mockResolvedValue([{ address: '10.0.0.2', family: 4 }]);
    const lookup = cachedLookup(1000, resolve);
    const call = () =>
      new Promise((accept, reject) => {
        lookup('tiqueteras-1', {}, (error, address, family) =>
          error ? reject(error) : accept({ address, family }),
        );
      });
    await expect(call()).rejects.toThrow('ENOTFOUND');
    await expect(call()).resolves.toEqual({ address: '10.0.0.2', family: 4 });
    expect(resolve).toHaveBeenCalledTimes(2);
  });
});
