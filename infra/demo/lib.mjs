import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

export const root = fileURLToPath(new URL('./', import.meta.url));
export const results = new URL('./resultados/', import.meta.url);
export const base = (process.env.K6_BASE_URL || 'http://localhost:3000/api').replace(/\/$/, '');
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const key = (prefix) => `${prefix}:${randomUUID()}`;
// Valores públicos exclusivos del kit demo; no son defaults del servidor.
export const demoUsers = {
  ADMIN: { username: 'isa', nombre: 'Isa', role: 'admin', previous: 'admin_demo' },
  CAJERO: { username: 'yenser', nombre: 'Yenser', role: 'cajero', previous: 'demo_cajero' },
  MESERO: { username: 'pepe', nombre: 'Pepe', role: 'mesero', previous: 'demo_mesero' },
  CLIENTE: { username: 'kaiser', nombre: 'Kaiser', role: 'cliente', previous: 'demo_cliente' },
  LUIS: { username: 'luis', nombre: 'Luis', role: 'mesero' },
};
export const demoCredentials = (role) => ({
  username: process.env[`K6_${role}_USERNAME`] || demoUsers[role].username,
  password: process.env[`K6_${role}_PASSWORD`] || '12345678',
});
export const required = (name) => {
  if (!process.env[name]) throw new Error(`Falta variable ${name}`);
  return process.env[name];
};
export const jsonEnv = (name, fallback) => process.env[name] ? JSON.parse(process.env[name]) : fallback;
export function list(value) {
  if (Array.isArray(value)) return value;
  for (const field of ['items', 'data', 'results']) if (Array.isArray(value?.[field])) {
    const rows = value[field];
    if ((value.total !== undefined && Number(value.total) !== rows.length) || value.hasNextPage || value.next)
      throw new Error('La API devolvió una lista paginada incompleta; se requiere historial/listado completo');
    return rows;
  }
  throw new Error('Se esperaba una lista completa; adaptar contrato/paginación antes de la demo');
}
export async function request(path, { token, method = 'GET', body, headers = {}, timeout = 2000 } = {}) {
  const response = await fetch(`${base}${path}`, {
    method, signal: AbortSignal.timeout(timeout),
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  return { status: response.status, data, ok: response.ok };
}
export function expect(result, statuses, label) {
  if (!statuses.includes(result.status)) throw new Error(`${label}: HTTP ${result.status}`);
  return result.data;
}
export async function login(role = 'ADMIN') {
  if (process.env[`DEMO_${role}_TOKEN`]) return process.env[`DEMO_${role}_TOKEN`];
  const data = expect(await request('/auth/login', { method: 'POST', body: {
    ...demoCredentials(role),
  } }), [200, 201], `Login ${role}`);
  if (!data?.access_token) throw new Error(`Login ${role}: falta access_token`);
  return data.access_token;
}
export async function api(path, token, method = 'GET', body, idempotencyKey) {
  return expect(await request(path, { token, method, body,
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {} }),
  method === 'GET' ? [200] : [200, 201], `${method} ${path}`);
}
export async function save(name, data, stable = false) {
  await mkdir(results, { recursive: true });
  const path = new URL(`${name}${stable ? '' : `-${new Date().toISOString().replace(/[:.]/g, '-')}`}.json`, results);
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`);
  return fileURLToPath(path);
}
export async function manifest() {
  return JSON.parse(await readFile(new URL('semilla.json', results), 'utf8'));
}
export function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', shell: false, ...options });
    child.once('error', reject);
    child.once('close', (code, signal) => code === 0 ? resolve() : reject(new Error(`${command}: código ${code}, señal ${signal}`)));
  });
}
export async function waitFor(probe, timeout = 30000, interval = 200) {
  const start = performance.now();
  let last;
  do {
    try { const value = await probe(); if (value) return { ms: performance.now() - start, value }; }
    catch (error) { last = error.message; }
    await sleep(interval);
  } while (performance.now() - start < timeout);
  throw new Error(`Tiempo agotado (${timeout} ms)${last ? `: ${last}` : ''}`);
}
export const isMain = (url) => process.argv[1] && fileURLToPath(url) === resolve(process.argv[1]);
