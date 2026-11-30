import { JwtService } from '@nestjs/jwt';
import { MetricsService } from '@app/common';
import { Request, Response } from 'express';
import {
  forwardHeaders,
  ProxyService,
  publicUpstream,
  routedService,
} from './proxy.service';
import { Upstream, UpstreamsService } from './upstreams.service';
import { CircuitBreaker } from './resilience';
import * as http from 'node:http';
import { PassThrough } from 'node:stream';

describe('proxy boundary', () => {
  it('bounds a read queue before local waiting can open the upstream circuit', async () => {
    const record = jest.fn();
    const proxy = new ProxyService(
      {
        queueRejected: { inc: jest.fn() },
        record,
      } as unknown as UpstreamsService,
      {} as JwtService,
      {} as MetricsService,
    );
    const agent = (proxy as any).httpAgent;
    const poolKey = agent.getName({ host: 'menu-1', port: 3000 });
    agent.requests[poolKey] = Array.from({ length: 8 }, () => ({}));
    const node = new Upstream(
      'menu',
      'menu-1',
      'http://menu-1:3000',
      new CircuitBreaker(),
    );
    const req = {
      originalUrl: '/api/comidas',
      method: 'GET',
      resume: jest.fn(),
      header: jest.fn(),
    };
    const res = {
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    try {
      await expect(
        (proxy as any).attempt(node, req, res, 2000, true, true),
      ).resolves.toBe(false);
      expect(res.status).toHaveBeenCalledWith(429);
      expect(record).not.toHaveBeenCalled();
      expect(node.circuit.state).toBe('closed');
    } finally {
      delete agent.requests[poolKey];
      proxy.onModuleDestroy();
    }
  });
  it.each(['GET', 'POST'])(
    'replays a stale keep-alive socket only for a bodyless GET (%s)',
    async (method) => {
      const record = jest.fn();
      const failed = jest.fn();
      const proxy = new ProxyService(
        { record, failed } as unknown as UpstreamsService,
        {} as JwtService,
        {} as MetricsService,
      );
      const node = new Upstream(
        'menu',
        'menu-1',
        'http://menu-1:3000',
        new CircuitBreaker(),
      );
      const req = Object.assign(new PassThrough(), {
        originalUrl: '/api/comidas',
        method,
        headers: {},
        header: () => 'stale-socket-test',
      });
      const res = Object.assign(new PassThrough(), { setHeader: jest.fn() });
      const agents: unknown[] = [];
      const request = jest
        .spyOn(jest.requireActual<typeof http>('node:http'), 'request')
        .mockImplementation(((...args: any[]) => {
          agents.push(args[1].agent);
          const outgoing = Object.assign(new PassThrough(), {
            reusedSocket: agents.length === 1,
          });
          outgoing.once('finish', () => {
            if (agents.length === 1)
              outgoing.destroy(
                Object.assign(new Error('socket hang up'), {
                  code: 'ECONNRESET',
                }),
              );
            else {
              const incoming = Object.assign(new PassThrough(), {
                statusCode: 200,
                headers: {},
              });
              args[2](incoming);
              incoming.end('{}');
            }
          });
          return outgoing;
        }) as unknown as typeof http.request);
      req.end();
      try {
        await expect(
          (proxy as any).attempt(node, req, res, 2000, false, method === 'GET'),
        ).resolves.toBe(method !== 'GET');
        expect(request).toHaveBeenCalledTimes(method === 'GET' ? 2 : 1);
        if (method === 'GET') {
          expect(agents[1]).toBe(false);
          expect(failed).not.toHaveBeenCalled();
          expect(record).toHaveBeenCalledWith(node, 200, expect.any(Number));
        } else expect(failed).toHaveBeenCalledTimes(1);
      } finally {
        request.mockRestore();
        proxy.onModuleDestroy();
        req.destroy();
        res.destroy();
      }
    },
  );
  it('returns retryable 429 before forwarding an order when its transport queue is full', async () => {
    const queueRejected = { inc: jest.fn() };
    const record = jest.fn();
    const proxy = new ProxyService(
      { queueRejected, record } as unknown as UpstreamsService,
      {} as JwtService,
      {} as MetricsService,
    );
    const agent = (proxy as any).httpAgent;
    const poolKey = agent.getName({ host: 'ordenes', port: 3000 });
    agent.requests[poolKey] = Array.from({ length: 16 }, () => ({}));
    const circuit = new CircuitBreaker();
    circuit.state = 'half-open';
    circuit.acquire();
    const node = new Upstream(
      'ordenes',
      'ordenes',
      'http://ordenes:3000',
      circuit,
    );
    const req = {
      originalUrl: '/api/ordenes',
      method: 'POST',
      resume: jest.fn(),
      header: jest.fn(() => 'request-1'),
    } as unknown as Request;
    const res = {
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    } as unknown as Response;
    try {
      await expect(
        (proxy as any).attempt(node, req, res, 2000, false, false),
      ).resolves.toBe(false);
      expect(res.status).toHaveBeenCalledWith(429);
      expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '1');
      expect(req.resume).toHaveBeenCalled();
      expect(record).not.toHaveBeenCalled();
      expect(circuit.available()).toBe(true);
    } finally {
      delete agent.requests[poolKey];
      proxy.onModuleDestroy();
    }
  });
  it('routes every contracted prefix and denies unknown or inherited object keys', () => {
    for (const route of [
      'comidas',
      'productos',
      'categorias',
      'config-precios-comidas',
      'mesas',
      'estados',
    ])
      expect(routedService(`/api/${route}/123`)).toBe('menu');
    for (const route of ['ordenes', 'pedidos', 'cocina'])
      expect(routedService(`/api/${route}`)).toBe('ordenes');
    expect(routedService('/api/tiqueteras/123')).toBe('tiqueteras');
    expect(routedService('/api/pagos/123')).toBe('caja');
    expect(routedService('/api/caja/cierre')).toBe('caja');
    for (const route of [
      'users',
      'auth',
      'ops',
      'toString',
      '__proto__',
      'productos-evil',
    ])
      expect(routedService(`/api/${route}`)).toBeUndefined();
  });
  it('keeps auth, correlation and idempotency while stripping hop-by-hop headers', () => {
    const headers = forwardHeaders({
      host: 'gateway:3000',
      connection: 'keep-alive, x-hop',
      'x-hop': 'secret',
      authorization: 'Bearer token',
      'x-request-id': 'r1',
      'idempotency-key': 'k1',
      'content-type': 'application/octet-stream',
      'content-length': '40000000',
      'transfer-encoding': 'chunked',
      'x-internal-token': 'untrusted-secret',
    });
    expect(headers).toEqual({
      authorization: 'Bearer token',
      'x-request-id': 'r1',
      'idempotency-key': 'k1',
      'content-type': 'application/octet-stream',
      'content-length': '40000000',
    });
  });
  it('only exempts the current public menu reads from upstream JWT validation', () => {
    expect(publicUpstream('GET', '/api/mesas/1')).toBe(true);
    expect(publicUpstream('HEAD', '/api/productos')).toBe(true);
    expect(publicUpstream('POST', '/api/comidas')).toBe(false);
    expect(publicUpstream('GET', '/api/ordenes')).toBe(false);
    expect(publicUpstream('GET', '/api/tiqueteras')).toBe(false);
    expect(publicUpstream('GET', '/api/comidas/../pagos')).toBe(false);
    expect(publicUpstream('GET', '/api/comidas/%2e%2e/pagos')).toBe(false);
  });
  it('returns 429 with Retry-After and increments the domain counter before routing', () => {
    const saved = process.env.RATE_LIMIT_RPS;
    process.env.RATE_LIMIT_RPS = '1';
    const rateLimited = { inc: jest.fn() };
    const proxy = new ProxyService(
      { rateLimited } as unknown as UpstreamsService,
      {} as JwtService,
      {} as MetricsService,
    );
    try {
      const req = {
        originalUrl: '/api/auth/login',
        ip: '127.0.0.1',
        headers: {},
        header: jest.fn(() => undefined),
        socket: {},
      } as unknown as Request;
      const res = {
        once: jest.fn(),
        setHeader: jest.fn(),
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      } as unknown as Response;
      const next = jest.fn();
      proxy.middleware(req, res, next);
      proxy.middleware(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(429);
      expect(res.setHeader).toHaveBeenCalledWith('Retry-After', 1);
      expect(rateLimited.inc).toHaveBeenCalledTimes(1);
    } finally {
      proxy.onModuleDestroy();
      if (saved === undefined) delete process.env.RATE_LIMIT_RPS;
      else process.env.RATE_LIMIT_RPS = saved;
    }
  });
  it.each([
    '/api/internal',
    '/api/internal/invariantes',
    '/api/%69nternal',
    '/api/%69nternal/invariantes',
    '/api/%E0%A4%A',
    '/API/INTERNAL/invariantes',
    '/api/tiqueteras/../internal/invariantes',
    '/api/tiqueteras/%2e%2e/internal/invariantes',
  ])(
    'returns 404 to external internal paths, even with credentials: %s',
    (path) => {
      const rateLimited = { inc: jest.fn() };
      const jwt = { verifyAsync: jest.fn() };
      const proxy = new ProxyService(
        { rateLimited } as unknown as UpstreamsService,
        jwt as unknown as JwtService,
        {} as MetricsService,
      );
      try {
        const req = {
          originalUrl: path,
          ip: '127.0.0.1',
          headers: {
            authorization: 'Bearer admin',
            'x-internal-token': 'valid-or-invalid',
          },
          header: jest.fn(() => undefined),
          socket: {},
        } as unknown as Request;
        const res = {
          once: jest.fn(),
          setHeader: jest.fn(),
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        } as unknown as Response;
        const next = jest.fn();
        proxy.middleware(req, res, next);
        proxy.blockInternal(
          { ...req, method: 'OPTIONS' } as Request,
          res,
          next,
        );
        expect(res.status).toHaveBeenCalledWith(404);
        expect(next).not.toHaveBeenCalled();
        expect(jwt.verifyAsync).not.toHaveBeenCalled();
      } finally {
        proxy.onModuleDestroy();
      }
    },
  );
});
