import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Estado } from './entities/estado.entity';

@Injectable()
export class EstadoService {
  constructor(
    @InjectRepository(Estado)
    private readonly estadoRepository: Repository<Estado>,
  ) {}

  async create(createEstadoDto: {
    nombre: string;
    descripcion?: string;
  }): Promise<Estado> {
    const estado = this.estadoRepository.create(createEstadoDto);
    return await this.estadoRepository.save(estado);
  }

  findAll(): Promise<Estado[]> {
    return this.estadoRepository.find();
  }

  async findOne(id: string): Promise<Estado> {
    const estado = await this.estadoRepository.findOne({ where: { id } });
    if (!estado) {
      throw new NotFoundException(`Estado with ID ${id} not found`);
    }
    return estado;
  }

  async update(
    id: string,
    updateEstadoDto: { nombre: string; descripcion?: string },
  ): Promise<Estado> {
    const estado = await this.findOne(id);
    Object.assign(estado, updateEstadoDto);
    return await this.estadoRepository.save(estado);
  }

  async remove(id: string): Promise<void> {
    const estado = await this.findOne(id);
    await this.estadoRepository.remove(estado);
  }
}
