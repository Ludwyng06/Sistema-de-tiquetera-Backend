import { Controller, Get, Put, Body } from '@nestjs/common';
import { ConfigPreciosComidasService } from './config-precios-comidas.service';
import { ConfigPreciosComidas } from './config-precios-comidas.entity';

@Controller('config-precios-comidas')
export class ConfigPreciosComidasController {
  constructor(private readonly service: ConfigPreciosComidasService) {}

  @Get()
  getConfig(): Promise<ConfigPreciosComidas> {
    return this.service.getConfigActual();
  }

  @Put()
  updateConfig(@Body() dto: Partial<ConfigPreciosComidas>): Promise<ConfigPreciosComidas> {
    return this.service.updateConfig(dto);
  }
} 