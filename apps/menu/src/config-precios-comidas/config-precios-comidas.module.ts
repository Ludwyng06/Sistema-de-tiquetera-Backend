import { Module } from '@nestjs/common';
import { MenuRepositoryModule } from '../menu-persistence';
import { ConfigPreciosComidas } from './config-precios-comidas.entity';
import { ConfigPreciosComidasService } from './config-precios-comidas.service';
import { ConfigPreciosComidasController } from './config-precios-comidas.controller';
import { PreciosComidaService } from '../common/services/precios-comida.service';

@Module({
  imports: [MenuRepositoryModule.forFeature([ConfigPreciosComidas])],
  providers: [ConfigPreciosComidasService, PreciosComidaService],
  controllers: [ConfigPreciosComidasController],
  exports: [ConfigPreciosComidasService, PreciosComidaService],
})
export class ConfigPreciosComidasModule {}
