import http from 'k6/http';
import { Counter } from 'k6/metrics';
import { fail } from 'k6';

export const base = (__ENV.K6_BASE_URL || 'http://localhost:3000/api').replace(/\/$/, '');
export const errors5xx = new Counter('respuestas_5xx');
export const limited = new Counter('respuestas_429');
export const expected = http.expectedStatuses({ min: 200, max: 299 }, 409, 423, 429);
export function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const n = Math.floor(Math.random() * 16);
    return (char === 'x' ? n : (n & 3) | 8).toString(16);
  });
}
export function observe(response) {
  errors5xx.add(response.status >= 500 && response.status <= 599 ? 1 : 0);
  limited.add(response.status === 429 ? 1 : 0);
}
export function params(token, tipo, id) {
  return { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
    ...(id ? { 'Idempotency-Key': id } : {}) }, tags: { tipo }, timeout: '3s',
  responseCallback: tipo === 'lectura' ? http.expectedStatuses(200, 429) : expected };
}
export function login(role) {
  const username = __ENV[`K6_${role}_USERNAME`] || { ADMIN: 'isa', CAJERO: 'yenser', MESERO: 'pepe', CLIENTE: 'kaiser' }[role];
  const password = __ENV[`K6_${role}_PASSWORD`] || '12345678';
  if (!username || !password) fail(`Faltan K6_${role}_USERNAME/PASSWORD`);
  const response = http.post(`${base}/auth/login`, JSON.stringify({ username, password }),
    { headers: { 'Content-Type': 'application/json' }, tags: { tipo: 'login' }, timeout: '5s' });
  observe(response);
  if (![200, 201].includes(response.status)) fail(`Login ${role}: HTTP ${response.status}`);
  const token = response.json('access_token');
  if (!token) fail(`Login ${role} sin access_token`);
  return token;
}
export function summary(name, data) {
  return { [`infra/demo/resultados/${name}-${__ENV.DEMO_RUN_ID || Date.now()}.json`]: JSON.stringify(data, null, 2),
    stdout: `${name}: resultados JSON guardados; revisar thresholds (código k6 distinto de cero si fallan).\n` };
}
