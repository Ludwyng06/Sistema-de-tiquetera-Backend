import { Inject, Injectable, OnModuleDestroy, Optional } from '@nestjs/common';
import { requestContext, requestId } from './context';
import { MICRO_CONFIG, MicroConfig } from './config';
import { PooledHttpTransport } from './http-transport';

export const backoffMs = (attempt: number, random = Math.random, base = 100) =>
  Math.min(2000, base * 2 ** attempt) * (0.5 + random() * 0.5);
export const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
export interface InternalRequest {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  retries?: number;
  // Set only if the destination implements idempotency for this operation.
  idempotent?: boolean;
  idempotencyKey?: string;
  internal?: boolean;
}

@Injectable()
export class HttpClient implements OnModuleDestroy {
  private readonly transport = new PooledHttpTransport();
  onModuleDestroy() {
    this.transport.close();
  }
  constructor(
    @Optional() @Inject(MICRO_CONFIG) private readonly config?: MicroConfig,
  ) {}
  async request<T>(url: string, options: InternalRequest = {}): Promise<T> {
    const response = await this.requestRaw(url, options);
    if (!response.ok) throw new Error(`Upstream HTTP ${response.status}`);
    return response.status === 204
      ? (undefined as T)
      : ((await response.json()) as T);
  }

  async requestRaw(
    url: string,
    options: InternalRequest = {},
  ): Promise<Response> {
    const method = (options.method ?? 'GET').toUpperCase();
    const safe = ['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE'].includes(method);
    const retryable =
      safe || (options.idempotent === true && !!options.idempotencyKey);
    const retries = retryable
      ? Math.min(5, Math.max(0, options.retries ?? 2))
      : 0;
    const headers = new Headers(options.headers);
    const incoming = requestContext.getStore();
    if (options.internal) {
      if (!this.config?.internalToken?.trim())
        throw new Error('Missing configuration: INTERNAL_TOKEN');
      headers.set('x-internal-token', this.config.internalToken);
      headers.delete('authorization');
    }
    if (
      !options.internal &&
      incoming?.authorization &&
      !headers.has('authorization')
    )
      headers.set('Authorization', incoming.authorization);
    if (incoming?.idempotencyKey && !headers.has('idempotency-key'))
      headers.set('Idempotency-Key', incoming.idempotencyKey);
    if (requestId()) headers.set('x-request-id', requestId());
    if (options.idempotencyKey)
      headers.set('Idempotency-Key', options.idempotencyKey);
    if (options.body !== undefined)
      headers.set('Content-Type', 'application/json');
    for (let attempt = 0; ; attempt++) {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), options.timeoutMs ?? 2000);
      try {
        const response = await this.transport.fetch(url, {
          method,
          headers,
          body:
            options.body === undefined
              ? undefined
              : JSON.stringify(options.body),
          signal: abort.signal,
        });
        // Consume the body under the same timeout, then reconstruct for callers.
        const body = await response.arrayBuffer();
        const result = new Response(
          [204, 205, 304].includes(response.status) || method === 'HEAD'
            ? null
            : body,
          {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
          },
        );
        if (
          ![408, 429, 502, 503, 504].includes(response.status) ||
          attempt >= retries
        )
          return result;
      } catch (error) {
        if (attempt >= retries) throw error;
      } finally {
        clearTimeout(timer);
      }
      await sleep(backoffMs(attempt));
    }
  }
}
