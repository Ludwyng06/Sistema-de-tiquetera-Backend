import {
  DynamicModule,
  Global,
  MiddlewareConsumer,
  Module,
  NestModule,
} from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PassportModule } from '@nestjs/passport';
import { JwtModule } from '@nestjs/jwt';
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

@Global()
@Module({})
export class CommonModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply((req, res, next) => {
        requestContext.run({ requestId: ensureRequestId(req, res) }, next);
      })
      .forRoutes('*');
  }
  static forRoot(config: MicroConfig): DynamicModule {
    return {
      module: CommonModule,
      imports: [
        TypeOrmModule.forRoot(config.database),
        HealthModule,
        PassportModule.register({ defaultStrategy: 'jwt' }),
        JwtModule.register({
          secret: config.jwtSecret,
          signOptions: { expiresIn: '1d' },
        }),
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
