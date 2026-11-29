import { HttpClient, MetaService, MicroConfig } from '@app/common';
import { EventsService } from './events.service';
import { OpsService } from './ops.service';
import { ProxyService } from '../proxy/proxy.service';
import { Upstream, UpstreamsService } from '../proxy/upstreams.service';
import { CircuitBreaker } from '../proxy/resilience';

describe('invariant aggregation', () => {
  const fixture = (responses: Record<string, unknown>) => {
    const make = (service: 'tiqueteras' | 'caja' | 'ordenes') => {
      const node = new Upstream(
        service,
        service,
        `http://${service}`,
        new CircuitBreaker(),
      );
      node.healthy = true;
      return node;
    };
    const nodes = [make('tiqueteras'), make('caja'), make('ordenes')];
    const requestRaw = jest.fn(async (url: string) => {
      const value = responses[new URL(url).hostname];
      if (value instanceof Error) throw value;
      return new Response(JSON.stringify(value), { status: 200 });
    });
    const upstreams = {
      nodes,
      leader: { leader: nodes[1] },
    } as unknown as UpstreamsService;
    const service = new OpsService(
      upstreams,
      {} as ProxyService,
      { requestRaw } as unknown as HttpClient,
      new EventsService(),
      {} as MetaService,
      [],
      {} as MicroConfig,
    );
    return { service, requestRaw, upstreams };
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
});
