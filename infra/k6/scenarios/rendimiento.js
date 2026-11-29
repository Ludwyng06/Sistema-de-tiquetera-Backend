import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { config, usuarios } from '../config.js';

export let options = {
  stages: [
    { duration: '30s', target: 50 },  // Incremento gradual a 50 usuarios
    { duration: '1m', target: 50 },   // Mantener 50 usuarios por un minuto
    { duration: '30s', target: 100 }, // Incremento a 100 usuarios
    { duration: '1m', target: 100 },  // Mantener 100 usuarios por un minuto
    { duration: '30s', target: 0 },   // Descenso gradual a 0 usuarios
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'], // 95% de las solicitudes deben completarse en menos de 500ms
    'http_req_duration{name:ListarMesas}': ['p(95)<300'],
    'http_req_duration{name:ConsultarTiquetera}': ['p(95)<400'],
    'http_req_duration{name:ProcesarPedido}': ['p(95)<600'],
  },
};

export default function() {
  let token = login();
  if (!token) return;
  
  // Definimos headers con el token
  const headers = {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json'
  };
  
  // Ejecutamos operaciones comunes con medición de rendimiento
  group('Consultas', function() {
    // Listar mesas
    let listaMesasRes = http.get(`${config.baseUrl}/mesas`, {
      headers: headers,
      tags: { name: 'ListarMesas' }
    });
    
    check(listaMesasRes, {
      'lista mesas exitosa': (r) => r.status === 200,
      'mesas recibidas': (r) => JSON.parse(r.body).length > 0
    });
    
    sleep(1);
    
    // Consultar tiqueteras del cliente
    let clienteId = usuarios.cliente.id;
    let tiqueterasRes = http.get(`${config.baseUrl}/tiqueteras/cliente/${clienteId}`, {
      headers: headers,
      tags: { name: 'ConsultarTiquetera' }
    });
    
    check(tiqueterasRes, {
      'consulta tiqueteras exitosa': (r) => r.status === 200
    });
    
    sleep(1);
  });
  
  // Simulamos operación de pedido
  group('Operaciones', function() {
    // Crear pedido
    let pedidoData = {
      mesa_id: '1',
      items: [
        { producto_id: '1', cantidad: 2 },
        { producto_id: '2', cantidad: 1 }
      ],
      metodoPago: 'tiquetera',
      tiquetera_id: usuarios.cliente.tiquetera_id
    };
    
    let pedidoRes = http.post(`${config.baseUrl}/pedidos`, JSON.stringify(pedidoData), {
      headers: headers,
      tags: { name: 'ProcesarPedido' }
    });
    
    check(pedidoRes, {
      'pedido procesado': (r) => r.status === 201,
      'pedido creado': (r) => JSON.parse(r.body).id !== undefined
    });
    
    sleep(2);
  });
}

function login() {
  // Login como cliente
  const loginRes = http.post(`${config.baseUrl}/auth/login`, JSON.stringify({
    username: usuarios.cliente.username,
    password: usuarios.cliente.password
  }), {
    headers: { 'Content-Type': 'application/json' },
    tags: { name: 'Login' }
  });

  if (!check(loginRes, {
    'login exitoso': (r) => r.status === 200,
    'token recibido': (r) => JSON.parse(r.body).token !== undefined,
  })) {
    return null;
  }

  return JSON.parse(loginRes.body).token;
} 