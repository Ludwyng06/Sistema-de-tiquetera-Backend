import {
  CallHandler,
  ExecutionContext,
  Inject,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { IdempotencyService, MetricsService, REDIS_CLIENT } from '@app/common';
import Redis from 'ioredis';
import { Counter } from 'prom-client';
import { from, lastValueFrom } from 'rxjs';
import { Request, Response } from 'express';
import { createHash } from 'crypto';
import { menuTransaction } from './menu-persistence';

@Injectable()
export class MenuCache {
  private readonly hits: Counter;
  private readonly misses: Counter;
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    metrics: MetricsService,
  ) {
    this.hits = new Counter({
      name: 'menu_cache_hits_total',
      help: 'Menu Redis hits',
      registers: [metrics.registry],
    });
    this.misses = new Counter({
      name: 'menu_cache_misses_total',
      help: 'Menu Redis misses',
      registers: [metrics.registry],
    });
  }
  async read<T>(
    key: string,
    load: () => Promise<T>,
    header: (value: string) => void,
  ): Promise<T> {
    const generation = (await this.redis.get('menu:generation')) ?? '0';
    const cacheKey = `menu:${generation}:${key}`;
    const stored = await this.redis.get(cacheKey);
    if (stored !== null) {
      this.hits.inc();
      header('HIT');
      return JSON.parse(stored) as T;
    }
    this.misses.inc();
    header('MISS');
    const result = await load();
    // An invalidation changes generation; in-flight reads cannot poison the new generation.
    if (result !== undefined)
      await this.redis.set(cacheKey, JSON.stringify(result), 'EX', 30);
    return result;
  }
  async invalidate() {
    await this.redis.incr('menu:generation');
  }
}

@Injectable()
export class MenuCacheInterceptor implements NestInterceptor {
  constructor(
    private readonly cache: MenuCache,
    private readonly idempotency: IdempotencyService,
  ) {}
  intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    if (
      !/^\/api\/(comidas|productos|categorias|config-precios-comidas|mesas|estados)(\/|\?|$)/.test(
        req.originalUrl,
      )
    )
      return next.handle();
    const run = () => lastValueFrom(next.handle());
    if (req.method === 'GET') {
      const principal = createHash('sha256')
        .update(req.headers.authorization ?? 'public')
        .digest('hex');
      return from(
        this.cache.read(`${principal}:${req.originalUrl}`, run, (value) =>
          res.setHeader('x-cache', value),
        ),
      );
    }
    return from(
      (async () => {
        await this.cache.invalidate();
        try {
          const key = req.header('idempotency-key');
          if (!key) return await run();
          const scope = createHash('sha256')
            .update(
              JSON.stringify([
                req.headers.authorization,
                req.method,
                req.originalUrl,
                key,
              ]),
            )
            .digest('hex');
          const saved = await this.idempotency.execute(
            `menu:${scope}`,
            (manager) =>
              menuTransaction.run(manager, async () => {
                const body = await run();
                return { body: body ?? null, empty: body === undefined };
              }),
          );
          return saved.empty ? undefined : saved.body;
        } finally {
          await this.cache.invalidate();
        }
      })(),
    );
  }
}
