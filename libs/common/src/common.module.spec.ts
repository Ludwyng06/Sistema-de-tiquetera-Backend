import { JwtService } from '@nestjs/jwt';
import { hmacJwtOptions } from './common.module';

describe('reusable HMAC key material', () => {
  const jwt = new JwtService(hmacJwtOptions('unit-test-secret'));
  const hs256 = { algorithms: ['HS256'] as ['HS256'] };
  it('keeps tokens compatible with services using the same string secret', async () => {
    const peer = new JwtService({ secret: 'unit-test-secret' });
    const token = await jwt.signAsync({ sub: 'user-1', role: 'cajero' });
    expect(await peer.verifyAsync(token, hs256)).toMatchObject({
      sub: 'user-1',
    });
    expect(
      await jwt.verifyAsync(await peer.signAsync({ sub: 'user-2' }), hs256),
    ).toMatchObject({ sub: 'user-2' });
  });
  it('rejects forged signatures and algorithms outside the proxy allowlist', async () => {
    const forged = await new JwtService({ secret: 'another-secret' }).signAsync(
      { sub: 'user' },
    );
    await expect(jwt.verifyAsync(forged, hs256)).rejects.toThrow(
      'invalid signature',
    );
    const otherAlgorithm = await jwt.signAsync(
      { sub: 'user' },
      { algorithm: 'HS384' },
    );
    await expect(jwt.verifyAsync(otherAlgorithm, hs256)).rejects.toThrow(
      'invalid algorithm',
    );
  });
  it('checks expiration anew even for a token successfully verified earlier', async () => {
    const issuer = new JwtService({
      ...hmacJwtOptions('unit-test-secret'),
      signOptions: {},
    });
    const token = await issuer.signAsync(
      { sub: 'user', exp: 100 },
      { noTimestamp: true },
    );
    await expect(
      jwt.verifyAsync(token, { ...hs256, clockTimestamp: 99 }),
    ).resolves.toMatchObject({ sub: 'user' });
    await expect(
      jwt.verifyAsync(token, { ...hs256, clockTimestamp: 101 }),
    ).rejects.toThrow('jwt expired');
  });
});
