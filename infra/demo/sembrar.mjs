import { api, login, list, save, jsonEnv, demoUsers, demoCredentials, isMain } from './lib.mjs';

// Las rutas públicas de creación conservan los DTO del monolito. Ver README.
export async function sembrar() {
  const token = await login(); // El primer administrador lo provisiona el despliegue.
  async function ensure(path, predicate, body, label) {
    const existing = list(await api(path, token)).find(predicate);
    if (existing) return existing;
    return api(path, token, 'POST', body, `demo:semilla:${label}`);
  }
  const users = {};
  const existingUsers = list(await api('/users', token));
  // Validar todo antes de mutar. Nunca promover cuentas con un rol diferente.
  const plans = Object.entries(demoUsers).map(([key, demo], index) => {
    const credentials = demoCredentials(key);
    // K6_ADMIN_* permite autenticar con el administrador anterior al renombrarlo.
    const username = key === 'ADMIN' ? demo.username : credentials.username;
    const matches = existingUsers.filter((u) =>
      [username, demo.previous].filter(Boolean).includes(u.usuario ?? u.username));
    if (matches.length > 1) throw new Error(`Existen ambas cuentas demo para ${username}; resolver la duplicidad antes de sembrar`);
    const existing = matches[0];
    if (existing && (existing.rol ?? existing.role) !== demo.role)
      throw new Error(`El usuario ${username} existe con un rol distinto`);
    return { key, demo, username, password: key === 'ADMIN' ? '12345678' : credentials.password,
      existing, cedula: process.env[`DEMO_${key}_CEDULA`] || `99000000${index}` };
  });
  for (const { key, demo, username, password, existing, cedula } of plans) {
    users[key.toLowerCase()] = existing
      ? await api(`/users/${existing.id}`, token, 'PUT',
        { nombre: demo.nombre, usuario: username, password, isActive: true })
      : await api('/users', token, 'POST',
        { nombre: demo.nombre, usuario: username, contrasena: password, cedula, rol: demo.role }, `demo:semilla:usuario:${username}`);
  }
  const typesPath = process.env.DEMO_TIPOS_PATH || '/comidas/tipos';
  const tipo = await ensure(typesPath, (x) => x.nombre === 'DEMO BANDEJA',
    jsonEnv('DEMO_TIPO_JSON', { nombre: 'DEMO BANDEJA' }), 'tipo-comida');
  const comidas = [];
  for (const nombre of ['DEMO Arroz con pollo', 'DEMO Vegetariano']) {
    comidas.push(await ensure('/comidas', (x) => x.nombre === nombre,
      { nombre, descripcion: 'Sustentación de sistemas distribuidos', precio: 10000, tipo_comida_id: tipo.id }, nombre));
  }
  // Los nombres son parte del contrato del frontend (no usar prefijos DEMO).
  const canonicalNames = ['disponible', 'ocupada', 'reservada', 'pendiente'];
  const estados = {};
  for (const nombre of canonicalNames) {
    let current = await ensure('/estados', (x) => x.nombre?.trim().toLowerCase() === nombre,
      { nombre }, `estado:${nombre}`);
    if (current.nombre !== nombre)
      current = await api(`/estados/${current.id}`, token, 'PATCH', { nombre });
    estados[nombre] = current;
  }
  const estado = estados.disponible;
  const mesas = [];
  for (const numero of [9901, 9902]) mesas.push(await ensure('/mesas', (x) => Number(x.numero) === numero,
    { numero, capacidad: 4, zona: 'DEMO', estado: estado.id }, `mesa:${numero}`));
  const ordenes = list(await api('/ordenes', token));
  const openTables = new Set(ordenes.filter((order) => {
    if (['PENDIENTE', 'COMPENSANDO', 'CANCELANDO'].includes(order.estadoSaga)) return true;
    if (['CANCELADA', 'COMPENSADA'].includes(order.estadoSaga)) return false;
    // Ante un estado desconocido, conservar la mesa por seguridad.
    return !['pagada', 'cerrada', 'cancelada'].includes(
      (order.estado?.nombre ?? order.estadoOrden?.nombre ?? '').trim().toLowerCase());
  }).map((order) => order.mesaid ?? order.mesaId ?? order.mesa_id ?? order.mesa?.id));
  const demoIds = new Set(mesas.map((mesa) => mesa.id));
  for (const mesa of list(await api('/mesas', token))) {
    const canonical = canonicalNames.includes(mesa.estado?.nombre?.trim().toLowerCase());
    if ((demoIds.has(mesa.id) || (!canonical && !openTables.has(mesa.id))) && mesa.estadoId !== estado.id) {
      await api(`/mesas/${mesa.id}`, token, 'PATCH', { estado: estado.id });
      console.log(`Mesa ${mesa.numero}: ${mesa.estado?.nombre ?? 'sin estado'} -> disponible`);
    }
  }
  // El DTO actual no tiene nombre: DEMO-CONTENCION es solo alias del manifiesto.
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
