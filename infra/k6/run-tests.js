import { group, sleep } from 'k6';
import { handlePedidos } from './scenarios/pedidos.js';
import { handleTiqueteras } from './scenarios/tiqueteras.js';
import { handleCierreCaja } from './scenarios/cierre_caja.js';
import rendimientoTest from './scenarios/rendimiento.js';
import { config } from './config.js';

export const options = {
  stages: [
    { duration: '30s', target: 10 },   // Rampa hasta 10 usuarios
    { duration: '1m', target: 10 },    // Mantener 10 usuarios
    { duration: '30s', target: 0 },    // Rampa descendente
  ],
  thresholds: config.thresholds,
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

export default function() {
  group('Rendimiento General', () => {
    rendimientoTest();
    sleep(2);
  });

  group('Flujos Específicos', () => {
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
        // Ejecutar con un 30% de probabilidad cada escenario
        const rand = Math.random();
        if (rand < 0.33) {
          handlePedidos();
        } else if (rand < 0.66) {
          handleTiqueteras();
        } else {
          handleCierreCaja();
        }
        break;
    }
  });
} 