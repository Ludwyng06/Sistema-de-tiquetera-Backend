import { api, login, list, manifest, save, isMain } from './lib.mjs';

function integer(value, field) {
  if (value === null || value === undefined || value === '' || !Number.isSafeInteger(Number(value)))
    throw new Error(`Campo entero ausente o inválido: ${field}`);
  return Number(value);
}
export async function invariantes() {
  const report = { fecha: new Date().toISOString(), ok: false, tiqueteras: [] };
  try {
    const token = await login();
    report.servidor = await api('/ops/invariantes', token);
    const fields = ['tiqueterasNegativas', 'pagosDuplicados', 'ordenesSinPago', 'sagasColgadas'];
    const serverOk = report.servidor.ok === true && fields.every((field) => integer(report.servidor[field], field) === 0);
    const ids = process.env.DEMO_TIQUETERA_IDS ? process.env.DEMO_TIQUETERA_IDS.split(',').map((x) => x.trim()).filter(Boolean)
      : (await manifest()).tiqueteras.map((x) => x.id);
    if (!ids.length) throw new Error('No hay tiqueteras de prueba para verificar');
    for (const id of new Set(ids)) {
      const wallet = await api(`/tiqueteras/${id}`, token);
      const movements = list(await api(`/tiqueteras/${id}/movimientos`, token));
      // Una lista paginada no es suficiente para probar conservación.
      const saldoInicial = integer(wallet.saldoInicial, 'saldoInicial');
      const saldoActual = integer(wallet.saldoActual ?? wallet.saldoDisponible, 'saldoActual');
      let consumos = 0;
      let cargasIniciales = 0;
      for (const movement of movements) {
        const tipo = String(movement.tipo ?? '').toLowerCase();
        if (tipo === 'consumo') {
          const cantidad = Math.abs(integer(movement.tickets ?? movement.monto, 'consumo.tickets'));
          if (cantidad <= 0) throw new Error(`Consumo inválido en ${id}`);
          consumos += cantidad;
        } else if (tipo === 'carga' && integer(movement.saldoAnterior, 'carga.saldoAnterior') === 0 &&
          integer(movement.saldoNuevo, 'carga.saldoNuevo') === saldoInicial &&
          integer(movement.tickets ?? movement.monto, 'carga.tickets') === saldoInicial && ++cargasIniciales === 1) {
          // El DTO heredado registra la apertura de la tiquetera como carga inicial.
        } else if (['devolucion', 'devolución', 'carga', 'ajuste'].includes(tipo)) {
          // Estas wallets están dedicadas a consumo puro. No ocultar compensaciones o recargas.
          throw new Error(`Movimiento ${tipo} en ${id}: la igualdad de consumo puro no aplica`);
        } else throw new Error(`Tipo de movimiento no reconocido en ${id}: ${tipo}`);
      }
      const after = await api(`/tiqueteras/${id}`, token);
      if (integer(after.saldoActual ?? after.saldoDisponible, 'saldo después') !== saldoActual ||
          (wallet.version !== undefined && after.version !== wallet.version))
        throw new Error(`La tiquetera ${id} cambió durante la lectura; repetir sin tráfico`);
      report.tiqueteras.push({ id, saldoInicial, saldoActual, consumos,
        ok: saldoActual >= 0 && consumos === saldoInicial - saldoActual });
    }
    report.ok = serverOk && report.tiqueteras.every((x) => x.ok);
  } catch (error) { report.error = error.message; }
  console.table(report.tiqueteras);
  console.table([{ comprobacion: 'Invariantes del servidor + conservación por API', ok: report.ok, error: report.error || '' }]);
  await save('invariantes', report);
  return report;
}
if (isMain(import.meta.url)) invariantes().then((r) => { if (!r.ok) process.exitCode = 1; })
  .catch((error) => { console.error(error.message); process.exitCode = 1; });
