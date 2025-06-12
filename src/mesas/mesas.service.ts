import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Mesa, MesaEstado } from './entities/mesa.entity';
import { CreateMesaDto } from './dto/create-mesa.dto';
import { UpdateMesaDto } from './dto/update-mesa.dto';

@Injectable()
export class MesasService {
  constructor(
    @InjectRepository(Mesa)
    private mesasRepository: Repository<Mesa>,
  ) {}

  async create(createMesaDto: CreateMesaDto) {
    // Verificar si ya existe una mesa con ese número
    const existingMesa = await this.mesasRepository.findOne({
      where: { numero: createMesaDto.numero }
    });
    
    if (existingMesa) {
      throw new BadRequestException(`Ya existe una mesa con el número ${createMesaDto.numero}`);
    }
    
    const mesa = this.mesasRepository.create(createMesaDto);
    return this.mesasRepository.save(mesa);
  }

  async findAll() {
    return this.mesasRepository.find({
      order: { numero: 'ASC' },
      cache: true
    });
  }

  async findOne(id: string) {
    const mesa = await this.mesasRepository.findOne({
      where: { id },
      relations: ['ordenes'],
      cache: true
    });
    
    if (!mesa) {
      throw new NotFoundException(`Mesa con ID ${id} no encontrada`);
    }
    
    return mesa;
  }

  async update(id: string, updateMesaDto: UpdateMesaDto) {
    const mesa = await this.findOne(id);
    
    // Si se está actualizando el número, verificar que no esté duplicado
    if (updateMesaDto.numero && updateMesaDto.numero !== mesa.numero) {
      const existingMesa = await this.mesasRepository.findOne({
        where: { numero: updateMesaDto.numero }
      });
      
      if (existingMesa) {
        throw new BadRequestException(`Ya existe una mesa con el número ${updateMesaDto.numero}`);
      }
    }
    
    this.mesasRepository.merge(mesa, updateMesaDto);
    return this.mesasRepository.save(mesa);
  }

  async remove(id: string) {
    const mesa = await this.findOne(id);
    return this.mesasRepository.remove(mesa);
  }

  async cambiarEstado(id: string, estadoStr: string) {
    const mesa = await this.findOne(id);
    
    // Validar el estado
    if (!Object.values(MesaEstado).includes(estadoStr as MesaEstado)) {
      throw new BadRequestException('Estado no válido. Debe ser "abierta" o "cerrada"');
    }
    
    mesa.estado = estadoStr as MesaEstado;
    return this.mesasRepository.save(mesa);
  }
} 