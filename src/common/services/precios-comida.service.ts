import { Injectable } from '@nestjs/common';
import { ConfigPreciosComidasService } from '../../config-precios-comidas/config-precios-comidas.service';

@Injectable()
export class PreciosComidaService {
  constructor(private readonly configService: ConfigPreciosComidasService) {}

  async getPrecios(contexto: {
    esTiquetera: boolean;
    precioTiquetera?: number;
    ticketsAsignados?: number;
  }) {
    const config = await this.configService.getConfigActual();
    let precioCompleto = Number(config.precio_completo);
    if (
      contexto.esTiquetera &&
      contexto.precioTiquetera &&
      contexto.ticketsAsignados
    ) {
      precioCompleto = Math.round(
        contexto.precioTiquetera / contexto.ticketsAsignados,
      );
    }
    const precioBandeja = Math.round(
      precioCompleto * (config.porcentaje_bandeja / 100),
    );
    const precioSopa =
      Number(config.porcentaje_bandeja) + Number(config.porcentaje_sopa) === 100
        ? Math.round((precioCompleto - precioBandeja) * 100) / 100
        : Math.round(precioCompleto * (config.porcentaje_sopa / 100));
    return {
      completo: precioCompleto,
      bandeja: precioBandeja,
      sopa: precioSopa,
    };
  }
}
