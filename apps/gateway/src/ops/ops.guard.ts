import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { validPrincipal } from '../proxy/proxy.service';

@Injectable()
export class OpsGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}
  async canActivate(context: ExecutionContext) {
    const req = context
      .switchToHttp()
      .getRequest<Request & { tokenExpiresAt?: number }>();
    const bearer = /^Bearer\s+(\S+)$/i.exec(
      req.header('authorization') ?? '',
    )?.[1];
    const queryToken =
      req.method === 'GET' &&
      req.path.replace(/\/$/, '') === '/api/ops/events' &&
      typeof req.query.token === 'string'
        ? req.query.token
        : undefined;
    let payload: any;
    try {
      if (!(bearer || queryToken)) throw new Error('Missing JWT');
      payload = await this.jwt.verifyAsync(bearer || queryToken, {
        algorithms: ['HS256'],
      });
      if (!validPrincipal(payload)) throw new Error('Invalid payload');
    } catch {
      throw new UnauthorizedException('Token inválido o ausente');
    }
    if (payload.role !== 'admin') throw new ForbiddenException('Solo admin');
    req.tokenExpiresAt = payload.exp
      ? payload.exp * 1000
      : Date.now() + 86400000;
    return true;
  }
}
