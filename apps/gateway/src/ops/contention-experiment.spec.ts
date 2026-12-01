import 'reflect-metadata';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { HttpClient } from '@app/common';
import { JwtService } from '@nestjs/jwt';
import { validate } from 'class-validator';
import { UsersService } from '../users/users.service';
import { UpstreamsService } from '../proxy/upstreams.service';
import {
  ContentionDto,
  ContentionExperiment,
  contentionOptions,
  contentionSummary,
} from './contention-experiment';
import { OpsController } from './ops.controller';
import { OpsGuard } from './ops.guard';

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });

function fixture() {
  const node = { url: 'http://tiqueteras-1:3003' };
  const upstreams = {
    select: jest.fn(() => node),
    record: jest.fn(),
  };
  const users = { create: jest.fn().mockResolvedValue({ id: 'client-demo' }) };
  const jwt = { signAsync: jest.fn().mockResolvedValue('service-jwt') };
  const invariants = jest.fn().mockResolvedValue({ ok: true });
  const requestRaw = jest.fn(async (url: string) => {
    if (url.endsWith('/consumir')) return response({}, 409);
    if (url.endsWith('/api/tiqueteras'))
      return response({ id: 'wallet-demo' }, 201);
    return response({ saldoDisponible: 0 });
  });
  const experiment = new ContentionExperiment(
    upstreams as unknown as UpstreamsService,
    { requestRaw } as unknown as HttpClient,
    users as unknown as UsersService,
    jwt as unknown as JwtService,
    invariants,
  );
  return { experiment, upstreams, users, jwt, invariants, requestRaw };
}

describe('contention result calculation', () => {
  const results = (statuses: number[]) =>
    statuses.map((status) => ({
      status: 'fulfilled' as const,
      value: { status, ms: 1 },
    }));

  it('counts exact successes/conflicts and uses nearest-rank p95', () => {
    expect(
      contentionSummary(results([200, 409, 200, 409]), [40, 10, 30, 20], 2, 0),
    ).toEqual({
      aprobados: 2,
      rechazados: 2,
      otros: {},
      correcto: true,
      p95Ms: 40,
    });
    expect(
      contentionSummary(
        results([200]),
        Array.from({ length: 20 }, (_, i) => i + 1),
        1,
        0,
      ).p95Ms,
    ).toBe(19);
  });

  it('keeps unexpected HTTP statuses and transport errors visible', () => {
    expect(
      contentionSummary(
        [
          ...results([200, 409, 429, 503, 201, 429]),
          { status: 'rejected', reason: new Error('socket') },
        ],
        [1, 2, 3, 4, 5, 6, 100],
        1,
        0,
      ),
    ).toEqual({
      aprobados: 1,
      rechazados: 1,
      otros: { '0': 1, '201': 1, '429': 2, '503': 1 },
      correcto: false,
      p95Ms: 100,
    });
  });

  it('rejects underconsumption, overconsumption and nonzero balances', () => {
    expect(contentionSummary(results([200]), [1], 2, 0).correcto).toBe(false);
    expect(contentionSummary(results([200, 200]), [1, 2], 1, 0).correcto).toBe(
      false,
    );
    expect(contentionSummary(results([200]), [1], 1, 1).correcto).toBe(false);
    expect(contentionSummary([], [], 1, 1).p95Ms).toBe(0);
  });
});

describe('contention validation and endpoint', () => {
  it('defaults and bounds match the contract', () => {
    expect(contentionOptions()).toEqual({ intentos: 1000, tickets: 50 });
    expect(contentionOptions({ intentos: 2000, tickets: 500 })).toEqual({
      intentos: 2000,
      tickets: 500,
    });
    for (const body of [
      { intentos: 0 },
      { intentos: 2001 },
      { intentos: 1.5 },
      { tickets: 0 },
      { tickets: 501 },
      { tickets: NaN },
      { tickets: null },
      { intentos: '10' },
      null,
      [],
    ])
      expect(() => contentionOptions(body as ContentionDto)).toThrow(
        BadRequestException,
      );
  });

  it('validates the DTO without coercing strings or accepting null', async () => {
    expect(await validate(new ContentionDto())).toEqual([]);
    for (const body of [
      { intentos: '10' },
      { tickets: null },
      { tickets: 501 },
    ]) {
      const errors = await validate(Object.assign(new ContentionDto(), body));
      expect(errors.length).toBeGreaterThan(0);
    }
  });

  it('uses the existing admin guard and explicitly returns HTTP 200', () => {
    expect(Reflect.getMetadata('__guards__', OpsController)).toContain(
      OpsGuard,
    );
    expect(
      Reflect.getMetadata('path', OpsController.prototype.contention),
    ).toBe('experimentos/contencion');
    expect(
      Reflect.getMetadata('__httpCode__', OpsController.prototype.contention),
    ).toBe(200);
  });
});

describe('contention execution and single-experiment lock', () => {
  const previousToken = process.env.CHAOS_TOKEN;
  beforeEach(() => {
    process.env.CHAOS_TOKEN = 'test-chaos';
  });
  afterEach(() => {
    if (previousToken === undefined) delete process.env.CHAOS_TOKEN;
    else process.env.CHAOS_TOKEN = previousToken;
  });

  it('requires the chaos token before creating any data', async () => {
    const { experiment, users } = fixture();
    await expect(experiment.execute({}, 'wrong')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    delete process.env.CHAOS_TOKEN;
    await expect(experiment.execute({}, '')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(users.create).not.toHaveBeenCalled();
  });

  it('rejects a simultaneous experiment during setup and releases after failure', async () => {
    const { experiment, users } = fixture();
    const setup = deferred<{ id: string }>();
    users.create.mockReturnValueOnce(setup.promise);
    const first = experiment.execute({ intentos: 1, tickets: 1 }, 'test-chaos');
    await expect(experiment.execute({}, 'test-chaos')).rejects.toBeInstanceOf(
      ConflictException,
    );
    const failure = expect(first).rejects.toThrow('database unavailable');
    setup.reject(new Error('database unavailable'));
    await failure;
    await expect(
      experiment.execute({ intentos: 1, tickets: 1 }, 'test-chaos'),
    ).resolves.toMatchObject({ intentos: 1 });
  });

  it('launches all attempts together, uses distinct keys and holds lock through invariants', async () => {
    const { experiment, users, jwt, requestRaw, invariants } = fixture();
    const allStarted = deferred<void>();
    const consumptions = Array.from({ length: 4 }, () => deferred<Response>());
    const invariantGate = deferred<{ ok: boolean }>();
    const invariantStarted = deferred<void>();
    let index = 0;
    requestRaw.mockImplementation(async (url: string) => {
      if (url.endsWith('/consumir')) {
        const current = consumptions[index++];
        if (index === 4) allStarted.resolve();
        return current.promise;
      }
      return url.endsWith('/api/tiqueteras')
        ? response({ id: 'new-wallet' }, 201)
        : response({ saldoDisponible: 0 });
    });
    invariants.mockImplementation(() => {
      invariantStarted.resolve();
      return invariantGate.promise;
    });
    const run = experiment.execute({ intentos: 4, tickets: 2 }, 'test-chaos');
    await allStarted.promise;
    expect(index).toBe(4);
    await expect(experiment.execute({}, 'test-chaos')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(requestRaw.mock.calls).toHaveLength(5); // No balance read before all settle.
    consumptions.forEach((attempt, i) =>
      attempt.resolve(response({}, i < 2 ? 200 : 409)),
    );
    await invariantStarted.promise;
    await expect(experiment.execute({}, 'test-chaos')).rejects.toBeInstanceOf(
      ConflictException,
    );
    invariantGate.resolve({ ok: true });
    await expect(run).resolves.toMatchObject({
      tiqueteraId: 'new-wallet',
      intentos: 4,
      tickets: 2,
      aprobados: 2,
      rechazados: 2,
      otros: {},
      saldoFinal: 0,
      correcto: true,
      invariantes: { ok: true },
    });
    expect(users.create).toHaveBeenCalledWith(
      expect.objectContaining({ rol: 'cliente' }),
    );
    expect(jwt.signAsync).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'admin', username: 'ops-contencion' }),
      expect.objectContaining({ expiresIn: '5m' }),
    );
    const calls = requestRaw.mock.calls as unknown as [
      string,
      {
        idempotencyKey?: string;
        headers: unknown;
        body?: unknown;
        retries: number;
      },
    ][];
    expect(
      new Set(calls.slice(0, 5).map(([, options]) => options.idempotencyKey))
        .size,
    ).toBe(5);
    expect(calls[0][1].body).toEqual({
      cliente_id: 'client-demo',
      saldoInicial: 2,
    });
    for (const [url, options] of calls) {
      expect(url).toContain('http://tiqueteras-1:3003/api/tiqueteras');
      expect(options.headers).toEqual({ authorization: 'Bearer service-jwt' });
      expect(options.retries).toBe(0);
      if (url.endsWith('/consumir'))
        expect(options.body).toMatchObject({ tickets: 1 });
    }
    // A later run creates a different client and a different idempotency scope.
    requestRaw.mockImplementation(async (url: string) =>
      url.endsWith('/api/tiqueteras')
        ? response({ id: 'another-wallet' }, 201)
        : url.endsWith('/consumir')
          ? response({})
          : response({ saldoDisponible: 0 }),
    );
    await experiment.execute({ intentos: 1, tickets: 1 }, 'test-chaos');
    expect(users.create.mock.calls[0]).not.toEqual(users.create.mock.calls[1]);
  });

  it('settles transport failures, reads the final balance and exposes invariant failures', async () => {
    const { experiment, requestRaw, invariants } = fixture();
    requestRaw
      .mockResolvedValueOnce(response({ id: 'wallet' }, 201))
      .mockRejectedValueOnce(new Error('socket'))
      .mockResolvedValueOnce(response({ saldoDisponible: 1 }));
    invariants.mockRejectedValueOnce(new Error('unreachable'));
    await expect(
      experiment.execute({ intentos: 1, tickets: 1 }, 'test-chaos'),
    ).resolves.toMatchObject({
      aprobados: 0,
      otros: { '0': 1 },
      saldoFinal: 1,
      correcto: false,
      invariantes: { ok: null, detalle: expect.any(String) },
    });
  });

  it('releases the lock after a failed balance read and never invents a balance', async () => {
    const { experiment, requestRaw, invariants } = fixture();
    requestRaw
      .mockResolvedValueOnce(response({ id: 'wallet' }, 201))
      .mockResolvedValueOnce(response({}, 200))
      .mockResolvedValueOnce(response({}, 503));
    await expect(
      experiment.execute({ intentos: 1, tickets: 1 }, 'test-chaos'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(invariants).not.toHaveBeenCalled();
    invariants.mockResolvedValueOnce({ ok: false, tiqueterasNegativas: 1 });
    await expect(
      experiment.execute({ intentos: 1, tickets: 1 }, 'test-chaos'),
    ).resolves.toMatchObject({
      invariantes: {
        ok: false,
        detalle: expect.stringContaining('tiqueterasNegativas'),
      },
    });
  });

  it('preserves an explicitly unverifiable invariant result', async () => {
    const { experiment, invariants } = fixture();
    invariants.mockResolvedValueOnce({
      ok: null,
      detalle: 'caja no disponible',
    });
    await expect(
      experiment.execute({ intentos: 1, tickets: 1 }, 'test-chaos'),
    ).resolves.toMatchObject({
      invariantes: { ok: null, detalle: 'caja no disponible' },
    });
  });

  it('waits for recovered ticket readiness at the final balance read without replaying a mutation', async () => {
    jest.useFakeTimers();
    try {
      const { experiment, upstreams, requestRaw } = fixture();
      const node = upstreams.select();
      upstreams.select
        .mockReturnValueOnce(node)
        .mockReturnValueOnce(node)
        .mockReturnValueOnce(undefined);
      const result = experiment.execute(
        { intentos: 1, tickets: 1 },
        'test-chaos',
      );
      await jest.runAllTimersAsync();
      await expect(result).resolves.toMatchObject({ intentos: 1 });
      expect(
        requestRaw.mock.calls.filter(([url]) =>
          url.endsWith('/api/tiqueteras'),
        ),
      ).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
