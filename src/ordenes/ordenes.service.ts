import {
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Orden } from './entities/orden.entity';
import { OrdenCliente } from './entities/orden-cliente.entity';
import { OrdenClienteProducto } from './entities/orden-cliente-producto.entity';
import { EstadoOrden } from './entities/orden.entity';
import { CreateOrdenDto } from './dto/create-orden.dto';
import { MesasService } from '../mesas/mesas.service';
import { EstadoService } from '../estados/estados.service';
import { TiqueterasService } from '../tiqueteras/tiqueteras.service';
import { PreciosComidaService } from '../common/services/precios-comida.service';

@Injectable()
export class OrdenesService {
  private readonly logger = new Logger(OrdenesService.name);

  constructor(
    @InjectRepository(Orden)
    private readonly ordenRepository: Repository<Orden>,
    @InjectRepository(OrdenCliente)
    private readonly ordenClienteRepository: Repository<OrdenCliente>,
    @InjectRepository(OrdenClienteProducto)
    private readonly ordenClienteProductoRepository: Repository<OrdenClienteProducto>,
    @InjectRepository(EstadoOrden)
    private readonly estadoOrdenRepository: Repository<EstadoOrden>,
    private readonly dataSource: DataSource,
    private readonly mesasService: MesasService,
    private readonly estadoService: EstadoService,
    private readonly tiqueterasService: TiqueterasService,
    private readonly preciosComidaService: PreciosComidaService,
  ) {}

  async create(createOrdenDto: CreateOrdenDto) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const { clientes, ...ordenData } = createOrdenDto;

      // Buscar el estado 'abierta' en estados_ordenes
      const estadoAbierta = await this.estadoOrdenRepository.findOne({
        where: { nombre: 'abierta' },
      });
      if (!estadoAbierta) {
        throw new Error(
          "No se encontró el estado 'abierta' en estados_ordenes",
        );
      }

      // 1. Crear la orden principal con estado 'abierta'
      const nuevaOrden = this.ordenRepository.create({
        ...ordenData,
        estado_orden_id: estadoAbierta.id,
      });
      await queryRunner.manager.save(nuevaOrden);

      // 2. Iterar y crear cada cliente de la orden
      for (const clienteDto of clientes) {
        // Validación: debe tener cliente_id (tiquetera) o nombre_cliente_efectivo (efectivo)
        if (!clienteDto.cliente_id && !clienteDto.nombre_cliente_efectivo) {
          throw new InternalServerErrorException(
            'Cada cliente debe tener cliente_id (tiquetera) o nombre_cliente_efectivo (efectivo) definido.',
          );
        }
        const { productosAdicionales, ...clienteData } = clienteDto;

        // --- INICIO: Lógica de precios centralizada ---
        let contextoPrecios: {
          esTiquetera: boolean;
          precioTiquetera?: number;
          ticketsAsignados?: number;
        } = { esTiquetera: false };
        let tiqueteraActiva = null;
        if (clienteData.cliente_id) {
          // Buscar tiquetera activa del cliente
          const tiqueteras = await this.tiqueterasService.findByCliente(
            clienteData.cliente_id,
          );
          tiqueteraActiva = tiqueteras.find((t) => t.estado === 'activa');
          if (tiqueteraActiva) {
            contextoPrecios = {
              esTiquetera: true,
              precioTiquetera: tiqueteraActiva.price || 0,
              ticketsAsignados:
                tiqueteraActiva.saldoInicial ||
                tiqueteraActiva.total_asignado ||
                0,
            };
          }
        }
        const precios =
          await this.preciosComidaService.getPrecios(contextoPrecios);
        // Asignar precios a las comidas principales si existen
        if (clienteData.comida_bandeja_id) {
          clienteData.precio_bandeja = precios.bandeja;
        }
        if (clienteData.comida_sopa_id) {
          clienteData.precio_sopa = precios.sopa;
        }
        // --- FIN: Lógica de precios centralizada ---

        const nuevoClienteOrden = this.ordenClienteRepository.create({
          ...clienteData,
          orden_id: nuevaOrden.id,
        });
        await queryRunner.manager.save(nuevoClienteOrden);

        // 3. Iterar y crear los productos adicionales para ese cliente
        if (productosAdicionales && productosAdicionales.length > 0) {
          const productos = productosAdicionales.map((p) =>
            this.ordenClienteProductoRepository.create({
              ...p,
              orden_cliente_id: nuevoClienteOrden.id,
            }),
          );
          await queryRunner.manager.save(productos);
        }
      }

      // 4. Cambiar el estado de la mesa a 'ocupada'
      const estadoOcupada = (await this.estadoService.findAll()).find(
        (e) => e.nombre.toLowerCase() === 'ocupada',
      );
      if (estadoOcupada) {
        await this.mesasService.update(createOrdenDto.mesaid, {
          estado_id: estadoOcupada.id,
        });
      } else {
        this.logger.warn(
          "No se encontró el estado 'ocupada' para actualizar la mesa",
        );
      }

      await queryRunner.commitTransaction();

      // Calcular el total y actualizar la orden
      await this.calcularYActualizarTotal(nuevaOrden.id);

      // Descontar tickets de las tiqueteras después de crear la orden exitosamente
      await this.procesarDescontosTickets(nuevaOrden.id, clientes);

      return this.findOne(nuevaOrden.id);
    } catch (error) {
      await queryRunner.rollbackTransaction();
      this.logger.error('Error al crear la orden:', error);
      throw new InternalServerErrorException(
        'Error al crear la orden, por favor revise los logs.',
      );
    } finally {
      await queryRunner.release();
    }
  }

  async findAll(clienteId?: string): Promise<any[]> {
    const qb = this.ordenRepository.createQueryBuilder('orden');

    qb.leftJoinAndSelect('orden.mesa', 'mesa')
      .leftJoinAndSelect('orden.mesero', 'mesero')
      .leftJoinAndSelect('orden.estadoOrden', 'estadoOrden')
      .leftJoinAndSelect('orden.clientes', 'clientes')
      .leftJoinAndSelect(
        'clientes.productosAdicionales',
        'productosAdicionales',
      )
      .leftJoinAndSelect('productosAdicionales.producto', 'producto')
      .leftJoinAndSelect('clientes.comidaBandeja', 'comidaBandeja')
      .leftJoinAndSelect('clientes.comidaSopa', 'comidaSopa');

    if (clienteId) {
      qb.andWhere('clientes.cliente_id = :clienteId', { clienteId });
    }
    const ordenes = await qb.getMany();

    // Mapear estadoOrden a estado para compatibilidad frontend
    return ordenes.map((o) => ({
      ...o,
      estado: o.estadoOrden,
    }));
  }

  async findOne(id: string, clienteId?: string): Promise<any> {
    const orden = await this.ordenRepository.findOne({
      where: { id },
      relations: [
        'mesa',
        'mesero',
        'estadoOrden',
        'clientes',
        'clientes.productosAdicionales',
        'clientes.productosAdicionales.producto',
        'clientes.comidaBandeja',
        'clientes.comidaSopa',
        'clientes.tipoComida',
      ],
    });
    if (!orden) return null;
    if (clienteId) {
      orden.clientes = orden.clientes.filter(
        (cliente) => cliente.cliente_id === clienteId,
      );
      if (orden.clientes.length === 0) {
        throw new NotFoundException('Orden no encontrada');
      }
    }
    return {
      ...orden,
      estado: orden.estadoOrden,
    };
  }

  async updateEstado(id: string, estadoId: string): Promise<Orden> {
    const orden = await this.ordenRepository.findOne({
      where: { id },
      relations: ['mesa', 'estadoOrden'],
    });
    if (!orden) {
      throw new NotFoundException(`Orden con ID ${id} no encontrada`);
    }
    console.log('ANTES:', orden.estado_orden_id, '->', estadoId);

    await this.ordenRepository
      .createQueryBuilder()
      .update()
      .set({ estado_orden_id: estadoId })
      .where('id = :id', { id })
      .execute();

    // Buscar los estados relevantes en la tabla estados_ordenes
    const estadoCerrada = await this.estadoOrdenRepository.findOne({
      where: { nombre: 'cerrada' },
    });
    const estadoCancelada = await this.estadoOrdenRepository.findOne({
      where: { nombre: 'cancelada' },
    });
    const estadoAbierta = await this.estadoOrdenRepository.findOne({
      where: { nombre: 'abierta' },
    });
    const estadoPagada = await this.estadoOrdenRepository.findOne({
      where: { nombre: 'pagada' },
    });
    const estadosMesa = await this.estadoService.findAll();
    const estadoDisponible = estadosMesa.find(
      (e) => e.nombre.toLowerCase() === 'disponible',
    );
    const estadoOcupada = estadosMesa.find(
      (e) => e.nombre.toLowerCase() === 'ocupada',
    );

    // Cambiar estado de la mesa según el nuevo estado de la orden
    if (
      (estadoCerrada && estadoId === estadoCerrada.id) ||
      (estadoCancelada && estadoId === estadoCancelada.id)
    ) {
      if (estadoDisponible && orden.mesa) {
        await this.mesasService.update(orden.mesa.id, {
          estado_id: estadoDisponible.id,
        });
      }
      // Recalcular y guardar el total de la orden al cerrarla
      await this.calcularYActualizarTotal(id);
    } else if (
      (estadoAbierta && estadoId === estadoAbierta.id) ||
      (estadoPagada && estadoId === estadoPagada.id)
    ) {
      if (estadoOcupada && orden.mesa) {
        await this.mesasService.update(orden.mesa.id, {
          estado_id: estadoOcupada.id,
        });
      }
    }

    const updated = await this.ordenRepository.findOneBy({ id });
    console.log('FORZADO DESPUÉS:', updated.estado_orden_id);
    return this.findOne(id);
  }

  async calcularYActualizarTotal(ordenId: string) {
    const orden = await this.findOne(ordenId);
    console.log('--- [LOG] Recalculando total para orden:', ordenId);
    if (!orden) {
      console.log('--- [LOG] Orden no encontrada');
      return;
    }
    console.log(
      '--- [LOG] Orden encontrada:',
      JSON.stringify(
        {
          id: orden.id,
          clientes: orden.clientes?.map((c) => ({
            id: c.id,
            cliente_id: c.cliente_id,
            nombre_cliente_efectivo: c.nombre_cliente_efectivo,
            comidaBandeja: c.comidaBandeja,
            comidaSopa: c.comidaSopa,
            productosAdicionales: c.productosAdicionales,
          })),
        },
        null,
        2,
      ),
    );

    let totalOrden = 0;

    for (const cliente of orden.clientes) {
      let totalCliente = 0;
      // --- INICIO: Lógica de precios centralizada para totales ---
      let contextoPrecios: {
        esTiquetera: boolean;
        precioTiquetera?: number;
        ticketsAsignados?: number;
      } = { esTiquetera: false };
      let tiqueteraActiva = null;
      if (cliente.cliente_id) {
        const tiqueteras = await this.tiqueterasService.findByCliente(
          cliente.cliente_id,
        );
        tiqueteraActiva = tiqueteras.find((t) => t.estado === 'activa');
        if (tiqueteraActiva) {
          contextoPrecios = {
            esTiquetera: true,
            precioTiquetera: tiqueteraActiva.price || 0,
            ticketsAsignados:
              tiqueteraActiva.saldoInicial ||
              tiqueteraActiva.total_asignado ||
              0,
          };
        }
      }
      const precios =
        await this.preciosComidaService.getPrecios(contextoPrecios);
      console.log(
        '--- [LOG] Cliente',
        cliente.id,
        '| contextoPrecios:',
        contextoPrecios,
        '| precios:',
        precios,
      );
      if (cliente.cliente_id) {
        // Si pidió cualquier comida principal (bandeja, sopa o ambas), siempre sumar el valor del completo de la tiquetera
        if (cliente.comidaBandeja || cliente.comidaSopa) {
          totalCliente += precios.completo;
        }
      } else {
        if (cliente.comidaBandeja) {
          totalCliente += precios.bandeja;
          console.log('    [LOG] + Bandeja:', precios.bandeja);
        }
        if (cliente.comidaSopa) {
          totalCliente += precios.sopa;
          console.log('    [LOG] + Sopa:', precios.sopa);
        }
      }
      // --- FIN: Lógica de precios centralizada para totales ---
      if (cliente.productosAdicionales) {
        for (const item of cliente.productosAdicionales) {
          const valorAdicional = Number(item.producto.precio) * item.cantidad;
          totalCliente += valorAdicional;
          console.log(
            '    [LOG] + Adicional:',
            item.producto.nombre,
            'x',
            item.cantidad,
            '=',
            valorAdicional,
          );
        }
      }
      console.log('--- [LOG] Subtotal cliente', cliente.id, ':', totalCliente);
      totalOrden += totalCliente;
    }

    console.log('--- [LOG] Total calculado para la orden:', totalOrden);
    orden.total = Math.round((totalOrden + Number.EPSILON) * 100) / 100;
    await this.ordenRepository.save(orden);
    const ordenGuardada = await this.ordenRepository.findOneBy({
      id: orden.id,
    });
    console.log(
      '--- [LOG] Valor guardado en BD para total:',
      ordenGuardada?.total,
    );
  }

  private async procesarDescontosTickets(ordenId: string, clientes: any[]) {
    try {
      for (const cliente of clientes) {
        // Solo procesar clientes con tiquetera (que tienen cliente_id)
        if (cliente.cliente_id) {
          // Buscar las tiqueteras del cliente
          const tiqueteras = await this.tiqueterasService.findByCliente(
            cliente.cliente_id,
          );

          if (tiqueteras.length > 0) {
            // Usar la primera tiquetera activa
            const tiqueteraActiva = tiqueteras.find(
              (t) => t.estado === 'activa',
            );

            if (tiqueteraActiva) {
              // Calcular cuántos tickets descontar (comida principal = 1 ticket)
              let ticketsADescontar = 0;

              // Si tiene comida bandeja o sopa, descontar 1 ticket
              if (cliente.comida_bandeja_id || cliente.comida_sopa_id) {
                ticketsADescontar = 1;
              }

              if (ticketsADescontar > 0) {
                // Validar que tenga saldo suficiente
                const validacion = await this.tiqueterasService.validarConsumo(
                  tiqueteraActiva.id,
                  ticketsADescontar,
                );

                if (validacion.valido) {
                  // Descontar tickets
                  await this.tiqueterasService.consumirSaldo(
                    tiqueteraActiva.id,
                    ticketsADescontar,
                    'system', // usuario_id
                    ordenId, // orden_id
                    `Consumo por orden ${ordenId.substring(0, 8)}`,
                  );

                  this.logger.log(
                    `Descontados ${ticketsADescontar} tickets de la tiquetera ${tiqueteraActiva.id} para la orden ${ordenId}`,
                  );
                } else {
                  this.logger.warn(
                    `No se pudieron descontar tickets de la tiquetera ${tiqueteraActiva.id}: ${validacion.mensaje}`,
                  );
                }
              }
            } else {
              this.logger.warn(
                `Cliente ${cliente.cliente_id} no tiene tiqueteras activas`,
              );
            }
          } else {
            this.logger.warn(
              `Cliente ${cliente.cliente_id} no tiene tiqueteras`,
            );
          }
        }
      }
    } catch (error) {
      this.logger.error('Error al procesar descuentos de tickets:', error);
      // No lanzamos el error para no afectar la creación de la orden
    }
  }

  async getTopProductosVendidos(limit: number = 5) {
    return this.dataSource.query(
      `
      SELECT p.id as producto_id, p.nombre, SUM(ocp.cantidad) as total_vendidos
      FROM orden_cliente_productos ocp
      JOIN productos p ON p.id = ocp.producto_id
      GROUP BY p.id, p.nombre
      ORDER BY total_vendidos DESC
      LIMIT $1
    `,
      [limit],
    );
  }

  async findOrdenesConTotalCero(): Promise<Orden[]> {
    return this.ordenRepository.find({ where: { total: 0 } });
  }

  // Aquí se pueden agregar más métodos para crear, actualizar, etc.
}
