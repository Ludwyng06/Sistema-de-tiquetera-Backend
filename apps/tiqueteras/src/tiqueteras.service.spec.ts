import { Registry } from 'prom-client';
import { ACQUIRE_LOCK, TiqueteraLock, RELEASE_LOCK } from './tiquetera-lock';
import { TiqueterasService } from './tiqueteras.service';
import { Tiquetera } from './entities/tiquetera.entity';
import { TipoMovimiento } from './entities/movimiento-tiquetera.entity';

function fixture() {
  const wallet = {
    id: 'wallet',
    saldoInicial: 10,
    saldoDisponible: 10,
    usados: 0,
    total_asignado: 10,
    version: 0,
    lastFencingToken: '0',
    estado: 'activa',
  };
  const movements: Array<Record<string, unknown>> = [];
  const redisValues = new Map<string, string>();
  let sequence = 0;
  const redis = {
    eval: jest.fn(
      async (
        script: string,
        _count: number,
        key: string,
        owner?: string,
        nodeId?: string,
      ) => {
        if (script === RELEASE_LOCK) {
          if (redisValues.get(key) === owner) {
            redisValues.delete(key);
            return 1;
          }
          return 0;
        }
        if (script === ACQUIRE_LOCK) {
          if (redisValues.has(key)) return null;
          const token = String(++sequence);
          redisValues.set(key, `${nodeId}:${token}`);
          return token;
        }
        throw new Error('Unexpected Lua script');
      },
    ),
  };
  const lock = new TiqueteraLock(
    redis as never,
    { nodeId: 'tiqueteras-1' } as never,
    { registry: new Registry() } as never,
  );
  const manager = {
    findOne: jest.fn(async () => ({ ...wallet })),
    findOneBy: jest.fn(async (entity, where) =>
      entity === Tiquetera
        ? { ...wallet }
        : (movements.find((m) =>
            Object.keys(where).every((key) => m[key] === where[key]),
          ) ?? null),
    ),
    create: (_entity, value) => value,
    save: jest.fn(async (_entity, value) => {
      const row = { ...value, id: `movement-${movements.length}` };
      movements.push(row);
      return row;
    }),
    createQueryBuilder: jest.fn(() => {
      let values;
      let params;
      const builder = {
        update: () => builder,
        set: (v) => {
          values = v;
          return builder;
        },
        where: (sql, p) => {
          expect(sql).toContain('last_fencing_token < :token');
          expect(sql).toContain('version = :version');
          params = p;
          return builder;
        },
        andWhere: (sql, p) => {
          expect(sql).toContain('saldo_disponible >= :minimum');
          params = { ...params, ...p };
          return builder;
        },
        execute: async () => {
          if (
            BigInt(wallet.lastFencingToken) >= BigInt(params.token) ||
            wallet.version !== params.version ||
            wallet.saldoDisponible < params.minimum
          )
            return { affected: 0 };
          for (const field of [
            'saldoDisponible',
            'usados',
            'total_asignado',
            'saldoInicial',
          ]) {
            if (values[field])
              wallet[field] += Number(values[field]().split(' + ')[1]);
          }
          wallet.version++;
          wallet.lastFencingToken = params.token;
          wallet.estado = values.estado;
          return { affected: 1 };
        },
      };
      return builder;
    }),
  };
  const responses = new Map();
  const idempotency = {
    execute: jest.fn(async (key, operation) => {
      if (!responses.has(key))
        responses.set(
          key,
          Promise.resolve().then(() => operation(manager)),
        );
      return responses.get(key);
    }),
  };
  const db = {
    getRepository: jest.fn(() => ({
      find: jest.fn(async ({ where }) =>
        Promise.all(
          [...responses.keys()]
            .filter((key: string) =>
              key.startsWith(where.key.value.slice(0, -1)),
            )
            .map(async (key: string) => ({
              key,
              response: await responses.get(key),
            })),
        ),
      ),
      findBy: jest.fn(async ({ key }) =>
        Promise.all(
          key.value
            .filter((key: string) => responses.has(key))
            .map(async (key: string) => ({
              key,
              response: await responses.get(key),
            })),
        ),
      ),
    })),
    query: jest.fn(async (sql: string) => {
      expect(sql).toContain('t.total_asignado + COALESCE(m.delta,0)');
      // movimientos_tiquetera.tiquetera_id is varchar, tiqueteras.id is uuid:
      // the join must compare them as text (varchar = uuid does not exist in Postgres).
      expect(sql).toContain('m.tiquetera_id=t.id::text');
      expect(sql).not.toMatch(/m\.tiquetera_id\s*=\s*t\.id(?!::text)/);
      const delta = movements
        .filter((m) =>
          [TipoMovimiento.CONSUMO, TipoMovimiento.DEVOLUCION].includes(
            m.tipo as TipoMovimiento,
          ),
        )
        .reduce((sum, m) => sum + Number(m.monto), 0);
      return [
        {
          tiqueterasNegativas: wallet.saldoDisponible < 0 ? 1 : 0,
          inconsistenciasSaldo:
            wallet.total_asignado + delta !== wallet.saldoDisponible ? 1 : 0,
        },
      ];
    }),
  };
  const repository = {
    findOne: jest.fn(async () => ({ ...wallet })),
    findOneBy: jest.fn(async () => ({ ...wallet })),
  };
  const service = new TiqueterasService(
    repository as never,
    db as never,
    {} as never,
    idempotency as never,
    lock,
  );
  return {
    service,
    wallet,
    movements,
    manager,
    lock,
    redis,
    redisValues,
    db,
    idempotency,
    repository,
  };
}

describe('tiqueteras distributed balance protocol (mocks)', () => {
  it('acquires Redis before opening the idempotent transaction and releases after commit', async () => {
    const { service, redis, idempotency } = fixture();
    const events: string[] = [];
    const evalRedis = redis.eval.getMockImplementation();
    redis.eval.mockImplementation(async (script, count, key, owner, nodeId) => {
      if (script === RELEASE_LOCK) events.push('released');
      const result = await evalRedis(script, count, key, owner, nodeId);
      if (script === ACQUIRE_LOCK && result) events.push('acquired');
      return result;
    });
    const execute = idempotency.execute.getMockImplementation();
    idempotency.execute.mockImplementation(async (key, operation) => {
      events.push('transaction');
      const result = await execute(key, operation);
      events.push('committed');
      return result;
    });
    await service.consumir('wallet', { tickets: 1, ordenId: 'order' }, 'key');
    expect(events).toEqual([
      'acquired',
      'transaction',
      'committed',
      'released',
    ]);
  });
  it('rejects an exhausted wallet without acquiring Redis or opening a transaction', async () => {
    const { service, wallet, redis, idempotency } = fixture();
    wallet.saldoDisponible = 0;
    await expect(
      service.consumir('wallet', { tickets: 1, ordenId: 'order' }, 'new'),
    ).rejects.toMatchObject({ status: 409, message: 'SALDO_INSUFICIENTE' });
    expect(redis.eval).not.toHaveBeenCalled();
    expect(idempotency.execute).not.toHaveBeenCalled();
  });

  it('replays a completed debit after it exhausts the wallet', async () => {
    const { service, wallet, movements, redis } = fixture();
    const body = { tickets: 10, ordenId: 'order' };
    const response = await service.consumir('wallet', body, 'last-debit');
    expect(wallet.saldoDisponible).toBe(0);
    redis.eval.mockClear();
    await expect(
      service.consumir('wallet', body, 'last-debit'),
    ).resolves.toEqual(response);
    expect(redis.eval).not.toHaveBeenCalled();
    expect(movements).toHaveLength(1);
  });

  it('shares the exhausted-version replay snapshot across concurrent rejections', async () => {
    const { service, wallet, db, redis } = fixture();
    wallet.saldoDisponible = 0;
    const results = await Promise.allSettled(
      Array.from({ length: 100 }, (_, index) =>
        service.consumir(
          'wallet',
          { tickets: 1, ordenId: `order-${index}` },
          `key-${index}`,
        ),
      ),
    );
    expect(results.every((result) => result.status === 'rejected')).toBe(true);
    expect(db.getRepository).toHaveBeenCalledTimes(1);
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('invalidates replay absence after a recharge and a new debit change the version', async () => {
    const { service, wallet } = fixture();
    wallet.saldoDisponible = 0;
    await expect(
      service.consumir('wallet', { tickets: 1, ordenId: 'new' }, 'new-key'),
    ).rejects.toMatchObject({ status: 409 });
    await service.cargarSaldo('wallet', 1, 'cashier', undefined, 'recharge');
    const body = { tickets: 1, ordenId: 'new' };
    const result = await service.consumir('wallet', body, 'new-key');
    expect(wallet.saldoDisponible).toBe(0);
    await expect(service.consumir('wallet', body, 'new-key')).resolves.toEqual(
      result,
    );
  });

  it('bounds a stalled balance observation at 200ms without starting a debit', async () => {
    jest.useFakeTimers();
    try {
      const { service, repository, redis, idempotency } = fixture();
      repository.findOne.mockImplementation(
        () => new Promise<never>(() => undefined),
      );
      const result = service
        .consumir('wallet', { tickets: 1, ordenId: 'order' }, 'key')
        .catch((error) => error);
      await jest.advanceTimersByTimeAsync(200);
      const error = await result;
      expect(error).toMatchObject({ status: 409, message: 'LOCK_OCUPADO' });
      expect(redis.eval).not.toHaveBeenCalled();
      expect(idempotency.execute).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
  it('keeps saldoInicial fixed on recharge and checks invariants against total_asignado', async () => {
    const { service, wallet, movements } = fixture();
    // A caller-supplied non-UUID key is valid; the generated default must not narrow its type.
    await service.cargarSaldo(
      'wallet',
      5,
      'cashier',
      'Recarga',
      'custom-recharge-key',
    );
    expect(wallet.saldoInicial).toBe(10);
    expect(wallet.total_asignado).toBe(15);
    expect(wallet.saldoDisponible).toBe(15);
    expect(wallet.usados).toBe(0);
    const debit = await service.consumir(
      'wallet',
      { tickets: 3, ordenId: 'order' },
      'after-recharge',
    );
    expect(await service.invariantes()).toEqual({
      tiqueterasNegativas: 0,
      inconsistenciasSaldo: 0,
    });
    await service.devolver(
      'wallet',
      { tickets: 3, ordenId: 'order', movimientoOrigenId: debit.movimientoId },
      'refund-recharge',
    );
    expect(wallet.saldoInicial).toBe(10);
    expect(wallet.total_asignado).toBe(15);
    expect(wallet.saldoDisponible).toBe(15);
    expect(movements.map((m) => m.tipo)).toEqual([
      TipoMovimiento.CARGA,
      TipoMovimiento.CONSUMO,
      TipoMovimiento.DEVOLUCION,
    ]);
    expect(await service.invariantes()).toEqual({
      tiqueterasNegativas: 0,
      inconsistenciasSaldo: 0,
    });
    wallet.saldoDisponible--;
    expect(await service.invariantes()).toEqual({
      tiqueterasNegativas: 0,
      inconsistenciasSaldo: 1,
    });
  });
  it('50 concurrent consumptions on 10 tickets yield exactly 10 successes', async () => {
    const { service, wallet, movements } = fixture();
    const results = await Promise.allSettled(
      Array.from({ length: 50 }, (_, i) =>
        service.consumir(
          'wallet',
          { tickets: 1, ordenId: `order-${i}` },
          `key-${i}`,
        ),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(10);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(40);
    expect(wallet.saldoDisponible).toBe(0);
    expect(movements).toHaveLength(10);
  });
  it('rejects an old fencing token even with sufficient balance', async () => {
    const { service, wallet, manager, movements } = fixture();
    wallet.lastFencingToken = '20';
    await expect(
      service.apply(
        manager as never,
        'wallet',
        {},
        1,
        'order',
        'consumo',
        '19',
      ),
    ).rejects.toThrow('FENCING_RECHAZADO');
    expect(wallet.saldoDisponible).toBe(10);
    expect(movements).toHaveLength(0);
  });
  it('replays the same Idempotency-Key without a second debit', async () => {
    const { service, wallet, movements } = fixture();
    const body = { tickets: 2, ordenId: 'order' };
    const [first, second] = await Promise.all([
      service.consumir('wallet', body, 'same'),
      service.consumir('wallet', body, 'same'),
    ]);
    expect(second).toEqual(first);
    expect(wallet.saldoDisponible).toBe(8);
    expect(movements).toHaveLength(1);
  });
  it('rejects over-refunds and replays compensation by movement origin across keys', async () => {
    const { service, wallet, movements } = fixture();
    const debit = await service.consumir(
      'wallet',
      { tickets: 2, ordenId: 'order' },
      'consume',
    );
    const body = {
      tickets: 3,
      ordenId: 'order',
      movimientoOrigenId: debit.movimientoId,
    };
    await expect(service.devolver('wallet', body, 'too-much')).rejects.toThrow(
      'DEVOLUCION_EXCEDE_CONSUMO',
    );
    body.tickets = 2;
    const refund = await service.devolver('wallet', body, 'refund-1');
    expect(await service.devolver('wallet', body, 'refund-2')).toEqual(refund);
    expect(wallet.saldoDisponible).toBe(10);
    expect(
      movements.filter((m) => m.tipo === TipoMovimiento.DEVOLUCION),
    ).toHaveLength(1);
  });
  it('cannot release a lock owned by another node/token', async () => {
    const { redis, redisValues } = fixture();
    redisValues.set('lock:tiquetera:wallet', 'tiqueteras-2:9');
    expect(
      await redis.eval(
        RELEASE_LOCK,
        1,
        'lock:tiquetera:wallet',
        'tiqueteras-1:8',
      ),
    ).toBe(0);
    expect(redisValues.get('lock:tiquetera:wallet')).toBe('tiqueteras-2:9');
  });
});
