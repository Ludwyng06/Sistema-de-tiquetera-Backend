import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  LoggerService,
  NestInterceptor,
} from '@nestjs/common';
import { SSE_METADATA } from '@nestjs/common/constants';
import { Request, Response } from 'express';
import { Observable } from 'rxjs';

export const requestContext = new AsyncLocalStorage<{
  requestId: string;
  authorization?: string;
  idempotencyKey?: string;
  timing?: { started: number; phases: Record<string, number> };
}>();
export function recordPhase(name: string, ms: number) {
  const timing = requestContext.getStore()?.timing;
  if (timing) timing.phases[name] = (timing.phases[name] ?? 0) + ms;
}
export async function measurePhase<T>(
  name: string,
  operation: () => Promise<T>,
): Promise<T> {
  const started = performance.now();
  try {
    return await operation();
  } finally {
    recordPhase(name, performance.now() - started);
  }
}
export const requestId = () => requestContext.getStore()?.requestId;
export function ensureRequestId(req: Request, res: Response) {
  const value = req.header('x-request-id');
  const id =
    value && /^[a-zA-Z0-9._:-]{1,128}$/.test(value) ? value : randomUUID();
  req.headers['x-request-id'] = id;
  res.setHeader('x-request-id', id);
  return id;
}

@Injectable()
export class CorrelationInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    // Nest flushes SSE headers before subscribing to the interceptor chain.
    // Middleware already assigned the correlation header; only reuse it here.
    const sentSseHeaders =
      Reflect.getMetadata(SSE_METADATA, context.getHandler()) &&
      res.headersSent;
    const id = sentSseHeaders
      ? (req.header('x-request-id') ?? requestId() ?? randomUUID())
      : ensureRequestId(req, res);
    if (sentSseHeaders) req.headers['x-request-id'] = id;
    return new Observable((subscriber) =>
      requestContext.run(
        {
          requestId: id,
          authorization: req.header('authorization'),
          idempotencyKey: req.header('idempotency-key'),
          timing: requestContext.getStore()?.timing,
        },
        () => {
          const subscription = next.handle().subscribe(subscriber);
          return () => subscription.unsubscribe();
        },
      ),
    );
  }
}

export class JsonLogger implements LoggerService {
  constructor(
    private readonly service: string,
    private readonly nodeId: string,
  ) {}
  private write(level: string, message: unknown, context?: unknown) {
    const record = {
      timestamp: new Date().toISOString(),
      level,
      service: this.service,
      nodeId: this.nodeId,
      requestId: requestId() ?? null,
      message: message instanceof Error ? message.message : message,
      context,
    };
    process.stdout.write(JSON.stringify(record) + '\n');
  }
  log(message: unknown, context?: unknown) {
    this.write('info', message, context);
  }
  error(message: unknown, context?: unknown) {
    this.write('error', message, context);
  }
  warn(message: unknown, context?: unknown) {
    this.write('warn', message, context);
  }
  debug(message: unknown, context?: unknown) {
    this.write('debug', message, context);
  }
  verbose(message: unknown, context?: unknown) {
    this.write('trace', message, context);
  }
}
