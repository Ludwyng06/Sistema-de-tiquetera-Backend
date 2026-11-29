import { Module } from '@nestjs/common';
import { MenuRepositoryModule } from '../menu-persistence';
import { Estado } from './entities/estado.entity';
import { EstadoService } from './estados.service';
import { EstadosController } from './estados.controller';

@Module({
  imports: [MenuRepositoryModule.forFeature([Estado])],
  providers: [EstadoService],
  controllers: [EstadosController],
  exports: [EstadoService],
})
export class EstadosModule {}
