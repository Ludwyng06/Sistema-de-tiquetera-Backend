import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { fileURLToPath } from 'node:url';
import { sembrar } from './sembrar.mjs';
import { caos } from './caos.mjs';
import { invariantes } from './invariantes.mjs';
import { api, login, run, save, required } from './lib.mjs';

const pause = process.argv.includes('--pausa');
const docker = process.argv.includes('--docker');
const steps = [];
const backend = fileURLToPath(new URL('../../', import.meta.url));
async function narrate(text) {
  console.log(`\n${text}\n`);
  if (pause) {
    const rl = createInterface({ input: stdin, output: stdout });
    try { await rl.question('Pulse Enter para continuar… '); } finally { rl.close(); }
  }
}
async function main() {
  if (!docker) required('CHAOS_TOKEN');
  await narrate('1. Sembramos datos dedicados a la demostración. Repetir la siembra no restaura saldos gastados.');
  const seed = await sembrar();
  steps.push({ paso: 'sembrar', ok: true });
  await narrate('2. Observamos los cinco servicios, sus réplicas, el líder de caja y la cola de cocina.');
  const topology = await api('/ops/topology', await login());
  console.table(topology.services.flatMap((s) => s.instances.map((n) => ({ servicio: s.service, nodo: n.nodeId, sano: n.healthy, rol: n.role, epoch: n.epoch }))));
  steps.push({ paso: 'topologia', ok: true });
  await narrate('3. Mil usuarios intentan gastar una tiquetera de cincuenta tickets: deben entrar cincuenta y rechazarse novecientos cincuenta.');
  await run(process.env.K6_BIN || 'k6', ['run', 'infra/demo/k6/contencion-tiquetera.js'], { cwd: backend,
    env: { ...process.env, K6_CONTENCION_ID: seed.contencionId, DEMO_RUN_ID: `${Date.now()}` } });
  steps.push({ paso: 'contencion', ok: true });
  await narrate('4. Matamos el líder de caja: otro nodo debe asumir y aceptar un pago en menos de cinco segundos.');
  const failover = await caos('caja-lider', docker);
  steps.push({ paso: 'caja-lider', ok: failover.ok });
  if (!failover.ok) throw new Error('No se cumple el criterio de failover; revisar el resultado antes de continuar');
  await narrate('5. Detenemos solo el consumidor de cocina: veinte órdenes esperan; al reanudar, la cola se vacía.');
  const queue = await caos('cocina-cola', docker);
  steps.push({ paso: 'cocina-cola', ok: queue.ok });
  if (!queue.ok) throw new Error('No se cumple la demostración de cola durable');
  await narrate('6. Verificamos correctitud: saldos no negativos, pagos sin duplicar y conservación de tickets por API.');
  const integrity = await invariantes();
  steps.push({ paso: 'invariantes', ok: integrity.ok });
  if (!integrity.ok) throw new Error('Fallaron las invariantes');
}
try { await main(); }
catch (error) { console.error(error.message); steps.push({ paso: 'error', ok: false, error: error.message }); process.exitCode = 1; }
finally { console.table(steps); await save('demo', { fecha: new Date().toISOString(), ok: steps.length === 6 && steps.every((s) => s.ok), pasos: steps }); }
