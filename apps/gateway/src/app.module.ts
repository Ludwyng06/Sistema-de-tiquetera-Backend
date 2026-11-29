import { Module } from '@nestjs/common';
import { CommonModule, validateConfig } from '@app/common';
import { UsersModule } from './users/users.module';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { UpstreamsService } from './proxy/upstreams.service';
import { ProxyService } from './proxy/proxy.service';
import { EventsService } from './ops/events.service';
import { OpsService } from './ops/ops.service';
import { OpsGuard } from './ops/ops.guard';
import { ChaosService } from './ops/chaos.service';
import { OpsController } from './ops/ops.controller';
import { AdminBootstrapService } from './auth/admin-bootstrap.service';

@Module({
  imports: [CommonModule.forRoot(validateConfig('gateway')), UsersModule],
  controllers: [AuthController, OpsController],
  providers: [
    AuthService,
    AdminBootstrapService,
    UpstreamsService,
    ProxyService,
    EventsService,
    OpsService,
    OpsGuard,
    ChaosService,
  ],
})
export class AppModule {}
