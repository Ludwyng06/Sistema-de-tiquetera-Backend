import http from 'k6/http';
import exec from 'k6/execution';
import { sleep, fail } from 'k6';
import { Counter } from 'k6/metrics';
import { base, login, params, observe, summary, uuid } from './comun.js';

const ok = new Counter('consumos_200');
const conflict = new Counter('consumos_409');
const unexpected = new Counter('consumos_inesperados');
export const options = {
  scenarios: { contencion: { executor: 'per-vu-iterations', vus: 1000, iterations: 1, maxDuration: '60s' } },
  thresholds: { consumos_200: ['count==50'], consumos_409: ['count==950'],
    consumos_inesperados: ['count==0'], respuestas_5xx: ['count==0'], iterations: ['count==1000'] },
};
export function setup() {
  if (!__ENV.K6_CONTENCION_ID) fail('Falta K6_CONTENCION_ID');
  const token = login('CAJERO');
  const response = http.get(`${base}/tiqueteras/${__ENV.K6_CONTENCION_ID}`, params(token, 'precondicion'));
  observe(response);
  if (response.status !== 200) fail(`Precondición: HTTP ${response.status}`);
  const wallet = response.json();
  if (Number(wallet.saldoInicial) !== 50 || Number(wallet.saldoActual ?? wallet.saldoDisponible) !== 50)
    fail('La tiquetera debe tener saldoInicial=50 y saldo actual=50; no se recarga automáticamente');
  return { token, start: Date.now() + Number(__ENV.K6_BARRIER_MS || 10000), run: __ENV.DEMO_RUN_ID || `${Date.now()}` };
}
export default function(data) {
  const delay = (data.start - Date.now()) / 1000;
  if (delay > 0) sleep(delay);
  const id = `contencion:${data.run}:${exec.scenario.iterationInTest}`;
  const response = http.post(`${base}/tiqueteras/${__ENV.K6_CONTENCION_ID}/consumir`,
    JSON.stringify({ tickets: 1, ordenId: uuid() }), params(data.token, 'contencion', id));
  observe(response);
  ok.add(response.status === 200 ? 1 : 0);
  conflict.add(response.status === 409 ? 1 : 0);
  unexpected.add(![200, 409].includes(response.status) ? 1 : 0);
}
export function handleSummary(data) { return summary('contencion-tiquetera', data); }
