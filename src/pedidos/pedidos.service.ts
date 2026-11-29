import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Pedido } from './entities/pedido.entity';
import { CreatePedidoDto } from './dto/create-pedido.dto';
import { UpdatePedidoDto } from './dto/update-pedido.dto';

@Injectable()
export class PedidosService {
  constructor(
    @InjectRepository(Pedido)
    private pedidosRepository: Repository<Pedido>,
  ) {}

  async create(createPedidoDto: CreatePedidoDto) {
    const { ordenId, clienteId, metodoPago, total, observaciones } =
      createPedidoDto;
    const pedido = this.pedidosRepository.create({
      orden_id: ordenId,
      cliente_id: clienteId,
      metodo_pago: metodoPago,
      total,
      observaciones,
    });
    const savedPedido = await this.pedidosRepository.save(pedido);

    return this.findOne(savedPedido.id);
  }

  async findAll() {
    return this.pedidosRepository.find({
      relations: ['cliente', 'orden'],
      order: {
        created_at: 'DESC',
      },
    });
  }

  async findOne(id: string) {
    const pedido = await this.pedidosRepository.findOne({
      where: { id },
      relations: ['cliente', 'orden'],
    });

    if (!pedido) {
      throw new NotFoundException(`Pedido con ID ${id} no encontrado`);
    }

    return pedido;
  }

  async findByOrden(ordenId: string) {
    return this.pedidosRepository.find({
      where: { orden: { id: ordenId } },
      relations: ['cliente'],
      order: {
        created_at: 'DESC',
      },
    });
  }

  async findByCliente(clienteId: string) {
    return this.pedidosRepository.find({
      where: { cliente: { id: clienteId } },
      relations: ['orden'],
      order: {
        created_at: 'DESC',
      },
    });
  }

  async update(id: string, updatePedidoDto: UpdatePedidoDto) {
    const pedido = await this.findOne(id);

    // Actualizar pedido
    const {
      ordenId,
      clienteId,
      metodoPago,
      productos: _productos,
      ...data
    } = updatePedidoDto;
    this.pedidosRepository.merge(pedido, {
      ...data,
      ...(ordenId !== undefined ? { orden_id: ordenId } : {}),
      ...(clienteId !== undefined ? { cliente_id: clienteId } : {}),
      ...(metodoPago !== undefined ? { metodo_pago: metodoPago } : {}),
    });
    await this.pedidosRepository.save(pedido);

    return this.findOne(id);
  }

  async remove(id: string) {
    const pedido = await this.findOne(id);

    // Eliminar pedido
    return this.pedidosRepository.remove(pedido);
  }

  async getTopProductosVendidos(_limit: number = 5) {
    // Elimino la lógica relacionada con PedidoProducto
  }
}
