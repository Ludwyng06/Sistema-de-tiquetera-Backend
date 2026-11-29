import { Registry } from 'prom-client';
import { TiqueteraLock, RELEASE_LOCK } from './tiquetera-lock';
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
      async (script: string, _count: number, key: string, owner?: string) => {
        if (script === RELEASE_LOCK) {
          if (redisValues.get(key) === owner) {
            redisValues.delete(key);
            return 1;
          }
          return 0;
        }
        return String(++sequence);
      },
    ),
    set: jest.fn(async (key: string, owner: string) => {
      if (redisValues.has(key)) return null;
      redisValues.set(key, owner);
      return 'OK';
    }),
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
  const service = new TiqueterasService(
    { findOneBy: jest.fn(async () => ({ ...wallet })) } as never,
    db as never,
    {} as never,
    idempotency as never,
    lock,
  );
  return { service, wallet, movements, manager, lock, redis, redisValues, db };
}

describe('tiqueteras distributed balance protocol (mocks)', () => {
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
