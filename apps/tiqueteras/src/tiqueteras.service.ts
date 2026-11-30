import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  DataSource,
  EntityManager,
  In,
  Like,
  Repository,
} from 'typeorm';
import {
  HttpClient,
  IdempotencyKey,
  IdempotencyService,
  measurePhase,
} from '@app/common';
import { randomUUID } from 'crypto';
import { Tiquetera } from './entities/tiquetera.entity';
import {
  MovimientoTiquetera,
  TipoMovimiento,
} from './entities/movimiento-tiquetera.entity';
import { CreateTiqueteraDto } from './dto/create-tiquetera.dto';
import { UpdateTiqueteraDto } from './dto/update-tiquetera.dto';
import { TiqueteraLock } from './tiquetera-lock';

export interface MovimientoInput {
  tickets?: number;
  monto?: number;
  ordenId?: string;
  pedido_id?: string;
  movimientoOrigenId?: string;
  usuario_id?: string;
  descripcion?: string;
}
export interface MovimientoResponse {
  tiqueteraId: string;
  saldoAnterior: number;
  saldoNuevo: number;
  fencingToken: string;
  movimientoId: string;
}
type Cliente = { id: string; nombre: string; pin?: string; rol?: string };

@Injectable()
export class TiqueterasService {
  private replayBatch?: Map<
    string,
    {
      resolve: (response: MovimientoResponse | undefined) => void;
      reject: (error: unknown) => void;
    }[]
  >;
  private readonly exhaustedReplays = new Map<
    string,
    {
      version: number;
      until: number;
      responses: Promise<Map<string, MovimientoResponse> | undefined>;
    }
  >();
  // Coalesce concurrent observations without retaining a stale balance cache.
  private readonly balanceReads = new Map<
    string,
    Promise<Pick<Tiquetera, 'id' | 'saldoDisponible' | 'version'> | null>
  >();
  constructor(
    @InjectRepository(Tiquetera)
    private readonly repository: Repository<Tiquetera>,
    private readonly db: DataSource,
    private readonly http: HttpClient,
    private readonly idempotency: IdempotencyService,
    private readonly lock: TiqueteraLock,
  ) {}
  private get gateway() {
    return process.env.GATEWAY_URL || 'http://gateway:3000';
  }
  private async hydrate(t: Tiquetera) {
    return t;
  }
  async findAll() {
    return Promise.all(
      (await this.repository.find()).map((t) => this.hydrate(t)),
    );
  }
  async findOne(id: string) {
    const t = await this.repository.findOneBy({ id });
    if (!t) throw new NotFoundException(`Tiquetera con ID ${id} no encontrada`);
    return this.hydrate(t);
  }
  async findByCliente(cliente_id: string) {
    return Promise.all(
      (await this.repository.findBy({ cliente_id })).map((t) =>
        this.hydrate(t),
      ),
    );
  }
  async buscarPorTermino(termino: string) {
    if (!termino?.trim()) return [];
    const term = termino.trim();
    return this.repository
      .createQueryBuilder('t')
      .where("(t.cliente->>'nombre' ILIKE :term OR t.cliente->>'pin' = :pin)", {
        term: `%${term}%`,
        pin: term,
      })
      .getMany();
  }
  async findByFecha(fecha: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return [];
    return Promise.all(
      (
        await this.repository.findBy({
          fechaCreacion: Between(
            new Date(`${fecha}T00:00:00-05:00`),
            new Date(`${fecha}T23:59:59.999-05:00`),
          ),
        })
      ).map((t) => this.hydrate(t)),
    );
  }
  private positive(n: number) {
    if (!Number.isSafeInteger(n) || n <= 0 || n > 2147483647)
      throw new BadRequestException('El monto debe ser positivo');
  }
  private write<T>(
    scope: string,
    key: string | undefined,
    operation: (manager: EntityManager) => Promise<T>,
  ) {
    return key
      ? this.idempotency.execute(`tiqueteras:${scope}:${key}`, operation)
      : this.db.transaction(operation);
  }
  async create(dto: CreateTiqueteraDto, key?: string) {
    const cliente = await this.http.request<
      Cliente & { contrasena?: string; password?: string }
    >(`${this.gateway}/api/users/${encodeURIComponent(dto.cliente_id)}`);
    if (!cliente) throw new NotFoundException('Cliente no encontrado');
    delete cliente.contrasena;
    delete cliente.password;
    const saldo = dto.saldoInicial ?? 30;
    this.positive(saldo);
    const price = dto.price ?? 225000;
    if (!Number.isFinite(price) || price <= 0)
      throw new BadRequestException('El precio debe ser positivo');
    const t = await this.write('crear', key, async (manager) => {
      const saved = await manager.save(
        Tiquetera,
        manager.create(Tiquetera, {
          cliente_id: cliente.id,
          cliente,
          saldoInicial: saldo,
          saldoDisponible: saldo,
          total_asignado: saldo,
          usados: 0,
          pendientes: 0,
          activo: dto.activa ?? true,
          estado: dto.activa === false ? 'inactiva' : 'activa',
          price,
          fechaVencimiento: dto.fechaVencimiento,
        }),
      );
      await manager.save(
        MovimientoTiquetera,
        manager.create(MovimientoTiquetera, {
          tiquetera_id: saved.id,
          tiquetera: saved,
          tipo: TipoMovimiento.CARGA,
          monto: saldo,
          saldoAnterior: 0,
          saldoNuevo: saldo,
          descripcion: 'Carga inicial de tiquetera',
        }),
      );
      return saved;
    });
    return this.hydrate(t);
  }
  async update(id: string, dto: UpdateTiqueteraDto, key?: string) {
    const cliente = dto.cliente_id
      ? await this.http.request<
          Cliente & { contrasena?: string; password?: string }
        >(`${this.gateway}/api/users/${encodeURIComponent(dto.cliente_id)}`)
      : undefined;
    if (cliente) {
      delete cliente.contrasena;
      delete cliente.password;
    }
    // Balance changes must go through the ledger; editing the initial balance breaks invariants.
    return this.lock.run(id, (token) =>
      this.write(`actualizar:${id}`, key, async (manager) => {
        const t = await manager.findOne(Tiquetera, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!t) throw new NotFoundException('Tiquetera no encontrada');
        if (
          dto.saldoInicial !== undefined &&
          dto.saldoInicial !== t.saldoInicial
        )
          throw new BadRequestException('Use cargar para modificar el saldo');
        if (BigInt(t.lastFencingToken) >= BigInt(token)) {
          this.lock.fencingRechazos.inc();
          throw new ConflictException({
            error: 'FENCING_RECHAZADO',
            message: 'FENCING_RECHAZADO',
          });
        }
        if (dto.cliente_id !== undefined) {
          t.cliente_id = dto.cliente_id;
          t.cliente = cliente;
        }
        if (dto.price !== undefined) t.price = dto.price;
        if (dto.fechaVencimiento !== undefined)
          t.fechaVencimiento = dto.fechaVencimiento;
        if (dto.activa !== undefined) {
          t.activo = dto.activa;
          t.estado = dto.activa ? 'activa' : 'inactiva';
        }
        t.lastFencingToken = token;
        t.version++;
        await manager.save(t);
        return this.hydrate(t);
      }),
    );
  }
  async remove(id: string, key?: string) {
    await this.lock.run(id, (token) =>
      this.write(`eliminar:${id}`, key, async (m) => {
        const t = await m.findOne(Tiquetera, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!t) throw new NotFoundException('Tiquetera no encontrada');
        if (BigInt(t.lastFencingToken) >= BigInt(token)) {
          this.lock.fencingRechazos.inc();
          throw new ConflictException({
            error: 'FENCING_RECHAZADO',
            message: 'FENCING_RECHAZADO',
          });
        }
        await m.delete(MovimientoTiquetera, { tiquetera_id: id });
        const result = await m.delete(Tiquetera, { id });
        if (!result.affected)
          throw new NotFoundException('Tiquetera no encontrada');
        return true;
      }),
    );
  }
  async getMovimientos(id: string) {
    await this.findOne(id);
    return this.db
      .getRepository(MovimientoTiquetera)
      .find({ where: { tiquetera_id: id }, order: { fecha: 'DESC' } });
  }
  async validarConsumo(id: string, monto: number) {
    const t = await this.findOne(id);
    const mensaje =
      t.estado !== 'activa'
        ? 'La tiquetera no está activa'
        : !Number.isSafeInteger(monto) || monto <= 0
          ? 'El monto debe ser positivo'
          : t.saldoDisponible < monto
            ? `Saldo insuficiente. Disponible: ${t.saldoDisponible} tickets`
            : 'La tiquetera puede cubrir este consumo';
    return {
      valido: mensaje === 'La tiquetera puede cubrir este consumo',
      mensaje,
      saldoDisponible: t.saldoDisponible,
    };
  }
  async consumir(
    id: string,
    input: MovimientoInput,
    key: string,
  ): Promise<MovimientoResponse> {
    try {
      const result = await this.mutate(id, input, key, 'consumo');
      this.lock.consumos.inc({ resultado: 'ok' });
      return result;
    } catch (error) {
      this.lock.consumos.inc({
        resultado: error instanceof ConflictException ? 'conflicto' : 'error',
      });
      throw error;
    }
  }
  devolver(id: string, input: MovimientoInput, key: string) {
    return this.mutate(id, input, key, 'devolucion');
  }
  async cargarSaldo(
    id: string,
    monto: number,
    usuario_id: string,
    descripcion?: string,
    key: string = randomUUID(),
  ) {
    await this.mutate(id, { monto, usuario_id, descripcion }, key, 'carga');
    return this.findOne(id);
  }
  private async mutate(
    id: string,
    input: MovimientoInput,
    key: string,
    tipo: 'consumo' | 'devolucion' | 'carga',
  ): Promise<MovimientoResponse> {
    const n = input.tickets ?? input.monto;
    this.positive(n);
    if (!key?.trim() || key.length > 160)
      throw new BadRequestException(
        'Idempotency-Key requerido (máximo 160 caracteres)',
      );
    const ordenId = input.ordenId ?? input.pedido_id;
    if (input.tickets !== undefined && tipo !== 'carga' && !ordenId)
      throw new BadRequestException('ordenId requerido');
    if (tipo === 'devolucion' && !input.movimientoOrigenId)
      throw new BadRequestException('movimientoOrigenId requerido');
    if (tipo === 'consumo') {
      let timer: ReturnType<typeof setTimeout>;
      const previous = await Promise.race([
        measurePhase('preflight', () => this.consumptionPreflight(id, n, key)),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new ConflictException({
                  error: 'LOCK_OCUPADO',
                  message: 'LOCK_OCUPADO',
                }),
              ),
            200,
          );
        }),
      ]).finally(() => clearTimeout(timer));
      if (previous) return previous;
    }
    // Wait for Redis before reserving a Postgres transaction connection. Keep
    // the lock until the movement + idempotency response have committed.
    return this.lock.run(
      id,
      (token) =>
        measurePhase('transaction', () =>
          this.idempotency.execute(
            `tiquetera:${id}:${tipo}:${key}`,
            (manager) =>
              this.apply(manager, id, input, n, ordenId, tipo, token),
          ),
        ),
      tipo === 'consumo'
        ? () =>
            measurePhase('preflight', () =>
              this.consumptionPreflight(id, n, key),
            )
        : undefined,
    );
  }
  private async consumptionPreflight(
    id: string,
    n: number,
    key: string,
  ): Promise<MovimientoResponse | undefined> {
    let read = this.balanceReads.get(id);
    if (!read) {
      read = this.repository.findOne({
        where: { id },
        select: { id: true, saldoDisponible: true, version: true },
      });
      this.balanceReads.set(id, read);
      // Delete only this observation; do not cache a balance across commits.
      void read
        .finally(() => {
          if (this.balanceReads.get(id) === read) this.balanceReads.delete(id);
        })
        .catch(() => undefined);
    }
    const observed = await measurePhase('balance_read', () => read);
    if (!observed) throw new NotFoundException('Tiquetera no encontrada');
    if (observed.saldoDisponible < n) {
      // A completed debit must replay even if it exhausted the wallet.
      const previous = await measurePhase('idempotency_lookup', () =>
        this.exhaustedReplay(
          id,
          observed.version,
          `tiquetera:${id}:consumo:${key}`,
        ),
      );
      if (previous) return previous;
      throw new ConflictException({
        error: 'SALDO_INSUFICIENTE',
        message: 'SALDO_INSUFICIENTE',
      });
    }
  }
  private async exhaustedReplay(id: string, version: number, key: string) {
    let entry = this.exhaustedReplays.get(id);
    if (!entry || entry.version !== version || entry.until <= Date.now()) {
      // At an exhausted balance/version, no new successful debit can commit
      // without a recharge/refund changing that version. A bounded snapshot of
      // committed replay keys therefore also proves absence for new keys.
      const responses = this.db
        .getRepository(IdempotencyKey)
        .find({
          where: { key: Like(`tiquetera:${id}:consumo:%`) },
          take: 1001,
        })
        .then((rows) =>
          rows.length > 1000
            ? undefined
            : new Map(
                rows.map((row) => [
                  row.key,
                  row.response as MovimientoResponse,
                ]),
              ),
        );
      entry = { version, until: Date.now() + 1000, responses };
      if (this.exhaustedReplays.size >= 32)
        this.exhaustedReplays.delete(this.exhaustedReplays.keys().next().value);
      this.exhaustedReplays.set(id, entry);
      const current = entry;
      void responses.catch(() => {
        if (this.exhaustedReplays.get(id) === current)
          this.exhaustedReplays.delete(id);
      });
    }
    const responses = await entry.responses;
    // Large histories keep indexed per-key batching instead of unbounded RAM.
    return responses ? responses.get(key) : this.findReplay(key);
  }
  private findReplay(key: string): Promise<MovimientoResponse | undefined> {
    return new Promise((resolve, reject) => {
      if (!this.replayBatch) {
        const batch = new Map<
          string,
          { resolve: typeof resolve; reject: typeof reject }[]
        >();
        this.replayBatch = batch;
        // One indexed IN query for all rejected requests in this 1ms batch,
        // rather than reserving one pool connection for every rejection.
        setTimeout(() => {
          if (this.replayBatch === batch) this.replayBatch = undefined;
          void this.db
            .getRepository(IdempotencyKey)
            .findBy({ key: In([...batch.keys()]) })
            .then(
              (rows) => {
                const responses = new Map(
                  rows.map((row) => [row.key, row.response]),
                );
                for (const [key, waiters] of batch)
                  for (const waiter of waiters)
                    waiter.resolve(
                      responses.get(key) as MovimientoResponse | undefined,
                    );
              },
              (error) => {
                for (const waiters of batch.values())
                  for (const waiter of waiters) waiter.reject(error);
              },
            );
        }, 1);
      }
      const waiters = this.replayBatch.get(key) ?? [];
      waiters.push({ resolve, reject });
      this.replayBatch.set(key, waiters);
    });
  }
  async apply(
    manager: EntityManager,
    id: string,
    input: MovimientoInput,
    n: number,
    ordenId: string,
    tipo: 'consumo' | 'devolucion' | 'carga',
    token: string,
  ): Promise<MovimientoResponse> {
    const t = await manager.findOne(Tiquetera, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!t) throw new NotFoundException('Tiquetera no encontrada');
    if (tipo === 'devolucion') {
      const previous = await manager.findOneBy(MovimientoTiquetera, {
        movimientoOrigenId: input.movimientoOrigenId,
      });
      if (previous) {
        if (
          previous.tiquetera_id !== id ||
          previous.ordenId !== ordenId ||
          Number(previous.monto) !== n
        )
          throw new ConflictException({
            error: 'DEVOLUCION_NO_COINCIDE',
            message: 'DEVOLUCION_NO_COINCIDE',
          });
        return {
          tiqueteraId: id,
          saldoAnterior: Number(previous.saldoAnterior),
          saldoNuevo: Number(previous.saldoNuevo),
          fencingToken: previous.fencingToken,
          movimientoId: previous.id,
        };
      }
      const original = await manager.findOneBy(MovimientoTiquetera, {
        id: input.movimientoOrigenId,
        tiquetera_id: id,
      });
      if (
        !original ||
        original.tipo !== TipoMovimiento.CONSUMO ||
        original.ordenId !== ordenId ||
        n > -Number(original.monto)
      )
        throw new ConflictException({
          error: 'DEVOLUCION_EXCEDE_CONSUMO',
          message: 'DEVOLUCION_EXCEDE_CONSUMO',
        });
    }
    if (BigInt(t.lastFencingToken) >= BigInt(token)) {
      this.lock.fencingRechazos.inc();
      throw new ConflictException({
        error: 'FENCING_RECHAZADO',
        message: 'FENCING_RECHAZADO',
      });
    }
    if (tipo === 'consumo' && t.saldoDisponible < n)
      throw new ConflictException({
        error: 'SALDO_INSUFICIENTE',
        message: 'SALDO_INSUFICIENTE',
      });
    if (tipo !== 'devolucion' && t.estado !== 'activa')
      throw new BadRequestException('La tiquetera no está activa');
    const delta = tipo === 'consumo' ? -n : n;
    if (
      t.saldoDisponible + delta > 2147483647 ||
      (tipo === 'carga' && t.total_asignado + n > 2147483647)
    )
      throw new BadRequestException('Saldo fuera de rango');
    const updated = await manager
      .createQueryBuilder()
      .update(Tiquetera)
      .set({
        saldoDisponible: () => `saldo_disponible + ${delta}`,
        usados: () => `usados + ${tipo === 'carga' ? 0 : -delta}`,
        total_asignado: () => `total_asignado + ${tipo === 'carga' ? n : 0}`,
        lastFencingToken: token,
        version: () => 'version + 1',
        estado:
          tipo === 'consumo' && t.saldoDisponible === n
            ? 'agotada'
            : tipo === 'devolucion' && t.estado === 'agotada'
              ? 'activa'
              : t.estado,
      })
      .where(
        'id = :id AND last_fencing_token < :token AND version = :version',
        { id, token, version: t.version },
      )
      .andWhere('saldo_disponible >= :minimum', {
        minimum: tipo === 'consumo' ? n : 0,
      })
      .execute();
    if (!updated.affected) {
      const current = await manager.findOneBy(Tiquetera, { id });
      if (tipo === 'consumo' && current?.saldoDisponible < n)
        throw new ConflictException({
          error: 'SALDO_INSUFICIENTE',
          message: 'SALDO_INSUFICIENTE',
        });
      this.lock.fencingRechazos.inc();
      throw new ConflictException({
        error: 'FENCING_RECHAZADO',
        message: 'FENCING_RECHAZADO',
      });
    }
    const movimiento = await manager.save(
      MovimientoTiquetera,
      manager.create(MovimientoTiquetera, {
        tiquetera_id: id,
        tiquetera: t,
        monto: delta,
        saldoAnterior: t.saldoDisponible,
        saldoNuevo: t.saldoDisponible + delta,
        tipo: tipo as TipoMovimiento,
        ordenId,
        pedido_id: ordenId,
        movimientoOrigenId:
          tipo === 'devolucion' ? input.movimientoOrigenId : null,
        fencingToken: token,
        usuario_id: input.usuario_id,
        descripcion: input.descripcion,
      }),
    );
    return {
      tiqueteraId: id,
      saldoAnterior: t.saldoDisponible,
      saldoNuevo: t.saldoDisponible + delta,
      fencingToken: token,
      movimientoId: movimiento.id,
    };
  }
  async invariantes() {
    const [row] = await this.db.query(
      `SELECT COUNT(*) FILTER (WHERE t.saldo_disponible < 0)::int AS "tiqueterasNegativas", COUNT(*) FILTER (WHERE t.total_asignado + COALESCE(m.delta,0) <> t.saldo_disponible)::int AS "inconsistenciasSaldo" FROM tiqueteras t LEFT JOIN (SELECT tiquetera_id, SUM(monto) FILTER (WHERE tipo IN ('consumo','devolucion')) AS delta FROM movimientos_tiquetera GROUP BY tiquetera_id) m ON m.tiquetera_id=t.id::text`,
    );
    return row;
  }
}
