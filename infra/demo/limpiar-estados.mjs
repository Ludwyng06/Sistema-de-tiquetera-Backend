import { api, login, list, isMain } from './lib.mjs';

// Recorrer también snapshots y los distintos nombres de FK del contrato público.
function references(value, id) {
  if (value === id) return true;
  if (!value || typeof value !== 'object') return false;
  return Object.values(value).some((child) => references(child, id));
}

export async function limpiarEstados({ apply = false } = {}) {
  const token = await login();
  const candidates = list(await api('/estados', token))
    .filter((estado) => estado.nombre.startsWith('micro-'));
  const report = [];
  for (const estado of candidates) {
    // Listas completas; lib.list rechaza respuestas paginadas incompletas.
    // Releer antes de cada borrado. Ejecutar --apply sin cargas/escrituras concurrentes.
    const mesas = list(await api('/mesas', token));
    const ordenes = list(await api('/ordenes', token));
    const linked = mesas.some((mesa) => references(mesa, estado.id))
      || ordenes.some((orden) => references(orden, estado.id));
    if (!linked && apply) await api(`/estados/${estado.id}`, token, 'DELETE');
    report.push({ id: estado.id, nombre: estado.nombre,
      accion: linked ? 'conservado: asociado' : apply ? 'eliminado' : 'candidato (sin borrar)' });
  }
  console.table(report);
  return report;
}

if (isMain(import.meta.url)) limpiarEstados({ apply: process.argv.includes('--apply') })
  .catch((error) => { console.error(error.message); process.exitCode = 1; });
