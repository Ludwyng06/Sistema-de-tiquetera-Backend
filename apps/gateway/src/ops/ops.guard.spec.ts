import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OpsGuard } from './ops.guard';

describe('operations JWT boundary', () => {
  const jwt = new JwtService({
    secret: 'gateway-unit-tests-only-secret-at-least-32',
  });
  const guard = new OpsGuard(jwt);
  const context = (path: string, bearer?: string, token?: string) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'GET',
          path,
          header: () => (bearer ? `Bearer ${bearer}` : undefined),
          query: { token },
        }),
      }),
    }) as unknown as ExecutionContext;
  const token = (role: string, expiresIn = 60) =>
    jwt.sign({ sub: 'uuid-user', username: 'operator', role }, { expiresIn });
  it('allows admin bearer JWT and admin query JWT on SSE only', async () => {
    await expect(
      guard.canActivate(context('/api/ops/topology', token('admin'))),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(context('/api/ops/events', undefined, token('admin'))),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(
        context('/api/ops/topology', undefined, token('admin')),
      ),
    ).rejects.toThrow(UnauthorizedException);
  });
  it('rejects other roles, expired tokens, and malformed tokens', async () => {
    await expect(
      guard.canActivate(context('/api/ops/events', undefined, token('mesero'))),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      guard.canActivate(
        context('/api/ops/events', undefined, token('admin', -1)),
      ),
    ).rejects.toThrow(UnauthorizedException);
    await expect(
      guard.canActivate(context('/api/ops/topology', 'invalid')),
    ).rejects.toThrow(UnauthorizedException);
  });
});
