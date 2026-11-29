import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CommonModule, validateConfig } from '@app/common';
import { CajaLog, CajaState, Cierre, Pago } from './entities';
import { CajaService } from './caja.service';
import { LeaseService } from './lease.service';
import {
  CajaController,
  PagosController,
  InternalController,
  LeaderFilter,
} from './controllers';

@Module({
  imports: [
    CommonModule.forRoot(validateConfig('caja')),
    TypeOrmModule.forFeature([CajaLog, CajaState, Cierre, Pago]),
  ],
  controllers: [CajaController, PagosController, InternalController],
  providers: [CajaService, LeaseService, LeaderFilter],
})
export class AppModule {}
