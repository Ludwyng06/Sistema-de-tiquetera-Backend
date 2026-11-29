import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { MicroConfig } from '@app/common';
import {
  CHAOS_ACTIONS,
  CHAOS_TARGETS,
  ChaosService,
  validateChaos,
} from './chaos.service';
import { EventsService } from './events.service';

describe('chaos allowlist', () => {
  it('allows only explicit service containers and Docker actions', () => {
    for (const target of CHAOS_TARGETS)
      for (const action of CHAOS_ACTIONS)
        expect(() => validateChaos(action, target)).not.toThrow();
    for (const target of [
      'postgres',
      'tiquetera-micro-postgres',
      'redis',
      '../gateway',
      'gateway/start',
      'menu-3',
      'caja-3',
      '',
    ])
      expect(() => validateChaos('kill', target)).toThrow(BadRequestException);
    for (const action of ['delete', 'restart', '../kill', ''])
      expect(() => validateChaos(action, 'menu-1')).toThrow(
        BadRequestException,
      );
    expect(CHAOS_TARGETS).toContain('ordenes-cocina');
  });
  it('rejects missing and incorrect chaos tokens before contacting Docker', async () => {
    const saved = process.env.CHAOS_TOKEN;
    process.env.CHAOS_TOKEN = 'test-only-secret';
    try {
      const service = new ChaosService(new EventsService(), {
        service: 'gateway',
      } as MicroConfig);
      await expect(
        service.execute({ action: 'kill', target: 'menu-1' }, ''),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.execute({ action: 'kill', target: 'menu-1' }, 'wrong-secret'),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.execute(
          { action: 'kill', target: 'postgres' },
          'test-only-secret',
        ),
      ).rejects.toThrow(BadRequestException);
    } finally {
      if (saved === undefined) delete process.env.CHAOS_TOKEN;
      else process.env.CHAOS_TOKEN = saved;
    }
  });
});
