import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { HttpClient, InternalRequest } from '@app/common';

export class DefinitiveFailure extends Error {}
@Injectable()
export class DomainClient {
  private readonly reads = new Map<string, Promise<unknown>>();
  private read<T>(key: string, load: () => Promise<T>): Promise<T> {
    const existing = this.reads.get(key);
    if (existing) return existing as Promise<T>;
    const pending = load();
    this.reads.set(key, pending);
    void pending
      .finally(() => {
        if (this.reads.get(key) === pending) this.reads.delete(key);
      })
      .catch(() => undefined);
    return pending;
  }
  constructor(private readonly http: HttpClient) {}
  private urls(key: string, fallback: string) {
    return (process.env[key] || fallback)
      .split(',')
      .map((url) => url.trim().replace(/\/$/, ''));
  }
  private async call<T>(
    urls: string[],
    path: string,
    options: InternalRequest = {},
  ): Promise<T> {
    for (const url of urls) {
      let response: Response;
      try {
        response = await this.http.requestRaw(`${url}/api/${path}`, {
          ...options,
          internal: true,
          retries: 0,
        });
      } catch {
        continue;
      }
      if (response.ok) return response.json() as Promise<T>;
      if (
        response.status >= 400 &&
        response.status < 500 &&
        ![408, 423, 429].includes(response.status)
      )
        throw new DefinitiveFailure(
          `Upstream ${path}: HTTP ${response.status}`,
        );
    }
    throw new ServiceUnavailableException(
      `Servicio temporalmente no disponible: ${path}`,
    );
  }
  menu<T>(path: string) {
    return this.read(`menu:${path}`, () =>
      this.call<T>(
        this.urls('MENU_URLS', 'http://menu-1:3000,http://menu-2:3000'),
        path,
      ),
    );
  }
  userName(id: string) {
    return this.read(`user:${id}`, () =>
      this.call<{ id: string; nombre: string }>(
        this.urls('GATEWAY_URL', 'http://gateway:3000'),
        `users/cliente-nombre/${encodeURIComponent(id)}`,
      ),
    );
  }
  tiqueteras<T>(path: string) {
    return this.read(`wallet:${path}`, () =>
      this.call<T>(
        this.urls(
          'TIQUETERAS_URLS',
          'http://tiqueteras-1:3000,http://tiqueteras-2:3000,http://tiqueteras-3:3000',
        ),
        `internal/${path}`,
      ),
    );
  }
  consume(id: string, tickets: number, ordenId: string, key: string) {
    return this.call<Record<string, unknown>>(
      this.urls(
        'TIQUETERAS_URLS',
        'http://tiqueteras-1:3000,http://tiqueteras-2:3000,http://tiqueteras-3:3000',
      ),
      `internal/tiqueteras/${encodeURIComponent(id)}/consumir`,
      {
        method: 'POST',
        body: { tickets, ordenId },
        idempotent: true,
        idempotencyKey: key,
      },
    );
  }
  restore(
    id: string,
    tickets: number,
    ordenId: string,
    movimientoOrigenId: unknown,
    key: string,
  ) {
    return this.call<Record<string, unknown>>(
      this.urls(
        'TIQUETERAS_URLS',
        'http://tiqueteras-1:3000,http://tiqueteras-2:3000,http://tiqueteras-3:3000',
      ),
      `internal/tiqueteras/${encodeURIComponent(id)}/devolver`,
      {
        method: 'POST',
        body: { tickets, ordenId, movimientoOrigenId },
        idempotent: true,
        idempotencyKey: key,
      },
    );
  }
  async caja<T>(path: string, body: unknown, key: string): Promise<T> {
    const urls = this.urls(
      'CAJA_URLS',
      'http://caja-1:3000,http://caja-2:3000',
    );
    // Discover again for each attempt; never pin a failed leader indefinitely.
    for (const url of urls) {
      try {
        const meta = await this.read(`meta:${url}`, () =>
          this.http.request<{ role: string }>(`${url}/meta`, {
            retries: 0,
            internal: true,
          }),
        );
        if (meta.role !== 'leader') continue;
      } catch {
        continue;
      }
      try {
        return await this.call<T>([url], `internal/${path}`, {
          method: 'POST',
          body,
          idempotent: true,
          idempotencyKey: key,
        });
      } catch (error) {
        if (error instanceof DefinitiveFailure) throw error;
      }
    }
    throw new BadGatewayException('No hay líder de caja disponible');
  }
}
