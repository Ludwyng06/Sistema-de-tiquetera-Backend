import { Injectable } from '@nestjs/common';
import { ConfigPreciosComidasService } from '../../config-precios-comidas/config-precios-comidas.service';

@Injectable()
export class PreciosComidaService {
  constructor(private readonly configService: ConfigPreciosComidasService) {}

  async getPrecios(contexto: { esTiquetera: boolean, precioTiquetera?: number, ticketsAsignados?: number }) {
    const config = await this.configService.getConfigActual();
    let precioCompleto = config.precio_completo;
    if (contexto.esTiquetera && contexto.precioTiquetera && contexto.ticketsAsignados) {
      precioCompleto = Math.round(contexto.precioTiquetera / contexto.ticketsAsignados);
    }
    const precioBandeja = Math.round(precioCompleto * (config.porcentaje_bandeja / 100));
    const precioSopa = Math.round(precioCompleto * (config.porcentaje_sopa / 100));
    return { completo: precioCompleto, bandeja: precioBandeja, sopa: precioSopa };
  }
} 