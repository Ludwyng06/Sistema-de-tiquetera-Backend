import { DataSource } from 'typeorm';
import { IdempotencyService, MetricsService } from '@app/common';
import { Registry } from 'prom-client';
import { DefinitiveFailure, DomainClient } from './domain-client';
import { KitchenService } from './kitchen.service';
import { OrdenesService } from './ordenes.service';
import { Orden, Outbox, SagaPaso } from './entities';

describe('Durable order saga', () => {
  function fixture() {
    const order: Orden = {
      id: '00000000-0000-4000-8000-000000000001',
      estadoSaga: 'PENDIENTE',
      pagoId: null,
      cancelRequested: false,
      totalCentavos: 1500000,
      requestId: 'request-1',
      created_at: new Date(),
      updated_at: new Date(),
      datos: {
        mesaid: 'mesa',
        meseroid: 'mesero',
        metodo: 'tiquetera',
        montoRecibido: 15000,
        clientes: [],
        consumos: [
          {
            tiqueteraId: 'wallet',
            tickets: 1,
            key: 'orden:00000000-0000-4000-8000-000000000001:consumo',
          },
        ],
      },
    };
    const tables = new Map<any, any[]>([
      [Orden, [order]],
      [SagaPaso, []],
      [Outbox, []],
    ]);
    const rows = (entity: any) => {
      if (!tables.has(entity)) tables.set(entity, []);
      return tables.get(entity);
    };
    const matches = (r: any, q: any) =>
      Object.entries(q).every(([k, v]) => r[k] === v);
    const repository = (entity: any) => ({
      create: (row: any) => row,
      findOneBy: async (query: any) =>
        rows(entity).find((r) => matches(r, query)),
      find: jest.fn(async () => [...rows(entity)]),
      findBy: async (query: any) =>
        rows(entity).filter((r) => matches(r, query)),
      countBy: async (query: any) =>
        rows(entity).filter((r) => matches(r, query)).length,
      save: async (row: any) => {
        if (!row.id) row.id = rows(entity).length + 1;
        const index = rows(entity).findIndex((r) => r.id === row.id);
        if (index < 0) rows(entity).push(row);
        else rows(entity)[index] = row;
        return row;
      },
      update: async (id: any, data: any) =>
        Object.assign(
          rows(entity).find((r) => r.id === id),
          data,
        ),
    });
    const manager = {
      save: (entity: any, row: any) => repository(entity).save(row),
      insert: async (entity: any, row: any) => rows(entity).push(row),
    };
    const runner = {
      connect: jest.fn(),
      query: jest.fn().mockResolvedValue([{ locked: true }]),
      release: jest.fn(),
    };
    const db = {
      getRepository: repository,
      transaction: async (action: any) => action(manager),
      createQueryRunner: () => runner,
    };
    const clients = {
      consume: jest.fn().mockResolvedValue({ movimientoId: 'movement' }),
      restore: jest.fn().mockResolvedValue({ devuelto: true }),
      caja: jest
        .fn()
        .mockResolvedValue({ pagoId: '00000000-0000-4000-8000-000000000002' }),
    };
    const kitchen = { tick: jest.fn() };
    const service = new OrdenesService(
      db as unknown as DataSource,
      {} as IdempotencyService,
      clients as unknown as DomainClient,
      kitchen as unknown as KitchenService,
      { registry: new Registry() } as MetricsService,
    );
    return { service, clients, rows, order, runner, kitchen };
  }
  it('consumes, pays with stable keys, confirms and atomically queues one event', async () => {
    const { service, clients, rows, order } = fixture();
    await service.run(order.id);
    await service.run(order.id);
    expect(order.estadoSaga).toBe('CONFIRMADA');
    expect(order.pagoId).toBeTruthy();
    expect(clients.consume).toHaveBeenCalledTimes(1);
    expect(clients.consume).toHaveBeenCalledWith(
      'wallet',
      1,
      order.id,
      `orden:${order.id}:consumo`,
    );
    expect(clients.caja).toHaveBeenCalledWith(
      'pagos',
      expect.objectContaining({ ordenId: order.id, monto: 15000 }),
      `orden:${order.id}:pago`,
    );
    expect(rows(Outbox)).toHaveLength(1);
    expect(rows(Outbox)[0]).toMatchObject({
      routingKey: 'orden.confirmada',
      requestId: 'request-1',
      enviado: false,
    });
    expect(rows(SagaPaso).every((s) => s.estado === 'COMPLETADO')).toBe(true);
  });
  it('compensates a definitive payment rejection with the originating movement', async () => {
    const { service, clients, rows, order } = fixture();
    clients.caja.mockRejectedValue(new DefinitiveFailure('Payment rejected'));
    await service.run(order.id);
    expect(order.estadoSaga).toBe('COMPENSADA');
    expect(clients.restore).toHaveBeenCalledWith(
      'wallet',
      1,
      order.id,
      'movement',
      `orden:${order.id}:devolucion:wallet`,
    );
    expect(rows(Outbox)).toHaveLength(0);
  });
  it('cancels by refunding and returning tickets, with idempotent repeated cancellation', async () => {
    const { service, clients, order } = fixture();
    await service.run(order.id);
    await service.cancel(order.id);
    await service.cancel(order.id);
    expect(order.estadoSaga).toBe('CANCELADA');
    expect(clients.caja).toHaveBeenCalledTimes(2);
    expect(clients.caja).toHaveBeenLastCalledWith(
      `pagos/${order.pagoId}/reembolsar`,
      {},
      `orden:${order.id}:reembolso`,
    );
    expect(clients.restore).toHaveBeenCalledTimes(1);
  });
  it('recovers an ambiguous payment timeout using the same key without compensating', async () => {
    const { service, clients, order } = fixture();
    clients.caja.mockRejectedValueOnce(
      new Error('Timeout after remote commit'),
    );
    await expect(service.run(order.id)).rejects.toThrow('Timeout');
    expect(order.estadoSaga).toBe('PENDIENTE');
    expect(clients.restore).not.toHaveBeenCalled();
    await service.recover();
    expect(order.estadoSaga).toBe('CONFIRMADA');
    expect(clients.consume).toHaveBeenCalledTimes(1);
    expect(clients.caja.mock.calls.map((call) => call[2])).toEqual([
      `orden:${order.id}:pago`,
      `orden:${order.id}:pago`,
    ]);
  });
  it('recovers interrupted cancellation without repeating the refund', async () => {
    const { service, clients, order } = fixture();
    await service.run(order.id);
    clients.restore.mockRejectedValueOnce(new Error('Wallet unavailable'));
    await expect(service.cancel(order.id)).rejects.toThrow(
      'Wallet unavailable',
    );
    expect(order.estadoSaga).toBe('CANCELANDO');
    await service.recover();
    expect(order.estadoSaga).toBe('CANCELADA');
    expect(clients.caja).toHaveBeenCalledTimes(2);
    expect(clients.restore).toHaveBeenCalledTimes(2);
  });
});
