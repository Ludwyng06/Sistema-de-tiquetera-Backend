import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Mesa } from './entities/mesa.entity';
import { CreateMesaDto } from './dto/create-mesa.dto';
import { UpdateMesaDto } from './dto/update-mesa.dto';
import { Estado } from '../estados/entities/estado.entity';
import { HttpClient } from '@app/common';

@Injectable()
export class MesasService {
  constructor(
    private readonly http: HttpClient,
    @InjectRepository(Mesa)
    private readonly mesaRepository: Repository<Mesa>,
    @InjectRepository(Estado)
    private readonly estadoRepository: Repository<Estado>,
  ) {}

  async create(createMesaDto: CreateMesaDto): Promise<Mesa> {
    const { estado: estadoId, ...rest } = createMesaDto;

    const estado = await this.estadoRepository.findOne({
      where: { id: estadoId },
    });
    if (!estado) {
      throw new NotFoundException(`Estado con ID "${estadoId}" no encontrado`);
    }

    const nuevaMesa = this.mesaRepository.create({
      ...rest,
      estadoId: estado.id,
    });

    return this.mesaRepository.save(nuevaMesa);
  }

  async findAll() {
    const mesas = await this.mesaRepository.find({
      order: { numero: 'ASC' },
    });
    return Promise.all(mesas.map((mesa) => this.withMesero(mesa)));
  }

  async findOne(id: string) {
    const mesa = await this.mesaRepository.findOne({
      where: { id },
    });

    if (!mesa) {
      throw new NotFoundException(`Mesa con ID ${id} no encontrada`);
    }

    mesa.ordenes = await this.http.request<unknown[]>(
      `${process.env.ORDENES_URL || 'http://ordenes:3000'}/api/internal/ordenes?mesaId=${encodeURIComponent(id)}`,
      { internal: true },
    );
    return this.withMesero(mesa);
  }

  private async withMesero(mesa: Mesa) {
    mesa.mesero = mesa.meseroId
      ? await this.http.request(
          `${process.env.GATEWAY_URL || 'http://gateway:3000'}/api/users/cliente-nombre/${encodeURIComponent(mesa.meseroId)}`,
        )
      : null;
    return mesa;
  }

  async update(id: string, updateMesaDto: UpdateMesaDto): Promise<Mesa> {
    const { estado: estadoId, estado_id, ...rest } = updateMesaDto;
    const mesa = await this.mesaRepository.preload({
      id,
      ...rest,
    });

    if (!mesa) {
      throw new NotFoundException(`Mesa con ID "${id}" no encontrada`);
    }

    const newEstadoId = estado_id || estadoId;
    if (newEstadoId) {
      const estado = await this.estadoRepository.findOne({
        where: { id: newEstadoId },
      });
      if (!estado) {
        throw new NotFoundException(
          `Estado con ID "${newEstadoId}" no encontrado`,
        );
      }
      mesa.estadoId = estado.id;
    }

    return this.mesaRepository.save(mesa);
  }

  async remove(id: string): Promise<void> {
    const result = await this.mesaRepository.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`Mesa con ID "${id}" no encontrada`);
    }
  }
}
