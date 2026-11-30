import { DataSource } from 'typeorm';
import { HttpClient, IdempotencyKey, MetricsService } from '@app/common';
import { Registry } from 'prom-client';
import { CajaService } from './caja.service';
import { CajaLog, CajaState, Pago } from './entities';
import { LeaseService } from './lease.service';

describe('Caja durable log', () => {
  const services: CajaService[] = [];
  afterEach(() => services.splice(0).forEach((s) => s.onModuleDestroy()));
  function fixture() {
    const tables = new Map<any, any[]>();
    const rows = (entity: any) => {
      if (!tables.has(entity)) tables.set(entity, []);
      return tables.get(entity);
    };
    const matches = (r: any, q: any) =>
      Object.entries(q).every(([k, v]) => r[k] === v);
    const manager: any = {
      query: jest.fn().mockResolvedValue([]),
      findOneBy: async (entity: any, query: any) =>
        rows(entity).find((r) => matches(r, query)),
      find: async (entity: any) =>
        [...rows(entity)].sort((a, b) => b.seq - a.seq).slice(0, 1),
      save: async (entity: any, row: any) => {
        const list = rows(entity);
        const index = list.findIndex((r) => r.id === row.id);
        if (index < 0) list.push(row);
        else list[index] = row;
        return row;
      },
      insert: async (entity: any, row: any) => {
        rows(entity).push(JSON.parse(JSON.stringify(row)));
      },
    };
    const db = {
      transaction: jest.fn(async (action) => action(manager)),
      getRepository: (entity: any) => ({
        findOneBy: (q: any) => manager.findOneBy(entity, q),
        find: async (options: any) =>
          [...rows(entity)]
            .filter((r) => r.seq > (options?.where?.seq?.value ?? 0))
            .sort((a, b) => a.seq - b.seq),
      }),
    };
    const lease = {
      epoch: 3,
      isLeader: true,
      assertWritable: jest.fn().mockResolvedValue(undefined),
      setPreparation: jest.fn(),
      stepDown: jest.fn(),
      observeEpoch: jest.fn(),
    };
    const http = {
      requestRaw: jest
        .fn()
        .mockResolvedValue(new Response('{}', { status: 201 })),
      request: jest.fn(async (url: string) =>
        url.includes('/api/internal/ordenes/') ? { total: 10.01 } : [],
      ),
    };
    process.env.CAJA_PEER_URL = 'http://peer';
    const service = new CajaService(
      db as unknown as DataSource,
      lease as unknown as LeaseService,
      http as unknown as HttpClient,
      { registry: new Registry() } as MetricsService,
    );
    services.push(service);
    return { service, rows, manager, lease, http };
  }
  it('persists idempotency with payment and does not charge twice after retry', async () => {
    const { service, rows, http } = fixture();
    const input = {
      ordenId: '00000000-0000-4000-8000-000000000001',
      metodo: 'efectivo',
      monto: 10.01,
      montoRecibido: 20,
    };
    const first = await service.pay(input, 'once');
    const second = await service.pay(input, 'once');
    expect(second).toEqual(first);
    expect(first).toMatchObject({
      monto: 10.01,
      vuelto: 9.99,
      epoch: 3,
      seq: 1,
    });
    expect(rows(Pago)).toHaveLength(1);
    expect(rows(IdempotencyKey)).toHaveLength(1);
    expect(http.requestRaw).toHaveBeenCalledWith(
      'http://peer/api/internal/replicar',
      expect.objectContaining({ method: 'POST', internal: true }),
    );
    expect(
      http.request.mock.calls.filter(([url]) =>
        url.includes('/api/internal/ordenes/'),
      ),
    ).toHaveLength(1);
  });
  it('rejects an older epoch before applying any operation', async () => {
    const { service, rows } = fixture();
    rows(CajaState).push({ id: 1, epoch: 9 });
    await expect(
      service.replicate({
        epoch: 8,
        seq: 1,
        operacion: { tipo: 'cierre', key: 'c', response: {} },
      }),
    ).rejects.toThrow('EPOCH_ANTIGUO');
    expect(rows(CajaLog)).toHaveLength(0);
  });
  it('catches up only missing seq and applies the replicated idempotency response', async () => {
    const { service, rows, http, lease } = fixture();
    const entry = (seq: number): CajaLog => ({
      seq,
      epoch: 3,
      operacion: { tipo: 'cierre', key: `k${seq}`, response: { seq } },
    });
    rows(CajaLog).push(entry(1));
    http.request.mockImplementation(async (url: string) =>
      url.endsWith('desde=1')
        ? [entry(2), entry(3)]
        : ([entry(1), entry(2), entry(3)] as any),
    );
    lease.epoch = 4;
    await service.catchUp();
    expect(http.request).toHaveBeenCalledWith(
      'http://peer/api/internal/log?desde=1',
      expect.any(Object),
    );
    expect(rows(CajaLog).map((r) => r.seq)).toEqual([1, 2, 3]);
    expect(rows(IdempotencyKey).map((r) => r.key)).toEqual(['k2', 'k3']);
  });
  it('rejects missing seq instead of silently advancing the replica', async () => {
    const { service } = fixture();
    await expect(
      service.replicate({
        epoch: 3,
        seq: 2,
        operacion: { tipo: 'cierre', key: 'k', response: {} },
      }),
    ).rejects.toThrow('SEQ_FALTANTE');
  });
  it('compares the verified anchor and new suffix, and fully resyncs a replaced peer', async () => {
    const { service, rows, http, lease } = fixture();
    const entry = (seq: number): CajaLog => ({
      seq,
      epoch: 3,
      operacion: { tipo: 'cierre', key: `k${seq}`, response: { seq } },
    });
    rows(CajaLog).push(entry(1), entry(2), entry(3));
    let remote = [entry(1), entry(2), entry(3)];
    http.request.mockImplementation(
      async (url: string, options?: { body?: CajaLog }) => {
        if (url.endsWith('/replicar')) {
          const next = options?.body;
          if (!next || next.seq !== (remote[remote.length - 1]?.seq ?? 0) + 1)
            throw new Error('SEQ_FALTANTE');
          remote.push(next);
          return { seq: next.seq } as any;
        }
        const since = Number(new URL(url).searchParams.get('desde'));
        return remote.filter((row) => row.seq > since) as any;
      },
    );
    await service.synchronizePeer();
    http.request.mockClear();
    rows(CajaLog).push(entry(4));
    await service.synchronizePeer();
    expect(http.request).toHaveBeenNthCalledWith(
      1,
      'http://peer/api/internal/log?desde=2',
      expect.any(Object),
    );
    expect(http.request).toHaveBeenNthCalledWith(
      2,
      'http://peer/api/internal/replicar',
      expect.objectContaining({ body: expect.objectContaining({ seq: 4 }) }),
    );
    expect(http.request).toHaveBeenCalledTimes(2);
    expect(remote.map((row) => row.seq)).toEqual([1, 2, 3, 4]);
    expect(lease.stepDown).not.toHaveBeenCalled();
    remote = [];
    http.request.mockClear();
    await service.synchronizePeer();
    expect(http.request).toHaveBeenNthCalledWith(
      1,
      'http://peer/api/internal/log?desde=3',
      expect.any(Object),
    );
    expect(http.request).toHaveBeenNthCalledWith(
      2,
      'http://peer/api/internal/log?desde=0',
      expect.any(Object),
    );
    for (const seq of [1, 2, 3, 4])
      expect(http.request).toHaveBeenNthCalledWith(
        seq + 2,
        'http://peer/api/internal/replicar',
        expect.objectContaining({ body: expect.objectContaining({ seq }) }),
      );
    expect(http.request).toHaveBeenCalledTimes(6);
    expect(remote.map((row) => row.seq)).toEqual([1, 2, 3, 4]);
    expect(lease.stepDown).not.toHaveBeenCalled();
    expect((await service.degraded.get()).values[0].value).toBe(0);
  });
  it('steps down if the previously verified replication anchor diverges', async () => {
    const { service, rows, http, lease } = fixture();
    const entries: CajaLog[] = [1, 2, 3].map((seq) => ({
      seq,
      epoch: 3,
      operacion: { tipo: 'cierre', key: `k${seq}`, response: {} },
    }));
    rows(CajaLog).push(...entries);
    http.request.mockResolvedValue(entries as any);
    await service.synchronizePeer();
    http.request.mockResolvedValue([
      {
        ...entries[2],
        operacion: { ...entries[2].operacion, key: 'divergent' },
      },
    ] as any);
    await service.synchronizePeer();
    expect(lease.stepDown).toHaveBeenCalledWith(
      'replicacion: fingerprint divergente con el peer',
    );
    expect((await service.degraded.get()).values[0].value).toBe(1);
  });
  it('accepts a committed payment in degraded mode when peer replication is unavailable', async () => {
    const { service, http, rows } = fixture();
    http.requestRaw.mockRejectedValue(new Error('Peer unavailable'));
    const payment = await service.pay(
      {
        ordenId: '00000000-0000-4000-8000-000000000001',
        metodo: 'efectivo',
        monto: 10.01,
      },
      'degraded',
    );
    expect(payment).toMatchObject({ monto: 10.01, seq: 1 });
    expect(rows(Pago)).toHaveLength(1);
    expect((await service.degraded.get()).values[0].value).toBe(1);
  });
});
