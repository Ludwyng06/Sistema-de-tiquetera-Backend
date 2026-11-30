const { randomUUID, randomInt } = require('node:crypto');
const { performance } = require('node:perf_hooks');

const gateway = (process.env.GATEWAY_URL || 'http://localhost:3000').replace(/\/+$/, '');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const chaosTest = process.env.CHAOS === '1' ? test : test.skip;
let token;

// No retries: each consumption must be one independent, observable attempt.
async function request(path, { method = 'GET', body, auth = true, headers = {}, timeout = 15000 } = {}) {
  const response = await fetch(`${gateway}${path}`, {
    method,
    headers: {
      ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(Math.max(1, Math.ceil(timeout))),
  });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: response.status, headers: response.headers, data };
}

async function json(path, options, status = 200) {
  const result = await request(path, options);
  if (result.status !== status) {
    throw new Error(`${options?.method || 'GET'} ${path}: expected ${status}, received ${result.status}`);
  }
  return result.data;
}

function create(path, body) {
  return json(path, {
    method: 'POST', body, headers: { 'Idempotency-Key': `micro:${randomUUID()}` },
  }, 201);
}

async function user(rol) {
  const suffix = randomUUID();
  const result = await create('/api/users', {
    nombre: `Micro ${rol} ${suffix}`, usuario: `micro-${suffix}`,
    contrasena: randomUUID(), cedula: suffix, rol,
  });
  expect(result.id).toEqual(expect.any(String));
  return result;
}

async function wallet(clienteId, saldoInicial) {
  const result = await create('/api/tiqueteras', {
    cliente_id: clienteId, saldoInicial, price: saldoInicial * 10000,
  });
  expect(result.saldoDisponible).toBe(saldoInicial);
  return result;
}

async function topology(timeout) {
  return json('/api/ops/topology', { timeout });
}

function cajaNodes(topologyResult) {
  const caja = topologyResult.services.find((service) => service.service === 'caja');
  if (!caja || caja.instances.length !== 2) throw new Error('Expected two caja nodes');
  return caja.instances;
}

describe('Microservices through the public gateway', () => {
  beforeAll(async () => {
    if (typeof fetch !== 'function') throw new Error('Node >= 20 with native fetch is required');
    const username = process.env.ADMIN_BOOTSTRAP_USERNAME;
    const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;
    if (!username || !password) {
      throw new Error('Set ADMIN_BOOTSTRAP_USERNAME and ADMIN_BOOTSTRAP_PASSWORD to an existing admin');
    }
    const login = await json('/api/auth/login', {
      method: 'POST', auth: false, body: { username, password },
    }, 201);
    expect(login.user.role).toBe('admin');
    expect(login.access_token).toEqual(expect.any(String));
    token = login.access_token;
  });

  test('health is ready, internal routes are hidden, and ops requires a token', async () => {
    const live = await json('/health/live', { auth: false });
    expect(live.status).toBe('ok');
    await json('/health/ready', { auth: false });
    for (const path of ['/api/internal', '/api/internal/invariantes', '/api/internal/tiqueteras/cliente/test']) {
      expect((await request(path, { auth: false })).status).toBe(404);
      expect((await request(path)).status).toBe(404);
    }
    expect((await request('/api/internal/pagos', {
      method: 'POST', body: {},
    })).status).toBe(404);
    for (const path of ['/api/ops/topology', '/api/ops/invariantes']) {
      expect((await request(path, { auth: false })).status).toBe(401);
    }
  });

  test('the second menu read is served from the shared cache', async () => {
    const first = await request('/api/comidas');
    expect(first.status).toBe(200);
    const second = await request('/api/comidas');
    expect(second.status).toBe(200);
    expect(second.headers.get('x-cache')).toBe('HIT');
    expect(second.data).toEqual(first.data);
  });

  test('50 concurrent consumptions yield exactly 5 OK, 45 conflicts and zero balance', async () => {
    const cliente = await user('cliente');
    const tiquetera = await wallet(cliente.id, 5);
    const outcomes = await Promise.allSettled(Array.from({ length: 50 }, () => request(
      `/api/tiqueteras/${tiquetera.id}/consumir`, {
        method: 'POST', body: { tickets: 1, ordenId: randomUUID() },
        headers: { 'Idempotency-Key': `micro:${randomUUID()}` },
        timeout: 60000,
      },
    )));
    const rejected = outcomes.filter((result) => result.status === 'rejected');
    const responses = outcomes.filter((result) => result.status === 'fulfilled').map((result) => result.value);
    const counts = responses.reduce((acc, result) => {
      acc[result.status] = (acc[result.status] || 0) + 1;
      return acc;
    }, {});
    // Read the final balance even when the response counts expose a failure.
    const final = await json(`/api/tiqueteras/${tiquetera.id}`);
    expect({ transportErrors: rejected.length, counts, saldo: final.saldoDisponible }).toEqual({
      transportErrors: 0, counts: { 200: 5, 409: 45 }, saldo: 0,
    });
    for (const result of responses.filter((response) => response.status === 409)) {
      expect(JSON.stringify(result.data)).toContain('SALDO_INSUFICIENTE');
    }
  });

  test('a normal order reaches CONFIRMADA with its payment and consumption', async () => {
    const cliente = await user('cliente');
    const mesero = await user('mesero');
    const tiquetera = await wallet(cliente.id, 2);
    const estados = await json('/api/estados');
    const estado = estados.find((item) => item.nombre.trim().toLowerCase() === 'disponible')
      || await create('/api/estados', { nombre: 'disponible' });
    const mesa = await create('/api/mesas', {
      numero: randomInt(100000, 2000000000), capacidad: 4, estado: estado.id, zona: 'Micro integration',
    });
    const tipo = await create('/api/comidas/tipos', { nombre: `micro-${randomUUID()}` });
    const comida = await create('/api/comidas', {
      nombre: `micro-${randomUUID()}`, precio: 10000, tipo_comida_id: tipo.id,
    });
    const config = await request('/api/config-precios-comidas');
    if (config.status === 404) {
      // The controller exposes PUT for both initial creation and updates.
      await json('/api/config-precios-comidas', {
        method: 'PUT',
        body: { precio_completo: 10000, porcentaje_bandeja: 60, porcentaje_sopa: 40 },
        headers: { 'Idempotency-Key': `micro:${randomUUID()}` },
      });
      await json('/api/config-precios-comidas');
    } else {
      expect(config.status).toBe(200);
    }
    const created = await create('/api/ordenes', {
      mesaid: mesa.id, meseroid: mesero.id, metodo: 'tiquetera',
      clientes: [{ cliente_id: cliente.id, tiquetera_id: tiquetera.id, comida_bandeja_id: comida.id }],
    });
    const deadline = performance.now() + 30000;
    let order = await json(`/api/ordenes/${created.id}`);
    while (order.estadoSaga === 'PENDIENTE' && performance.now() < deadline) {
      await delay(250);
      order = await json(`/api/ordenes/${created.id}`);
    }
    expect(order.estadoSaga).toBe('CONFIRMADA');
    expect(order.pagoId).toEqual(expect.any(String));
    expect((await json(`/api/tiqueteras/${tiquetera.id}`)).saldoDisponible).toBe(1);
  });

  test.skip('no verificado: COMPENSADA restores balance after payment failure; ARQUITECTURA.md has no deterministic payment-failure injection mechanism', () => {});

  chaosTest('CHAOS=1: stopping the caja leader elects another within 5 seconds', async () => {
    if (!process.env.CHAOS_TOKEN) throw new Error('CHAOS=1 requires CHAOS_TOKEN');
    const nodes = cajaNodes(await topology());
    expect(nodes.every((node) => node.healthy)).toBe(true);
    const leaders = nodes.filter((node) => node.role === 'leader' && node.healthy);
    expect(leaders).toHaveLength(1);
    const previous = leaders[0];
    let restore = false;
    try {
      // Include the stop request in the measured interval (conservative bound).
      const start = performance.now();
      const deadline = start + 5000;
      restore = true; // Restore even if the API times out after Docker accepted stop.
      await json('/api/ops/chaos', {
        method: 'POST', body: { action: 'stop', target: previous.nodeId },
        headers: { 'x-chaos-token': process.env.CHAOS_TOKEN }, timeout: deadline - performance.now(),
      }, 201);
      let replacement;
      let lastError;
      while (performance.now() < deadline) {
        try {
          replacement = cajaNodes(await topology(deadline - performance.now())).find(
            (node) => node.healthy && node.role === 'leader' && node.nodeId !== previous.nodeId,
          );
          if (replacement) break;
        } catch (error) { lastError = error.message; }
        await delay(Math.min(100, Math.max(0, deadline - performance.now())));
      }
      if (!replacement) throw new Error(`No replacement leader within 5s${lastError ? `: ${lastError}` : ''}`);
      expect(performance.now() - start).toBeLessThan(5000);
      expect(Number(replacement.epoch)).toBeGreaterThan(Number(previous.epoch));
    } finally {
      if (restore) {
        await json('/api/ops/chaos', {
          method: 'POST', body: { action: 'start', target: previous.nodeId },
          headers: { 'x-chaos-token': process.env.CHAOS_TOKEN },
        }, 201);
        const deadline = performance.now() + 30000;
        let restored = false;
        while (performance.now() < deadline) {
          restored = cajaNodes(await topology()).every((node) => node.healthy);
          if (restored) break;
          await delay(250);
        }
        expect(restored).toBe(true);
      }
    }
  });

  // Declared last so it runs after contention, saga and optional chaos, including failures.
  test('all system invariants hold at the end', async () => {
    const invariants = await json('/api/ops/invariantes');
    expect(invariants).toEqual(expect.objectContaining({ ok: true }));
  });
});
