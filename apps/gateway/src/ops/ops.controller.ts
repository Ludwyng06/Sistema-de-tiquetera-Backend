import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  MessageEvent,
  Post,
  Req,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { Observable, map, takeUntil, timer } from 'rxjs';
import { EventsService } from './events.service';
import { OpsService } from './ops.service';
import { OpsGuard } from './ops.guard';
import { ChaosDto, ChaosService } from './chaos.service';
import { ContentionDto } from './contention-experiment';

@Controller('ops')
@UseGuards(OpsGuard)
export class OpsController {
  constructor(
    private readonly ops: OpsService,
    private readonly chaos: ChaosService,
    private readonly events: EventsService,
  ) {}
  @Get('topology') topology() {
    return this.ops.topology();
  }
  @Get('invariantes') invariants(@Headers('x-request-id') requestId: string) {
    return this.ops.invariants(requestId);
  }
  @Post('chaos') execute(
    @Body() body: ChaosDto,
    @Headers('x-chaos-token') token: string,
  ) {
    return this.chaos.execute(body, token);
  }
  @Post('experimentos/contencion')
  @HttpCode(200)
  contention(
    @Body() body: ContentionDto,
    @Headers('x-chaos-token') token: string,
  ) {
    return this.ops.runContention(body, token);
  }
  @Sse('events') stream(
    @Req() req: Request & { tokenExpiresAt: number },
  ): Observable<MessageEvent> {
    return this.events.events.pipe(
      takeUntil(timer(Math.max(0, req.tokenExpiresAt - Date.now()))),
      map((event) => ({ type: event.type, data: event })),
    );
  }
}
