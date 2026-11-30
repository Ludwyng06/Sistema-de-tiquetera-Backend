// 1000 requests scheduled together; latency includes the bounded TCP pool queue.
// Run inside gateway. DIRECT_SOCKETS controls connections per origin.
// Baseline: DIRECT_CLIENT=fetch DIRECT_DNS=per-request.
const http = require('node:http');
const dns = require('node:dns').promises;
const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const urls = [1, 2, 3].map((n) => `http://tiqueteras-${n}:3000`);
const client = process.env.DIRECT_CLIENT || 'http';
const dnsMode = process.env.DIRECT_DNS || 'resolved-once';
const count = Number(process.env.DIRECT_REQUESTS || 1000);
const sockets = Number(process.env.DIRECT_SOCKETS || 8);
const agent = new http.Agent({ keepAlive: true, maxSockets: sockets });
const durations = [],
  phases = { socket: [], dns: [], connect: [], headers: [] };
const counts = {},
  errors = {};
function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return (
    Math.round(
      sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] *
        100,
    ) / 100
  );
}
async function json(path, token, method = 'GET', body) {
  const response = await fetch(`http://127.0.0.1:3000/api${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status}`);
  return response.json();
}
async function main() {
  if (!process.env.INTERNAL_TOKEN) throw new Error('INTERNAL_TOKEN required');
  let id = process.env.TIQUETERA_ID;
  const login = await json('/auth/login', '', 'POST', {
    username: process.env.K6_ADMIN_USERNAME || process.env.ADMIN_BOOTSTRAP_USERNAME || 'isa',
    password: process.env.K6_ADMIN_PASSWORD || process.env.ADMIN_BOOTSTRAP_PASSWORD || '12345678',
  });
  const token = login.access_token;
  if (!token) throw new Error('Admin login failed');
  if (!id) {
    const cliente = (await json('/users', token)).find(
      (u) => u.rol === 'cliente' && u.usuario === (process.env.K6_CLIENTE_USERNAME || 'kaiser'),
    );
    if (!cliente) throw new Error('No demo client for fixture; run infra/demo/sembrar.mjs first');
    const wallet = await json('/tiqueteras', token, 'POST', {
      cliente_id: cliente.id,
      saldoInicial: 50,
      price: 500000,
    });
    if (wallet.saldoDisponible !== 50)
      throw new Error('Fixture balance must be 50');
    id = wallet.id;
  }
  if ((await json(`/tiqueteras/${id}`, token)).saldoDisponible !== 50)
    throw new Error('Precondition: use a fresh wallet with balance 50');
  const dnsStart = performance.now();
  const targets =
    dnsMode === 'per-request'
      ? urls
      : await Promise.all(
          urls.map(async (url) => {
            const target = new URL(url);
            target.hostname = (
              await dns.lookup(target.hostname, { family: 4 })
            ).address;
            return target.origin;
          }),
        );
  const preparationDnsMs = performance.now() - dnsStart;
  const run = randomUUID(),
    started = performance.now();
  await Promise.all(
    Array.from({ length: count }, async (_, i) => {
      const start = performance.now();
      const target = targets[i % 3] + `/api/internal/tiqueteras/${id}/consumir`;
      const headers = {
        'content-type': 'application/json',
        'x-internal-token': process.env.INTERNAL_TOKEN,
        'idempotency-key': `${run}:${i}`,
        'x-request-id': `${run}:${i}`,
        'x-phase-timing': process.env.DIRECT_PROFILE === '1' ? '1' : '0',
      };
      const body = JSON.stringify({ tickets: 1, ordenId: randomUUID() });
      try {
        const status =
          client === 'fetch'
            ? await (async () => {
                const response = await fetch(target, {
                  method: 'POST',
                  headers,
                  body,
                  signal: AbortSignal.timeout(15000),
                });
                await response.text();
                return response.status;
              })()
            : await new Promise((resolve, reject) => {
                const request = http.request(
                  target,
                  {
                    method: 'POST',
                    headers: {
                      ...headers,
                      'content-length': Buffer.byteLength(body),
                    },
                    agent,
                  },
                  (response) => {
                    phases.headers.push(performance.now() - start);
                    response.on('error', reject);
                    response.resume();
                    response.on('end', () => resolve(response.statusCode));
                  },
                );
                request.on('socket', (socket) => {
                  phases.socket.push(performance.now() - start);
                  if (!socket.connecting) return;
                  socket.once('lookup', () =>
                    phases.dns.push(performance.now() - start),
                  );
                  socket.once('connect', () =>
                    phases.connect.push(performance.now() - start),
                  );
                });
                request.setTimeout(15000, () =>
                  request.destroy(new Error('request timeout')),
                );
                request.on('error', reject);
                request.end(body);
              });
        counts[status] = (counts[status] || 0) + 1;
      } catch (error) {
        counts.err = (counts.err || 0) + 1;
        const cause = error.cause?.code || error.code || error.message;
        errors[cause] = (errors[cause] || 0) + 1;
      }
      durations.push(performance.now() - start);
    }),
  );
  const totalMs = performance.now() - started;
  agent.destroy();
  const wallet = token ? await json(`/tiqueteras/${id}`, token) : undefined;
  const p95 = percentile(durations, 0.95);
  const ok =
    !counts.err &&
    counts[200] === 50 &&
    counts[409] === count - 50 &&
    wallet?.saldoDisponible === 0 &&
    p95 < 800;
  console.log(
    JSON.stringify({
      run,
      id,
      client,
      sockets,
      dnsMode,
      count,
      counts,
      errors,
      preparationDnsMs,
      p50: percentile(durations, 0.5),
      p95,
      ok,
      max: Math.max(...durations),
      totalMs,
      saldoFinal: wallet?.saldoDisponible,
      clientPhasesP95: Object.fromEntries(
        Object.entries(phases).map(([name, values]) => [
          name,
          percentile(values, 0.95),
        ]),
      ),
    }),
  );
  if (!ok) process.exitCode = 1;
}
main().catch((error) => {
  agent.destroy();
  console.error(error.message);
  process.exitCode = 1;
});
