import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, Between } from 'typeorm';
import { Pago } from './entities/pago.entity';
import { Pedido } from '../pedidos/entities/pedido.entity';
import { Tiquetera } from '../tiqueteras/entities/tiquetera.entity';
import { CreatePagoDto } from './dto/create-pago.dto';

@Injectable()
export class PagosService {
  constructor(
    @InjectRepository(Pago)
    private readonly pagoRepository: Repository<Pago>,
    @InjectRepository(Pedido)
    private readonly pedidoRepository: Repository<Pedido>,
    @InjectRepository(Tiquetera)
    private readonly tiqueteraRepository: Repository<Tiquetera>,
    private dataSource: DataSource,
  ) {}

  async procesarPago(datosPago: CreatePagoDto) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const pedido = await this.pedidoRepository.findOne({
        where: { id: datosPago.pedido_id },
        relations: ['cliente'],
      });

      if (!pedido) {
        throw new BadRequestException('Pedido no encontrado');
      }

      if (pedido.estado_pago === 'pagado') {
        throw new BadRequestException('El pedido ya está pagado');
      }

      if (
        !Number.isFinite(datosPago.monto) ||
        datosPago.monto < 0 ||
        Math.round(datosPago.monto * 100) !==
          Math.round(Number(pedido.total) * 100)
      ) {
        throw new BadRequestException(
          'El monto debe coincidir con el total del pedido',
        );
      }
      if (datosPago.metodo_pago === 'tiquetera' && !datosPago.tiquetera_id) {
        throw new BadRequestException('Debe indicar la tiquetera');
      }
      const monto = Math.round(datosPago.monto * 100) / 100;
      let vuelto: number | undefined;
      if (
        datosPago.metodo_pago === 'efectivo' &&
        datosPago.monto_efectivo !== undefined
      ) {
        if (
          !Number.isFinite(datosPago.monto_efectivo) ||
          Math.round(datosPago.monto_efectivo * 100) < Math.round(monto * 100)
        ) {
          throw new BadRequestException(
            'El efectivo recibido no cubre el monto',
          );
        }
        vuelto =
          (Math.round(datosPago.monto_efectivo * 100) -
            Math.round(monto * 100)) /
          100;
      }

      const pago = this.pagoRepository.create({
        ...datosPago,
        monto,
        vuelto,
        estado: 'completado',
        estado_pago: 'pagado',
        pedido,
      });

      if (datosPago.metodo_pago === 'tiquetera' && datosPago.tiquetera_id) {
        const tiquetera = await this.tiqueteraRepository.findOne({
          where: { id: datosPago.tiquetera_id },
        });

        if (!tiquetera) {
          throw new BadRequestException('Tiquetera no encontrada');
        }
        if (tiquetera.cliente_id !== pedido.cliente_id) {
          throw new BadRequestException(
            'La tiquetera no pertenece al cliente del pedido',
          );
        }

        pago.tiquetera = tiquetera;
      }

      await queryRunner.manager.save(pago);
      pedido.estado_pago = 'pagado';
      await queryRunner.manager.save(pedido);

      await queryRunner.commitTransaction();
      return pago;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async cancelarPago(id: string) {
    const pago = await this.pagoRepository.findOne({
      where: { id },
      relations: ['pedido'],
    });

    if (!pago) {
      throw new NotFoundException('Pago no encontrado');
    }
    if (pago.estado === 'cancelado') {
      return pago;
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      pago.estado = 'cancelado';
      pago.estado_pago = 'pendiente';
      if (pago.pedido) {
        pago.pedido.estado_pago = 'pendiente';
        await queryRunner.manager.save(pago.pedido);
      }

      const pagoActualizado = await queryRunner.manager.save(pago);
      await queryRunner.commitTransaction();
      return pagoActualizado;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async obtenerPagosPorFecha(fecha: Date) {
    if (Number.isNaN(fecha.getTime())) {
      throw new BadRequestException('Fecha inválida');
    }
    const dia = fecha.toISOString().slice(0, 10);
    const inicio = new Date(`${dia}T00:00:00-05:00`);
    const fin = new Date(`${dia}T23:59:59.999-05:00`);
    return this.pagoRepository.find({
      where: {
        fecha_creacion: Between(inicio, fin),
      },
      relations: ['pedido', 'tiquetera'],
    });
  }

  async obtenerPagosPorPedido(pedidoId: string) {
    return this.pagoRepository.find({
      where: {
        pedido: { id: pedidoId },
      },
      relations: ['pedido', 'tiquetera'],
    });
  }
}
