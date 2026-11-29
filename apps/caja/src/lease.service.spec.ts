import { Registry } from 'prom-client';
import { MetricsService, MetaService, MicroConfig } from '@app/common';
import Redis from 'ioredis';
import { LeaseService, NoLeaderException, RENEW } from './lease.service';

describe('Caja lease', () => {
  function fixture() {
    const redis = {
      status: 'ready',
      call: jest.fn().mockResolvedValue('OK'),
      incr: jest.fn().mockResolvedValue(7),
      get: jest.fn(async (key: string) =>
        key === 'caja:epoch' ? '0' : (null as string | null),
      ),
      eval: jest.fn().mockResolvedValue(1),
    };
    redis.call.mockImplementation(async () => {
      redis.get.mockImplementation(async (key: string) =>
        key === 'caja:epoch' ? '7' : 'caja-1',
      );
      return 'OK';
    });
    const meta = { update: jest.fn() };
    const lease = new LeaseService(
      redis as unknown as Redis,
      { nodeId: 'caja-1' } as MicroConfig,
      meta as unknown as MetaService,
      { registry: new Registry() } as MetricsService,
    );
    const warn = jest.spyOn(lease.logger, 'warn').mockImplementation();
    return { redis, meta, lease, warn };
  }
  async function elect(lease: LeaseService) {
    await lease.tick();
    // Preparation and ownership check finish asynchronously after tick returns.
    for (let i = 0; i < 6; i++) await Promise.resolve();
  }
  it('wins SET NX PX, increments epoch and advertises live leader', async () => {
    const { redis, meta, lease } = fixture();
    await elect(lease);
    expect(redis.call).toHaveBeenCalledWith(
      'SET',
      'caja:leader',
      'caja-1',
      'NX',
      'PX',
      '3000',
    );
    expect(redis.incr).toHaveBeenCalledWith('caja:epoch');
    expect(lease.isLeader).toBe(true);
    expect(meta.update).toHaveBeenLastCalledWith('leader', 7);
    await lease.assertWritable();
  });
  it('steps down immediately when renewal loses ownership', async () => {
    const { redis, meta, lease } = fixture();
    await elect(lease);
    redis.eval.mockResolvedValue(0);
    await lease.tick();
    expect(redis.eval).toHaveBeenCalledWith(
      RENEW,
      1,
      'caja:leader',
      'caja-1',
      '3000',
    );
    expect(lease.isLeader).toBe(false);
    expect(meta.update).toHaveBeenLastCalledWith('follower', 7);
    await expect(lease.assertWritable()).rejects.toBeInstanceOf(
      NoLeaderException,
    );
  });
  it('keeps the same epoch through ten timed renewals of a stable leader', async () => {
    jest.useFakeTimers();
    const { redis, meta, lease } = fixture();
    try {
      lease.onModuleInit();
      await jest.advanceTimersByTimeAsync(0);
      const acquiredEpoch = lease.epoch;
      for (let tick = 0; tick < 10; tick++) {
        await jest.advanceTimersByTimeAsync(1000);
        expect(lease.isLeader).toBe(true);
        expect(lease.epoch).toBe(acquiredEpoch);
        expect(meta.update).toHaveBeenLastCalledWith('leader', acquiredEpoch);
      }
      expect(acquiredEpoch).toBe(7);
      expect(redis.incr).toHaveBeenCalledTimes(1);
      expect(redis.call).toHaveBeenCalledTimes(1);
      expect(
        redis.eval.mock.calls.filter(([script]) => script === RENEW),
      ).toHaveLength(10);
    } finally {
      await lease.onModuleDestroy();
      jest.useRealTimers();
    }
  });
  it('observes Redis epoch on every follower tick without incrementing it', async () => {
    const { redis, meta, lease } = fixture();
    let epoch = '14';
    redis.get.mockImplementation(async (key) =>
      key === 'caja:epoch' ? epoch : 'caja-2',
    );
    await lease.tick();
    expect(lease.epoch).toBe(14);
    expect(meta.update).toHaveBeenLastCalledWith('follower', 14);
    epoch = '20';
    await lease.tick();
    expect(lease.epoch).toBe(20);
    expect(meta.update).toHaveBeenLastCalledWith('follower', 20);
    expect(
      redis.get.mock.calls.filter(([key]) => key === 'caja:epoch'),
    ).toHaveLength(2);
    expect(redis.incr).not.toHaveBeenCalled();
    expect(lease.isLeader).toBe(false);
  });
  it('keeps leadership when the wall clock jumps forward 20 seconds during renewal', async () => {
    jest.useFakeTimers();
    const { redis, lease, warn } = fixture();
    try {
      lease.onModuleInit();
      await jest.advanceTimersByTimeAsync(0);
      redis.eval.mockImplementationOnce(async () => {
        jest.setSystemTime(Date.now() + 20_000);
        return 1;
      });
      await lease.tick();
      await jest.advanceTimersByTimeAsync(50); // Run the watchdog after the jump.
      expect(lease.isLeader).toBe(true);
      await expect(lease.assertWritable()).resolves.toBeUndefined();
      expect(warn).not.toHaveBeenCalledWith('caja stepDown', expect.anything());
      expect(redis.incr).toHaveBeenCalledTimes(1);
    } finally {
      await lease.onModuleDestroy();
      jest.useRealTimers();
    }
  });
  it('steps down after 3 monotonic seconds without a completed renewal', async () => {
    jest.useFakeTimers();
    const { redis, lease, meta, warn } = fixture();
    let finishRenewal: (value: number) => void = () => undefined;
    try {
      lease.onModuleInit();
      await jest.advanceTimersByTimeAsync(0);
      redis.eval.mockImplementationOnce(
        () => new Promise<number>((resolve) => (finishRenewal = resolve)),
      );
      await jest.advanceTimersByTimeAsync(2950);
      expect(lease.isLeader).toBe(true);
      await jest.advanceTimersByTimeAsync(50);
      expect(lease.isLeader).toBe(false);
      expect(meta.update).toHaveBeenLastCalledWith('follower', 7);
      expect(warn).toHaveBeenCalledWith(
        'caja stepDown',
        expect.objectContaining({
          reason: 'watchdog: lease vencido localmente',
        }),
      );
      await expect(lease.assertWritable()).rejects.toThrow('NO_SOY_LIDER');
    } finally {
      finishRenewal(1);
      await Promise.resolve();
      await lease.onModuleDestroy();
      jest.useRealTimers();
    }
  });
  it('recovers a locally stepped-down live tenure without acquiring another epoch', async () => {
    const { redis, lease } = fixture();
    await elect(lease);
    lease.stepDown('test');
    await elect(lease);
    expect(lease.isLeader).toBe(true);
    expect(lease.epoch).toBe(7);
    expect(redis.incr).toHaveBeenCalledTimes(1);
    expect(redis.call).toHaveBeenCalledTimes(1);
  });
  it('does not resume an old tenure after another leader has advanced the epoch', async () => {
    const { redis, lease, meta } = fixture();
    await elect(lease);
    lease.stepDown('test');
    redis.get.mockImplementation(async (key) =>
      key === 'caja:epoch' ? '8' : 'caja-2',
    );
    await lease.tick();
    expect(lease.isLeader).toBe(false);
    expect(lease.epoch).toBe(8);
    expect(meta.update).toHaveBeenLastCalledWith('follower', 8);
    expect(redis.incr).toHaveBeenCalledTimes(1);
  });
  it('MONITOR sequence: leader steps down locally with key still ours, next tick renews and keeps epoch', async () => {
    const { redis, lease, warn } = fixture();
    await elect(lease);
    await lease.tick(); // renew
    await lease.tick(); // renew
    lease.stepDown('simulado');
    expect(warn).toHaveBeenCalledWith(
      'caja stepDown',
      expect.objectContaining({ reason: 'simulado' }),
    );
    redis.eval.mockClear();
    await elect(lease);
    expect(redis.eval).toHaveBeenCalledWith(
      RENEW,
      1,
      'caja:leader',
      'caja-1',
      '3000',
    );
    expect(lease.isLeader).toBe(true);
    expect(lease.epoch).toBe(7);
    expect(redis.incr).toHaveBeenCalledTimes(1);
    expect(redis.call).toHaveBeenCalledTimes(1);
  });
  it('resumes the live key even if the tenure epoch is unknown, without a leaderless gap', async () => {
    const { redis, lease } = fixture();
    redis.get.mockImplementation(async (key: string) =>
      key === 'caja:epoch' ? '7' : 'caja-1',
    );
    redis.incr.mockResolvedValue(8);
    await elect(lease);
    expect(redis.call).not.toHaveBeenCalled();
    expect(redis.eval).toHaveBeenCalledWith(
      RENEW,
      1,
      'caja:leader',
      'caja-1',
      '3000',
    );
    expect(lease.epoch).toBe(8);
    expect(lease.isLeader).toBe(true);
  });
  it('failing prepare keeps the leader lease and epoch, then retries and becomes ready', async () => {
    const { redis, lease, warn } = fixture();
    let fail = true;
    lease.setPreparation(async () => {
      if (fail) throw new Error('peer timeout');
    });
    await elect(lease);
    expect(lease.isLeader).toBe(false); // not ready, but lease kept
    expect(lease.epoch).toBe(7);
    expect(warn).not.toHaveBeenCalledWith('caja stepDown', expect.anything());
    await lease.tick();
    for (let i = 0; i < 6; i++) await Promise.resolve();
    expect(lease.isLeader).toBe(false);
    expect(
      redis.eval.mock.calls.filter(([script]) => script === RENEW).length,
    ).toBe(1);
    fail = false;
    await lease.tick();
    for (let i = 0; i < 6; i++) await Promise.resolve();
    expect(lease.isLeader).toBe(true);
    expect(lease.epoch).toBe(7);
    expect(redis.incr).toHaveBeenCalledTimes(1);
    expect(redis.call).toHaveBeenCalledTimes(1);
  });
  it('steps down on Redis failure and rejects an expired lease without a timer tick', async () => {
    jest.useFakeTimers();
    try {
      const { redis, lease } = fixture();
      await elect(lease);
      redis.eval.mockRejectedValue(new Error('Redis unavailable'));
      await lease.tick();
      expect(lease.isLeader).toBe(false);
      await expect(lease.assertWritable()).rejects.toThrow('NO_SOY_LIDER');
      redis.eval.mockResolvedValue(1);
      await elect(lease);
      await jest.advanceTimersByTimeAsync(3001);
      expect(lease.isLeader).toBe(false);
      await expect(lease.assertWritable()).rejects.toThrow('NO_SOY_LIDER');
    } finally {
      jest.useRealTimers();
    }
  });
});
