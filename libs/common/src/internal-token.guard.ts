import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { Request } from 'express';
import { MICRO_CONFIG, MicroConfig } from './config';
import { recordPhase } from './context';

// Internal controllers use this guard instead of JwtAuthGuard. User JWTs never
// authenticate a service-to-service request.
@Injectable()
export class InternalTokenGuard implements CanActivate {
  constructor(@Inject(MICRO_CONFIG) private readonly config: MicroConfig) {}
  canActivate(context: ExecutionContext): boolean {
    const started = performance.now();
    try {
      const req = context.switchToHttp().getRequest<Request>();
      const supplied = req.headers['x-internal-token'];
      const expected = Buffer.from(this.config.internalToken ?? '');
      const actual = Buffer.from(typeof supplied === 'string' ? supplied : '');
      if (
        !expected.length ||
        actual.length !== expected.length ||
        !timingSafeEqual(actual, expected)
      )
        throw new ForbiddenException('Invalid internal token');
      return true;
    } finally {
      recordPhase('guard', performance.now() - started);
    }
  }
}
