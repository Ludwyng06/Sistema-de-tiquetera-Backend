import http from 'k6/http';
import { check, sleep } from 'k6';
import { config, usuarios } from '../config.js';

export function handleCierreCaja() {
  // Login como cajero
  const loginRes = http.post(`${config.baseUrl}/auth/login`, JSON.stringify({
    username: usuarios.cajero.username,
    password: usuarios.cajero.password
  }), {
    headers: { 'Content-Type': 'application/json' }
  });

  check(loginRes, {
    'login exitoso': (r) => r.status === 200,
    'token recibido': (r) => JSON.parse(r.body).token !== undefined,
  });

  const token = JSON.parse(loginRes.body).token;
  const headers = {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json'
  };

  // Obtener resumen de operaciones del día
  const resumenRes = http.get(`${config.baseUrl}/caja/resumen-dia`, {
    headers: headers
  });

  check(resumenRes, {
    'resumen obtenido': (r) => r.status === 200,
    'datos completos': (r) => {
      const data = JSON.parse(r.body);
      return data.totalEfectivo !== undefined && 
             data.totalTiqueteras !== undefined && 
             data.ordenesCerradas !== undefined;
    },
  });

  sleep(1);

  // Verificar pedidos pendientes
  const pendientesRes = http.get(`${config.baseUrl}/caja/pedidos-pendientes`, {
    headers: headers
  });

  check(pendientesRes, {
    'consulta exitosa': (r) => r.status === 200,
    'formato correcto': (r) => Array.isArray(JSON.parse(r.body)),
  });

  // Si hay pedidos pendientes, procesarlos
  const pedidosPendientes = JSON.parse(pendientesRes.body);
  if (pedidosPendientes.length > 0) {
    pedidosPendientes.forEach(pedido => {
      const procesarRes = http.post(`${config.baseUrl}/caja/procesar-pendiente/${pedido.id}`, null, {
        headers: headers
      });

      check(procesarRes, {
        'pedido procesado': (r) => r.status === 200,
      });
    });
  }

  sleep(1);

  // Realizar cierre de caja
  const cierreData = {
    fecha: new Date().toISOString().split('T')[0],
    totalEfectivo: 500000,
    totalTarjetas: 750000,
    totalTiqueteras: 250000,
    observaciones: 'Cierre normal'
  };

  const cierreRes = http.post(`${config.baseUrl}/caja/cierre`, JSON.stringify(cierreData), {
    headers: headers
  });

  check(cierreRes, {
    'cierre exitoso': (r) => r.status === 201,
    'id cierre recibido': (r) => JSON.parse(r.body).id !== undefined,
  });

  sleep(1);

  // Consultar cierre
  const cierreId = JSON.parse(cierreRes.body).id;
  const consultaRes = http.get(`${config.baseUrl}/caja/cierre/${cierreId}`, {
    headers: headers
  });

  check(consultaRes, {
    'consulta exitosa': (r) => r.status === 200,
    'datos correctos': (r) => {
      const data = JSON.parse(r.body);
      return data.totalEfectivo === cierreData.totalEfectivo &&
             data.totalTarjetas === cierreData.totalTarjetas &&
             data.totalTiqueteras === cierreData.totalTiqueteras;
    },
  });

  sleep(1);
}

export default handleCierreCaja; 