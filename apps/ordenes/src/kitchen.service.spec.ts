import { DataSource } from 'typeorm';
import { MetricsService, RabbitClient } from '@app/common';
import { Registry } from 'prom-client';
import { KitchenService } from './kitchen.service';

describe('Kitchen transactional outbox', () => {
  it('does not mark a batch sent when one publish fails, then retries with row locking', async () => {
    const events = [1, 2].map((id) => ({
      id: `event-${id}`,
      requestId: `request-${id}`,
      routingKey: 'orden.confirmada',
      payload: { id: `event-${id}` },
      enviado: false,
    }));
    const qb: any = {
      where: () => qb,
      orderBy: () => qb,
      take: () => qb,
      setLock: () => qb,
      setOnLocked: jest.fn(() => qb),
      getMany: async () => events.filter((event) => !event.enviado),
    };
    const markSent = jest.fn(async () => {
      events.forEach((event) => {
        event.enviado = true;
      });
    });
    const manager = {
      getRepository: () => ({ createQueryBuilder: () => qb, update: markSent }),
    };
    const db = { transaction: async (work: any) => work(manager) };
    const channel = {
      assertExchange: jest.fn(),
      assertQueue: jest.fn(),
      bindQueue: jest.fn(),
    };
    const publish = jest
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('confirm failed'));
    const rabbit = {
      getChannel: jest.fn().mockResolvedValue(channel),
      publish,
    };
    const service = new KitchenService(
      db as unknown as DataSource,
      rabbit as unknown as RabbitClient,
      { registry: new Registry() } as MetricsService,
    );
    await expect(service.flush()).rejects.toThrow('confirm failed');
    expect(markSent).not.toHaveBeenCalled();
    expect(events.every((event) => !event.enviado)).toBe(true);
    publish.mockResolvedValue(undefined);
    await service.flush();
    expect(events.every((event) => event.enviado)).toBe(true);
    expect(publish).toHaveBeenCalledTimes(4);
    expect(qb.setOnLocked).toHaveBeenCalledWith('skip_locked');
  });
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
      take: () => qb,
      setLock: () => qb,
      setOnLocked: () => qb,
      getMany: async () => (event.enviado ? [] : [event]),
    };
    const markSent = jest.fn(async () => {
      event.enviado = true;
    });
    const manager = {
      getRepository: () => ({ createQueryBuilder: () => qb, update: markSent }),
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
    expect(markSent).not.toHaveBeenCalled();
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
