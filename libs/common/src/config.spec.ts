import { ServiceName, validateConfig } from './config';

describe('internal token configuration', () => {
  const services: ServiceName[] = [
    'gateway',
    'menu',
    'ordenes',
    'tiqueteras',
    'caja',
  ];
  const environment = (service: ServiceName): NodeJS.ProcessEnv => ({
    NODE_ID: service,
    DB_HOST: 'postgres',
    DB_USER: 'test',
    DB_PASSWORD: 'test',
    DB_NAME:
      service === 'gateway'
        ? 'db_auth'
        : service === 'caja'
          ? 'db_caja_1'
          : `db_${service}`,
    JWT_SECRET: 'test-jwt-secret-with-at-least-32-characters',
    INTERNAL_TOKEN: 'test-service-internal-token',
    MENU_URLS: 'http://menu-1:3000,http://menu-2:3000',
    TIQUETERAS_URLS: 'http://tiqueteras-1:3000',
    CAJA_URLS: 'http://caja-1:3000,http://caja-2:3000',
    CAJA_PEER_URL: 'http://caja-2:3000',
    ORDENES_URL: 'http://ordenes:3000',
    CHAOS_TOKEN: 'test-chaos-token',
    COCINA_CONSUMER_ENABLED: 'false',
  });
  it.each(services)(
    'requires INTERNAL_TOKEN for %s before startup',
    (service) => {
      const env = environment(service);
      delete env.INTERNAL_TOKEN;
      expect(() => validateConfig(service, env)).toThrow(
        'Missing configuration: INTERNAL_TOKEN',
      );
      env.INTERNAL_TOKEN = '   ';
      expect(() => validateConfig(service, env)).toThrow(
        'Missing configuration: INTERNAL_TOKEN',
      );
    },
  );
  it.each(services)(
    'provides the configured internal token to %s',
    (service) => {
      expect(validateConfig(service, environment(service)).internalToken).toBe(
        'test-service-internal-token',
      );
    },
  );
});
