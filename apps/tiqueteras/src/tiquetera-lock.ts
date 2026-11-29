import { HttpException, Inject, Injectable } from '@nestjs/common';
import {
  MICRO_CONFIG,
  MicroConfig,
  MetricsService,
  REDIS_CLIENT,
} from '@app/common';
import Redis from 'ioredis';
import { Counter, Histogram } from 'prom-client';

export const RELEASE_LOCK =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
@Injectable()
export class TiqueteraLock {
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
  ): Promise<T> {
    const start = Date.now();
    const key = `lock:tiquetera:${id}`;
    let attempt = 0;
    while (Date.now() - start < 1500) {
      const acquisition = (async () => {
        // INCR via Lua returns a bulk string to avoid IEEE-754 precision loss.
        const token = String(
          await this.redis.eval(
            "redis.call('incr', KEYS[1]); return redis.call('get', KEYS[1])",
            1,
            `fence:tiquetera:${id}`,
          ),
        );
        if (Date.now() - start >= 1500) return null;
        const owner = `${this.config.nodeId}:${token}`;
        return (await this.redis.set(key, owner, 'PX', 2000, 'NX'))
          ? { token, owner }
          : null;
      })();
      let timer: ReturnType<typeof setTimeout>;
      const timeout = Symbol('timeout');
      const acquired = await Promise.race([
        acquisition,
        new Promise<typeof timeout>((resolve) => {
          timer = setTimeout(
            () => resolve(timeout),
            Math.max(0, 1500 - (Date.now() - start)),
          );
        }),
      ]).finally(() => clearTimeout(timer));
      if (acquired === timeout) {
        // A delayed SET may still complete: release it with ownership checking,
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
        this.wait.observe((Date.now() - start) / 1000);
        try {
          return await operation(acquired.token);
        } finally {
          await this.redis.eval(RELEASE_LOCK, 1, key, acquired.owner);
        }
      }
      const remaining = 1500 - (Date.now() - start);
      if (remaining > 0)
        await new Promise((resolve) =>
          setTimeout(
            resolve,
            Math.min(
              remaining,
              Math.min(100, 5 * 2 ** Math.min(attempt++, 5)) *
                (0.5 + Math.random() * 0.5),
            ),
          ),
        );
    }
    this.wait.observe((Date.now() - start) / 1000);
    throw new HttpException(
      { error: 'LOCK_OCUPADO', message: 'LOCK_OCUPADO' },
      423,
    );
  }
}
