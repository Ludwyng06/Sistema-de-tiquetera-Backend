import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Producto } from './entities/producto.entity';
import { Categoria } from '../categorias/entities/categoria.entity';
import { CreateProductoDto } from './dto/create-producto.dto';
import { UpdateProductoDto } from './dto/update-producto.dto';

@Injectable()
export class ProductosService {
  constructor(
    @InjectRepository(Producto)
    private productosRepository: Repository<Producto>,
    @InjectRepository(Categoria)
    private categoriasRepository: Repository<Categoria>,
  ) {}

  async create(createProductoDto: CreateProductoDto) {
    let categoria = null;
    if (createProductoDto.categoriaId) {
      categoria = await this.categoriasRepository.findOne({
        where: { id: createProductoDto.categoriaId },
      });
      if (!categoria) {
        throw new NotFoundException(
          `Categoría con ID ${createProductoDto.categoriaId} no encontrada`,
        );
      }
    }

    const producto = this.productosRepository.create({
      ...createProductoDto,
      categoria,
    });
    return this.productosRepository.save(producto);
  }

  findAll() {
    return this.productosRepository.find({
      relations: ['categoria'],
      cache: true, // Habilitar caché a nivel de TypeORM
    });
  }

  async findOne(id: string) {
    const producto = await this.productosRepository.findOne({
      where: { id },
      relations: ['categoria'],
      cache: true,
    });
    if (!producto) {
      throw new NotFoundException(`Producto con ID ${id} no encontrado`);
    }
    return producto;
  }

  async update(id: string, updateProductoDto: UpdateProductoDto) {
    const producto = await this.findOne(id);

    // Si se está actualizando la categoría, buscar la entidad Categoria
    if (updateProductoDto.categoriaId) {
      const categoria = await this.categoriasRepository.findOne({
        where: { id: updateProductoDto.categoriaId },
      });

      if (!categoria) {
        throw new NotFoundException(
          `Categoría con ID ${updateProductoDto.categoriaId} no encontrada`,
        );
      }
      // Asignar la entidad categoria y remover categoriaId del DTO
      producto.categoria = categoria;
      const restDto = { ...updateProductoDto };
      delete restDto.categoriaId;
      this.productosRepository.merge(producto, restDto);
    } else {
      this.productosRepository.merge(producto, updateProductoDto);
    }

    return this.productosRepository.save(producto);
  }

  async remove(id: string) {
    const producto = await this.findOne(id);
    return this.productosRepository.remove(producto);
  }

  findByCategoria(categoriaId: string) {
    return this.productosRepository.find({
      where: { categoria: { id: categoriaId } },
      relations: ['categoria'],
      cache: true,
    });
  }
}
