import { RequestMethod, Type, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { MICRO_CONFIG, MicroConfig } from './config';
import { JsonLogger } from './context';

export async function bootstrapMicroservice(module: Type<unknown>) {
  const app = await NestFactory.create(module, { bufferLogs: true });
  const config = app.get<MicroConfig>(MICRO_CONFIG);
  app.useLogger(app.get(JsonLogger));
  // Registered before Nest initializes its body parser and route middleware.
  app.use((req, _res, next) => {
    if (req.headers['x-phase-timing'] === '1')
      req.phaseIngressAt = performance.now();
    next();
  });
  app.use(helmet());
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
  return app;
}
