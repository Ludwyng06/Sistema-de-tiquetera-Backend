import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ensureRequestId, MetricsService } from '@app/common';
import { Request, Response, NextFunction } from 'express';
import * as http from 'node:http';
import * as https from 'node:https';
import { IncomingHttpHeaders } from 'node:http';
import { IpRateLimiter } from './resilience';
import {
  Upstream,
  UpstreamsService,
  UpstreamService,
} from './upstreams.service';

const MENU_PATHS = [
  'comidas',
  'productos',
  'categorias',
  'config-precios-comidas',
  'mesas',
  'estados',
];
const ROUTES: Record<string, UpstreamService> = Object.fromEntries([
  ...MENU_PATHS.map((path) => [path, 'menu']),
  ['ordenes', 'ordenes'],
  ['pedidos', 'ordenes'],
  ['cocina', 'ordenes'],
  ['tiqueteras', 'tiqueteras'],
  ['pagos', 'caja'],
  ['caja', 'caja'],
]);
export function routedService(path: string) {
  const key = path.split('/')[2]?.toLowerCase();
  return Object.prototype.hasOwnProperty.call(ROUTES, key)
    ? ROUTES[key]
    : undefined;
}
export function publicUpstream(method: string, path: string) {
  const normalized = new URL(path, 'http://gateway').pathname;
  return (
    (method === 'GET' || method === 'HEAD') &&
    MENU_PATHS.includes(normalized.split('/')[2]?.toLowerCase())
  );
}
export function forwardHeaders(
  headers: IncomingHttpHeaders,
): IncomingHttpHeaders {
  const excluded = new Set([
    'connection',
    'keep-alive',
    'proxy-authenticate',
    'proxy-authorization',
    'te',
    'trailer',
    'transfer-encoding',
    'upgrade',
    'host',
    'x-internal-token',
  ]);
  for (const header of String(headers.connection ?? '').split(','))
    excluded.add(header.trim().toLowerCase());
  return Object.fromEntries(
    Object.entries(headers).filter(([key]) => !excluded.has(key.toLowerCase())),
  );
}
export function validPrincipal(payload: any) {
  return (
    payload &&
    typeof payload.sub === 'string' &&
    payload.sub.length > 0 &&
    typeof payload.username === 'string' &&
    ['admin', 'cajero', 'mesero', 'cliente'].includes(payload.role)
  );
}
export function externalInternalPath(url: string) {
  if (!/^\/api\//i.test(url.split('?')[0])) return false;
  try {
    const pathname = decodeURIComponent(
      new URL(url, 'http://gateway').pathname,
    );
    return /^\/api\/internal(?:\/|$)/i.test(pathname);
  } catch {
    return true;
  }
}

@Injectable()
export class ProxyService implements OnModuleDestroy {
  readonly limiter = new IpRateLimiter(
    Number(process.env.RATE_LIMIT_RPS ?? 200),
  );
  private readonly cleanup = setInterval(() => this.limiter.prune(), 10000);
  private readonly httpAgent = new http.Agent({
    keepAlive: true,
    maxSockets: 1024,
  });
  private readonly httpsAgent = new https.Agent({
    keepAlive: true,
    maxSockets: 1024,
  });
  private readonly localSamples: { at: number; ms: number }[] = [];
  constructor(
    private readonly upstreams: UpstreamsService,
    private readonly jwt: JwtService,
    private readonly metrics: MetricsService,
  ) {}
  // Register before CORS so even preflight requests to internal routes are 404.
  blockInternal = (req: Request, res: Response, next: NextFunction) => {
    if (!externalInternalPath(req.originalUrl)) return next();
    ensureRequestId(req, res);
    return this.error(req, res, 404, 'Not Found', 'Not Found');
  };
  onModuleDestroy() {
    clearInterval(this.cleanup);
    this.httpAgent.destroy();
    this.httpsAgent.destroy();
  }
  private pruneLocal(now = Date.now()) {
    while (this.localSamples.length && this.localSamples[0].at <= now - 10000)
      this.localSamples.shift();
  }
  stats() {
    this.pruneLocal();
    const sorted = this.localSamples.map(({ ms }) => ms).sort((a, b) => a - b);
    return {
      rps: sorted.length / 10,
      p95ms: sorted.length ? sorted[Math.ceil(sorted.length * 0.95) - 1] : 0,
    };
  }
  middleware = (req: Request, res: Response, next: NextFunction) => {
    const rawPath = req.originalUrl.split('?')[0];
    if (!/^\/api\//i.test(rawPath)) return next();
    const path = new URL(req.originalUrl, 'http://gateway').pathname;
    ensureRequestId(req, res);
    if (externalInternalPath(req.originalUrl)) {
      return this.error(req, res, 404, 'Not Found', 'Not Found');
    }
    const started = Date.now();
    const service = routedService(path);
    res.once('finish', () => {
      const ms = Date.now() - started;
      this.localSamples.push({ at: Date.now(), ms });
      this.pruneLocal();
      // Proxy middleware bypasses Nest interceptors: record it explicitly.
      if (service) {
        const labels = {
          route: `/api/${path.split('/')[2]}/*`,
          status: String(res.statusCode),
        };
        this.metrics.requests.inc(labels);
        this.metrics.duration.observe(labels, ms / 1000);
      }
    });
    // req.ip uses the socket address unless the operator explicitly configures a trusted proxy.
    const limit = this.limiter.take(
      req.ip || req.socket.remoteAddress || 'unknown',
    );
    if (!limit.allowed) {
      this.upstreams.rateLimited.inc();
      res.setHeader('Retry-After', limit.retryAfter);
      return this.error(
        req,
        res,
        429,
        'Too Many Requests',
        'Límite por IP excedido',
      );
    }
    if (!service) return next();
    void this.forward(service, req, res).catch(() => {
      if (res.headersSent) res.destroy();
      else
        this.error(
          req,
          res,
          502,
          'Bad Gateway',
          'No se pudo completar la petición',
        );
    });
  };
  private error(
    req: Request,
    res: Response,
    statusCode: number,
    error: string,
    message: string,
  ) {
    res.status(statusCode).json({
      statusCode,
      error,
      message,
      requestId: req.header('x-request-id'),
    });
  }
  private async forward(service: UpstreamService, req: Request, res: Response) {
    if (!publicUpstream(req.method, req.originalUrl.split('?')[0])) {
      try {
        const match = /^Bearer\s+(\S+)$/i.exec(
          req.header('authorization') ?? '',
        );
        if (
          !match ||
          !validPrincipal(
            await this.jwt.verifyAsync(match[1], { algorithms: ['HS256'] }),
          )
        )
          throw new Error('Invalid JWT');
      } catch {
        this.error(req, res, 401, 'Unauthorized', 'Token inválido o ausente');
        return;
      }
    }
    const timeoutMs = 2000;
    const deadline = Date.now() + timeoutMs;
    const excluded = new Set<Upstream>();
    // A GET with a body cannot be replayed without buffering; never replay it.
    const retryable =
      req.method === 'GET' &&
      !req.headers['transfer-encoding'] &&
      Number(req.headers['content-length'] ?? 0) === 0;
    for (let attempt = 0; attempt < (retryable ? 2 : 1); attempt++) {
      if (res.destroyed || req.aborted) return;
      const node = this.upstreams.select(service, excluded);
      if (!node) break;
      excluded.add(node);
      const retry = await this.attempt(
        node,
        req,
        res,
        Math.max(1, deadline - Date.now()),
        retryable && attempt === 0,
        retryable,
      );
      if (!retry) return;
      const backoff = 50 + Math.random() * 50;
      if (Date.now() + backoff >= deadline) break;
      await new Promise((resolve) => setTimeout(resolve, backoff));
    }
    if (!res.headersSent && !res.destroyed) {
      res.setHeader('Retry-After', '1');
      this.error(
        req,
        res,
        503,
        'Service Unavailable',
        service === 'caja'
          ? 'No hay líder de caja disponible'
          : 'No hay instancias disponibles',
      );
    }
  }
  private attempt(
    node: Upstream,
    req: Request,
    res: Response,
    timeoutMs: number,
    mayRetry: boolean,
    emptyGet: boolean,
  ): Promise<boolean> {
    return new Promise((resolve) => {
      const started = Date.now();
      const target = new URL(req.originalUrl, node.url);
      const transport = target.protocol === 'https:' ? https : http;
      let settled = false;
      let receivedHeaders = false;
      let upstreamResponse: http.IncomingMessage | undefined;
      const complete = (status: number, retry: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        req.off('aborted', aborted);
        res.off('close', closed);
        this.upstreams.record(node, status, Date.now() - started);
        resolve(retry);
      };
      const outgoing = transport.request(
        target,
        {
          method: req.method,
          headers: forwardHeaders(req.headers),
          agent:
            target.protocol === 'https:' ? this.httpsAgent : this.httpAgent,
        },
        (incoming) => {
          upstreamResponse = incoming;
          receivedHeaders = true;
          const status = incoming.statusCode ?? 502;
          incoming.once('error', () => {
            if (settled) return;
            this.upstreams.failed(node, started);
            complete(502, false);
            res.destroy();
          });
          if (status >= 500 && mayRetry) {
            complete(status, true);
            incoming.destroy();
            outgoing.destroy();
            return;
          }
          res.statusCode = status;
          for (const [key, value] of Object.entries(
            forwardHeaders(incoming.headers),
          )) {
            if (
              value !== undefined &&
              ![
                'access-control-allow-origin',
                'access-control-allow-credentials',
                'x-request-id',
              ].includes(key.toLowerCase())
            )
              res.setHeader(key, value);
          }
          incoming.once('end', () => complete(status, false));
          incoming.pipe(res);
        },
      );
      const aborted = () => {
        complete(499, false);
        outgoing.destroy();
        upstreamResponse?.destroy();
      };
      const closed = () => {
        if (!res.writableFinished) aborted();
      };
      req.once('aborted', aborted);
      res.once('close', closed);
      outgoing.once('error', () => {
        if (settled) return;
        this.upstreams.failed(node, started);
        complete(502, !receivedHeaders);
        if (receivedHeaders) res.destroy();
      });
      const timer = setTimeout(() => {
        this.upstreams.failed(node, started);
        complete(504, !receivedHeaders);
        outgoing.destroy();
        upstreamResponse?.destroy();
        if (receivedHeaders) res.destroy();
      }, timeoutMs);
      if (emptyGet) {
        req.resume();
        outgoing.end();
      } else req.pipe(outgoing);
    });
  }
}
