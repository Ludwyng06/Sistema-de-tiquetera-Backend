import {
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { MetricsService, RabbitClient, requestContext } from '@app/common';
import { Counter, Gauge } from 'prom-client';
import { ConfirmChannel } from 'amqplib';
import { CocinaPedido, Outbox } from './entities';

@Injectable()
export class KitchenService implements OnModuleInit, OnModuleDestroy {
  readonly pending: Gauge;
  readonly processed: Counter;
  private timer: ReturnType<typeof setInterval>;
  private busy = false;
  private consumer: ConfirmChannel | null = null;
  private consumerTag: string | null = null;
  private stopping = false;
  private readonly topologies = new WeakMap<ConfirmChannel, Promise<void>>();
  constructor(
    private readonly db: DataSource,
    private readonly rabbit: RabbitClient,
    metrics: MetricsService,
  ) {
    this.pending = new Gauge({
      name: 'outbox_pendiente',
      help: 'Unpublished events',
      registers: [metrics.registry],
    });
    this.processed = new Counter({
      name: 'cocina_pedidos_procesados_total',
      help: 'Persisted kitchen deliveries',
      registers: [metrics.registry],
    });
  }
  onModuleInit() {
    // API only commits the durable outbox; the independent worker publishes it.
    if (process.env.COCINA_CONSUMER_ENABLED !== 'true') return;
    this.timer = setInterval(() => void this.tick(), 1000);
    void this.tick();
  }
  private topology(channel: ConfirmChannel) {
    let ready = this.topologies.get(channel);
    if (ready) return ready;
    ready = (async () => {
      await channel.assertExchange('tiquetera.events', 'topic', {
        durable: true,
      });
      await channel.assertQueue('cocina.pedidos', { durable: true });
      await channel.bindQueue(
        'cocina.pedidos',
        'tiquetera.events',
        'orden.confirmada',
      );
    })();
    this.topologies.set(channel, ready);
    void ready.catch(() => this.topologies.delete(channel));
    return ready;
  }
  private async bounded<T>(action: () => Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    try {
      return await Promise.race([
        action(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Rabbit confirmation timeout')),
            2000,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  async flush() {
    // Row lock permits API + worker to drain the same outbox without duplicate concurrent publication.
    // A crash after broker confirmation can redeliver: cocina's PK deduplicates it.
    for (let n = 0; n < 10; n++) {
      const found = await this.db.transaction(async (manager) => {
        const events = await manager
          .getRepository(Outbox)
          .createQueryBuilder('o')
          .where('o.enviado = false')
          .orderBy('o.created_at', 'ASC')
          .take(100)
          .setLock('pessimistic_write')
          .setOnLocked('skip_locked')
          .getMany();
        if (!events.length) return false;
        await this.bounded(async () => {
          const channel = await this.rabbit.getChannel();
          await this.topology(channel);
          await Promise.all(
            events.map((event) =>
              requestContext.run({ requestId: event.requestId }, () =>
                this.rabbit.publish(
                  'tiquetera.events',
                  event.routingKey,
                  event.payload,
                  { 'x-request-id': event.requestId },
                ),
              ),
            ),
          );
        });
        await manager
          .getRepository(Outbox)
          .update(
            { id: In(events.map((event) => event.id)) },
            { enviado: true },
          );
        return true;
      });
      if (!found) break;
    }
  }
  async tick() {
    if (this.busy || this.stopping) return;
    this.busy = true;
    try {
      await this.flush().catch(() => undefined);
      this.pending.set(
        await this.db.getRepository(Outbox).countBy({ enviado: false }),
      );
      if (process.env.COCINA_CONSUMER_ENABLED === 'true' && !this.consumer)
        await this.consume();
    } catch {
      /* Transient DB/broker failure is retried by the next tick. */
    } finally {
      this.busy = false;
    }
  }
  private async consume() {
    const channel = await this.rabbit.getChannel();
    await this.topology(channel);
    await channel.prefetch(10);
    this.consumer = channel;
    channel.once('close', () => {
      if (this.consumer === channel) {
        this.consumer = null;
        this.consumerTag = null;
      }
    });
    const result = await channel
      .consume(
        'cocina.pedidos',
        async (msg) => {
          if (!msg) {
            this.consumer = null;
            this.consumerTag = null;
            return;
          }
          try {
            const body = JSON.parse(msg.content.toString()) as {
              id: string;
              ordenId: string;
            };
            const uuid =
              /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
            if (
              typeof body?.id !== 'string' ||
              typeof body.ordenId !== 'string' ||
              !uuid.test(body.id) ||
              !uuid.test(body.ordenId)
            ) {
              channel.nack(msg, false, false);
              return;
            }
            const inserted = await this.db
              .getRepository(CocinaPedido)
              .createQueryBuilder()
              .insert()
              .values({
                id: body.id,
                ordenId: body.ordenId,
                datos: body,
                estado: 'pendiente',
                requestId: String(
                  msg.properties.headers?.['x-request-id'] || body.id,
                ),
              })
              .onConflict('("id") DO NOTHING')
              .returning('id')
              .execute();
            if (inserted.raw.length) this.processed.inc();
            channel.ack(msg);
          } catch (error) {
            if (error instanceof SyntaxError) channel.nack(msg, false, false);
            else {
              try {
                channel.nack(msg, false, true);
              } catch {
                /* Channel close requeues unacked messages. */
              }
            }
          }
        },
        { noAck: false },
      )
      .catch((error) => {
        if (this.consumer === channel) this.consumer = null;
        this.consumerTag = null;
        throw error;
      });
    this.consumerTag = result.consumerTag;
  }
  list() {
    return this.db
      .getRepository(CocinaPedido)
      .find({ where: { estado: 'pendiente' }, order: { created_at: 'ASC' } });
  }
  async ready(id: string) {
    const pedido = await this.db.getRepository(CocinaPedido).findOneBy({ id });
    if (!pedido) throw new NotFoundException('Pedido de cocina no encontrado');
    pedido.estado = 'listo';
    return this.db.getRepository(CocinaPedido).save(pedido);
  }
  async onModuleDestroy() {
    this.stopping = true;
    clearInterval(this.timer);
    if (this.consumer && this.consumerTag)
      await this.consumer.cancel(this.consumerTag).catch(() => undefined);
  }
}
