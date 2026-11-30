import http from 'k6/http';
import { sleep, fail } from 'k6';
import { base, login, params, observe, summary, uuid } from './comun.js';
import { Counter } from 'k6/metrics';

const ordersConfirmed = new Counter('ordenes_confirmadas');
const ordersLimited = new Counter('ordenes_429');
const ordersPending = new Counter('ordenes_pendientes');
const ordersUnexpected = new Counter('ordenes_inesperadas');
const orderStatuses = new Counter('ordenes_por_status');
const readsOk = new Counter('lecturas_200');
const readsLimited = new Counter('lecturas_429');
const readsUnexpected = new Counter('lecturas_inesperadas');

export const options = {
  scenarios: { carga: { executor: 'ramping-vus', startVUs: 0, stages: [
    { duration: '30s', target: 1000 }, { duration: '60s', target: 1000 }, { duration: '15s', target: 0 },
  ], gracefulRampDown: '5s' } },
  thresholds: { 'http_req_failed{tipo:lectura}': ['rate<0.01'],
    'http_req_duration{tipo:lectura}': ['p(95)<800'], respuestas_5xx: ['count==0'],
    ordenes_confirmadas: ['count>=1000'], ordenes_inesperadas: ['count==0'] },
};
for (const status of [0, 201, 400, 409, 429, 500, 502, 503, 504])
  options.thresholds[`ordenes_por_status{status:${status}}`] = ['count>=0'];
export function setup() {
  if (!__ENV.K6_TIQUETERA_ID || !__ENV.K6_ORDEN_JSON) fail('Faltan K6_TIQUETERA_ID y/o K6_ORDEN_JSON (ver README)');
  return { cajero: login('CAJERO'), mesero: login('MESERO'), cliente: login('CLIENTE'),
    orden: JSON.parse(__ENV.K6_ORDEN_JSON), run: __ENV.DEMO_RUN_ID || `${Date.now()}` };
}
export default function(data) {
  // Un ciclo de 10 iteraciones por VU: 7 lecturas, 2 órdenes, 1 consumo.
  const slot = (__ITER + __VU) % 10;
  const id = `carga:${data.run}:${__VU}:${__ITER}`;
  let response;
  if (slot < 7) {
    const paths = ['/comidas', '/productos', '/mesas', `/tiqueteras/${__ENV.K6_TIQUETERA_ID}`];
    const index = (__ITER + __VU) % paths.length;
    const token = index === 3 ? data.cliente : [data.cajero, data.mesero, data.cliente][__VU % 3];
    response = http.get(`${base}${paths[index]}`, params(token, 'lectura'));
    readsOk.add(response.status === 200 ? 1 : 0);
    readsLimited.add(response.status === 429 ? 1 : 0);
    readsUnexpected.add(![200, 429].includes(response.status) ? 1 : 0);
  } else if (slot < 9) {
    const requestParams = params(__VU % 2 ? data.mesero : data.cajero, 'orden', id);
    if (__ENV.K6_PROFILE_ORDERS === '1' && (__ITER + __VU) % 100 === 8) {
      requestParams.headers['x-phase-timing'] = '1';
      requestParams.headers['x-request-id'] = id;
    }
    response = http.post(`${base}/ordenes`, JSON.stringify(data.orden),
      requestParams);
    let confirmed = false;
    let pending = false;
    if (response.status === 201) {
      try {
        const state = response.json('estadoSaga');
        confirmed = state === 'CONFIRMADA';
        pending = state === 'PENDIENTE';
      } catch (_) { /* Invalid JSON is unexpected. */ }
    }
    ordersConfirmed.add(confirmed ? 1 : 0);
    ordersLimited.add(response.status === 429 ? 1 : 0);
    ordersPending.add(pending ? 1 : 0);
    ordersUnexpected.add(!confirmed && !pending && response.status !== 429 ? 1 : 0);
    orderStatuses.add(1, { status: String(response.status) });
    if (!confirmed && !pending && response.status !== 429)
      console.error(`Orden inesperada: status=${response.status}, error=${response.error || ''}, body=${String(response.body).slice(0, 400)}`);
  } else {
    response = http.post(`${base}/tiqueteras/${__ENV.K6_TIQUETERA_ID}/consumir`,
      JSON.stringify({ tickets: 1, ordenId: uuid() }), params(data.cajero, 'consumo', id));
  }
  observe(response);
  sleep(Number(__ENV.K6_SLEEP_SECONDS || 1));
}
export function handleSummary(data) { return summary('carga-1000', data); }
