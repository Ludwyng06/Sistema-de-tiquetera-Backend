import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard, PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Inject } from '@nestjs/common';
import { MICRO_CONFIG, MicroConfig } from './config';
import { createSecretKey } from 'node:crypto';
import { Secret } from 'jsonwebtoken';

export type Role = 'admin' | 'cajero' | 'mesero' | 'cliente';
export interface JwtPayload {
  sub: string;
  role: Role;
  username: string;
}
export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(@Inject(MICRO_CONFIG) config: MicroConfig) {
    const key = createSecretKey(Buffer.from(config.jwtSecret));
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKeyProvider: (_request, _token, done) => {
        // passport-jwt passes this directly to jsonwebtoken, which supports
        // KeyObject. Its older declaration only lists strings and Buffers.
        const deliver = done as (error: unknown, secret: Secret) => void;
        deliver(null, key);
      },
    });
  }
  validate(payload: JwtPayload) {
    return { id: payload.sub, username: payload.username, role: payload.role };
  }
}
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[]>('roles', [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles?.length) return true;
    const { user } = context.switchToHttp().getRequest();
    return !!user && roles.some((role) => role === user.role);
  }
}
