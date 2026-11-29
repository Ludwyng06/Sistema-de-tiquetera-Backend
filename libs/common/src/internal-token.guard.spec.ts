import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { MicroConfig } from './config';
import { InternalTokenGuard } from './internal-token.guard';

describe('InternalTokenGuard', () => {
  const secret = 'service-to-service-test-token';
  const guard = new InternalTokenGuard({
    internalToken: secret,
  } as MicroConfig);
  const context = (headers: Record<string, unknown>) =>
    ({
      switchToHttp: () => ({ getRequest: () => ({ headers }) }),
    }) as unknown as ExecutionContext;
  it('accepts an exact internal token', () => {
    expect(guard.canActivate(context({ 'x-internal-token': secret }))).toBe(
      true,
    );
  });
  it('does not accept a user JWT as service authentication', () => {
    expect(() =>
      guard.canActivate(context({ authorization: 'Bearer user-jwt' })),
    ).toThrow(ForbiddenException);
  });
  it.each(['', 'incorrect', `${secret}!`, secret.toUpperCase()])(
    'rejects a missing or wrong token: %j',
    (token) => {
      expect(() =>
        guard.canActivate(context({ 'x-internal-token': token })),
      ).toThrow(ForbiddenException);
    },
  );
  it('rejects ambiguous repeated token headers', () => {
    expect(() =>
      guard.canActivate(context({ 'x-internal-token': ['one', secret] })),
    ).toThrow(ForbiddenException);
  });
  it('fails closed when configuration is absent', () => {
    const missing = new InternalTokenGuard({} as MicroConfig);
    expect(() =>
      missing.canActivate(context({ 'x-internal-token': '' })),
    ).toThrow(ForbiddenException);
  });
});
