import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  HttpClient,
  MICRO_CONFIG,
  MicroConfig,
  MetricsService,
} from '@app/common';
import { Counter, Gauge } from 'prom-client';
import { CircuitBreaker, RoundRobin } from './resilience';
import { EventsService } from '../ops/events.service';

export type UpstreamService = 'menu' | 'ordenes' | 'tiqueteras' | 'caja';
export interface NodeMeta {
  service: string;
  nodeId: string;
  role: 'replica' | 'leader' | 'follower';
  epoch: number | null;
}
export class Upstream {
  healthy = false;
  role: NodeMeta['role'] = 'replica';
  epoch: number | null = null;
  readonly samples: { at: number; ms: number }[] = [];
  constructor(
    readonly service: UpstreamService,
    readonly nodeId: string,
    readonly url: string,
    readonly circuit: CircuitBreaker,
    readonly routable = true,
  ) {}
  observe(ms: number, now = Date.now()) {
    this.samples.push({ at: now, ms });
    this.prune(now);
  }
  private prune(now: number) {
    let expired = 0;
    while (
      expired < this.samples.length &&
      this.samples[expired].at <= now - 10000
    )
      expired++;
    if (expired) this.samples.splice(0, expired);
  }
  stats(now = Date.now()) {
    this.prune(now);
    const sorted = this.samples.map(({ ms }) => ms).sort((a, b) => a - b);
    return {
      rps: sorted.length / 10,
      p95ms: sorted.length ? sorted[Math.ceil(sorted.length * 0.95) - 1] : 0,
    };
  }
}

export class LeaderDiscovery {
  leader?: Upstream;
  private lostAt?: number;
  private epoch?: number;
  private lastEmitted?: { nodeId: string; epoch: number };
  constructor(
    private readonly changed: (node: Upstream, durationMs: number) => void,
  ) {}
  update(
    observations: { node: Upstream; meta?: NodeMeta }[],
    startedAt = Date.now(),
    now = Date.now(),
  ) {
    const previous = this.leader;
    const previousResult = observations.find(({ node }) => node === previous);
    if (
      previous &&
      (!previousResult?.meta ||
        previousResult.meta.role !== 'leader' ||
        !previous.healthy)
    ) {
      this.lostAt ??= startedAt;
      this.leader = undefined;
    }
    const candidates = observations.filter(
      ({ node, meta }) =>
        node.healthy &&
        meta?.role === 'leader' &&
        Number.isSafeInteger(meta.epoch) &&
        meta.epoch >= (this.epoch ?? 0),
    );
    candidates.sort((a, b) => b.meta.epoch - a.meta.epoch);
    // Ambiguous leaders with the same epoch are unsafe; fail closed.
    const candidate = candidates[0];
    if (
      !candidate ||
      (candidates[1] && candidates[1].meta.epoch === candidate.meta.epoch)
    ) {
      if (this.leader) this.lostAt ??= startedAt;
      this.leader = undefined;
      return;
    }
    this.leader = candidate.node;
    if (
      this.lastEmitted?.nodeId !== candidate.node.nodeId ||
      this.lastEmitted?.epoch !== candidate.meta.epoch
    ) {
      this.changed(
        this.leader,
        this.lostAt === undefined ? 0 : Math.max(0, now - this.lostAt),
      );
      this.lastEmitted = {
        nodeId: candidate.node.nodeId,
        epoch: candidate.meta.epoch,
      };
    }
    // Reconfirmation closes a transient observation gap without an election.
    this.lostAt = undefined;
    this.epoch = candidate.meta.epoch;
  }
  failed(node: Upstream, at = Date.now()) {
    if (this.leader === node) {
      this.leader = undefined;
      this.lostAt ??= at;
    }
  }
}

@Injectable()
export class UpstreamsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(UpstreamsService.name);
  // A separate keep-alive pool prevents 1000 business requests from queueing
  // readiness probes behind their own traffic and exhausting the 800 ms budget.
  private readonly healthHttp = new HttpClient();
  private readonly healthFailures = new Map<
    Upstream,
    { count: number; firstAt: number }
  >();
  readonly nodes: Upstream[] = [];
  readonly leader: LeaderDiscovery;
  readonly requests: Counter;
  readonly circuitStates: Gauge;
  readonly rateLimited: Counter;
  readonly queueRejected: Counter;
  private readonly rotations = new Map<UpstreamService, RoundRobin<Upstream>>();
  private readonly timers: ReturnType<typeof setInterval>[] = [];
  private healthBusy = false;
  private leaderBusy = false;
  constructor(
    private readonly http: HttpClient,
    private readonly events: EventsService,
    metrics: MetricsService,
    @Inject(MICRO_CONFIG) readonly config: MicroConfig,
  ) {
    this.requests = new Counter({
      name: 'gateway_upstream_requests_total',
      help: 'Completed upstream attempts',
      labelNames: ['service', 'node', 'status'],
      registers: [metrics.registry],
    });
    this.circuitStates = new Gauge({
      name: 'gateway_circuit_state',
      help: 'Circuit closed=0, open=1, half-open=0.5',
      labelNames: ['service', 'node'],
      registers: [metrics.registry],
    });
    this.rateLimited = new Counter({
      name: 'gateway_rate_limited_total',
      help: 'Requests refused by IP rate limit',
      registers: [metrics.registry],
    });
    this.queueRejected = new Counter({
      name: 'gateway_upstream_queue_rejected_total',
      help: 'Requests rejected before reaching an upstream due to queue pressure',
      labelNames: ['service', 'node'],
      registers: [metrics.registry],
    });
    const urls: Record<UpstreamService, string> = {
      menu: process.env.MENU_URLS,
      ordenes: process.env.ORDENES_URL,
      tiqueteras: process.env.TIQUETERAS_URLS,
      caja: process.env.CAJA_URLS,
    };
    for (const service of Object.keys(urls) as UpstreamService[]) {
      this.rotations.set(service, new RoundRobin<Upstream>());
      urls[service].split(',').forEach((raw, index) => {
        const url = new URL(raw.trim());
        if (
          url.username ||
          url.password ||
          url.pathname !== '/' ||
          url.search ||
          url.hash
        )
          throw new Error(`Invalid upstream base URL: ${service}`);
        const expectedIds =
          service === 'ordenes'
            ? ['ordenes']
            : Array.from(
                { length: service === 'tiqueteras' ? 3 : 2 },
                (_, i) => `${service}-${i + 1}`,
              );
        if (index >= expectedIds.length)
          throw new Error(`Too many upstream URLs: ${service}`);
        const nodeId = expectedIds.includes(url.hostname)
          ? url.hostname
          : expectedIds[index];
        if (this.nodes.some((node) => node.nodeId === nodeId))
          throw new Error(`Duplicate upstream node: ${nodeId}`);
        const circuit = new CircuitBreaker((state) => {
          this.circuitStates.set(
            { service, node: nodeId },
            state === 'closed' ? 0 : state === 'open' ? 1 : 0.5,
          );
          if (state !== 'half-open')
            this.events.emit({
              type: state === 'open' ? 'circuit_opened' : 'circuit_closed',
              service,
              nodeId,
              message: `Circuito ${state}`,
            });
        });
        this.circuitStates.set({ service, node: nodeId }, 0);
        const node = new Upstream(service, nodeId, url.origin, circuit);
        if (service === 'caja') node.role = 'follower';
        this.nodes.push(node);
      });
    }
    // The kitchen worker is observable/controllable, but must never receive API traffic.
    const kitchenUrl = new URL(process.env.ORDENES_URL);
    kitchenUrl.hostname = 'ordenes-cocina';
    const kitchen = new Upstream(
      'ordenes',
      'ordenes-cocina',
      kitchenUrl.origin,
      new CircuitBreaker(),
      false,
    );
    this.nodes.push(kitchen);
    this.circuitStates.set({ service: 'ordenes', node: kitchen.nodeId }, 0);
    this.leader = new LeaderDiscovery((node, durationMs) =>
      this.events.emit({
        type: 'leader_changed',
        service: 'caja',
        nodeId: node.nodeId,
        epoch: node.epoch,
        durationMs,
        message: `${node.nodeId} es el nuevo líder (epoch ${node.epoch}) en ${(durationMs / 1000).toFixed(2)} s`,
      }),
    );
  }
  async onModuleInit() {
    await this.pollHealth();
    await this.pollLeader();
    this.timers.push(
      setInterval(() => void this.pollHealth(), 1000),
      setInterval(() => void this.pollLeader(), 500),
    );
  }
  onModuleDestroy() {
    this.timers.forEach(clearInterval);
    this.healthHttp.onModuleDestroy();
  }
  private health(node: Upstream, healthy: boolean, at = Date.now()) {
    if (node.healthy !== healthy)
      this.events.emit({
        type: healthy ? 'instance_up' : 'instance_down',
        service: node.service,
        nodeId: node.nodeId,
        message: healthy ? 'Instancia disponible' : 'Instancia no disponible',
      });
    node.healthy = healthy;
    if (!healthy) this.leader.failed(node, at);
  }
  async pollHealth() {
    if (this.healthBusy) return;
    this.healthBusy = true;
    try {
      await Promise.all(
        this.nodes.map(async (node) => {
          const startedAt = Date.now();
          try {
            await this.healthHttp.request(`${node.url}/health/ready`, {
              retries: 0,
              timeoutMs: 800,
            });
            this.healthFailures.delete(node);
            this.health(node, true);
          } catch (error) {
            const failures = this.healthFailures.get(node) ?? {
              count: 0,
              firstAt: startedAt,
            };
            failures.count++;
            this.healthFailures.set(node, failures);
            if (failures.count <= 3)
              this.logger.warn({
                message: 'Readiness probe failed',
                nodeId: node.nodeId,
                elapsedMs: Date.now() - startedAt,
                consecutiveFailures: failures.count,
                threshold: 3,
                errorMessage:
                  error instanceof Error ? error.message : String(error),
              });
            if (failures.count >= 3) this.health(node, false, failures.firstAt);
          }
        }),
      );
    } finally {
      this.healthBusy = false;
    }
  }
  async pollLeader() {
    if (this.leaderBusy) return;
    this.leaderBusy = true;
    const startedAt = Date.now();
    try {
      const results = await Promise.all(
        this.nodes
          .filter((node) => node.service === 'caja')
          .map(async (node) => {
            try {
              const meta = await this.http.request<NodeMeta>(
                `${node.url}/meta`,
                { retries: 0, timeoutMs: 400 },
              );
              if (
                meta.service !== 'caja' ||
                meta.nodeId !== node.nodeId ||
                !['leader', 'follower'].includes(meta.role)
              )
                throw new Error('Invalid caja metadata');
              node.role = meta.role;
              node.epoch = meta.epoch;
              return { node, meta };
            } catch {
              return { node, meta: undefined };
            }
          }),
      );
      this.leader.update(results, startedAt);
    } finally {
      this.leaderBusy = false;
    }
  }
  select(service: UpstreamService, excluded = new Set<Upstream>()) {
    if (service === 'caja') {
      const node = this.leader.leader;
      return node?.healthy && !excluded.has(node) && node.circuit.acquire()
        ? node
        : undefined;
    }
    return this.rotations.get(service).next(
      this.nodes.filter((node) => node.service === service && node.routable),
      excluded,
    );
  }
  record(node: Upstream, status: number, elapsed: number) {
    node.observe(elapsed);
    this.requests.inc({
      service: node.service,
      node: node.nodeId,
      status: String(status),
    });
    if (status === 499) node.circuit.cancel();
    else node.circuit.complete(status < 500 && status !== 408);
  }
  failed(node: Upstream, at: number) {
    this.health(node, false, at);
    this.leader.failed(node, at);
  }
}
