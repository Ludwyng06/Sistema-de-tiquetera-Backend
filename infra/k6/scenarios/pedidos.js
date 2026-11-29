import http from 'k6/http';
import { check, sleep } from 'k6';
import { config, usuarios } from '../config.js';

export function handlePedidos() {
  // Login como mesero
  const loginRes = http.post(`${config.baseUrl}/auth/login`, JSON.stringify({
    username: usuarios.mesero.username,
    password: usuarios.mesero.password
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

  // Crear pedido
  const pedidoData = {
    mesaId: 1,
    productos: [
      { id: 1, cantidad: 2 },
      { id: 2, cantidad: 1 }
    ]
  };

  const pedidoRes = http.post(`${config.baseUrl}/pedidos`, JSON.stringify(pedidoData), {
    headers: headers
  });

  check(pedidoRes, {
    'pedido creado': (r) => r.status === 201,
    'id pedido recibido': (r) => JSON.parse(r.body).id !== undefined,
  });

  sleep(1);

  // Consultar estado del pedido
  const pedidoId = JSON.parse(pedidoRes.body).id;
  const consultaRes = http.get(`${config.baseUrl}/pedidos/${pedidoId}`, {
    headers: headers
  });

  check(consultaRes, {
    'consulta exitosa': (r) => r.status === 200,
    'datos correctos': (r) => {
      const data = JSON.parse(r.body);
      return data.mesaId === pedidoData.mesaId;
    },
  });

  sleep(1);
}

export default handlePedidos; 