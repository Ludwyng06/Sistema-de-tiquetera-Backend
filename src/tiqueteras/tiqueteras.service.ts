import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, ILike, Between } from 'typeorm';
import { Tiquetera } from './entities/tiquetera.entity';
import {
  MovimientoTiquetera,
  TipoMovimiento,
} from './entities/movimiento-tiquetera.entity';
import { User, UserRole } from '../users/entities/user.entity';
import { CreateTiqueteraDto } from './dto/create-tiquetera.dto';
import { UpdateTiqueteraDto } from './dto/update-tiquetera.dto';

@Injectable()
export class TiqueterasService {
  constructor(
    @InjectRepository(Tiquetera)
    private readonly tiqueteraRepository: Repository<Tiquetera>,
    @InjectRepository(MovimientoTiquetera)
    private readonly movimientoRepository: Repository<MovimientoTiquetera>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  async findAll(): Promise<Tiquetera[]> {
    return this.tiqueteraRepository.find({
      relations: ['cliente'],
    });
  }

  async findOne(id: string): Promise<Tiquetera> {
    const tiquetera = await this.tiqueteraRepository.findOne({
      where: { id },
      relations: ['cliente'],
    });

    if (!tiquetera) {
      throw new NotFoundException(`Tiquetera con ID ${id} no encontrada`);
    }

    return tiquetera;
  }

  async findByCliente(clienteId: string): Promise<Tiquetera[]> {
    return this.tiqueteraRepository.find({
      where: { cliente_id: clienteId },
      relations: ['cliente'],
    });
  }

  async buscarPorTermino(termino: string): Promise<Tiquetera[]> {
    if (!termino || termino.trim() === '') {
      return [];
    }
    const trimmedTermino = termino.trim();

    const clientes = await this.userRepository.find({
      where: [
        { nombre: ILike(`%${trimmedTermino}%`), rol: UserRole.CLIENTE },
        { pin: trimmedTermino, rol: UserRole.CLIENTE },
      ],
    });

    if (clientes.length === 0) {
      return [];
    }

    const clienteIds = clientes.map((c) => c.id);

    return this.tiqueteraRepository.find({
      where: {
        cliente_id: In(clienteIds),
      },
      relations: ['cliente'],
    });
  }

  async findByFecha(fecha: string): Promise<Tiquetera[]> {
    try {
      console.log('Buscando tiqueteras para fecha:', fecha);

      // El offset explícito evita depender de la zona horaria del servidor.
      const inicioDia = new Date(`${fecha}T00:00:00-05:00`);
      const finDia = new Date(`${fecha}T23:59:59.999-05:00`);

      console.log('Rango de búsqueda (ajustado para Colombia UTC-5):', {
        inicio: inicioDia.toISOString(),
        fin: finDia.toISOString(),
        inicioLocal: new Date(
          inicioDia.getTime() + 5 * 60 * 60 * 1000,
        ).toISOString(),
        finLocal: new Date(finDia.getTime() + 5 * 60 * 60 * 1000).toISOString(),
      });

      // Primero obtener todas las tiqueteras para debug
      const todasTiqueteras = await this.tiqueteraRepository.find({
        relations: ['cliente'],
        order: { fechaCreacion: 'DESC' },
        take: 10, // Solo las 10 más recientes
      });

      console.log('Últimas tiqueteras creadas (para debug):');
      todasTiqueteras.forEach((t) => {
        console.log(
          `- ID: ${t.id.substring(0, 8)}, Cliente: ${t.cliente?.nombre}, Fecha: ${t.fechaCreacion.toISOString()}, Local: ${new Date(t.fechaCreacion.getTime() + 5 * 60 * 60 * 1000).toLocaleString('es-CO')}`,
        );
      });

      const tiqueteras = await this.tiqueteraRepository.find({
        where: {
          fechaCreacion: Between(inicioDia, finDia),
        },
        relations: ['cliente'],
      });

      console.log(
        `Encontradas ${tiqueteras.length} tiqueteras creadas en ${fecha}`,
      );
      if (tiqueteras.length > 0) {
        tiqueteras.forEach((t) => {
          console.log(
            `- Tiquetera encontrada: ${t.cliente?.nombre}, Precio: ${t.price}, Fecha: ${t.fechaCreacion.toISOString()}`,
          );
        });
      }

      return tiqueteras;
    } catch (error) {
      console.error('Error al buscar tiqueteras por fecha:', error);
      return [];
    }
  }

  async create(createTiqueteraDto: CreateTiqueteraDto): Promise<Tiquetera> {
    try {
      console.log(
        'Iniciando creación de tiquetera:',
        JSON.stringify(createTiqueteraDto, null, 2),
      );

      // Buscar cliente por ID
      const cliente = await this.userRepository.findOne({
        where: { id: createTiqueteraDto.cliente_id },
      });
      if (!cliente) {
        throw new NotFoundException(
          `Usuario con id ${createTiqueteraDto.cliente_id} no encontrado`,
        );
      }
      console.log('Cliente encontrado:', cliente.id, cliente.nombre);

      // Validar saldoInicial
      const saldoInicial = createTiqueteraDto.saldoInicial ?? 30;
      if (!Number.isSafeInteger(saldoInicial) || saldoInicial <= 0) {
        throw new BadRequestException(
          'El saldo inicial debe ser un número positivo',
        );
      }

      // Validar price
      const price = createTiqueteraDto.price ?? 225000;
      if (!Number.isFinite(price) || price <= 0) {
        throw new BadRequestException('El precio debe ser un número positivo');
      }

      // Procesar fecha de vencimiento si existe
      let fechaVencimiento = null;
      if (createTiqueteraDto.fechaVencimiento) {
        try {
          fechaVencimiento = new Date(createTiqueteraDto.fechaVencimiento);
          if (Number.isNaN(fechaVencimiento.getTime())) {
            throw new BadRequestException('Formato de fecha inválido');
          }
          console.log('Fecha de vencimiento procesada:', fechaVencimiento);
        } catch (e) {
          console.error('Error al procesar fecha de vencimiento:', e);
          throw new BadRequestException('Formato de fecha inválido');
        }
      }

      // Crear la tiquetera usando el repositorio de TypeORM
      const nuevaTiquetera = this.tiqueteraRepository.create({
        cliente_id: cliente.id,
        saldoInicial: saldoInicial,
        saldoDisponible: saldoInicial,
        total_asignado: saldoInicial,
        usados: 0,
        pendientes: 0,
        activo: createTiqueteraDto.activa ?? true,
        estado: createTiqueteraDto.activa === false ? 'inactiva' : 'activa',
        price: price,
        fechaVencimiento: fechaVencimiento,
      });

      console.log('Datos de tiquetera a guardar:', nuevaTiquetera);

      // Guardar la tiquetera
      const tiqueteraGuardada =
        await this.tiqueteraRepository.save(nuevaTiquetera);
      console.log('Tiquetera guardada:', tiqueteraGuardada.id);

      // Crear movimiento inicial de forma separada
      try {
        const movimientoInicial = this.movimientoRepository.create({
          tiquetera: tiqueteraGuardada,
          tiquetera_id: tiqueteraGuardada.id,
          monto: saldoInicial,
          tipo: TipoMovimiento.CARGA,
          usuario_id: null,
          descripcion: 'Carga inicial de tiquetera',
          saldoAnterior: 0,
          saldoNuevo: saldoInicial,
        });

        await this.movimientoRepository.save(movimientoInicial);
        console.log('Movimiento inicial creado');
      } catch (movError) {
        console.warn('Error al crear movimiento inicial:', movError);
        // No fallar la creación de tiquetera por este error
      }

      // Retornar la tiquetera completa
      return this.findOne(tiqueteraGuardada.id);
    } catch (error) {
      console.error('Error en la creación de tiquetera:', error);
      // Relanzar errores de negocio específicos
      if (
        error instanceof NotFoundException ||
        error instanceof BadRequestException
      ) {
        throw error;
      }
      // Para cualquier otro error, lanzar un error más genérico
      throw new Error(`Error al crear tiquetera: ${error.message}`);
    }
  }

  async update(
    id: string,
    updateTiqueteraDto: UpdateTiqueteraDto,
  ): Promise<Tiquetera> {
    const tiquetera = await this.findOne(id);

    // Actualizar propiedades
    Object.assign(tiquetera, updateTiqueteraDto);

    return this.tiqueteraRepository.save(tiquetera);
  }

  async cambiarEstado(id: string, estado: string): Promise<Tiquetera> {
    const tiquetera = await this.findOne(id);

    if (!['activa', 'vencida', 'agotada', 'cancelada'].includes(estado)) {
      throw new BadRequestException('Estado no válido');
    }

    tiquetera.estado = estado;

    // Si se cancela, se inactiva
    if (estado === 'cancelada') {
      tiquetera.activo = false;
    }

    return this.tiqueteraRepository.save(tiquetera);
  }

  async cargarSaldo(
    id: string,
    monto: number,
    usuarioId: string,
    descripcion?: string,
  ): Promise<Tiquetera> {
    const tiquetera = await this.findOne(id);

    if (tiquetera.estado !== 'activa') {
      throw new BadRequestException(
        'No se puede cargar saldo a una tiquetera no activa',
      );
    }

    if (!Number.isSafeInteger(monto) || monto <= 0) {
      throw new BadRequestException('El monto debe ser positivo');
    }

    // Crear movimiento
    const movimiento = this.movimientoRepository.create({
      tiquetera,
      tiquetera_id: tiquetera.id,
      monto,
      tipo: TipoMovimiento.CARGA,
      usuario_id: usuarioId,
      descripcion,
      saldoAnterior: tiquetera.saldoDisponible,
      saldoNuevo: tiquetera.saldoDisponible + monto,
    });

    // Actualizar saldo
    tiquetera.saldoDisponible += monto;
    tiquetera.total_asignado += monto;

    // Guardar todo
    await this.movimientoRepository.save(movimiento);
    return this.tiqueteraRepository.save(tiquetera);
  }

  async consumirSaldo(
    id: string,
    monto: number,
    usuarioId: string,
    ordenId?: string,
    descripcion?: string,
  ): Promise<Tiquetera> {
    const tiquetera = await this.findOne(id);

    if (tiquetera.estado !== 'activa') {
      throw new BadRequestException(
        'No se puede consumir saldo de una tiquetera no activa',
      );
    }

    if (!Number.isSafeInteger(monto) || monto <= 0) {
      throw new BadRequestException('El monto debe ser positivo');
    }

    if (tiquetera.saldoDisponible < monto) {
      throw new BadRequestException('Saldo insuficiente');
    }

    // Crear movimiento
    const movimiento = this.movimientoRepository.create({
      tiquetera,
      tiquetera_id: tiquetera.id,
      monto: -monto, // Monto negativo para consumo
      tipo: TipoMovimiento.CONSUMO,
      usuario_id: usuarioId,
      pedido_id: ordenId,
      descripcion,
      saldoAnterior: tiquetera.saldoDisponible,
      saldoNuevo: tiquetera.saldoDisponible - monto,
    });

    // Actualizar saldo
    tiquetera.saldoDisponible -= monto;
    tiquetera.usados += monto;

    // Verificar si se agotó el saldo
    if (tiquetera.saldoDisponible === 0) {
      tiquetera.estado = 'agotada';
    }

    // Guardar todo
    await this.movimientoRepository.save(movimiento);
    return this.tiqueteraRepository.save(tiquetera);
  }

  async getMovimientos(id: string): Promise<MovimientoTiquetera[]> {
    const tiquetera = await this.findOne(id);

    return this.movimientoRepository.find({
      where: { tiquetera: { id: tiquetera.id } },
      order: { fecha: 'DESC' },
    });
  }

  async validarConsumo(
    id: string,
    monto: number,
  ): Promise<{ valido: boolean; mensaje: string; saldoDisponible: number }> {
    const tiquetera = await this.findOne(id);

    if (tiquetera.estado !== 'activa') {
      return {
        valido: false,
        mensaje: 'La tiquetera no está activa',
        saldoDisponible: tiquetera.saldoDisponible,
      };
    }

    if (!Number.isSafeInteger(monto) || monto <= 0) {
      return {
        valido: false,
        mensaje: 'El monto debe ser positivo',
        saldoDisponible: tiquetera.saldoDisponible,
      };
    }

    if (tiquetera.saldoDisponible < monto) {
      return {
        valido: false,
        mensaje: `Saldo insuficiente. Disponible: ${tiquetera.saldoDisponible} tickets`,
        saldoDisponible: tiquetera.saldoDisponible,
      };
    }

    return {
      valido: true,
      mensaje: 'La tiquetera puede cubrir este consumo',
      saldoDisponible: tiquetera.saldoDisponible,
    };
  }

  async remove(id: string): Promise<void> {
    const tiquetera = await this.findOne(id);
    await this.tiqueteraRepository.remove(tiquetera);
  }
}
