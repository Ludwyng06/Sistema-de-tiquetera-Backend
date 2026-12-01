import { HttpClient, MetaService, MicroConfig } from '@app/common';
import { EventsService } from './events.service';
import { OpsService } from './ops.service';
import { ProxyService } from '../proxy/proxy.service';
import { Upstream, UpstreamsService } from '../proxy/upstreams.service';
import { CircuitBreaker } from '../proxy/resilience';
import { UsersService } from '../users/users.service';
import { JwtService } from '@nestjs/jwt';

describe('invariant aggregation', () => {
  afterEach(() => jest.useRealTimers());
  const fixture = (responses: Record<string, unknown>) => {
    const make = (service: 'tiqueteras' | 'caja' | 'ordenes') => {
      const node = new Upstream(
        service,
        service,
        `http://${service}`,
        new CircuitBreaker(),
      );
      node.healthy = true;
      if (service === 'caja') {
        node.role = 'leader';
        node.epoch = 1;
      }
      return node;
    };
    const nodes = [make('tiqueteras'), make('caja'), make('ordenes')];
    const requestRaw = jest.fn(async (url: string) => {
      if (url.endsWith('/meta')) {
        const node = nodes.find(
          (entry) => new URL(entry.url).hostname === new URL(url).hostname,
        );
        return new Response(
          JSON.stringify({
            service: node?.service,
            nodeId: node?.nodeId,
            role: node?.role,
            epoch: node?.epoch,
          }),
        );
      }
      const value = responses[new URL(url).hostname];
      if (value instanceof Error) throw value;
      return new Response(JSON.stringify(value), { status: 200 });
    });
    const upstreams = {
      nodes,
      leader: { leader: nodes[1] },
      pollLeader: jest.fn(async () => undefined),
    } as unknown as UpstreamsService;
    const service = new OpsService(
      upstreams,
      {} as ProxyService,
      { requestRaw } as unknown as HttpClient,
      new EventsService(),
      {} as MetaService,
      [],
      {} as MicroConfig,
      {} as UsersService,
      {} as JwtService,
    );
    return { service, requestRaw, upstreams, nodes };
  };
  it('is OK only when all four counters are known and zero', async () => {
    const { service, requestRaw } = fixture({
      tiqueteras: { tiqueterasNegativas: 0 },
      caja: { pagosDuplicados: 0 },
      ordenes: { ordenesSinPago: 0, sagasColgadas: 0 },
    });
    await expect(service.invariants('request-1')).resolves.toEqual({
      tiqueterasNegativas: 0,
      pagosDuplicados: 0,
      ordenesSinPago: 0,
      sagasColgadas: 0,
      ok: true,
    });
    expect(requestRaw).toHaveBeenCalledWith(
      'http://caja/api/internal/invariantes',
      expect.objectContaining({
        headers: { 'x-request-id': 'request-1' },
        internal: true,
        retries: 0,
      }),
    );
  });
  it('exposes unreachable services as unknown and never declares them OK', async () => {
    const { service } = fixture({
      tiqueteras: new Error('timeout'),
      caja: { pagosDuplicados: 1 },
      ordenes: { ordenesSinPago: 0 },
    });
    await expect(service.invariants()).resolves.toEqual({
      tiqueterasNegativas: 'desconocido',
      pagosDuplicados: 1,
      ordenesSinPago: 0,
      sagasColgadas: 'desconocido',
      ok: false,
    });
  });

  const healthy = {
    tiqueteras: { tiqueterasNegativas: 0 },
    caja: { pagosDuplicados: 0 },
    ordenes: { ordenesSinPago: 0, sagasColgadas: 0 },
  };

  it('retries a transient caja timeout with more margin than caja peer timeout', async () => {
    jest.useFakeTimers();
    const { service, requestRaw, upstreams } = fixture(healthy);
    const normal = requestRaw.getMockImplementation();
    let cajaCalls = 0;
    requestRaw.mockImplementation(async (url: string) => {
      if (
        url.endsWith('/invariantes') &&
        new URL(url).hostname === 'caja' &&
        ++cajaCalls === 1
      )
        throw new Error('timeout');
      return normal(url);
    });
    const result = service.experimentInvariants();
    await jest.runAllTimersAsync();
    await expect(result).resolves.toEqual({ ok: true });
    expect(cajaCalls).toBe(2);
    expect(upstreams.pollLeader).toHaveBeenCalledTimes(1);
    expect(requestRaw).toHaveBeenCalledWith(
      'http://caja/api/internal/invariantes',
      expect.objectContaining({ timeoutMs: 4000, retries: 0, internal: true }),
    );
  });

  it('waits for leader discovery instead of querying a follower', async () => {
    jest.useFakeTimers();
    const { service, upstreams, nodes, requestRaw } = fixture(healthy);
    upstreams.leader.leader = undefined;
    let discoveries = 0;
    (upstreams.pollLeader as jest.Mock).mockImplementation(async () => {
      if (++discoveries === 2) upstreams.leader.leader = nodes[1];
    });
    const result = service.experimentInvariants();
    await jest.runAllTimersAsync();
    await expect(result).resolves.toEqual({ ok: true });
    expect(discoveries).toBe(2);
    expect(
      requestRaw.mock.calls.filter(
        ([url]) => url.includes('caja') && url.endsWith('/invariantes'),
      ),
    ).toHaveLength(1);
  });

  it('returns null after exactly three unsuccessful caja attempts', async () => {
    jest.useFakeTimers();
    const { service, requestRaw } = fixture({
      ...healthy,
      caja: new Error('timeout'),
    });
    const result = service.experimentInvariants();
    await jest.runAllTimersAsync();
    await expect(result).resolves.toEqual({
      ok: null,
      detalle: 'caja no disponible',
    });
    expect(
      requestRaw.mock.calls.filter(
        ([url]) => url.includes('caja') && url.endsWith('/invariantes'),
      ),
    ).toHaveLength(3);
  });

  it('cannot verify without a leader and never falls back to a healthy follower', async () => {
    jest.useFakeTimers();
    const { service, upstreams, nodes, requestRaw } = fixture(healthy);
    nodes[1].role = 'follower';
    upstreams.leader.leader = undefined;
    const result = service.experimentInvariants();
    await jest.runAllTimersAsync();
    await expect(result).resolves.toEqual({
      ok: null,
      detalle: 'caja no disponible',
    });
    expect(
      requestRaw.mock.calls.filter(([url]) => url.includes('caja')),
    ).toHaveLength(0);
    expect(upstreams.pollLeader).toHaveBeenCalledTimes(3);
  });

  it('does not hide a confirmed violation when caja is unavailable', async () => {
    jest.useFakeTimers();
    const { service } = fixture({
      ...healthy,
      tiqueteras: { tiqueterasNegativas: 1 },
      caja: new Error('timeout'),
    });
    const result = service.experimentInvariants();
    await jest.runAllTimersAsync();
    await expect(result).resolves.toMatchObject({
      ok: false,
      detalle: expect.stringContaining('tiqueterasNegativas'),
    });
  });

  it('discards a response from an old leader and retries the newly discovered leader', async () => {
    jest.useFakeTimers();
    const { service, upstreams, requestRaw, nodes } = fixture(healthy);
    const next = new Upstream(
      'caja',
      'caja-next',
      'http://caja-next',
      new CircuitBreaker(),
    );
    next.healthy = true;
    next.role = 'leader';
    next.epoch = 2;
    nodes.push(next);
    const normal = requestRaw.getMockImplementation();
    requestRaw.mockImplementation(async (url: string) => {
      if (url.endsWith('/meta')) return normal(url);
      if (new URL(url).hostname === 'caja') {
        nodes[1].role = 'follower';
        upstreams.leader.leader = next;
        return new Response(JSON.stringify({ pagosDuplicados: 0 }));
      }
      if (new URL(url).hostname === 'caja-next')
        return new Response(JSON.stringify({ pagosDuplicados: 1 }));
      return normal(url);
    });
    const result = service.experimentInvariants();
    await jest.runAllTimersAsync();
    await expect(result).resolves.toMatchObject({
      ok: false,
      detalle: expect.stringContaining('pagosDuplicados'),
    });
    expect(requestRaw).toHaveBeenCalledWith(
      'http://caja-next/api/internal/invariantes',
      expect.any(Object),
    );
  });

  it('keeps a verified leader response when a background discovery sample was lost', async () => {
    const { service, upstreams, requestRaw } = fixture(healthy);
    const normal = requestRaw.getMockImplementation();
    requestRaw.mockImplementation(async (url: string) => {
      if (url.includes('caja') && url.endsWith('/invariantes'))
        upstreams.leader.leader = undefined;
      return normal(url);
    });
    await expect(service.experimentInvariants()).resolves.toEqual({ ok: true });
    expect(requestRaw).toHaveBeenCalledWith(
      'http://caja/meta',
      expect.objectContaining({ timeoutMs: 1500 }),
    );
  });
});
