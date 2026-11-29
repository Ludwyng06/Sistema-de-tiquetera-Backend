import {
  Controller,
  Get,
  Inject,
  Injectable,
  Module,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import Redis from 'ioredis';
import { RabbitClient, REDIS_CLIENT } from './clients';

export interface HealthCheck {
  name: string;
  check: () => Promise<unknown>;
}
export const HEALTH_CHECKS = Symbol('HEALTH_CHECKS');
export const healthChecksProvider = {
  provide: HEALTH_CHECKS,
  inject: [DataSource, REDIS_CLIENT, RabbitClient],
  useFactory: (
    db: DataSource,
    redis: Redis | null,
    rabbit: RabbitClient,
  ): HealthCheck[] => [
    { name: 'database', check: () => db.query('SELECT 1') },
    ...(redis
      ? [
          {
            name: 'redis',
            check: async () => {
              if (redis.status === 'wait' || redis.status === 'end')
                await redis.connect();
              if ((await redis.ping()) !== 'PONG')
                throw new Error('Redis ping failed');
            },
          },
        ]
      : []),
    ...(rabbit.enabled
      ? [{ name: 'rabbit', check: () => rabbit.check() }]
      : []),
  ],
};

async function bounded(check: () => Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([
      Promise.resolve().then(check),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Health timeout')), 2500);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
@Injectable()
export class HealthService {
  constructor(@Inject(HEALTH_CHECKS) private readonly checks: HealthCheck[]) {}
  async ready() {
    const results = await Promise.all(
      this.checks.map(async ({ name, check }) => {
        try {
          await bounded(check);
          return [name, 'ok'];
        } catch {
          return [name, 'unavailable'];
        }
      }),
    );
    const dependencies = Object.fromEntries(results);
    if (results.some(([, value]) => value !== 'ok'))
      throw new ServiceUnavailableException({
        message: 'Dependencies unavailable',
        dependencies,
      });
    return { status: 'ok', dependencies };
  }
}
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}
  @Get('live') live() {
    return { status: 'ok' };
  }
  @Get('ready') ready() {
    return this.health.ready();
  }
}

@Module({
  controllers: [HealthController],
  providers: [healthChecksProvider, HealthService],
  exports: [HealthService, HEALTH_CHECKS],
})
export class HealthModule {}
