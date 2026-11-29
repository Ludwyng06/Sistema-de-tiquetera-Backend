import { JsonLogger } from '@app/common';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { AdminBootstrapService } from './admin-bootstrap.service';
import { User, UserRole } from '../users/entities/user.entity';

jest.mock('bcrypt', () => ({
  hash: jest.fn().mockResolvedValue('bcrypt-hash'),
}));

describe('first administrator bootstrap', () => {
  const savedUsername = process.env.ADMIN_BOOTSTRAP_USERNAME;
  const savedPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.ADMIN_BOOTSTRAP_USERNAME = 'first-admin';
    process.env.ADMIN_BOOTSTRAP_PASSWORD = 'test-only-bootstrap-password';
  });
  afterEach(() => {
    if (savedUsername === undefined)
      delete process.env.ADMIN_BOOTSTRAP_USERNAME;
    else process.env.ADMIN_BOOTSTRAP_USERNAME = savedUsername;
    if (savedPassword === undefined)
      delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
    else process.env.ADMIN_BOOTSTRAP_PASSWORD = savedPassword;
  });
  const fixture = (adminExists = false, usernameExists = false) => {
    let hasAdmin = adminExists;
    const sequence: string[] = [];
    const users = {
      findOneBy: jest.fn(
        async (where: { rol?: UserRole; usuario?: string }) => {
          sequence.push(where.rol ? 'check-admin' : 'check-username');
          return (where.rol ? hasAdmin : usernameExists)
            ? { id: 'existing-user' }
            : null;
        },
      ),
      insert: jest.fn(async () => {
        sequence.push('insert');
        hasAdmin = true;
      }),
    };
    const query = jest.fn(async () => {
      sequence.push('lock');
    });
    const manager = { query, getRepository: jest.fn(() => users) };
    const transaction = jest.fn(async (operation) => operation(manager));
    const db = { transaction } as unknown as DataSource;
    const logger = { log: jest.fn(), warn: jest.fn() };
    const service = new AdminBootstrapService(
      db,
      logger as unknown as JsonLogger,
    );
    return { service, users, query, transaction, manager, logger, sequence };
  };
  it('locks before checking and inserts an active admin with bcrypt rather than the password', async () => {
    const { service, query, manager, users, logger, transaction, sequence } =
      fixture();
    await service.onApplicationBootstrap();
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
      ['gateway:first-admin:v1'],
    );
    expect(manager.getRepository).toHaveBeenCalledWith(User);
    expect(sequence).toEqual([
      'lock',
      'check-admin',
      'check-username',
      'insert',
    ]);
    expect(bcrypt.hash).toHaveBeenCalledWith(
      'test-only-bootstrap-password',
      10,
    );
    expect(users.insert).toHaveBeenCalledWith({
      nombre: 'first-admin',
      usuario: 'first-admin',
      contrasena: 'bcrypt-hash',
      rol: UserRole.ADMIN,
      activo: true,
      cedula: null,
      pin: null,
    });
    expect(
      JSON.stringify([logger.log.mock.calls, logger.warn.mock.calls]),
    ).not.toContain('test-only-bootstrap-password');
  });
  it('is idempotent across repeated startup hooks', async () => {
    const { service, users } = fixture();
    await service.onApplicationBootstrap();
    await service.onApplicationBootstrap();
    expect(users.insert).toHaveBeenCalledTimes(1);
    expect(bcrypt.hash).toHaveBeenCalledTimes(1);
  });
  it('lets only one of two concurrent gateway bootstraps create the administrator', async () => {
    let hasAdmin = false;
    let previousTransaction = Promise.resolve();
    const users = {
      findOneBy: jest.fn(async (where: { rol?: UserRole }) =>
        where.rol && hasAdmin ? { id: 'admin-uuid' } : null,
      ),
      insert: jest.fn(async () => {
        hasAdmin = true;
      }),
    };
    // Model a transaction-scoped Postgres advisory lock: the SQL waits until
    // the preceding transaction commits, and releases even on an exception.
    const db = {
      transaction: jest.fn(async (operation) => {
        const predecessor = previousTransaction;
        const release: { resolve: () => void } = { resolve: () => undefined };
        previousTransaction = new Promise<void>((resolve) => {
          release.resolve = resolve;
        });
        try {
          return await operation({
            query: jest.fn(async () => {
              await predecessor;
            }),
            getRepository: () => users,
          });
        } finally {
          release.resolve();
        }
      }),
    } as unknown as DataSource;
    const logger = { log: jest.fn(), warn: jest.fn() } as unknown as JsonLogger;
    const first = new AdminBootstrapService(db, logger);
    const second = new AdminBootstrapService(db, logger);
    await Promise.all([
      first.onApplicationBootstrap(),
      second.onApplicationBootstrap(),
    ]);
    expect(users.insert).toHaveBeenCalledTimes(1);
    expect(bcrypt.hash).toHaveBeenCalledTimes(1);
  });
  it('does nothing when any admin already exists, even with different bootstrap credentials', async () => {
    const { service, users, logger } = fixture(true);
    await service.onApplicationBootstrap();
    expect(users.insert).not.toHaveBeenCalled();
    expect(bcrypt.hash).not.toHaveBeenCalled();
    expect(logger.log).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });
  it.each(['ADMIN_BOOTSTRAP_USERNAME', 'ADMIN_BOOTSTRAP_PASSWORD'])(
    'warns and skips if %s is missing',
    async (key) => {
      delete process.env[key];
      const { service, users, logger } = fixture();
      await service.onApplicationBootstrap();
      expect(users.insert).not.toHaveBeenCalled();
      expect(bcrypt.hash).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(
        'test-only-bootstrap-password',
      );
    },
  );
  it('does not promote or overwrite a non-admin with the configured username', async () => {
    const { service, users, logger } = fixture(false, true);
    await service.onApplicationBootstrap();
    expect(users.insert).not.toHaveBeenCalled();
    expect(bcrypt.hash).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
