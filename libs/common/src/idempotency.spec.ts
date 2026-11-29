import { DataSource, EntityManager } from 'typeorm';
import { IdempotencyService } from './idempotency';

describe('IdempotencyService transaction contract', () => {
  function fixture(previous?: unknown) {
    const repository = {
      findOneBy: jest.fn().mockResolvedValue(previous),
      insert: jest.fn().mockResolvedValue({}),
    };
    const manager = {
      query: jest.fn().mockResolvedValue([]),
      getRepository: () => repository,
    };
    const transaction = jest.fn((callback) => callback(manager));
    const service = new IdempotencyService({
      transaction,
    } as unknown as DataSource);
    return { service, manager, repository, transaction };
  }
  it('locks before reading, executes with the transaction manager and stores JSON', async () => {
    const { service, manager, repository, transaction } = fixture();
    const operation = jest.fn(async (_manager: EntityManager) => ({
      statusCode: 201,
      body: { id: 7 },
    }));
    await expect(
      service.execute('user:1:payment:1', operation),
    ).resolves.toEqual({ statusCode: 201, body: { id: 7 } });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(manager.query).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
      ['user:1:payment:1'],
    );
    expect(manager.query.mock.invocationCallOrder[0]).toBeLessThan(
      repository.findOneBy.mock.invocationCallOrder[0],
    );
    expect(operation).toHaveBeenCalledWith(manager);
    expect(repository.insert).toHaveBeenCalledWith({
      key: 'user:1:payment:1',
      response: { statusCode: 201, body: { id: 7 } },
    });
  });
  it('returns the saved response without repeating a write', async () => {
    const { service, repository } = fixture({ response: { id: 7 } });
    const operation = jest.fn();
    await expect(service.execute('payment-1', operation)).resolves.toEqual({
      id: 7,
    });
    expect(operation).not.toHaveBeenCalled();
    expect(repository.insert).not.toHaveBeenCalled();
  });
  it('propagates failures to the transaction without caching them', async () => {
    const { service, repository } = fixture();
    await expect(
      service.execute('payment-1', async () => {
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(repository.insert).not.toHaveBeenCalled();
  });
  it('rejects invalid keys before opening a transaction', async () => {
    const { service, transaction } = fixture();
    await expect(service.execute('', jest.fn())).rejects.toThrow(
      'Invalid Idempotency-Key',
    );
    await expect(service.execute('x'.repeat(256), jest.fn())).rejects.toThrow(
      'Invalid Idempotency-Key',
    );
    expect(transaction).not.toHaveBeenCalled();
  });
});
