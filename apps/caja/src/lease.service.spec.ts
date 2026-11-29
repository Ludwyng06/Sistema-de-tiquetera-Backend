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
      get: jest.fn().mockResolvedValue('caja-1'),
      eval: jest.fn().mockResolvedValue(1),
    };
    const meta = { update: jest.fn() };
    const lease = new LeaseService(
      redis as unknown as Redis,
      { nodeId: 'caja-1' } as MicroConfig,
      meta as unknown as MetaService,
      { registry: new Registry() } as MetricsService,
    );
    return { redis, meta, lease };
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
  it('steps down on Redis failure and rejects an expired lease without a timer tick', async () => {
    const { redis, lease } = fixture();
    await elect(lease);
    redis.eval.mockRejectedValue(new Error('Redis unavailable'));
    await lease.tick();
    expect(lease.isLeader).toBe(false);
    await expect(lease.assertWritable()).rejects.toThrow('NO_SOY_LIDER');
    redis.eval.mockResolvedValue(1);
    await elect(lease);
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 3001);
    expect(lease.isLeader).toBe(false);
    await expect(lease.assertWritable()).rejects.toThrow('NO_SOY_LIDER');
    now.mockRestore();
  });
});
