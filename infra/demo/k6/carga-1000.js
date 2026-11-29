import http from 'k6/http';
import { sleep, fail } from 'k6';
import { base, login, params, observe, summary, uuid } from './comun.js';

export const options = {
  scenarios: { carga: { executor: 'ramping-vus', startVUs: 0, stages: [
    { duration: '30s', target: 1000 }, { duration: '60s', target: 1000 }, { duration: '15s', target: 0 },
  ], gracefulRampDown: '5s' } },
  thresholds: { 'http_req_failed{tipo:lectura}': ['rate<0.01'],
    'http_req_duration{tipo:lectura}': ['p(95)<800'], respuestas_5xx: ['count==0'] },
};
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
  } else if (slot < 9) {
    response = http.post(`${base}/ordenes`, JSON.stringify(data.orden),
      params(__VU % 2 ? data.mesero : data.cajero, 'orden', id));
  } else {
    response = http.post(`${base}/tiqueteras/${__ENV.K6_TIQUETERA_ID}/consumir`,
      JSON.stringify({ tickets: 1, ordenId: uuid() }), params(data.cajero, 'consumo', id));
  }
  observe(response);
  sleep(Number(__ENV.K6_SLEEP_SECONDS || 1));
}
export function handleSummary(data) { return summary('carga-1000', data); }
