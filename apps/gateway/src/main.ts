import { RequestMethod, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { JsonLogger, MICRO_CONFIG, MicroConfig } from '@app/common';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { ProxyService } from './proxy/proxy.service';

async function bootstrapGateway() {
  // Express must see upstream request streams before any body parser consumes them.
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    bodyParser: false,
  });
  const config = app.get<MicroConfig>(MICRO_CONFIG);
  app.useLogger(app.get(JsonLogger));
  app.use(helmet());
  app.use(app.get(ProxyService).blockInternal);
  app.enableCors({
    origin: (
      process.env.CORS_ORIGINS ??
      'http://localhost:4200,http://localhost:4201,http://localhost:8100'
    )
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin && origin !== '*'),
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
    exposedHeaders: ['x-request-id', 'Retry-After'],
  });
  app.use(app.get(ProxyService).middleware);
  for (const route of ['/api/auth', '/api/users', '/api/ops']) {
    app.use(
      route,
      json({ limit: '1mb' }),
      urlencoded({ extended: false, limit: '1mb' }),
    );
  }
  app.setGlobalPrefix('api', {
    exclude: [
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
      { path: 'meta', method: RequestMethod.GET },
      { path: 'metrics', method: RequestMethod.GET },
    ],
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');
}
void bootstrapGateway();
