import { randomUUID } from 'node:crypto';
import { api, request, login, manifest, save, run, waitFor, sleep, key, jsonEnv, required, isMain } from './lib.mjs';

const experiments = ['caja-lider', 'tiquetera-replica', 'menu-replica', 'cocina-cola', 'restaurar'];
export async function caos(experiment, docker = false) {
  if (!experiments.includes(experiment)) throw new Error(`Uso: node infra/demo/caos.mjs <${experiments.join('|')}> [--docker]`);
  const report = { experimento: experiment, fecha: new Date().toISOString(), modo: docker ? 'docker' : 'ops', ok: false, filas: [] };
  const changed = new Map();
  let token;
  const topology = () => api('/ops/topology', token);
  async function chaosAction(actionName, target) {
    // Sin shell ni interpolación de comandos; Docker recibe argumentos separados.
    if (docker) return run('docker', [actionName, target]);
    const response = await request('/ops/chaos', { token, method: 'POST', body: { action: actionName, target },
      headers: { 'x-chaos-token': required('CHAOS_TOKEN') }, timeout: 5000 });
    if (![200, 201, 202, 204].includes(response.status)) throw new Error(`Caos ${actionName} ${target}: HTTP ${response.status}`);
  }
  async function disrupt(actionName, target) {
    // Registrar antes: una respuesta perdida puede esconder una acción ya aplicada.
    changed.set(target, actionName === 'pause' ? 'unpause' : 'start');
    await chaosAction(actionName, target);
  }
  const row = (metrica, valor, criterio, cumple) => report.filas.push({ metrica, valor, criterio, cumple });
  try {
    if (!(docker && experiment === 'restaurar')) token = await login();
    if (!docker) required('CHAOS_TOKEN');
    if (experiment === 'restaurar') {
      const targets = (process.env.DEMO_CONTAINERS || 'gateway,menu-1,menu-2,ordenes,ordenes-cocina,tiqueteras-1,tiqueteras-2,tiqueteras-3,caja-1,caja-2').split(',').map((s) => s.trim()).filter(Boolean);
      for (const target of targets) {
        // Un contenedor detenido no admite unpause; uno pausado no admite start.
        // Intentar ambos, pero exigir que al menos una operación funcione.
        const errors = [];
        let restored = false;
        for (const op of ['unpause', 'start']) {
          try { await chaosAction(op, target); restored = true; } catch (error) { errors.push(error.message); }
        }
        row(target, restored ? 'restaurado' : errors.join('; '), 'start/unpause', restored);
      }
    } else if (experiment === 'caja-lider') {
      const nodes = (await topology()).services.find((s) => s.service === 'caja')?.instances || [];
      const leaders = nodes.filter((n) => n.healthy && n.role === 'leader');
      if (leaders.length !== 1 || !nodes.some((n) => n.nodeId !== leaders[0].nodeId && n.healthy))
        throw new Error('Precondición: un líder de caja y otro nodo sano');
      const old = leaders[0];
      const targets = jsonEnv('DEMO_CONTAINER_MAP_JSON', {});
      const target = targets[old.nodeId] || old.nodeId;
      const pago = jsonEnv('DEMO_PAGO_JSON', { ordenId: randomUUID(), metodo: 'efectivo', monto: 1, montoRecibido: 1 });
      const paymentToken = await login('CAJERO');
      const pagoKey = key('demo:failover:pago');
      const start = performance.now();
      await disrupt('kill', target);
      // Los dos relojes arrancan al enviar kill, no después de detectar al nuevo líder.
      const measurements = await Promise.allSettled([
        waitFor(async () => {
          const caja = (await topology()).services.find((s) => s.service === 'caja');
          const leadersNow = caja?.instances.filter((n) => n.healthy && n.role === 'leader') || [];
          return leadersNow.length === 1 && leadersNow[0].nodeId !== old.nodeId &&
            Number(leadersNow[0].epoch) > Number(old.epoch) ? { nodo: leadersNow[0].nodeId, ms: performance.now() - start } : false;
        }, 10000),
        waitFor(async () => {
          const r = await request('/pagos', { token: paymentToken, method: 'POST', body: pago,
            headers: { 'Idempotency-Key': pagoKey }, timeout: 800 });
          if (r.status === 201) return { ms: performance.now() - start, pagoId: r.data?.pagoId, epoch: r.data?.epoch };
          if ([400, 401, 403, 404, 409, 422].includes(r.status)) report.pagoError = `HTTP ${r.status}: revisar fixture DEMO_PAGO_JSON`;
          return false;
        }, 10000),
      ]);
      for (const [index, result] of measurements.entries()) {
        const name = index === 0 ? 'Otro nodo es líder (epoch mayor)' : 'POST /pagos responde 201';
        if (result.status === 'fulfilled') {
          row(name, Math.round(result.value.value.ms), '< 5000 ms desde kill', result.value.value.ms < 5000);
          report[index === 0 ? 'lider' : 'pago'] = result.value.value;
        } else row(name, result.reason.message, '< 5000 ms desde kill', false);
      }
    } else if (['tiquetera-replica', 'menu-replica'].includes(experiment)) {
      const wallet = experiment === 'tiquetera-replica' ? process.env.K6_TIQUETERA_ID || (await manifest()).contencionId : null;
      const path = wallet ? `/tiqueteras/${wallet}` : '/comidas';
      const service = wallet ? 'tiqueteras' : 'menu';
      const target = wallet ? 'tiqueteras-2' : 'menu-2';
      const counts = { total: 0, ok: 0, errores5xx: 0, limitadas429: 0, red: 0, otros: 0 };
      let stop = false;
      const traffic = Array.from({ length: 8 }, async () => {
        while (!stop) {
          counts.total++;
          try {
            const r = await request(path, { token, timeout: 2000 });
            if (r.status === 200) counts.ok++;
            else if (r.status >= 500) counts.errores5xx++;
            else if (r.status === 429) counts.limitadas429++;
            else counts.otros++;
          } catch { counts.red++; }
          await sleep(100);
        }
      });
      try {
        await sleep(1000);
        await disrupt('kill', target);
        await sleep(Number(process.env.DEMO_REPLICA_MS || 10000));
        const surviving = (await topology()).services.find((s) => s.service === service)?.instances.some((n) => n.healthy && n.nodeId !== target);
        row('Réplica superviviente sana', Boolean(surviving), 'true', Boolean(surviving));
      } finally { stop = true; await Promise.all(traffic); }
      report.trafico = counts;
      row('Lecturas 200', counts.ok, '> 0', counts.ok > 0);
      row('Respuestas 5xx', counts.errores5xx, '= 0', counts.errores5xx === 0);
      row('Errores de red / otros HTTP', counts.red + counts.otros, '= 0', counts.red + counts.otros === 0);
      row('Rate limit 429 (aparte)', counts.limitadas429, 'informativo', true);
    } else if (experiment === 'cocina-cola') {
      const target = 'ordenes-cocina';
      const order = process.env.DEMO_ORDEN_JSON ? jsonEnv('DEMO_ORDEN_JSON') : (await manifest()).orden;
      const orderToken = await login('MESERO');
      const queue = async () => {
        const n = (await topology()).infra?.rabbitmq?.colaCocina;
        if (!Number.isSafeInteger(n) || n < 0) throw new Error('topology no devuelve colaCocina válida');
        return n;
      };
      const initial = await queue();
      if (initial !== 0) throw new Error('Precondición: colaCocina=0 antes del experimento');
      await disrupt('stop', target);
      const orders = [];
      for (let i = 0; i < 20; i++) {
        const r = await request('/ordenes', { token: orderToken, method: 'POST', body: order, headers: { 'Idempotency-Key': key('demo:cocina') }, timeout: 10000 });
        if (r.status !== 201) throw new Error(`Orden ${i + 1}: HTTP ${r.status}; se esperaban 20 creaciones 201`);
        orders.push(r.data?.id ?? r.data?.ordenId);
      }
      const accumulated = await waitFor(async () => { const n = await queue(); return n >= 20 ? { n } : false; });
      row('Órdenes creadas', orders.length, '= 20', orders.length === 20);
      row('colaCocina con consumidor detenido', accumulated.value.n, '>= 20', accumulated.value.n >= 20);
      const drainStart = performance.now();
      await chaosAction('start', target);
      changed.delete(target);
      await waitFor(async () => (await queue()) === 0, Math.max(1, 30000 - (performance.now() - drainStart)));
      const drainMs = performance.now() - drainStart;
      row('colaCocina tras reanudar', 0, '= 0', true);
      row('Tiempo de drenaje (ms)', Math.round(drainMs), '< 30000 ms desde start', drainMs < 30000);
      report.ordenes = orders;
    }
    report.ok = report.filas.length > 0 && report.filas.every((r) => r.cumple);
  } catch (error) { report.error = error.message; }
  finally {
    for (const [target, restore] of changed) {
      try {
        await chaosAction(restore, target);
        const mapping = jsonEnv('DEMO_CONTAINER_MAP_JSON', {});
        const nodeId = Object.keys(mapping).find((id) => mapping[id] === target) || target;
        const hasMeta = /^(caja|menu|tiqueteras)-/.test(nodeId);
        if (hasMeta) await waitFor(async () => (await topology()).services.some((service) =>
          service.instances.some((node) => node.nodeId === nodeId && node.healthy)), 30000);
        row(`Restauración ${target}`, `${restore}${hasMeta ? '; nodo sano' : ''}`, 'sin error', true);
      }
      catch (error) { report.ok = false; row(`Restauración ${target}`, error.message, 'sin error', false); }
    }
    if (token && experiment !== 'restaurar') {
      try {
        report.invariantes = await api('/ops/invariantes', token);
        const valid = report.invariantes.ok === true &&
          ['tiqueterasNegativas', 'pagosDuplicados', 'ordenesSinPago', 'sagasColgadas']
            .every((field) => report.invariantes[field] === 0);
        row('Invariantes después del experimento', valid, 'ok=true y cuatro contadores en cero', valid);
        report.ok = report.ok && valid;
      } catch (error) { report.ok = false; row('Invariantes después del experimento', error.message, 'consulta disponible', false); }
    }
    console.table(report.filas);
    if (report.error) console.error(report.error);
    await save(`caos-${experiment}`, report);
  }
  return report;
}
if (isMain(import.meta.url)) caos(process.argv[2], process.argv.includes('--docker'))
  .then((r) => { if (!r.ok) process.exitCode = 1; }).catch((error) => { console.error(error.message); process.exitCode = 1; });
