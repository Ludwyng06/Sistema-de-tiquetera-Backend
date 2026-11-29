import { Controller, Get, Put, Body } from '@nestjs/common';
import { ConfigPreciosComidasService } from './config-precios-comidas.service';
import { ConfigPreciosComidas } from './config-precios-comidas.entity';
import { UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '@app/common';
import { RolesGuard } from '@app/common';
import { Roles } from '@app/common';
import { UpdateConfigPreciosDto } from './dto/update-config-precios.dto';

@Controller('config-precios-comidas')
export class ConfigPreciosComidasController {
  constructor(private readonly service: ConfigPreciosComidasService) {}

  @Get()
  getConfig(): Promise<ConfigPreciosComidas> {
    return this.service.getConfigActual();
  }

  @Put()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  updateConfig(
    @Body() dto: UpdateConfigPreciosDto,
  ): Promise<ConfigPreciosComidas> {
    return this.service.updateConfig(dto);
  }
}
