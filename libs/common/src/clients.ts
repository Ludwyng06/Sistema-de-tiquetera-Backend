import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import * as amqp from 'amqplib';
import { MICRO_CONFIG, MicroConfig } from './config';
import { requestId } from './context';

export const REDIS_CLIENT = Symbol('REDIS_CLIENT');
export const redisProvider = {
  provide: REDIS_CLIENT,
  inject: [MICRO_CONFIG],
  useFactory: (config: MicroConfig) => {
    if (!config.redisUrl) return null;
    const client = new Redis(config.redisUrl, {
      lazyConnect: true,
      connectTimeout: 2000,
      commandTimeout: 2000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });
    // Avoid unhandled EventEmitter errors; readiness exposes connection failures.
    client.on('error', () => undefined);
    return client;
  },
};

@Injectable()
export class RedisLifecycle implements OnModuleDestroy {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis | null) {}
  onModuleDestroy() {
    this.redis?.disconnect();
  }
}

@Injectable()
export class RabbitClient implements OnModuleDestroy {
  private connection?: amqp.ChannelModel;
  private channel?: amqp.ConfirmChannel;
  private connecting?: Promise<amqp.ConfirmChannel>;
  constructor(@Inject(MICRO_CONFIG) private readonly config: MicroConfig) {}
  get enabled() {
    return !!this.config.rabbitUrl;
  }
  async getChannel(): Promise<amqp.ConfirmChannel> {
    if (!this.enabled) throw new Error('RabbitMQ is disabled');
    if (this.channel) return this.channel;
    if (this.connecting) return this.connecting;
    this.connecting = this.connect();
    try {
      return await this.connecting;
    } finally {
      this.connecting = undefined;
    }
  }
  private async connect() {
    const connection = await amqp.connect(this.config.rabbitUrl, {
      timeout: 2000,
    });
    this.connection = connection;
    connection.on('error', () => undefined);
    connection.on('close', () => {
      this.connection = undefined;
      this.channel = undefined;
    });
    try {
      const channel = await connection.createConfirmChannel();
      channel.on('error', () => undefined);
      channel.on('close', () => {
        if (this.channel === channel) this.channel = undefined;
      });
      this.channel = channel;
      return channel;
    } catch (error) {
      await connection.close().catch(() => undefined);
      throw error;
    }
  }
  async check() {
    const channel = await this.getChannel();
    // A broker round trip, not just an open local socket.
    await channel.assertExchange('tiquetera.events', 'topic', {
      durable: true,
    });
  }
  async publish(
    exchange: string,
    routingKey: string,
    payload: unknown,
    headers: Record<string, unknown> = {},
  ) {
    const channel = await this.getChannel();
    await new Promise<void>((resolve, reject) => {
      channel.publish(
        exchange,
        routingKey,
        Buffer.from(JSON.stringify(payload)),
        {
          persistent: true,
          contentType: 'application/json',
          headers: {
            ...headers,
            'x-request-id': requestId() ?? headers['x-request-id'],
          },
        },
        (error) => (error ? reject(error) : resolve()),
      );
    });
  }
  async onModuleDestroy() {
    await this.channel?.close().catch(() => undefined);
    await this.connection?.close().catch(() => undefined);
  }
}
