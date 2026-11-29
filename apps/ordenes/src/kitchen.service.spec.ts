import { DataSource } from 'typeorm';
import { MetricsService, RabbitClient } from '@app/common';
import { Registry } from 'prom-client';
import { KitchenService } from './kitchen.service';

describe('Kitchen transactional outbox', () => {
  it('keeps an event when Rabbit is down, then marks it sent only after confirmation', async () => {
    const event = {
      id: 'event',
      routingKey: 'orden.confirmada',
      payload: { ordenId: 'order' },
      requestId: 'request-123',
      enviado: false,
    };
    const qb: any = {
      where: () => qb,
      orderBy: () => qb,
      setLock: () => qb,
      setOnLocked: () => qb,
      getOne: async () => (event.enviado ? null : event),
    };
    const manager = {
      getRepository: () => ({ createQueryBuilder: () => qb }),
      save: jest.fn(),
    };
    const db = { transaction: async (action: any) => action(manager) };
    const channel = {
      assertExchange: jest.fn(),
      assertQueue: jest.fn(),
      bindQueue: jest.fn(),
    };
    const rabbit = {
      getChannel: jest
        .fn()
        .mockRejectedValueOnce(new Error('Rabbit unavailable'))
        .mockResolvedValue(channel),
      publish: jest.fn().mockResolvedValue(undefined),
    };
    const service = new KitchenService(
      db as unknown as DataSource,
      rabbit as unknown as RabbitClient,
      { registry: new Registry() } as MetricsService,
    );
    await expect(service.flush()).rejects.toThrow('Rabbit unavailable');
    expect(event.enviado).toBe(false);
    expect(manager.save).not.toHaveBeenCalled();
    await service.flush();
    expect(rabbit.publish).toHaveBeenCalledWith(
      'tiquetera.events',
      'orden.confirmada',
      event.payload,
      { 'x-request-id': 'request-123' },
    );
    expect(channel.assertQueue).toHaveBeenCalledWith('cocina.pedidos', {
      durable: true,
    });
    expect(event.enviado).toBe(true);
    await service.flush();
    expect(rabbit.publish).toHaveBeenCalledTimes(1);
  });
});
