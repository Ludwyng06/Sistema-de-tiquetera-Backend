import {
  Controller,
  ExecutionContext,
  Get,
  INestApplication,
  Module,
  Sse,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SSE_METADATA } from '@nestjs/common/constants';
import { Request, Response, NextFunction } from 'express';
import { firstValueFrom, of } from 'rxjs';
import {
  CorrelationInterceptor,
  ensureRequestId,
  requestContext,
  requestId,
} from './context';

@Controller()
class CorrelationTestController {
  @Get('json') json() {
    return { requestId: requestId() };
  }

  @Sse('events') events() {
    return of({ type: 'heartbeat', data: { requestId: requestId() } });
  }
}

@Module({ controllers: [CorrelationTestController] })
class CorrelationTestModule {}

describe('correlation headers with SSE', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    app = await NestFactory.create(CorrelationTestModule, { logger: false });
    // Same early header assignment as CommonModule's middleware.
    app.use((req: Request, res: Response, next: NextFunction) => {
      requestContext.run({ requestId: ensureRequestId(req, res) }, next);
    });
    app.useGlobalInterceptors(new CorrelationInterceptor());
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('streams a real event after Nest flushes headers, with matching correlation id', async () => {
    const response = await fetch(`${baseUrl}/events`, {
      headers: { 'x-request-id': 'sse-regression' },
      signal: AbortSignal.timeout(3000),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(response.headers.get('x-request-id')).toBe('sse-regression');
    const body = await response.text();
    expect(body).toContain('event: heartbeat');
    expect(body).toContain('data: {"requestId":"sse-regression"}');
    expect(body).not.toContain('event: error');
    expect(body).not.toContain('Cannot set headers');
  });

  it('keeps response headers and request context for regular JSON routes', async () => {
    const response = await fetch(`${baseUrl}/json`, {
      headers: { 'x-request-id': 'json-regression' },
      signal: AbortSignal.timeout(3000),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('x-request-id')).toBe('json-regression');
    expect(await response.json()).toEqual({ requestId: 'json-regression' });
  });

  it('still writes the header for SSE when headers have not been sent', async () => {
    const handler = () => undefined;
    Reflect.defineMetadata(SSE_METADATA, true, handler);
    const req = {
      headers: { 'x-request-id': 'early-sse' },
      header: (name: string) => req.headers[name],
    };
    const res = { headersSent: false, setHeader: jest.fn() };
    const context = {
      getHandler: () => handler,
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
    } as unknown as ExecutionContext;
    const result = new CorrelationInterceptor().intercept(context, {
      handle: () => of(requestId()),
    });
    expect(await firstValueFrom(result)).toBe('early-sse');
    expect(res.setHeader).toHaveBeenCalledWith('x-request-id', 'early-sse');
  });
});
