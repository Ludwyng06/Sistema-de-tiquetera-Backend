import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  HttpException,
} from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  IdempotencyKey,
  IdempotencyService,
  MetricsService,
  requestContext,
  requestId,
  measurePhase,
} from '@app/common';
import { Counter, Gauge } from 'prom-client';
import { randomUUID } from 'node:crypto';
import {
  ClienteInput,
  Consumo,
  Orden,
  OrdenInput,
  OrderSnapshot,
  Outbox,
  Pedido,
  SagaPaso,
} from './entities';
import { DefinitiveFailure, DomainClient } from './domain-client';
import { KitchenService } from './kitchen.service';

const money = (value: unknown) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 20000000)
    throw new BadRequestException('Precio inválido');
  return Math.round(number * 100);
};
export const ESTADOS = ['abierta', 'pagada', 'cerrada', 'cancelada'].map(
  (nombre, index) => ({
    id: `00000000-0000-4000-8000-00000000000${index + 1}`,
    nombre,
  }),
);
interface Wallet {
  id: string;
  estado: string;
  price: number;
  saldoInicial?: number;
  total_asignado?: number;
  cliente_id?: string;
}

@Injectable()
export class OrdenesService implements OnModuleInit, OnModuleDestroy {
  private readonly maxInflight = Number(process.env.ORDENES_MAX_INFLIGHT || 4);
  private inflight = 0;
  readonly admissionRejected: Counter;
  readonly activeOrders: Gauge;
  private readonly sagaManager = new AsyncLocalStorage<EntityManager>();
  private get persistence(): Pick<
    EntityManager,
    'getRepository' | 'transaction'
  > {
    return this.sagaManager.getStore() ?? this.db;
  }
  readonly sagas: Counter;
  readonly compensations: Counter;
  private timer: ReturnType<typeof setInterval>;
  private recovering = false;
  constructor(
    private readonly db: DataSource,
    private readonly keys: IdempotencyService,
    private readonly clients: DomainClient,
    private readonly kitchen: KitchenService,
    metrics: MetricsService,
  ) {
    this.admissionRejected = new Counter({
      name: 'ordenes_admision_rechazos_total',
      help: 'Orders rejected before side effects due to capacity',
      registers: [metrics.registry],
    });
    this.activeOrders = new Gauge({
      name: 'ordenes_activas',
      help: 'Accepted order requests in progress',
      registers: [metrics.registry],
    });
    this.sagas = new Counter({
      name: 'saga_total',
      help: 'Terminal saga outcomes',
      labelNames: ['resultado'],
      registers: [metrics.registry],
    });
    this.compensations = new Counter({
      name: 'saga_compensaciones_total',
      help: 'Compensated saga steps',
      registers: [metrics.registry],
    });
  }
  onModuleInit() {
    if (process.env.COCINA_CONSUMER_ENABLED === 'true') return;
    this.timer = setInterval(() => void this.recover(), 5000);
    void this.recover();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async create(input: OrdenInput, key?: string) {
    if (this.inflight >= this.maxInflight) {
      this.admissionRejected.inc();
      throw new HttpException(
        {
          error: 'ORDENES_OCUPADAS',
          message:
            'Capacidad de órdenes ocupada; reintente con la misma Idempotency-Key',
        },
        429,
      );
    }
    this.activeOrders.set(++this.inflight);
    let retained = false;
    const release = () => this.activeOrders.set(--this.inflight);
    try {
      return await this.createAccepted(input, key, (work) => {
        retained = true;
        // A bounded HTTP wait must not free capacity while the saga still runs.
        void work.finally(release).catch(() => undefined);
      });
    } finally {
      if (!retained) release();
    }
  }
  private async createAccepted(
    input: OrdenInput,
    key?: string,
    retain?: (work: Promise<unknown>) => void,
  ) {
    if (key) {
      const previous = await this.db
        .getRepository(IdempotencyKey)
        .findOneBy({ key: `orden:${key}` });
      if (previous) {
        const stored = previous.response as { id: string; estadoSaga?: string };
        if (
          ['CONFIRMADA', 'COMPENSADA', 'CANCELADA'].includes(stored.estadoSaga)
        )
          return previous.response;
        const id = stored.id;
        return this.completeCreation(id, key, retain);
      }
    }
    const id = randomUUID();
    const prepared = await measurePhase('saga_prepare', () =>
      this.prepare(input, id),
    );
    const stored = await this.keys.execute<{ id: string }>(
      `orden:${key || id}`,
      async (manager) => {
        await manager.insert(Orden, {
          id,
          estadoSaga: 'PENDIENTE',
          pagoId: null,
          cancelRequested: false,
          totalCentavos: prepared.total,
          datos: prepared.snapshot,
          requestId: requestId() || id,
        });
        await manager.insert(SagaPaso, {
          orden_id: id,
          paso: 'PENDIENTE',
          estado: 'COMPLETADO',
          intento: 1,
          error: null,
          respuesta: {},
          at: new Date(),
        });
        return { id };
      },
    );
    return this.completeCreation(stored.id, key, retain);
  }
  private async completeCreation(
    id: string,
    key?: string,
    retain?: (work: Promise<unknown>) => void,
  ) {
    // The order and its idempotency key are already committed. Slow sagas can
    // answer with their durable PENDIENTE state before the proxy deadline;
    // they keep their admission slot, and recovery uses the same advisory lock.
    const work = measurePhase('saga_run', () => this.run(id));
    let timer: ReturnType<typeof setTimeout>;
    try {
      const completed = await Promise.race([
        work.then(() => true),
        new Promise<false>((resolve) => {
          timer = setTimeout(() => resolve(false), 900);
        }),
      ]);
      if (!completed) retain?.(work);
    } finally {
      clearTimeout(timer);
    }
    return this.creationResponse(id, key);
  }
  private async creationResponse(id: string, key?: string) {
    const response = await this.findOne(id);
    if (
      key &&
      ['CONFIRMADA', 'COMPENSADA', 'CANCELADA'].includes(response.estadoSaga)
    ) {
      const stored = JSON.parse(JSON.stringify(response)) as object;
      await this.db
        .getRepository(IdempotencyKey)
        .update({ key: `orden:${key}` }, { response: stored });
      return stored;
    }
    return response;
  }
  private async prepare(input: OrdenInput, id: string) {
    if (
      !Array.isArray(input.clientes) ||
      !input.clientes.length ||
      input.clientes.length > 100
    )
      throw new BadRequestException('La orden requiere entre 1 y 100 clientes');
    if (!input.mesaid || !input.meseroid)
      throw new BadRequestException('Mesa y mesero requeridos');
    const config = await this.clients.menu<{
      precio_completo: number;
      porcentaje_bandeja: number;
      porcentaje_sopa: number;
    }>('config-precios-comidas');
    // Public mesa detail expands its orders. Preparation needs only metadata;
    // do not read an ever-growing order history for every new order.
    const mesas = await this.clients.menu<Record<string, unknown>[]>('mesas');
    const mesaData = mesas.find((mesa) => mesa.id === input.mesaid);
    if (!mesaData) throw new BadRequestException('Mesa no encontrada');
    const mesa = {
      id: mesaData.id,
      numero: mesaData.numero,
      capacidad: mesaData.capacidad,
    };
    const mesero = await this.clients.userName(input.meseroid);
    let total = 0;
    const clientes: ClienteInput[] = [];
    const grouped = new Map<string, number>();
    for (const original of input.clientes) {
      const cliente: ClienteInput = { ...original, productosAdicionales: [] };
      if (!cliente.cliente_id && !cliente.nombre_cliente_efectivo)
        throw new BadRequestException('Cliente o nombre requerido');
      let wallet: Wallet | undefined;
      if (cliente.cliente_id) {
        const wallets = await this.clients.tiqueteras<Wallet[]>(
          `tiqueteras/cliente/${encodeURIComponent(cliente.cliente_id)}`,
        );
        wallet = wallets.find(
          (w) =>
            w.estado === 'activa' &&
            (!cliente.tiquetera_id || w.id === cliente.tiquetera_id),
        );
        if (!wallet && (cliente.comida_bandeja_id || cliente.comida_sopa_id))
          throw new BadRequestException('Cliente sin tiquetera activa');
      }
      let completo = Number(config.precio_completo);
      const asignados = Number(
        wallet?.saldoInicial || wallet?.total_asignado || 0,
      );
      if (wallet?.price && asignados > 0)
        completo = Math.round(Number(wallet.price) / asignados);
      const bandeja = Math.round(
        (completo * Number(config.porcentaje_bandeja)) / 100,
      );
      const sopa =
        Number(config.porcentaje_bandeja) + Number(config.porcentaje_sopa) ===
        100
          ? completo - bandeja
          : Math.round((completo * Number(config.porcentaje_sopa)) / 100);
      let subtotal = 0;
      if (cliente.comida_bandeja_id) {
        cliente.comidaBandeja = await this.clients.menu(
          `comidas/${encodeURIComponent(cliente.comida_bandeja_id)}`,
        );
        cliente.precio_bandeja = bandeja;
        if (!wallet) subtotal += money(bandeja);
      }
      if (cliente.comida_sopa_id) {
        cliente.comidaSopa = await this.clients.menu(
          `comidas/${encodeURIComponent(cliente.comida_sopa_id)}`,
        );
        cliente.precio_sopa = sopa;
        if (!wallet) subtotal += money(sopa);
      }
      if (wallet && (cliente.comida_bandeja_id || cliente.comida_sopa_id)) {
        subtotal += money(completo);
        grouped.set(wallet.id, (grouped.get(wallet.id) || 0) + 1);
      }
      if (
        original.productosAdicionales &&
        !Array.isArray(original.productosAdicionales)
      )
        throw new BadRequestException('Productos inválidos');
      for (const item of original.productosAdicionales || []) {
        const cantidad = item.cantidad ?? 1;
        if (!Number.isSafeInteger(cantidad) || cantidad < 1 || cantidad > 1000)
          throw new BadRequestException('Cantidad inválida');
        const producto = await this.clients.menu<{
          id: string;
          nombre: string;
          precio: number;
        }>(`productos/${encodeURIComponent(item.producto_id)}`);
        subtotal += money(producto.precio) * cantidad;
        cliente.productosAdicionales.push({
          producto_id: item.producto_id,
          cantidad,
          producto,
        });
      }
      cliente.total = subtotal / 100;
      clientes.push(cliente);
      total += subtotal;
    }
    if (!Number.isSafeInteger(total) || total > 2000000000)
      throw new BadRequestException('Total fuera de rango');
    const consumos: Consumo[] = [...grouped].map(([tiqueteraId, tickets]) => ({
      tiqueteraId,
      tickets,
      key:
        grouped.size === 1
          ? `orden:${id}:consumo`
          : `orden:${id}:consumo:${tiqueteraId}`,
    }));
    const metodo =
      input.metodo ??
      input.metodo_pago ??
      (consumos.length ? 'tiquetera' : 'efectivo');
    if (!['efectivo', 'tiquetera'].includes(metodo))
      throw new BadRequestException('Método inválido');
    if (input.montoRecibido !== undefined && money(input.montoRecibido) < total)
      throw new BadRequestException('Efectivo insuficiente');
    const snapshot: OrderSnapshot = {
      mesaid: input.mesaid,
      meseroid: input.meseroid,
      clientes,
      consumos,
      mesa,
      mesero,
      metodo,
      montoRecibido: input.montoRecibido ?? total / 100,
    };
    return { total, snapshot };
  }
  private async step(
    order: Orden,
    name: string,
    action: () => Promise<Record<string, unknown>>,
  ) {
    const repo = this.persistence.getRepository(SagaPaso);
    let step = await repo.findOneBy({ orden_id: order.id, paso: name });
    if (step?.estado === 'COMPLETADO') return step.respuesta;
    if (
      step?.estado === 'RECHAZADO' &&
      (name === 'pago' || name.startsWith('consumo:'))
    )
      throw new DefinitiveFailure(step.error || 'Paso rechazado');
    step = await repo.save(
      repo.create({
        ...step,
        orden_id: order.id,
        paso: name,
        estado: 'INICIADO',
        intento: (step?.intento || 0) + 1,
        at: new Date(),
        error: null,
        respuesta: null,
      }),
    );
    try {
      const response = await action();
      await repo.update(step.id, {
        estado: 'COMPLETADO',
        respuesta: response,
        at: new Date(),
      });
      return response;
    } catch (error) {
      await repo.update(step.id, {
        estado: error instanceof DefinitiveFailure ? 'RECHAZADO' : 'ERROR',
        error: error instanceof Error ? error.message : String(error),
        at: new Date(),
      });
      throw error;
    }
  }
  async run(id: string, cancel = false) {
    const runner = this.db.createQueryRunner();
    await measurePhase('saga_connection', () => runner.connect());
    let locked = false;
    try {
      const rows = await runner.query(
        'SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked',
        [`saga:${id}`],
      );
      locked = rows[0].locked;
      if (!locked) {
        if (cancel)
          throw new ConflictException('Saga en proceso; reintente cancelar');
        return;
      }
      // Reuse the connection that owns the session advisory lock. Reserving a
      // second pool connection here deadlocks when all saga sessions are busy.
      await this.sagaManager.run(runner.manager, async () => {
        const order = await this.persistence
          .getRepository(Orden)
          .findOneBy({ id });
        if (!order) throw new NotFoundException('Orden no encontrada');
        if (cancel && order.estadoSaga !== 'CANCELADA') {
          order.cancelRequested = true;
          await this.persistence.getRepository(Orden).save(order);
        }
        await requestContext.run(
          { ...requestContext.getStore(), requestId: order.requestId },
          async () => {
            if (order.estadoSaga === 'PENDIENTE') await this.advance(order);
            if (order.cancelRequested && order.estadoSaga !== 'CANCELADA') {
              order.estadoSaga = 'CANCELANDO';
              await this.persistence.getRepository(Orden).save(order);
            }
            if (['COMPENSANDO', 'CANCELANDO'].includes(order.estadoSaga))
              await this.compensate(order);
          },
        );
      });
    } finally {
      try {
        if (locked)
          await runner.query(
            'SELECT pg_advisory_unlock(hashtextextended($1, 0))',
            [`saga:${id}`],
          );
      } finally {
        await runner.release();
      }
    }
  }
  private async advance(order: Orden) {
    try {
      for (const consumo of order.datos.consumos) {
        await measurePhase('saga_consumir', () =>
          this.step(order, `consumo:${consumo.tiqueteraId}`, () =>
            this.clients.consume(
              consumo.tiqueteraId,
              consumo.tickets,
              order.id,
              consumo.key,
            ),
          ),
        );
      }
      const payment = await measurePhase('saga_pagar', () =>
        this.step(order, 'pago', () =>
          this.clients.caja<Record<string, unknown>>(
            'pagos',
            {
              ordenId: order.id,
              metodo: order.datos.metodo,
              monto: order.totalCentavos / 100,
              montoRecibido: order.datos.montoRecibido,
            },
            `orden:${order.id}:pago`,
          ),
        ),
      );
      if (!payment?.pagoId) throw new Error('Caja no devolvió pagoId');
      order.pagoId = String(payment.pagoId);
      order.estadoSaga = 'CONFIRMADA';
      // State + outbox are atomic. Publish only after the DB transaction commits.
      await measurePhase('saga_outbox', () =>
        this.persistence.transaction(async (manager) => {
          await manager.save(Orden, order);
          await manager.insert(SagaPaso, {
            orden_id: order.id,
            paso: 'CONFIRMADA',
            estado: 'COMPLETADO',
            intento: 1,
            error: null,
            respuesta: { pagoId: order.pagoId },
            at: new Date(),
          });
          await manager.insert(Outbox, {
            id: order.id,
            routingKey: 'orden.confirmada',
            payload: { id: order.id, ordenId: order.id, ...this.view(order) },
            requestId: order.requestId,
            enviado: false,
          });
        }),
      );
      this.sagas.inc({ resultado: 'confirmada' });
    } catch (error) {
      if (!(error instanceof DefinitiveFailure)) throw error;
      order.estadoSaga = 'COMPENSANDO';
      await this.persistence.getRepository(Orden).save(order);
      await this.compensate(order);
    }
  }
  private async compensate(order: Orden) {
    const cancel = order.estadoSaga === 'CANCELANDO' || order.cancelRequested;
    const paid = await this.persistence
      .getRepository(SagaPaso)
      .findOneBy({ orden_id: order.id, paso: 'pago', estado: 'COMPLETADO' });
    if (paid) {
      const pagoId = order.pagoId || String(paid.respuesta.pagoId);
      await this.step(order, 'reembolso', () =>
        this.clients.caja(
          `pagos/${encodeURIComponent(pagoId)}/reembolsar`,
          {},
          `orden:${order.id}:reembolso`,
        ),
      );
    }
    for (const consumo of [...order.datos.consumos].reverse()) {
      const done = await this.persistence.getRepository(SagaPaso).findOneBy({
        orden_id: order.id,
        paso: `consumo:${consumo.tiqueteraId}`,
        estado: 'COMPLETADO',
      });
      if (!done) continue;
      await this.step(order, `devolucion:${consumo.tiqueteraId}`, () =>
        this.clients.restore(
          consumo.tiqueteraId,
          consumo.tickets,
          order.id,
          done.respuesta.movimientoId,
          `orden:${order.id}:devolucion:${consumo.tiqueteraId}`,
        ),
      );
    }
    order.estadoSaga = cancel ? 'CANCELADA' : 'COMPENSADA';
    order.cancelRequested = false;
    await this.persistence.transaction(async (manager) => {
      await manager.save(Orden, order);
      await manager.insert(SagaPaso, {
        orden_id: order.id,
        paso: order.estadoSaga,
        estado: 'COMPLETADO',
        intento: 1,
        error: null,
        respuesta: {},
        at: new Date(),
      });
    });
    this.compensations.inc();
    this.sagas.inc({ resultado: order.estadoSaga.toLowerCase() });
  }
  async recover() {
    if (this.recovering) return;
    this.recovering = true;
    try {
      const orders = await this.db.getRepository(Orden).find({
        where: [
          { estadoSaga: In(['PENDIENTE', 'COMPENSANDO', 'CANCELANDO']) },
          { cancelRequested: true },
        ],
        order: { created_at: 'ASC' },
        take: 100,
      });
      for (const order of orders)
        await this.run(order.id).catch(() => undefined);
    } catch {
      /* Startup dependencies may be temporarily unavailable. */
    } finally {
      this.recovering = false;
    }
  }
  view(order: Orden, clienteId?: string) {
    const stateName =
      order.estadoSaga === 'CONFIRMADA'
        ? 'pagada'
        : ['CANCELADA', 'COMPENSADA'].includes(order.estadoSaga)
          ? 'cancelada'
          : 'abierta';
    const estado = ESTADOS.find(
      (e) =>
        e.nombre ===
        (['CANCELADA', 'COMPENSADA'].includes(order.estadoSaga)
          ? 'cancelada'
          : order.datos.estadoNombre || stateName),
    );
    const {
      consumos: _consumos,
      montoRecibido: _montoRecibido,
      ...datos
    } = order.datos;
    return {
      ...datos,
      id: order.id,
      total: order.totalCentavos / 100,
      estadoSaga: order.estadoSaga,
      pagoId: order.pagoId,
      estado,
      estadoOrden: estado,
      estado_orden_id: estado.id,
      clientes: clienteId
        ? order.datos.clientes.filter((c) => c.cliente_id === clienteId)
        : order.datos.clientes,
      created_at: order.created_at,
      updated_at: order.updated_at,
    };
  }
  async findOne(id: string, clienteId?: string) {
    const order = await this.db.getRepository(Orden).findOneBy({ id });
    if (
      !order ||
      (clienteId &&
        !order.datos.clientes.some((c) => c.cliente_id === clienteId))
    )
      throw new NotFoundException('Orden no encontrada');
    return this.view(order, clienteId);
  }
  async projection(mesaId?: string, estado?: string) {
    const orders = await this.db
      .getRepository(Orden)
      .find({ order: { created_at: 'DESC' } });
    return orders
      .filter(
        (order) =>
          (!mesaId || order.datos.mesaid === mesaId) &&
          (!estado ||
            order.estadoSaga === estado ||
            this.view(order).estado.nombre === estado),
      )
      .map((order) => ({
        id: order.id,
        mesaid: order.datos.mesaid,
        mesaId: order.datos.mesaid,
        mesa_id: order.datos.mesaid,
        total: order.totalCentavos / 100,
        estado: this.view(order).estado,
        estadoSaga: order.estadoSaga,
        mesero: order.datos.mesero || {
          id: order.datos.meseroid,
          nombre: order.datos.meseroid,
        },
      }));
  }
  async list(
    clienteId?: string,
    field?: 'mesaid' | 'meseroid',
    value?: string,
  ) {
    const orders = await this.db
      .getRepository(Orden)
      .find({ order: { created_at: 'DESC' } });
    return orders
      .filter(
        (o) =>
          (!clienteId ||
            o.datos.clientes.some((c) => c.cliente_id === clienteId)) &&
          (!field || o.datos[field] === value),
      )
      .map((o) => this.view(o, clienteId));
  }
  async cancel(id: string) {
    await this.run(id, true);
    return this.findOne(id);
  }
  async state(id: string, estadoid: string) {
    const estado = ESTADOS.find((e) => e.id === estadoid);
    if (!estado) throw new BadRequestException('Estado inválido');
    if (estado.nombre === 'cancelada') return this.cancel(id);
    const order = await this.db.getRepository(Orden).findOneBy({ id });
    if (!order) throw new NotFoundException('Orden no encontrada');
    if (order.estadoSaga !== 'CONFIRMADA')
      throw new ConflictException('Saga sin confirmar');
    order.datos.estadoNombre = estado.nombre;
    await this.db.getRepository(Orden).save(order);
    return this.view(order);
  }
  async top(limit = 5) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)
      throw new BadRequestException('Límite inválido');
    const orders = await this.db
      .getRepository(Orden)
      .findBy({ estadoSaga: 'CONFIRMADA' });
    const totals = new Map<
      string,
      { producto_id: string; nombre: string; total_vendidos: number }
    >();
    for (const order of orders)
      for (const c of order.datos.clientes)
        for (const item of c.productosAdicionales || []) {
          const row = totals.get(item.producto_id) || {
            producto_id: item.producto_id,
            nombre: item.producto.nombre,
            total_vendidos: 0,
          };
          row.total_vendidos += item.cantidad;
          totals.set(item.producto_id, row);
        }
    return [...totals.values()]
      .sort((a, b) => b.total_vendidos - a.total_vendidos)
      .slice(0, limit);
  }
  async invariants() {
    const [row] = await this.db
      .query(`SELECT count(*) FILTER (WHERE "estadoSaga" = 'CONFIRMADA' AND "pagoId" IS NULL)::int AS "ordenesSinPago",
      count(*) FILTER (WHERE "estadoSaga" IN ('PENDIENTE', 'COMPENSANDO', 'CANCELANDO') AND created_at < now() - interval '60 seconds')::int AS "sagasColgadas" FROM ordenes`);
    return {
      ...row,
      outboxPendiente: await this.db
        .getRepository(Outbox)
        .countBy({ enviado: false }),
    };
  }
  async createPedido(body: Record<string, unknown>, key?: string) {
    const order = await this.db
      .getRepository(Orden)
      .findOneBy({ id: String(body.ordenId) });
    if (!order) throw new NotFoundException('Orden no encontrada');
    const client = order.datos.clientes.find(
      (c) => c.cliente_id === body.clienteId,
    );
    if (!client) throw new BadRequestException('Cliente fuera de la orden');
    return this.keys.execute(
      `pedido:${key || randomUUID()}`,
      async (manager) => {
        const pedido = await manager.save(Pedido, {
          id: randomUUID(),
          orden_id: order.id,
          cliente_id: String(body.clienteId),
          metodo_pago: String(order.datos.metodo),
          estado_pago:
            order.pagoId && order.estadoSaga === 'CONFIRMADA'
              ? 'pagado'
              : 'pendiente',
          totalCentavos: money(client.total),
          datos: { observaciones: String(body.observaciones || '') },
        });
        return this.pedidoView(pedido, order);
      },
    );
  }
  private pedidoView(pedido: Pedido, order?: Orden) {
    return {
      ...pedido.datos,
      ...pedido,
      total: pedido.totalCentavos / 100,
      orden: order ? this.view(order) : { id: pedido.orden_id },
      cliente: { id: pedido.cliente_id },
    };
  }
  async pedidos(field?: 'orden_id' | 'cliente_id', value?: string) {
    return (
      await this.db.getRepository(Pedido).find({
        where: field ? { [field]: value } : {},
        order: { created_at: 'DESC' },
      })
    ).map((p) => this.pedidoView(p));
  }
  async pedido(id: string) {
    const pedido = await this.db.getRepository(Pedido).findOneBy({ id });
    if (!pedido) throw new NotFoundException('Pedido no encontrado');
    return this.pedidoView(pedido);
  }
  async updatePedido(id: string, body: Record<string, unknown>) {
    const pedido = await this.db.getRepository(Pedido).findOneBy({ id });
    if (!pedido) throw new NotFoundException('Pedido no encontrado');
    if (
      ['ordenId', 'clienteId', 'metodoPago', 'total', 'productos'].some(
        (k) => body[k] !== undefined,
      )
    )
      throw new ConflictException(
        'No se puede cambiar el importe de una orden con saga',
      );
    if (body.observaciones !== undefined)
      pedido.datos.observaciones = String(body.observaciones);
    return this.pedidoView(await this.db.getRepository(Pedido).save(pedido));
  }
  async deletePedido(id: string) {
    const pedido = await this.pedido(id);
    await this.cancel(pedido.orden_id);
    await this.db.getRepository(Pedido).delete(id);
    return pedido;
  }
}
