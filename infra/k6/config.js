import { check } from 'k6';
import http from 'k6/http';
import { handlePedidos } from './scenarios/pedidos.js';
import { handleTiqueteras } from './scenarios/tiqueteras.js';
import { handleCierreCaja } from './scenarios/cierre_caja.js';

export const config = {
  baseUrl: __ENV.K6_BASE_URL || 'http://localhost:3000/api',
  stages: [
    { duration: '1m', target: 20 },  // Rampa hasta 20 usuarios en 1 minuto
    { duration: '3m', target: 20 },  // Mantener 20 usuarios por 3 minutos
    { duration: '1m', target: 50 },  // Rampa hasta 50 usuarios en 1 minuto
    { duration: '3m', target: 50 },  // Mantener 50 usuarios por 3 minutos
    { duration: '1m', target: 0 },   // Rampa descendente a 0 usuarios
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'], // 95% de las peticiones deben completarse en menos de 500ms
    http_req_failed: ['rate<0.01'],   // Menos del 1% de errores permitidos
    'cierre_caja_duration': ['p(95)<2000'], // El cierre de caja debe completarse en menos de 2 segundos
    'check_success_rate': ['rate>0.95'], // 95% de las verificaciones deben ser exitosas
  },
  scenarios: {
    pedidos: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '1m', target: 10 },
        { duration: '3m', target: 10 },
        { duration: '1m', target: 0 },
      ],
    },
    tiqueteras: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '1m', target: 5 },
        { duration: '3m', target: 5 },
        { duration: '1m', target: 0 },
      ],
    },
    cierre_caja: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 2 }, // Máximo 2 cajeros simultáneos
        { duration: '1m', target: 2 },
        { duration: '30s', target: 0 },
      ],
    },
  },
};

export const usuarios = {
  mesero: {
    username: __ENV.K6_MESERO_USERNAME || 'mesero_test',
    password: __ENV.K6_MESERO_PASSWORD
  },
  cajero: {
    username: __ENV.K6_CAJERO_USERNAME || 'cajero_test',
    password: __ENV.K6_CAJERO_PASSWORD
  },
  cliente: {
    username: __ENV.K6_CLIENTE_USERNAME || 'cliente_test',
    password: __ENV.K6_CLIENTE_PASSWORD
  }
};

export default function() {
  const escenario = __ENV.ESCENARIO || 'todos';
  
  switch(escenario) {
    case 'pedidos':
      handlePedidos();
      break;
    case 'tiqueteras':
      handleTiqueteras();
      break;
    case 'cierre_caja':
      handleCierreCaja();
      break;
    case 'todos':
    default:
      handlePedidos();
      handleTiqueteras();
      handleCierreCaja();
      break;
  }
} 
