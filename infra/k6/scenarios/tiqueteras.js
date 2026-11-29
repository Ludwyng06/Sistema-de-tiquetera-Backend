import http from 'k6/http';
import { check, sleep } from 'k6';
import { config, usuarios } from '../config.js';

export function handleTiqueteras() {
  // Login como cliente
  const loginRes = http.post(`${config.baseUrl}/auth/login`, JSON.stringify({
    username: usuarios.cliente.username,
    password: usuarios.cliente.password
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

  // Comprar tiquetera
  const tiqueteraData = {
    tipo: 'ALMUERZO',
    cantidad: 20
  };

  const compraRes = http.post(`${config.baseUrl}/tiqueteras`, JSON.stringify(tiqueteraData), {
    headers: headers
  });

  check(compraRes, {
    'tiquetera creada': (r) => r.status === 201,
    'id tiquetera recibido': (r) => JSON.parse(r.body).id !== undefined,
  });

  sleep(1);

  // Consultar tiquetera
  const tiqueteraId = JSON.parse(compraRes.body).id;
  const consultaRes = http.get(`${config.baseUrl}/tiqueteras/${tiqueteraId}`, {
    headers: headers
  });

  check(consultaRes, {
    'consulta exitosa': (r) => r.status === 200,
    'datos correctos': (r) => {
      const data = JSON.parse(r.body);
      return data.tipo === tiqueteraData.tipo && data.cantidad === tiqueteraData.cantidad;
    },
  });

  sleep(1);
}

export default handleTiqueteras; 