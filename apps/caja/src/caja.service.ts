import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import { DataSource, EntityManager, MoreThan } from 'typeorm';
import { HttpClient, IdempotencyKey, MetricsService } from '@app/common';
import { Counter, Gauge } from 'prom-client';
import { createHash, randomUUID } from 'node:crypto';
import { CajaLog, CajaState, Cierre, Operacion, Pago } from './entities';
import { LeaseService } from './lease.service';

export interface PagoInput {
  ordenId?: string;
  pedido_id?: string;
  metodo?: string;
  metodo_pago?: string;
  monto: number;
  montoRecibido?: number;
  monto_efectivo?: number;
  tiquetera_id?: string;
}
export function cents(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 20000000
  )
    throw new BadRequestException('Monto inválido');
  return Math.round(value * 100);
}
export function fingerprint(rows: CajaLog[]) {
  // JSONB sorts object keys; canonicalize recursively to compare local and HTTP logs.
  const canonical = (value: unknown): unknown =>
    value instanceof Date
      ? value.toISOString()
      : Array.isArray(value)
        ? value.map(canonical)
        : value && typeof value === 'object'
          ? Object.fromEntries(
              Object.entries(value)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([k, v]) => [k, canonical(v)]),
            )
          : value;
  return createHash('sha256')
    .update(
      JSON.stringify(
        canonical(rows.map(({ seq, operacion }) => ({ seq, operacion }))),
      ),
    )
    .digest('hex');
}
@Injectable()
export class CajaService implements OnModuleDestroy {
  readonly degraded: Gauge;
  readonly payments: Counter;
  private timer: ReturnType<typeof setInterval>;
  private syncing = false;
  // Logs are immutable and append-only. Once a prefix has been compared and
  // replicated, compare its last entry plus the new suffix on the next tick.
  private syncCheckpoint = 0;
  private replicationTail: Promise<unknown> = Promise.resolve();
  private tail: Promise<unknown> = Promise.resolve();
  constructor(
    private readonly db: DataSource,
    private readonly lease: LeaseService,
    private readonly http: HttpClient,
    metrics: MetricsService,
  ) {
    this.degraded = new Gauge({
      name: 'caja_replicacion_degradada',
      help: 'Peer replication unavailable',
      registers: [metrics.registry],
    });
    this.payments = new Counter({
      name: 'caja_pagos_total',
      help: 'Payment outcomes',
      labelNames: ['resultado'],
      registers: [metrics.registry],
    });
    this.degraded.set(0);
    this.lease.setPreparation(() => this.catchUp());
    this.timer = setInterval(() => {
      if (this.lease.isLeader && !this.syncing) void this.synchronizePeer();
    }, 1000);
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  private peer(path: string) {
    return `${process.env.CAJA_PEER_URL.replace(/\/$/, '')}/api/internal/${path}`;
  }
  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const next = this.tail.then(work, work);
    this.tail = next.catch(() => undefined);
    return next;
  }
  private async lock(manager: EntityManager) {
    await manager.query('SELECT pg_advisory_xact_lock(271828)');
  }
  async log(desde = 0) {
    if (!Number.isSafeInteger(desde) || desde < 0)
      throw new BadRequestException('seq inválido');
    return this.db
      .getRepository(CajaLog)
      .find({ where: { seq: MoreThan(desde) }, order: { seq: 'ASC' } });
  }
  async replicate(entry: CajaLog, historical = false) {
    if (
      !Number.isSafeInteger(entry?.epoch) ||
      entry.epoch < 1 ||
      !Number.isSafeInteger(entry.seq) ||
      entry.seq < 1 ||
      !entry.operacion?.key ||
      !['pago', 'reembolso', 'cierre'].includes(entry.operacion.tipo)
    )
      throw new BadRequestException('Entrada de replicación inválida');
    await this.db.transaction(async (manager) => {
      await this.lock(manager);
      const state = await manager.findOneBy(CajaState, { id: 1 });
      if (
        !historical &&
        entry.epoch < Math.max(state?.epoch ?? 0, this.lease.epoch)
      )
        throw new ConflictException('EPOCH_ANTIGUO');
      await manager.save(CajaState, {
        id: 1,
        epoch: Math.max(state?.epoch ?? 0, entry.epoch),
      });
      const existing = await manager.findOneBy(CajaLog, { seq: entry.seq });
      if (existing) {
        if (fingerprint([existing]) !== fingerprint([entry]))
          throw new ConflictException('LOG_DIVERGENTE');
        return;
      }
      const [last] = await manager.find(CajaLog, {
        order: { seq: 'DESC' },
        take: 1,
      });
      if (entry.seq !== (last?.seq ?? 0) + 1)
        throw new ConflictException('SEQ_FALTANTE');
      await this.apply(manager, entry.operacion);
      await manager.insert(CajaLog, entry);
      await manager.save(CajaState, {
        id: 1,
        epoch: Math.max(state?.epoch ?? 0, entry.epoch),
      });
    });
    this.lease.observeEpoch(entry.epoch);
    return { seq: entry.seq, epoch: entry.epoch };
  }
  private async apply(manager: EntityManager, operation: Operacion) {
    if (operation.pago) await manager.save(Pago, operation.pago);
    if (operation.cierre) await manager.save(Cierre, operation.cierre);
    const old = await manager.findOneBy(IdempotencyKey, { key: operation.key });
    if (
      old &&
      fingerprint([
        {
          seq: 1,
          epoch: 1,
          operacion: {
            ...operation,
            response: old.response as Record<string, unknown>,
          },
        },
      ]) !== fingerprint([{ seq: 1, epoch: 1, operacion: operation }])
    )
      throw new ConflictException('IDEMPOTENCIA_DIVERGENTE');
    if (!old)
      await manager.insert(IdempotencyKey, {
        key: operation.key,
        response: operation.response,
      });
  }
  async catchUp() {
    this.syncCheckpoint = 0;
    let remote: CajaLog[];
    try {
      remote = await this.http.request<CajaLog[]>(this.peer('log?desde=0'), {
        internal: true,
        retries: 0,
        timeoutMs: 500,
      });
    } catch {
      this.degraded.set(1);
      return;
    }
    const local = await this.log();
    const overlap = Math.min(local.length, remote.length);
    if (
      fingerprint(local.slice(0, overlap)) !==
      fingerprint(remote.slice(0, overlap))
    )
      throw new ConflictException('LOG_DIVERGENTE');
    const lastSeq = local[local.length - 1]?.seq ?? 0;
    const missing =
      remote.length > local.length
        ? await this.http.request<CajaLog[]>(
            this.peer(`log?desde=${lastSeq}`),
            { internal: true, retries: 0, timeoutMs: 500 },
          )
        : [];
    for (const entry of missing) await this.replicate(entry, true);
    const state = await this.db.getRepository(CajaState).findOneBy({ id: 1 });
    if ((state?.epoch ?? 0) > this.lease.epoch)
      throw new ConflictException('EPOCH_ANTIGUO');
    this.degraded.set(0);
  }
  synchronizePeer(): Promise<void> {
    const next = this.replicationTail.then(() => this.syncPeerOnce());
    this.replicationTail = next.catch(() => undefined);
    return next;
  }
  private replicateCommitted(entry: CajaLog): Promise<void> {
    const next = this.replicationTail.then(async () => {
      this.syncing = true;
      try {
        await this.lease.assertWritable(entry.epoch);
        const response = await this.http.requestRaw(this.peer('replicar'), {
          method: 'POST',
          body: entry,
          internal: true,
          retries: 0,
          timeoutMs: 500,
        });
        if (response.status === 409) {
          const detail = (await response.json()) as { message?: string };
          if (
            detail.message === 'EPOCH_ANTIGUO' ||
            detail.message === 'LOG_DIVERGENTE'
          ) {
            this.lease.stepDown(
              `replicacion: peer respondio 409 ${detail.message}`,
            );
            this.degraded.set(1);
            return;
          }
          // The peer may need preceding entries, or may have observed a higher epoch.
          await this.syncPeerOnce();
        } else if (!response.ok) {
          this.degraded.set(1);
        } else this.degraded.set(0);
      } catch {
        this.degraded.set(1);
      } finally {
        this.syncing = false;
      }
    });
    this.replicationTail = next.catch(() => undefined);
    return next;
  }
  private async syncPeerOnce() {
    this.syncing = true;
    try {
      const since = Math.max(0, this.syncCheckpoint - 1);
      const remote = await this.http.request<CajaLog[]>(
        this.peer(`log?desde=${since}`),
        { internal: true, retries: 0, timeoutMs: 500 },
      );
      const local = await this.log(since);
      if (
        this.syncCheckpoint > 0 &&
        (remote[0]?.seq !== this.syncCheckpoint ||
          local[0]?.seq !== this.syncCheckpoint)
      ) {
        // A replaced/lagging peer must receive the missing prefix, rather
        // than repeatedly rejecting a suffix with SEQ_FALTANTE.
        this.syncCheckpoint = 0;
        await this.syncPeerOnce();
        return;
      }
      const overlap = Math.min(local.length, remote.length);
      if (
        remote.length > local.length ||
        fingerprint(local.slice(0, overlap)) !==
          fingerprint(remote.slice(0, overlap))
      ) {
        this.lease.stepDown(
          remote.length > local.length
            ? 'replicacion: log del peer mas largo que el local'
            : 'replicacion: fingerprint divergente con el peer',
        );
        throw new ConflictException('LOG_DIVERGENTE');
      }
      for (const entry of local.slice(remote.length)) {
        await this.lease.assertWritable();
        await this.http.request(this.peer('replicar'), {
          method: 'POST',
          body: { ...entry, epoch: this.lease.epoch },
          internal: true,
          retries: 0,
          timeoutMs: 500,
        });
      }
      this.syncCheckpoint = local[local.length - 1]?.seq ?? 0;
      this.degraded.set(0);
    } catch {
      this.syncCheckpoint = 0;
      this.degraded.set(1);
    } finally {
      this.syncing = false;
    }
  }
  private async write(
    key: string,
    make: (manager: EntityManager) => Promise<
      Omit<Operacion, 'key' | 'response'> & {
        response: Record<string, unknown>;
      }
    >,
  ) {
    if (!key?.trim() || key.length > 220)
      throw new BadRequestException(
        'Idempotency-Key requerida (máximo 220 caracteres)',
      );
    return this.serialize(async () => {
      const epoch = this.lease.epoch;
      await this.lease.assertWritable(epoch);
      let entry: CajaLog;
      const response = await this.db.transaction(async (manager) => {
        await this.lock(manager);
        await this.lease.assertWritable(epoch);
        const previous = await manager.findOneBy(IdempotencyKey, { key });
        if (previous) return previous.response;
        const state = await manager.findOneBy(CajaState, { id: 1 });
        if ((state?.epoch ?? 0) > epoch)
          throw new ConflictException('EPOCH_ANTIGUO');
        const [last] = await manager.find(CajaLog, {
          order: { seq: 'DESC' },
          take: 1,
        });
        const seq = (last?.seq ?? 0) + 1;
        const operation = await make(manager);
        const response = JSON.parse(
          JSON.stringify({ ...operation.response, epoch, seq }),
        ) as Record<string, unknown>;
        entry = { epoch, seq, operacion: { ...operation, key, response } };
        await this.apply(manager, entry.operacion);
        await manager.insert(CajaLog, entry);
        await manager.save(CajaState, { id: 1, epoch });
        // Check admission again after SQL/network waits, immediately before commit.
        await this.lease.assertWritable(epoch);
        return response;
      });
      // Retry responses also wait for synchronization of their committed log entry.
      if (entry) await this.replicateCommitted(entry);
      else await this.synchronizePeer();
      await this.lease.assertWritable(epoch);
      return response;
    });
  }
  async pay(input: PagoInput, key: string) {
    try {
      const result = await this.write(`pago:${key || ''}`, async (manager) => {
        if (!key) throw new BadRequestException('Idempotency-Key requerida');
        const metodo = input.metodo ?? input.metodo_pago;
        if (!['efectivo', 'tiquetera'].includes(metodo))
          throw new BadRequestException('Método inválido');
        let ordenId = input.ordenId;
        const base = (process.env.ORDENES_URL || 'http://ordenes:3000').replace(
          /\/$/,
          '',
        );
        const path = ordenId
          ? `ordenes/${encodeURIComponent(ordenId)}`
          : `pedidos/${encodeURIComponent(input.pedido_id || '')}`;
        const order = await this.http.request<{
          id: string;
          orden_id?: string;
          total: number;
        }>(`${base}/api/internal/${path}`, { internal: true });
        ordenId = ordenId ?? order.orden_id ?? order.id;
        const total = cents(Number(order.total));
        if (cents(input.monto) !== total)
          throw new BadRequestException(
            'El monto debe coincidir con el total del pedido',
          );
        const received =
          input.montoRecibido ?? input.monto_efectivo ?? total / 100;
        if (metodo === 'efectivo' && cents(received) < total)
          throw new BadRequestException('Efectivo insuficiente');
        if (await manager.findOneBy(Pago, { ordenId, estado: 'COMPLETADO' }))
          throw new ConflictException('ORDEN_YA_PAGADA');
        const pago: Pago = {
          id: randomUUID(),
          ordenId,
          metodo,
          montoCentavos: total,
          vueltoCentavos: metodo === 'efectivo' ? cents(received) - total : 0,
          estado: 'COMPLETADO',
          fecha: new Date(),
          datos: {
            pedido_id: input.pedido_id ?? null,
            tiquetera_id: input.tiquetera_id ?? null,
          },
        };
        return { tipo: 'pago', pago, response: this.paymentView(pago) };
      });
      this.payments.inc({ resultado: 'completado' });
      return result;
    } catch (error) {
      this.payments.inc({ resultado: 'error' });
      throw error;
    }
  }
  paymentView(pago: Pago): Record<string, unknown> {
    return {
      id: pago.id,
      pagoId: pago.id,
      ordenId: pago.ordenId,
      monto: pago.montoCentavos / 100,
      vuelto: pago.vueltoCentavos / 100,
      metodo: pago.metodo,
      metodo_pago: pago.metodo,
      estado: pago.estado === 'COMPLETADO' ? 'completado' : 'cancelado',
      estado_pago: pago.estado === 'COMPLETADO' ? 'pagado' : 'pendiente',
      fecha_creacion: pago.fecha,
      ...pago.datos,
      pedido: { id: pago.datos.pedido_id ?? pago.ordenId },
    };
  }
  refund(id: string, key: string) {
    return this.write(`reembolso:${key || id}`, async (manager) => {
      const pago = await manager.findOneBy(Pago, { id });
      if (!pago) throw new NotFoundException('Pago no encontrado');
      pago.estado = 'REEMBOLSADO';
      return { tipo: 'reembolso', pago, response: this.paymentView(pago) };
    });
  }
  async list(fecha?: string, pedidoId?: string) {
    const qb = this.db.getRepository(Pago).createQueryBuilder('p');
    if (fecha) {
      this.day(fecha);
      qb.andWhere('p.fecha >= :start AND p.fecha < :end', {
        start: `${fecha}T00:00:00-05:00`,
        end: new Date(new Date(`${fecha}T00:00:00-05:00`).getTime() + 86400000),
      });
    }
    if (pedidoId)
      qb.andWhere('(p."ordenId" = :id OR p.datos->>\'pedido_id\' = :id)', {
        id: pedidoId,
      });
    return (await qb.orderBy('p.fecha', 'DESC').getMany()).map((p) =>
      this.paymentView(p),
    );
  }
  private day(fecha: string) {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(fecha) ||
      Number.isNaN(Date.parse(fecha)) ||
      new Date(fecha).toISOString().slice(0, 10) !== fecha
    )
      throw new BadRequestException('Fecha inválida');
  }
  async summary(
    fecha = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10),
  ) {
    this.day(fecha);
    const pagos = await this.list(fecha);
    const completed = pagos.filter((p) => p.estado === 'completado');
    return {
      fecha,
      cantidadPagos: completed.length,
      total:
        completed.reduce(
          (sum, p) => sum + Math.round(Number(p.monto) * 100),
          0,
        ) / 100,
      totalEfectivo:
        completed
          .filter((p) => p.metodo === 'efectivo')
          .reduce((sum, p) => sum + Math.round(Number(p.monto) * 100), 0) / 100,
      totalTiquetera:
        completed
          .filter((p) => p.metodo === 'tiquetera')
          .reduce((sum, p) => sum + Math.round(Number(p.monto) * 100), 0) / 100,
    };
  }
  close(
    fecha = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10),
    key?: string,
  ) {
    return this.write(`cierre:${key || fecha}`, async () => {
      const resumen = await this.summary(fecha);
      return {
        tipo: 'cierre',
        cierre: { fecha: String(resumen.fecha), resumen },
        response: resumen,
      };
    });
  }
  async invariants() {
    const duplicate = await this.db.query(
      'SELECT count(*)::int AS n FROM (SELECT "ordenId" FROM pagos WHERE estado = $1 GROUP BY "ordenId" HAVING count(*) > 1) d',
      ['COMPLETADO'],
    );
    const local = await this.log();
    let peerFingerprint: string | null = null;
    try {
      peerFingerprint = fingerprint(
        await this.http.request<CajaLog[]>(this.peer('log?desde=0'), {
          internal: true,
          retries: 0,
        }),
      );
    } catch {
      /* unknown peer is explicit */
    }
    const propio = fingerprint(local);
    return {
      pagosDuplicados: duplicate[0].n,
      divergenciaReplica:
        peerFingerprint === null ? null : propio !== peerFingerprint,
      fingerprint: propio,
      peerFingerprint,
    };
  }
}
