import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Roles, RolesGuard } from './auth';

describe('RolesGuard', () => {
  const reflector = new Reflector();
  const guard = new RolesGuard(reflector);
  class AdminController {
    restricted() {}
    open() {}
  }
  Roles('admin')(
    AdminController.prototype.restricted,
    'restricted',
    Object.getOwnPropertyDescriptor(AdminController.prototype, 'restricted'),
  );
  const context = (method: 'restricted' | 'open', user?: object) =>
    ({
      getHandler: () => AdminController.prototype[method],
      getClass: () => AdminController,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    }) as unknown as ExecutionContext;
  it('allows handlers without role metadata', () => {
    expect(guard.canActivate(context('open'))).toBe(true);
  });
  it('denies an unauthenticated user and a different role', () => {
    expect(guard.canActivate(context('restricted'))).toBe(false);
    expect(guard.canActivate(context('restricted', { role: 'mesero' }))).toBe(
      false,
    );
  });
  it('accepts the role in the existing JWT user structure', () => {
    expect(
      guard.canActivate(
        context('restricted', { id: 1, username: 'admin', role: 'admin' }),
      ),
    ).toBe(true);
  });
  it('uses handler roles in preference to class roles', () => {
    class RestrictedController {
      action() {}
    }
    Roles('admin')(RestrictedController);
    Roles('cajero')(
      RestrictedController.prototype.action,
      'action',
      Object.getOwnPropertyDescriptor(RestrictedController.prototype, 'action'),
    );
    const ctx = {
      getHandler: () => RestrictedController.prototype.action,
      getClass: () => RestrictedController,
      switchToHttp: () => ({
        getRequest: () => ({ user: { role: 'cajero' } }),
      }),
    } as unknown as ExecutionContext;
    expect(guard.canActivate(ctx)).toBe(true);
  });
});
