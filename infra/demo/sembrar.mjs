import { api, login, list, save, jsonEnv, required, isMain } from './lib.mjs';

// Las rutas públicas de creación conservan los DTO del monolito. Ver README.
export async function sembrar() {
  const token = await login(); // El primer administrador lo provisiona el despliegue.
  async function ensure(path, predicate, body, label) {
    const existing = list(await api(path, token)).find(predicate);
    if (existing) return existing;
    return api(path, token, 'POST', body, `demo:semilla:${label}`);
  }
  const users = {};
  for (const [index, role] of ['CAJERO', 'MESERO', 'CLIENTE'].entries()) {
    const username = required(`K6_${role}_USERNAME`);
    users[role.toLowerCase()] = await ensure('/users', (u) => (u.usuario ?? u.username) === username, {
      nombre: role === 'CLIENTE' ? 'DEMO-CONTENCION' : `DEMO ${role}`, usuario: username,
      contrasena: required(`K6_${role}_PASSWORD`), cedula: process.env[`DEMO_${role}_CEDULA`] || `99000000${index + 1}`,
      rol: role.toLowerCase(),
    }, `usuario:${username}`);
    if ((users[role.toLowerCase()].rol ?? users[role.toLowerCase()].role) !== role.toLowerCase())
      throw new Error(`El usuario ${username} existe con un rol distinto`);
  }
  const typesPath = process.env.DEMO_TIPOS_PATH || '/comidas/tipos';
  const tipo = await ensure(typesPath, (x) => x.nombre === 'DEMO BANDEJA',
    jsonEnv('DEMO_TIPO_JSON', { nombre: 'DEMO BANDEJA' }), 'tipo-comida');
  const comidas = [];
  for (const nombre of ['DEMO Arroz con pollo', 'DEMO Vegetariano']) {
    comidas.push(await ensure('/comidas', (x) => x.nombre === nombre,
      { nombre, descripcion: 'Sustentación de sistemas distribuidos', precio: 10000, tipo_comida_id: tipo.id }, nombre));
  }
  const estado = await ensure('/estados', (x) => x.nombre === 'DEMO DISPONIBLE',
    jsonEnv('DEMO_ESTADO_JSON', { nombre: 'DEMO DISPONIBLE' }), 'estado');
  const mesas = [];
  for (const numero of [9901, 9902]) mesas.push(await ensure('/mesas', (x) => Number(x.numero) === numero,
    { numero, capacidad: 4, zona: 'DEMO', estado: estado.id }, `mesa:${numero}`));
  // El DTO actual no tiene nombre: alias DEMO-CONTENCION en el manifiesto y nombre del cliente.
  const wallets = list(await api('/tiqueteras', token));
  let contencion = wallets.find((x) => (x.cliente_id ?? x.cliente?.id) === users.cliente.id && Number(x.saldoInicial) === 50);
  if (!contencion) contencion = await api('/tiqueteras', token, 'POST',
    { cliente_id: users.cliente.id, saldoInicial: 50, price: 500000, activa: true }, `demo:semilla:contencion:${users.cliente.id}`);
  const saldo = Number(contencion.saldoActual ?? contencion.saldoDisponible);
  if (!Number.isFinite(saldo)) throw new Error('La API de tiqueteras no devuelve saldoActual/saldoDisponible');
  const orden = jsonEnv('DEMO_ORDEN_JSON', {
    mesaid: mesas[0].id, meseroid: users.mesero.id, estadoid: estado.id,
    clientes: [{ nombre_cliente_efectivo: 'DEMO efectivo', tipo_comida_id: tipo.id,
      comida_bandeja_id: comidas[0].id, precio_bandeja: 10000, productosAdicionales: [] }],
  });
  const data = { fecha: new Date().toISOString(), alias: 'DEMO-CONTENCION',
    usuarios: Object.fromEntries(Object.entries(users).map(([role, user]) => [role, user.id])),
    tiqueteras: [{ id: contencion.id, alias: 'DEMO-CONTENCION', saldoInicial: 50 }],
    contencionId: contencion.id, comidas: comidas.map((x) => x.id), mesas: mesas.map((x) => x.id), orden };
  await save('semilla', data, true);
  console.table([{ recurso: 'DEMO-CONTENCION', id: contencion.id, saldo, reutilizada: wallets.some((x) => x.id === contencion.id) }]);
  if (saldo !== 50) console.log('Tiquetera ya consumida: siembra idempotente no repone saldo; usar un cliente nuevo para repetir contención.');
  return data;
}
if (isMain(import.meta.url)) sembrar().catch((error) => { console.error(error.message); process.exitCode = 1; });
