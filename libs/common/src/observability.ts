import {
  ArgumentsHost,
  CallHandler,
  Catch,
  Controller,
  ExceptionFilter,
  ExecutionContext,
  Get,
  HttpException,
  Inject,
  Injectable,
  NestInterceptor,
  Res,
} from '@nestjs/common';
import { Response, Request } from 'express';
import {
  Counter,
  Histogram,
  Registry,
  collectDefaultMetrics,
} from 'prom-client';
import { finalize } from 'rxjs/operators';
import { MICRO_CONFIG, MicroConfig } from './config';
import { ensureRequestId, JsonLogger } from './context';

@Injectable()
export class MetaService {
  private role: 'replica' | 'leader' | 'follower';
  private epoch: number | null = null;
  constructor(@Inject(MICRO_CONFIG) private readonly config: MicroConfig) {
    this.role = config.service === 'caja' ? 'follower' : 'replica';
  }
  update(role: 'replica' | 'leader' | 'follower', epoch: number | null = null) {
    if (
      this.config.service !== 'caja' &&
      (role !== 'replica' || epoch !== null)
    )
      throw new Error('Only caja supports leader/follower epochs');
    if (epoch !== null && (!Number.isSafeInteger(epoch) || epoch < 0))
      throw new Error('Invalid epoch');
    this.role = role;
    this.epoch = epoch;
  }
  snapshot() {
    return {
      service: this.config.service,
      nodeId: this.config.nodeId,
      role: this.role,
      epoch: this.epoch,
      version: this.config.version,
      uptimeSec: Math.floor(process.uptime()),
    };
  }
}
@Controller('meta')
export class MetaController {
  constructor(private readonly meta: MetaService) {}
  @Get() get() {
    return this.meta.snapshot();
  }
}
@Injectable()
export class MetricsService {
  readonly registry = new Registry();
  readonly requests: Counter;
  readonly duration: Histogram;
  constructor(@Inject(MICRO_CONFIG) config: MicroConfig) {
    this.registry.setDefaultLabels({
      service: config.service,
      node: config.nodeId,
    });
    collectDefaultMetrics({ register: this.registry });
    const labelNames = ['route', 'status'];
    this.requests = new Counter({
      name: 'http_requests_total',
      help: 'Completed HTTP requests',
      labelNames,
      registers: [this.registry],
    });
    this.duration = new Histogram({
      name: 'http_request_duration_seconds',
      help: 'HTTP request duration',
      labelNames,
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
      registers: [this.registry],
    });
  }
}
@Injectable()
export class HttpMetricsInterceptor implements NestInterceptor {
  constructor(private readonly metrics: MetricsService) {}
  intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    const start = process.hrtime.bigint();
    let recorded = false;
    const record = () => {
      if (recorded) return;
      recorded = true;
      const labels = {
        route: req.route?.path ?? 'unmatched',
        status: String(res.statusCode),
      };
      this.metrics.requests.inc(labels);
      this.metrics.duration.observe(
        labels,
        Number(process.hrtime.bigint() - start) / 1e9,
      );
    };
    res.once('finish', record);
    return next.handle().pipe(
      finalize(() => {
        res.once('close', record);
      }),
    );
  }
}
@Controller('metrics')
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}
  @Get() async get(@Res() res: Response) {
    res
      .type(this.metrics.registry.contentType)
      .send(await this.metrics.registry.metrics());
  }
}
@Catch()
export class RequestErrorFilter implements ExceptionFilter {
  constructor(private readonly logger: JsonLogger) {}
  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const id = req.header('x-request-id') ?? ensureRequestId(req, res);
    const statusCode =
      exception instanceof HttpException ? exception.getStatus() : 500;
    const detail =
      exception instanceof HttpException ? exception.getResponse() : null;
    const data =
      typeof detail === 'object' && detail !== null
        ? (detail as Record<string, unknown>)
        : {};
    if (statusCode === 429) res.setHeader('Retry-After', '1');
    if (statusCode >= 500)
      this.logger.error({
        message: 'Request failed',
        requestId: id,
        statusCode,
        // Server-side log only; never included in the HTTP response body.
        errorMessage:
          exception instanceof Error ? exception.message : String(exception),
        stack: exception instanceof Error ? exception.stack : undefined,
      });
    res.status(statusCode).json({
      statusCode,
      error:
        data.error ?? (statusCode >= 500 ? 'Service Error' : 'Request Error'),
      message:
        data.message ??
        (typeof detail === 'string' ? detail : 'Internal server error'),
      requestId: id,
    });
  }
}
