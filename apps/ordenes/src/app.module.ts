import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CommonModule, validateConfig } from '@app/common';
import { CocinaPedido, Orden, Outbox, Pedido, SagaPaso } from './entities';
import { DomainClient } from './domain-client';
import { KitchenService } from './kitchen.service';
import { OrdenesService } from './ordenes.service';
import {
  CocinaController,
  InternalController,
  OrdenesController,
  PedidosController,
} from './controllers';

@Module({
  imports: [
    CommonModule.forRoot(validateConfig('ordenes')),
    TypeOrmModule.forFeature([Orden, SagaPaso, Outbox, CocinaPedido, Pedido]),
  ],
  controllers: [
    OrdenesController,
    PedidosController,
    CocinaController,
    InternalController,
  ],
  providers: [DomainClient, KitchenService, OrdenesService],
})
export class AppModule {}
