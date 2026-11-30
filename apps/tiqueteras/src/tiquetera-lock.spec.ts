import { ConflictException, Logger } from '@nestjs/common';
import { Registry } from 'prom-client';
import { LOCK_WAIT_MS, RELEASE_LOCK, TiqueteraLock } from './tiquetera-lock';

describe('TiqueteraLock contention', () => {
  function fixture() {
    const redis = {
      eval: jest.fn(async (_script?: string): Promise<string | null> => null),
    };
    const lock = new TiqueteraLock(
      redis as never,
      { nodeId: 'tiqueteras-1' } as never,
      { registry: new Registry() } as never,
    );
    return { redis, lock };
  }

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('returns 409 LOCK_OCUPADO after the acquisition deadline without running a debit', async () => {
    jest.useFakeTimers();
    const { lock } = fixture();
    const operation = jest.fn();
    const start = Date.now();
    const result = lock.run('wallet', operation).catch((error) => error);
    await jest.advanceTimersByTimeAsync(LOCK_WAIT_MS);
    const error = (await result) as ConflictException;
    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getStatus()).toBe(409);
    expect(error.getResponse()).toEqual({
      error: 'LOCK_OCUPADO',
      message: 'LOCK_OCUPADO',
    });
    expect(operation).not.toHaveBeenCalled();
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('does not replace a committed response with a Redis cleanup failure', async () => {
    const { redis, lock } = fixture();
    redis.eval.mockImplementation(async (script?: string) => {
      if (script === RELEASE_LOCK) throw new Error('Redis command timeout');
      return '1';
    });
    const log = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    await expect(
      lock.run('wallet', async () => ({ saldoNuevo: 0 })),
    ).resolves.toEqual({ saldoNuevo: 0 });
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Redis lock release failed; waiting for TTL',
      }),
    );
  });

  it('bounds a stalled Redis acquisition at 600ms without starting a transaction', async () => {
    jest.useFakeTimers();
    const { redis, lock } = fixture();
    redis.eval.mockImplementation(() => new Promise(() => undefined));
    const operation = jest.fn();
    const result = lock.run('wallet', operation).catch((error) => error);
    await jest.advanceTimersByTimeAsync(LOCK_WAIT_MS);
    const error = (await result) as ConflictException;
    expect(error.getStatus()).toBe(409);
    expect(operation).not.toHaveBeenCalled();
  });

  it('stops retrying Redis as soon as the balance preflight rejects', async () => {
    jest.useFakeTimers();
    const { redis, lock } = fixture();
    const operation = jest.fn();
    const preflight = jest.fn(async () => {
      throw new ConflictException('SALDO_INSUFICIENTE');
    });
    const result = lock
      .run('wallet', operation, preflight)
      .catch((error) => error);
    await jest.advanceTimersByTimeAsync(100);
    expect(await result).toMatchObject({
      status: 409,
      message: 'SALDO_INSUFICIENTE',
    });
    expect(redis.eval).toHaveBeenCalledTimes(1);
    expect(operation).not.toHaveBeenCalled();
  });

  it('releases an acquisition received after the deadline without running a debit', async () => {
    jest.useFakeTimers();
    const { redis, lock } = fixture();
    let resolveLate: (token: string) => void;
    redis.eval.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          resolveLate = resolve;
        }),
    );
    const operation = jest.fn();
    const result = lock.run('wallet', operation).catch((error) => error);
    await jest.advanceTimersByTimeAsync(LOCK_WAIT_MS);
    expect(await result).toBeInstanceOf(ConflictException);
    resolveLate('123');
    await jest.advanceTimersByTimeAsync(0);
    expect(operation).not.toHaveBeenCalled();
    expect(redis.eval).toHaveBeenLastCalledWith(
      RELEASE_LOCK,
      1,
      'lock:tiquetera:wallet',
      'tiqueteras-1:123',
    );
  });
});
