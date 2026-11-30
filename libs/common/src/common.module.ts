import {
  DynamicModule,
  Global,
  MiddlewareConsumer,
  Module,
  NestModule,
  Logger,
} from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PassportModule } from '@nestjs/passport';
import { JwtModule, JwtModuleOptions } from '@nestjs/jwt';
import { MICRO_CONFIG, MicroConfig } from './config';
import { JwtAuthGuard, JwtStrategy, RolesGuard } from './auth';
import {
  CorrelationInterceptor,
  ensureRequestId,
  JsonLogger,
  requestContext,
} from './context';
import { redisProvider, RabbitClient, RedisLifecycle } from './clients';
import { HealthModule } from './health';
import {
  MetaController,
  MetaService,
  MetricsController,
  MetricsService,
  HttpMetricsInterceptor,
  RequestErrorFilter,
} from './observability';
import { HttpClient } from './http-client';
import { IdempotencyService } from './idempotency';
import { InternalTokenGuard } from './internal-token.guard';
import { createSecretKey } from 'node:crypto';

export function hmacJwtOptions(secret: string): JwtModuleOptions {
  // Reuse key material, never verification results or token claims.
  const jwtKey = createSecretKey(Buffer.from(secret));
  return {
    secretOrKeyProvider: () => jwtKey,
    signOptions: { expiresIn: '1d' },
  };
}

@Global()
@Module({})
export class CommonModule implements NestModule {
  private readonly phaseLogger = new Logger('RequestPhases');
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply((req, res, next) => {
        const ingressAt = req.phaseIngressAt ?? performance.now();
        const timing =
          req.header('x-phase-timing') === '1'
            ? {
                started: ingressAt,
                phases: {
                  before_guard: performance.now() - ingressAt,
                } as Record<string, number>,
              }
            : undefined;
        if (timing)
          res.once('finish', () => {
            this.phaseLogger.log({
              message: 'Request phase timings',
              requestId: req.header('x-request-id'),
              route: req.originalUrl.split('?')[0],
              status: res.statusCode,
              totalMs: performance.now() - timing.started,
              phases: timing.phases,
            });
          });
        requestContext.run(
          { requestId: ensureRequestId(req, res), timing },
          next,
        );
      })
      .forRoutes('*');
  }
  static forRoot(config: MicroConfig): DynamicModule {
    // jsonwebtoken otherwise tries to parse the HMAC secret as a public PEM
    // key on every verify. Reuse key material, but verify every token afresh.
    return {
      module: CommonModule,
      imports: [
        TypeOrmModule.forRoot(config.database),
        HealthModule,
        PassportModule.register({ defaultStrategy: 'jwt' }),
        JwtModule.register(hmacJwtOptions(config.jwtSecret)),
      ],
      controllers: [MetaController, MetricsController],
      providers: [
        { provide: MICRO_CONFIG, useValue: config },
        {
          provide: JsonLogger,
          useValue: new JsonLogger(config.service, config.nodeId),
        },
        redisProvider,
        RedisLifecycle,
        RabbitClient,
        MetaService,
        MetricsService,
        HttpClient,
        IdempotencyService,
        JwtStrategy,
        JwtAuthGuard,
        RolesGuard,
        InternalTokenGuard,
        { provide: APP_INTERCEPTOR, useClass: CorrelationInterceptor },
        { provide: APP_INTERCEPTOR, useClass: HttpMetricsInterceptor },
        { provide: APP_FILTER, useClass: RequestErrorFilter },
      ],
      exports: [
        MICRO_CONFIG,
        JsonLogger,
        redisProvider,
        RabbitClient,
        HealthModule,
        MetaService,
        MetricsService,
        HttpClient,
        IdempotencyService,
        JwtAuthGuard,
        RolesGuard,
        InternalTokenGuard,
        JwtModule,
        TypeOrmModule,
      ],
    };
  }
}
