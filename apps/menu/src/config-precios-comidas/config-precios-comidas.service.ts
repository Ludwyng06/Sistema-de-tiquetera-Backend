import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigPreciosComidas } from './config-precios-comidas.entity';

@Injectable()
export class ConfigPreciosComidasService {
  constructor(
    @InjectRepository(ConfigPreciosComidas)
    private readonly repo: Repository<ConfigPreciosComidas>,
  ) {}

  async getConfigActual(): Promise<ConfigPreciosComidas> {
    try {
      const config = await this.repo.findOne({
        where: {},
        order: { actualizado_en: 'DESC' },
      });
      if (!config) {
        throw new NotFoundException(
          'No hay configuración de precios registrada',
        );
      }
      return config;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      console.error('Error al obtener configuración de precios:', error);
      throw new InternalServerErrorException(
        'Error al obtener configuración de precios',
      );
    }
  }

  async updateConfig(
    dto: Partial<ConfigPreciosComidas>,
  ): Promise<ConfigPreciosComidas> {
    // Puedes actualizar el registro existente o insertar uno nuevo
    const config = await this.repo.findOne({
      where: {},
      order: { actualizado_en: 'DESC' },
    });
    if (config) {
      config.precio_completo = dto.precio_completo ?? config.precio_completo;
      config.porcentaje_bandeja =
        dto.porcentaje_bandeja ?? config.porcentaje_bandeja;
      config.porcentaje_sopa = dto.porcentaje_sopa ?? config.porcentaje_sopa;
      config.actualizado_en = new Date();
      return this.repo.save(config);
    } else {
      // Si no existe, crea uno nuevo
      const nueva = this.repo.create({
        precio_completo: dto.precio_completo,
        porcentaje_bandeja: dto.porcentaje_bandeja,
        porcentaje_sopa: dto.porcentaje_sopa,
      });
      return this.repo.save(nueva);
    }
  }
}
