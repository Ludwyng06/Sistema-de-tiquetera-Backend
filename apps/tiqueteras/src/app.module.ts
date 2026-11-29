import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CommonModule, validateConfig } from '@app/common';
import { Tiquetera } from './entities/tiquetera.entity';
import { MovimientoTiquetera } from './entities/movimiento-tiquetera.entity';
import { TiqueterasController } from './tiqueteras.controller';
import { InvariantesController } from './invariantes.controller';
import { TiqueterasService } from './tiqueteras.service';
import { TiqueteraLock } from './tiquetera-lock';
import { InternalTiqueterasController } from './internal-tiqueteras.controller';
const config = validateConfig('tiqueteras');
if (!config.redisUrl) throw new Error('tiqueteras requires REDIS_ENABLED=true');
@Module({
  imports: [
    CommonModule.forRoot(config),
    TypeOrmModule.forFeature([Tiquetera, MovimientoTiquetera]),
  ],
  controllers: [
    TiqueterasController,
    InvariantesController,
    InternalTiqueterasController,
  ],
  providers: [TiqueterasService, TiqueteraLock],
})
export class AppModule {}
