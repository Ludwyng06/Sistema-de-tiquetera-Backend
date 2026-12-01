import { CircuitBreaker } from './resilience';
import {
  LeaderDiscovery,
  NodeMeta,
  Upstream,
  UpstreamsService,
} from './upstreams.service';
import { HttpClient, MetricsService, MicroConfig } from '@app/common';
import { EventsService } from '../ops/events.service';
import { Registry } from 'prom-client';

describe('caja leader discovery', () => {
  const node = (id: string) => {
    const instance = new Upstream(
      'caja',
      id,
      `http://${id}:3000`,
      new CircuitBreaker(),
    );
    instance.healthy = true;
    return instance;
  };
  const meta = (
    instance: Upstream,
    role: 'leader' | 'follower',
    epoch: number,
  ): NodeMeta => {
    instance.role = role;
    instance.epoch = epoch;
    return { service: 'caja', nodeId: instance.nodeId, role, epoch };
  };
  it('fails closed while leader is absent and measures failover from the first failed request', () => {
    const changed = jest.fn();
    const discovery = new LeaderDiscovery(changed);
    const a = node('caja-1');
    const b = node('caja-2');
    discovery.update(
      [
        { node: a, meta: meta(a, 'leader', 1) },
        { node: b, meta: meta(b, 'follower', 1) },
      ],
      100,
      100,
    );
    expect(discovery.leader).toBe(a);
    discovery.failed(a, 500);
    discovery.update(
      [{ node: a }, { node: b, meta: meta(b, 'follower', 1) }],
      700,
      800,
    );
    expect(discovery.leader).toBeUndefined();
    discovery.update(
      [{ node: a }, { node: b, meta: meta(b, 'leader', 2) }],
      2000,
      2100,
    );
    expect(discovery.leader).toBe(b);
    expect(changed).toHaveBeenLastCalledWith(b, 1600);
  });
  it('chooses the highest epoch, refuses ambiguous equal epochs, and ignores unhealthy leaders', () => {
    const discovery = new LeaderDiscovery(jest.fn());
    const a = node('caja-1');
    const b = node('caja-2');
    discovery.update([
      { node: a, meta: meta(a, 'leader', 1) },
      { node: b, meta: meta(b, 'leader', 2) },
    ]);
    expect(discovery.leader).toBe(b);
    discovery.update([
      { node: a, meta: meta(a, 'leader', 2) },
      { node: b, meta: meta(b, 'leader', 2) },
    ]);
    expect(discovery.leader).toBeUndefined();
    a.healthy = false;
    b.healthy = false;
    discovery.update([
      { node: a, meta: meta(a, 'leader', 3) },
      { node: b, meta: meta(b, 'follower', 3) },
    ]);
    expect(discovery.leader).toBeUndefined();
  });
  it('emits another election when the same node returns at a newer epoch', () => {
    const changed = jest.fn();
    const discovery = new LeaderDiscovery(changed);
    const a = node('caja-1');
    discovery.update([{ node: a, meta: meta(a, 'leader', 1) }]);
    discovery.update([{ node: a, meta: meta(a, 'leader', 2) }]);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('does not re-emit the same pair after a missed probe or failed request', () => {
    const changed = jest.fn();
    const discovery = new LeaderDiscovery(changed);
    const a = node('caja-1');
    discovery.update([{ node: a, meta: meta(a, 'leader', 7) }], 100, 100);
    discovery.update([{ node: a }], 200, 250);
    expect(discovery.leader).toBeUndefined();
    discovery.update([{ node: a, meta: meta(a, 'leader', 7) }], 300, 350);
    discovery.failed(a, 400);
    discovery.update([{ node: a, meta: meta(a, 'leader', 7) }], 500, 550);
    expect(discovery.leader).toBe(a);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('compares node ids rather than object identity, and emits a different node at the same epoch', () => {
    const changed = jest.fn();
    const discovery = new LeaderDiscovery(changed);
    const a = node('caja-1');
    const replacement = node('caja-1');
    const b = node('caja-2');
    discovery.update([{ node: a, meta: meta(a, 'leader', 1) }], 0, 0);
    discovery.update(
      [{ node: replacement, meta: meta(replacement, 'leader', 1) }],
      100,
      100,
    );
    expect(changed).toHaveBeenCalledTimes(1);
    discovery.update([{ node: b, meta: meta(b, 'leader', 1) }], 200, 250);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(changed).toHaveBeenLastCalledWith(b, 50);
  });

  it('clears a reconfirmed observation gap before measuring a later real failover', () => {
    const changed = jest.fn();
    const discovery = new LeaderDiscovery(changed);
    const a = node('caja-1');
    const b = node('caja-2');
    discovery.update([{ node: a, meta: meta(a, 'leader', 1) }], 100, 100);
    discovery.update([{ node: a }], 200, 250);
    discovery.update([{ node: a, meta: meta(a, 'leader', 1) }], 300, 350);
    discovery.failed(a, 1000);
    discovery.update([{ node: b, meta: meta(b, 'leader', 2) }], 1300, 1400);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(changed).toHaveBeenLastCalledWith(b, 400);
  });
});

describe('readiness probe isolation and failure threshold', () => {
  const originalEnv = { ...process.env };
  let service: UpstreamsService;

  beforeEach(() => {
    Object.assign(process.env, {
      MENU_URLS: 'http://menu-1:3000',
      ORDENES_URL: 'http://ordenes:3000',
      TIQUETERAS_URLS: 'http://tiqueteras-1:3000',
      CAJA_URLS: 'http://caja-1:3000,http://caja-2:3000',
    });
  });
  afterEach(() => {
    service?.onModuleDestroy();
    for (const key of [
      'MENU_URLS',
      'ORDENES_URL',
      'TIQUETERAS_URLS',
      'CAJA_URLS',
    ]) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
    jest.restoreAllMocks();
  });

  function setup() {
    const sharedRequest = jest.fn().mockResolvedValue({});
    const events = new EventsService();
    const emit = jest.spyOn(events, 'emit');
    service = new UpstreamsService(
      { request: sharedRequest } as unknown as HttpClient,
      events,
      { registry: new Registry() } as MetricsService,
      {} as MicroConfig,
    );
    const probe = jest
      .spyOn(service['healthHttp'], 'request')
      .mockResolvedValue({});
    const warn = jest
      .spyOn(service['logger'], 'warn')
      .mockImplementation(() => undefined);
    const target = service.nodes.find(
      (entry) => entry.nodeId === 'tiqueteras-1',
    );
    const fail = () =>
      probe.mockImplementation(async (url: string) => {
        if (url.includes('tiqueteras-1')) throw new Error('probe timeout');
        return {};
      });
    return { sharedRequest, emit, probe, warn, target, fail };
  }

  it('uses a separate pool and requires three consecutive failed probes for instance_down', async () => {
    const { sharedRequest, emit, probe, warn, target, fail } = setup();
    await service.pollHealth();
    expect(sharedRequest).not.toHaveBeenCalled();
    expect(probe).toHaveBeenCalledWith(
      'http://tiqueteras-1:3000/health/ready',
      { retries: 0, timeoutMs: 800 },
    );
    emit.mockClear();
    fail();
    await service.pollHealth();
    await service.pollHealth();
    expect(target.healthy).toBe(true);
    expect(emit).not.toHaveBeenCalled();
    await service.pollHealth();
    await service.pollHealth();
    expect(target.healthy).toBe(false);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'instance_down', nodeId: target.nodeId }),
    );
    expect(warn).toHaveBeenLastCalledWith(
      expect.objectContaining({
        consecutiveFailures: 3,
        threshold: 3,
        errorMessage: 'probe timeout',
      }),
    );
  });

  it('resets the failure streak on success and emits recovery only once', async () => {
    const { emit, probe, target, fail } = setup();
    await service.pollHealth();
    emit.mockClear();
    fail();
    await service.pollHealth();
    await service.pollHealth();
    probe.mockResolvedValue({});
    await service.pollHealth();
    fail();
    await service.pollHealth();
    await service.pollHealth();
    expect(target.healthy).toBe(true);
    expect(emit).not.toHaveBeenCalled();
    await service.pollHealth();
    probe.mockResolvedValue({});
    await service.pollHealth();
    await service.pollHealth();
    expect(emit.mock.calls.map(([event]) => event.type)).toEqual([
      'instance_down',
      'instance_up',
    ]);
  });

  it('still immediately removes a node on an actual proxied transport failure', async () => {
    const { emit, target } = setup();
    await service.pollHealth();
    emit.mockClear();
    service.failed(target, 100);
    expect(target.healthy).toBe(false);
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'instance_down', nodeId: target.nodeId }),
    );
  });
});
