import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { IdempotencyKey } from './idempotency';

export type ServiceName =
  | 'gateway'
  | 'menu'
  | 'ordenes'
  | 'tiqueteras'
  | 'caja';
export interface MicroConfig {
  service: ServiceName;
  nodeId: string;
  port: number;
  jwtSecret: string;
  internalToken: string;
  version: string;
  redisUrl?: string;
  rabbitUrl?: string;
  database: TypeOrmModuleOptions;
}

export function validateConfig(
  service: ServiceName,
  env = process.env,
): MicroConfig {
  const required = (key: string) => {
    if (!env[key]?.trim()) throw new Error(`Missing configuration: ${key}`);
    return env[key];
  };
  const integer = (key: string, fallback: number) => {
    const value = Number(env[key] ?? fallback);
    if (!Number.isInteger(value) || value < 1 || value > 65535)
      throw new Error(`Invalid configuration: ${key}`);
    return value;
  };
  for (const key of ['DB_SYNC', 'REDIS_ENABLED', 'RABBITMQ_ENABLED']) {
    if (env[key] !== undefined && !['true', 'false'].includes(env[key]))
      throw new Error(`Invalid boolean configuration: ${key}`);
  }
  if (
    service === 'ordenes' &&
    !['true', 'false'].includes(required('COCINA_CONSUMER_ENABLED'))
  )
    throw new Error('Invalid boolean configuration: COCINA_CONSUMER_ENABLED');
  if (service === 'ordenes') integer('ORDENES_MAX_INFLIGHT', 4);
  const url = (key: string, protocols: string[]) => {
    const value = required(key);
    if (!protocols.includes(new URL(value).protocol))
      throw new Error(`Invalid protocol: ${key}`);
    return value;
  };
  const expected = {
    gateway: ['db_auth'],
    menu: ['db_menu'],
    ordenes: ['db_ordenes'],
    tiqueteras: ['db_tiqueteras'],
    caja: ['db_caja_1', 'db_caja_2'],
  };
  const database = required('DB_NAME');
  if (!expected[service].includes(database))
    throw new Error(`Invalid DB_NAME for ${service}`);
  const jwtSecret = required('JWT_SECRET');
  const internalToken = required('INTERNAL_TOKEN');
  if (jwtSecret.length < 32)
    throw new Error('JWT_SECRET must contain at least 32 characters');
  if (service === 'gateway') {
    for (const key of [
      'MENU_URLS',
      'TIQUETERAS_URLS',
      'CAJA_URLS',
      'ORDENES_URL',
    ]) {
      for (const value of required(key).split(',')) {
        if (!['http:', 'https:'].includes(new URL(value.trim()).protocol))
          throw new Error(`Invalid URL: ${key}`);
      }
    }
    required('CHAOS_TOKEN');
    integer('RATE_LIMIT_RPS', 200);
  }
  if (service === 'caja') url('CAJA_PEER_URL', ['http:', 'https:']);
  return {
    service,
    nodeId: required('NODE_ID'),
    port: integer('PORT', 3000),
    jwtSecret,
    internalToken,
    version: env.npm_package_version || env.APP_VERSION || '1.0.0',
    redisUrl:
      env.REDIS_ENABLED === 'true'
        ? url('REDIS_URL', ['redis:', 'rediss:'])
        : undefined,
    rabbitUrl:
      env.RABBITMQ_ENABLED === 'true'
        ? url('RABBITMQ_URL', ['amqp:', 'amqps:'])
        : undefined,
    database: {
      type: 'postgres',
      host: required('DB_HOST'),
      port: integer('DB_PORT', 5432),
      username: required('DB_USER'),
      password: required('DB_PASSWORD'),
      database,
      entities: [IdempotencyKey],
      autoLoadEntities: true,
      synchronize: env.DB_SYNC === 'true',
      retryAttempts: 3,
    },
  };
}

export const MICRO_CONFIG = Symbol('MICRO_CONFIG');
