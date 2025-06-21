import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Pedido } from './entities/pedido.entity';
import { CreatePedidoDto } from './dto/create-pedido.dto';
import { UpdatePedidoDto } from './dto/update-pedido.dto';
import { Producto } from '../productos/entities/producto.entity';
import { SelectQueryBuilder } from 'typeorm';

@Injectable()
export class PedidosService {
  constructor(
    @InjectRepository(Pedido)
    private pedidosRepository: Repository<Pedido>,
  ) {}

  async create(createPedidoDto: CreatePedidoDto) {
    const pedido = this.pedidosRepository.create(createPedidoDto);
    const savedPedido = await this.pedidosRepository.save(pedido);

    return this.findOne(savedPedido.id);
  }

  async findAll() {
    return this.pedidosRepository.find({
      relations: ['cliente', 'orden'],
      order: {
        created_at: 'DESC'
      }
    });
  }

  async findOne(id: string) {
    const pedido = await this.pedidosRepository.findOne({
      where: { id },
      relations: ['cliente', 'orden']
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
        created_at: 'DESC'
      }
    });
  }

  async findByCliente(clienteId: string) {
    return this.pedidosRepository.find({
      where: { cliente: { id: clienteId } },
      relations: ['orden'],
      order: {
        created_at: 'DESC'
      }
    });
  }

  async update(id: string, updatePedidoDto: UpdatePedidoDto) {
    const pedido = await this.findOne(id);
    
    // Actualizar pedido
    this.pedidosRepository.merge(pedido, updatePedidoDto);
    const updatedPedido = await this.pedidosRepository.save(pedido);

    return this.findOne(id);
  }

  async remove(id: string) {
    const pedido = await this.findOne(id);
    
    // Eliminar pedido
    return this.pedidosRepository.remove(pedido);
  }

  async getTopProductosVendidos(limit: number = 5) {
    // Elimino la lógica relacionada con PedidoProducto
  }
} 