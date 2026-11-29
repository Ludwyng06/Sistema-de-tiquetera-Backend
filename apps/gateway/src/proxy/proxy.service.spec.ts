import { JwtService } from '@nestjs/jwt';
import { MetricsService } from '@app/common';
import { Request, Response } from 'express';
import {
  forwardHeaders,
  ProxyService,
  publicUpstream,
  routedService,
} from './proxy.service';
import { UpstreamsService } from './upstreams.service';

describe('proxy boundary', () => {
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
