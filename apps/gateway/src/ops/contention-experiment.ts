import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { HttpClient, InternalRequest, sleep } from '@app/common';
import { IsInt, Max, Min, ValidateIf } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { UsersService } from '../users/users.service';
import { UpstreamsService } from '../proxy/upstreams.service';
import { requireChaosToken } from './chaos-token';

export class ContentionDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(2000)
  intentos?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(500)
  tickets?: number;
}

export interface ContentionResult {
  tiqueteraId: string;
  intentos: number;
  tickets: number;
  aprobados: number;
  rechazados: number;
  otros: Record<string, number>;
  saldoFinal: number;
  correcto: boolean;
  duracionMs: number;
  p95Ms: number;
  invariantes: { ok: boolean | null; detalle?: string };
}

export function contentionOptions(body: ContentionDto = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new BadRequestException('Se requiere un objeto');
  const intentos = body.intentos === undefined ? 1000 : body.intentos;
  const tickets = body.tickets === undefined ? 50 : body.tickets;
  if (
    !Number.isSafeInteger(intentos) ||
    intentos < 1 ||
    intentos > 2000 ||
    !Number.isSafeInteger(tickets) ||
    tickets < 1 ||
    tickets > 500
  )
    throw new BadRequestException('intentos: 1–2000; tickets: 1–500');
  return { intentos, tickets };
}

export function contentionSummary(
  attempts: PromiseSettledResult<{ status: number; ms: number }>[],
  latencies: number[],
  tickets: number,
  saldoFinal: number,
) {
  let aprobados = 0;
  let rechazados = 0;
  const otros: Record<string, number> = {};
  for (const attempt of attempts) {
    // 0 means the transport failed before an HTTP status was available.
    const status = attempt.status === 'fulfilled' ? attempt.value.status : 0;
    if (status === 200) aprobados++;
    else if (status === 409) rechazados++;
    else otros[String(status)] = (otros[String(status)] ?? 0) + 1;
  }
  const sorted = [...latencies].sort((a, b) => a - b);
  return {
    aprobados,
    rechazados,
    otros,
    correcto:
      aprobados === tickets &&
      saldoFinal === 0 &&
      Object.keys(otros).length === 0,
    p95Ms: sorted.length ? sorted[Math.ceil(sorted.length * 0.95) - 1] : 0,
  };
}

// Owned by the singleton OpsService (the deployment has one gateway).
class NoTicketInstance extends ServiceUnavailableException {
  constructor() {
    super('No hay instancias de tiqueteras');
  }
}

export class ContentionExperiment {
  private running = false;

  constructor(
    private readonly upstreams: UpstreamsService,
    private readonly http: HttpClient,
    private readonly users: UsersService,
    private readonly jwt: JwtService,
    private readonly invariants: () => Promise<{
      ok: boolean | null;
      detalle?: string;
    }>,
  ) {}

  private async request(path: string, options: InternalRequest) {
    const node = this.upstreams.select('tiqueteras');
    if (!node) throw new NoTicketInstance();
    const started = performance.now();
    try {
      const response = await this.http.requestRaw(`${node.url}/api${path}`, {
        ...options,
        // All attempts are scheduled together; include pool queue time in the deadline.
        timeoutMs: 60000,
        retries: 0,
      });
      this.upstreams.record(node, response.status, performance.now() - started);
      return response;
    } catch (error) {
      this.upstreams.record(node, 502, performance.now() - started);
      throw error;
    }
  }

  private async json<T>(path: string, options: InternalRequest): Promise<T> {
    let response: Response;
    for (let attempt = 0; ; attempt++) {
      try {
        response = await this.request(path, options);
        break;
      } catch (error) {
        // Health probes share the pool with all concurrent consumptions. Let
        // discovery recover after the pool drains, only before any dispatch.
        // Never replay a mutation after a timeout or an HTTP response.
        if (!(error instanceof NoTicketInstance) || attempt >= 9) throw error;
        await sleep(250);
      }
    }
    if (!response.ok)
      throw new ServiceUnavailableException(
        `Preparación/consulta de tiquetera: HTTP ${response.status}`,
      );
    return response.json() as Promise<T>;
  }

  async execute(body: ContentionDto, token: string): Promise<ContentionResult> {
    requireChaosToken(token);
    const { intentos, tickets } = contentionOptions(body);
    if (this.running)
      throw new ConflictException('Ya hay un experimento corriendo');
    // Set before the first await, including customer and wallet creation.
    this.running = true;
    const started = performance.now();
    try {
      const experimentId = randomUUID();
      const cliente = await this.users.create({
        nombre: `Demo contención ${experimentId}`,
        usuario: `demo-contencion-${experimentId}`,
        contrasena: randomUUID(),
        cedula: `demo-${experimentId}`,
        rol: 'cliente',
      });
      const serviceToken = await this.jwt.signAsync(
        {
          sub: `ops-${experimentId}`,
          username: 'ops-contencion',
          role: 'admin',
        },
        { algorithm: 'HS256', expiresIn: '5m' },
      );
      const headers = { authorization: `Bearer ${serviceToken}` };
      const wallet = await this.json<{ id: string }>('/tiqueteras', {
        method: 'POST',
        headers,
        body: { cliente_id: cliente.id, saldoInicial: tickets },
        idempotencyKey: `${experimentId}:crear`,
      });
      if (typeof wallet.id !== 'string' || !wallet.id)
        throw new ServiceUnavailableException('Tiquetera sin id');
      const path = `/tiqueteras/${encodeURIComponent(wallet.id)}`;
      const latencies: number[] = [];
      const attempts = await Promise.allSettled(
        Array.from({ length: intentos }, async (_, index) => {
          const attemptStarted = performance.now();
          try {
            const response = await this.request(`${path}/consumir`, {
              method: 'POST',
              headers,
              body: { tickets: 1, ordenId: `${experimentId}:${index}` },
              idempotencyKey: `${experimentId}:consumir:${index}`,
            });
            return {
              status: response.status,
              ms: performance.now() - attemptStarted,
            };
          } finally {
            latencies.push(performance.now() - attemptStarted);
          }
        }),
      );
      const final = await this.json<{ saldoDisponible: number }>(path, {
        headers,
      });
      if (!Number.isSafeInteger(final.saldoDisponible))
        throw new ServiceUnavailableException('Saldo final inválido');
      let invariantes: ContentionResult['invariantes'];
      try {
        const result = await this.invariants();
        invariantes =
          result.ok === true
            ? { ok: true }
            : {
                ok: result.ok,
                detalle: result.detalle ?? JSON.stringify(result),
              };
      } catch {
        invariantes = {
          ok: null,
          detalle: 'No se pudieron consultar las invariantes',
        };
      }
      return {
        tiqueteraId: wallet.id,
        intentos,
        tickets,
        saldoFinal: final.saldoDisponible,
        ...contentionSummary(
          attempts,
          latencies,
          tickets,
          final.saldoDisponible,
        ),
        duracionMs: performance.now() - started,
        invariantes,
      };
    } finally {
      this.running = false;
    }
  }
}
