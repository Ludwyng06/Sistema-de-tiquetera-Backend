import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Comida } from './entities/comida.entity';
import { TipoComida } from './entities/tipo-comida.entity';
import { CreateComidaDto } from './dto/create-comida.dto';

@Injectable()
export class ComidasService {
  constructor(
    @InjectRepository(Comida)
    private readonly comidaRepository: Repository<Comida>,
    @InjectRepository(TipoComida)
    private readonly tipoComidaRepository: Repository<TipoComida>,
  ) {}

  async findAll(tipoNombre?: string): Promise<Comida[]> {
    if (!tipoNombre) {
      return this.comidaRepository.find({ relations: ['tipoComida'] });
    }

    // Normalizar el input para que coincida con la BD (ej. 'Bandeja', 'Sopa')
    const tipoNormalizado = tipoNombre.charAt(0).toUpperCase() + tipoNombre.slice(1).toLowerCase();

    return this.comidaRepository.createQueryBuilder('comida')
      .innerJoinAndSelect('comida.tipoComida', 'tipoComida')
      .where('tipoComida.nombre = :tipoNormalizado', { tipoNormalizado })
      .getMany();
  }

  async findOne(id: number): Promise<Comida> {
    return this.comidaRepository.findOne({ where: { id }, relations: ['tipoComida'] });
  }

  async findAllTipos(): Promise<TipoComida[]> {
    return this.tipoComidaRepository.find();
  }

  async create(createComidaDto: CreateComidaDto): Promise<Comida> {
    console.log('DTO recibido en backend:', createComidaDto);
    const comida = this.comidaRepository.create({
      nombre: createComidaDto.nombre,
      descripcion: createComidaDto.descripcion?.trim() || '',
      precio: createComidaDto.precio,
      tipoComida: { id: createComidaDto.tipo_comida_id }
    });
    console.log('Objeto comida a guardar:', comida);
    return this.comidaRepository.save(comida);
  }

  async update(id: number, updateComidaDto: any): Promise<Comida> {
    const comida = await this.comidaRepository.findOne({ where: { id } });
    if (!comida) throw new Error('Comida no encontrada');
    comida.nombre = updateComidaDto.nombre;
    comida.precio = updateComidaDto.precio;
    comida.descripcion = updateComidaDto.descripcion;
    if (updateComidaDto.tipo_comida_id) {
      comida.tipoComida = { id: updateComidaDto.tipo_comida_id } as any;
    }
    return this.comidaRepository.save(comida);
  }

  async remove(id: number): Promise<void> {
    await this.comidaRepository.delete(id);
  }

  async createTipo(data: any): Promise<TipoComida> {
    const tipo = this.tipoComidaRepository.create({
      nombre: data.nombre,
      descripcion: data.descripcion || ''
    });
    return this.tipoComidaRepository.save(tipo);
  }

  async findTipo(id: number): Promise<TipoComida> {
    return this.tipoComidaRepository.findOne({ where: { id } });
  }

  async updateTipo(id: number, data: any): Promise<TipoComida> {
    const tipo = await this.tipoComidaRepository.findOne({ where: { id } });
    if (!tipo) throw new Error('Tipo de comida no encontrado');
    tipo.nombre = data.nombre;
    tipo.descripcion = data.descripcion;
    return this.tipoComidaRepository.save(tipo);
  }

  async removeTipo(id: number): Promise<void> {
    await this.tipoComidaRepository.delete(id);
  }
}
