import { ForbiddenException } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';

export function requireChaosToken(suppliedToken: string) {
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
}
