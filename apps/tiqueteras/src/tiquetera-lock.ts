import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import {
  MICRO_CONFIG,
  MicroConfig,
  MetricsService,
  REDIS_CLIENT,
  recordPhase,
} from '@app/common';
import Redis from 'ioredis';
import { Counter, Histogram } from 'prom-client';

export const RELEASE_LOCK =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
export const ACQUIRE_LOCK = `
if redis.call('exists', KEYS[1]) == 1 then return nil end
redis.call('incr', KEYS[2])
local token = redis.call('get', KEYS[2])
redis.call('psetex', KEYS[1], ARGV[2], ARGV[1] .. ':' .. token)
return token`;
export const LOCK_WAIT_MS = 600;
@Injectable()
export class TiqueteraLock {
  private readonly logger = new Logger(TiqueteraLock.name);
  readonly consumos: Counter;
  readonly fencingRechazos: Counter;
  private readonly wait: Histogram;
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(MICRO_CONFIG) private readonly config: MicroConfig,
    metrics: MetricsService,
  ) {
    this.wait = new Histogram({
      name: 'tiquetera_lock_wait_seconds',
      help: 'Time acquiring ticket lock',
      buckets: [0.005, 0.01, 0.05, 0.1, 0.5, 1, 1.5],
      registers: [metrics.registry],
    });
    this.consumos = new Counter({
      name: 'tiquetera_consumos_total',
      help: 'Ticket consumptions',
      labelNames: ['resultado'],
      registers: [metrics.registry],
    });
    this.fencingRechazos = new Counter({
      name: 'tiquetera_fencing_rechazos_total',
      help: 'Rejected fencing tokens',
      registers: [metrics.registry],
    });
  }
  async run<T>(
    id: string,
    operation: (token: string) => Promise<T>,
    beforeRetry?: () => Promise<unknown>,
  ): Promise<T> {
    const start = Date.now();
    const key = `lock:tiquetera:${id}`;
    let attempt = 0;
    while (Date.now() - start < LOCK_WAIT_MS) {
      const acquisition = (async () => {
        // Recheck cheap admission conditions after contention, under the same
        // acquisition deadline. Exhausted wallets stop retrying Redis.
        if (attempt > 0 && beforeRetry) await beforeRetry();
        if (Date.now() - start >= LOCK_WAIT_MS) return null;
        // One round trip; only the winner increments the fencing sequence.
        // GET returns a bulk string, preserving bigint precision.
        const value = await this.redis.eval(
          ACQUIRE_LOCK,
          2,
          key,
          `fence:tiquetera:${id}`,
          this.config.nodeId,
          2000,
        );
        if (value === null) return null;
        const token = String(value);
        const owner = `${this.config.nodeId}:${token}`;
        return { token, owner };
      })();
      let timer: ReturnType<typeof setTimeout>;
      const timeout = Symbol('timeout');
      const acquired = await Promise.race([
        acquisition,
        new Promise<typeof timeout>((resolve) => {
          timer = setTimeout(
            () => resolve(timeout),
            Math.max(0, LOCK_WAIT_MS - (Date.now() - start)),
          );
        }),
      ])
        .catch((error) => {
          recordPhase('lock_wait', Date.now() - start);
          throw error;
        })
        .finally(() => clearTimeout(timer));
      if (acquired === timeout || Date.now() - start >= LOCK_WAIT_MS) {
        // A delayed acquisition may still complete: release with owner checking,
        // but never run a balance write after the acquisition deadline.
        void acquisition
          .then((late) =>
            late
              ? this.redis.eval(RELEASE_LOCK, 1, key, late.owner)
              : undefined,
          )
          .catch(() => undefined);
        break;
      }
      if (acquired) {
        recordPhase('lock_wait', Date.now() - start);
        this.wait.observe((Date.now() - start) / 1000);
        try {
          return await operation(acquired.token);
        } finally {
          try {
            await this.redis.eval(RELEASE_LOCK, 1, key, acquired.owner);
          } catch (error) {
            // The transaction may already be committed. TTL will release the
            // lock; a cleanup failure must not turn a successful debit into 500.
            this.logger.error({
              message: 'Redis lock release failed; waiting for TTL',
              tiqueteraId: id,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }
      }
      const remaining = LOCK_WAIT_MS - (Date.now() - start);
      if (remaining > 0)
        await new Promise((resolve) =>
          setTimeout(
            resolve,
            Math.min(
              remaining,
              Math.min(20, 2 * 2 ** Math.min(attempt++, 4)) *
                (0.5 + Math.random() * 0.5),
            ),
          ),
        );
    }
    this.wait.observe((Date.now() - start) / 1000);
    recordPhase('lock_wait', Date.now() - start);
    throw new ConflictException({
      error: 'LOCK_OCUPADO',
      message: 'LOCK_OCUPADO',
    });
  }
}
