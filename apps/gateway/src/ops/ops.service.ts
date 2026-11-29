import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  HEALTH_CHECKS,
  HealthCheck,
  HttpClient,
  MetaService,
  MICRO_CONFIG,
  MicroConfig,
} from '@app/common';
import { EventsService } from './events.service';
import { Upstream, UpstreamsService } from '../proxy/upstreams.service';
import { ProxyService } from '../proxy/proxy.service';

@Injectable()
export class OpsService implements OnModuleInit, OnModuleDestroy {
  private rabbit = { healthy: false, colaCocina: 0 };
  private queueBusy = false;
  private queueTimer?: ReturnType<typeof setInterval>;
  constructor(
    private readonly upstreams: UpstreamsService,
    private readonly proxy: ProxyService,
    private readonly http: HttpClient,
    private readonly events: EventsService,
    private readonly meta: MetaService,
    @Inject(HEALTH_CHECKS) private readonly checks: HealthCheck[],
    @Inject(MICRO_CONFIG) private readonly config: MicroConfig,
  ) {}
  async onModuleInit() {
    await this.pollQueue();
    this.queueTimer = setInterval(() => void this.pollQueue(), 1000);
  }
  onModuleDestroy() {
    clearInterval(this.queueTimer);
  }
  async pollQueue() {
    if (this.queueBusy) return;
    this.queueBusy = true;
    try {
      const amqp = new URL(this.config.rabbitUrl ?? process.env.RABBITMQ_URL);
      const management = new URL(
        process.env.RABBITMQ_MANAGEMENT_URL ?? `http://${amqp.hostname}:15672`,
      );
      if (!['http:', 'https:'].includes(management.protocol))
        throw new Error('Invalid RabbitMQ management URL');
      const vhost =
        amqp.pathname.length > 1
          ? decodeURIComponent(amqp.pathname.slice(1))
          : '/';
      management.pathname = `/api/queues/${encodeURIComponent(vhost)}/cocina.pedidos`;
      const credentials = Buffer.from(
        `${decodeURIComponent(amqp.username)}:${decodeURIComponent(amqp.password)}`,
      ).toString('base64');
      const response = await this.http.request<{ messages: number }>(
        management.toString(),
        {
          retries: 0,
          timeoutMs: 800,
          headers: { Authorization: `Basic ${credentials}` },
        },
      );
      if (!Number.isSafeInteger(response.messages) || response.messages < 0)
        throw new Error('Invalid queue size');
      const previous = this.rabbit;
      this.rabbit = { healthy: true, colaCocina: response.messages };
      if (
        (!previous.healthy && response.messages > 0) ||
        previous.colaCocina !== response.messages
      )
        this.events.emit({
          type: 'queue_backlog',
          service: 'ordenes',
          nodeId: 'ordenes-cocina',
          message: `cocina.pedidos: ${response.messages} pedidos pendientes`,
        });
    } catch {
      this.rabbit = { ...this.rabbit, healthy: false };
    } finally {
      this.queueBusy = false;
    }
  }
  private async check(name: string) {
    const check = this.checks.find((entry) => entry.name === name);
    if (!check) return false;
    let timer: ReturnType<typeof setTimeout>;
    try {
      await Promise.race([
        check.check(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Health timeout')), 2000);
        }),
      ]);
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
  async topology() {
    const [postgres, redis] = await Promise.all([
      this.check('database'),
      this.check('redis'),
    ]);
    const own = this.meta.snapshot();
    const services = [
      {
        service: 'gateway',
        instances: [
          {
            nodeId: own.nodeId,
            url: `http://${own.nodeId}:${this.config.port}`,
            healthy: postgres && redis && this.rabbit.healthy,
            role: own.role,
            epoch: own.epoch,
            circuit: 'closed',
            ...this.proxy.stats(),
          },
        ],
      },
    ];
    for (const service of ['menu', 'ordenes', 'tiqueteras', 'caja']) {
      services.push({
        service,
        instances: this.upstreams.nodes
          .filter((node) => node.service === service)
          .map((node) => ({
            nodeId: node.nodeId,
            url: node.url,
            healthy: node.healthy,
            role: node.role,
            epoch: node.epoch,
            circuit: node.circuit.state,
            ...node.stats(),
          })),
      });
    }
    return {
      services,
      infra: {
        postgres: { healthy: postgres },
        redis: { healthy: redis },
        rabbitmq: { ...this.rabbit },
      },
    };
  }
  private async invariant(
    node: Upstream | undefined,
    requestId?: string,
  ): Promise<Record<string, unknown>> {
    if (!node) return {};
    const headers: Record<string, string> = {};
    if (requestId) headers['x-request-id'] = requestId;
    const options = { retries: 0, timeoutMs: 2000, headers, internal: true };
    try {
      const response = await this.http.requestRaw(
        `${node.url}/api/internal/invariantes`,
        options,
      );
      if (!response.ok) return {};
      return await response.json();
    } catch {
      return {};
    }
  }
  async invariants(requestId?: string) {
    const tiqueteras = this.upstreams.nodes.find(
      (node) => node.service === 'tiqueteras' && node.healthy,
    );
    const ordenes = this.upstreams.nodes.find(
      (node) => node.service === 'ordenes' && node.healthy && node.routable,
    );
    const [tickets, payments, orders] = await Promise.all([
      this.invariant(tiqueteras, requestId),
      this.invariant(this.upstreams.leader.leader, requestId),
      this.invariant(ordenes, requestId),
    ]);
    const count = (record: Record<string, unknown>, key: string) =>
      typeof record?.[key] === 'number' &&
      Number.isSafeInteger(record[key]) &&
      (record[key] as number) >= 0
        ? record[key]
        : 'desconocido';
    const values = {
      tiqueterasNegativas: count(tickets, 'tiqueterasNegativas'),
      pagosDuplicados: count(payments, 'pagosDuplicados'),
      ordenesSinPago: count(orders, 'ordenesSinPago'),
      sagasColgadas: count(orders, 'sagasColgadas'),
    };
    return {
      ...values,
      ok: Object.values(values).every((value) => value === 0),
    };
  }
}
