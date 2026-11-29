import { Controller, Get, UseGuards } from '@nestjs/common';
import { InternalTokenGuard } from '@app/common';
import { TiqueterasService } from './tiqueteras.service';
@Controller('internal/invariantes')
@UseGuards(InternalTokenGuard)
export class InvariantesController {
  constructor(private readonly service: TiqueterasService) {}
  @Get() get() {
    return this.service.invariantes();
  }
}
