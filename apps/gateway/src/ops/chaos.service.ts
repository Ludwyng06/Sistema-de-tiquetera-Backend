import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MICRO_CONFIG, MicroConfig } from '@app/common';
import { timingSafeEqual } from 'node:crypto';
import { request } from 'node:http';
import { IsIn, IsString } from 'class-validator';
import { EventsService } from './events.service';

export const CHAOS_TARGETS = Object.freeze([
  'gateway',
  'menu-1',
  'menu-2',
  'ordenes',
  'ordenes-cocina',
  'tiqueteras-1',
  'tiqueteras-2',
  'tiqueteras-3',
  'caja-1',
  'caja-2',
]);
export const CHAOS_ACTIONS = Object.freeze([
  'kill',
  'stop',
  'start',
  'pause',
  'unpause',
]);
export class ChaosDto {
  @IsIn(CHAOS_ACTIONS) action: string;
  @IsString() @IsIn(CHAOS_TARGETS) target: string;
}
export function validateChaos(action: string, target: string) {
  if (!CHAOS_ACTIONS.includes(action) || !CHAOS_TARGETS.includes(target))
    throw new BadRequestException('Acción o contenedor no permitido');
}
@Injectable()
export class ChaosService {
  constructor(
    private readonly events: EventsService,
    @Inject(MICRO_CONFIG) private readonly config: MicroConfig,
  ) {}
  async execute(body: ChaosDto, suppliedToken: string) {
    const expected = Buffer.from(process.env.CHAOS_TOKEN ?? '');
    const actual = Buffer.from(
      typeof suppliedToken === 'string' ? suppliedToken : '',
    );
    if (
      !expected.length ||
      actual.length !== expected.length ||
      !timingSafeEqual(actual, expected)
    )
      throw new ForbiddenException('CHAOS_TOKEN inválido');
    validateChaos(body.action, body.target);
    await new Promise<void>((resolve, reject) => {
      const suffix = body.action === 'stop' ? '?t=1' : '';
      const outgoing = request(
        {
          socketPath: '/var/run/docker.sock',
          path: `/containers/${encodeURIComponent(body.target)}/${body.action}${suffix}`,
          method: 'POST',
        },
        (response) => {
          response.resume();
          response.once('end', () => {
            clearTimeout(timer);
            if (response.statusCode >= 200 && response.statusCode < 400)
              resolve();
            else
              reject(
                new ServiceUnavailableException(
                  `Docker respondió ${response.statusCode}`,
                ),
              );
          });
          response.once('error', reject);
        },
      );
      const timer = setTimeout(
        () => outgoing.destroy(new Error('Docker timeout')),
        4000,
      );
      outgoing.once('error', () => {
        clearTimeout(timer);
        reject(new ServiceUnavailableException('Docker Engine no disponible'));
      });
      outgoing.end();
    });
    const service = body.target.startsWith('menu-')
      ? 'menu'
      : body.target.startsWith('tiqueteras-')
        ? 'tiqueteras'
        : body.target.startsWith('caja-')
          ? 'caja'
          : body.target.startsWith('ordenes')
            ? 'ordenes'
            : this.config.service;
    this.events.emit({
      type: 'chaos_action',
      service,
      nodeId: body.target,
      message: `${body.action} ${body.target}`,
    });
    return { action: body.action, target: body.target, status: 'ok' };
  }
}
