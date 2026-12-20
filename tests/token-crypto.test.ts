import { describe, expect, it } from 'vitest';
import { promisify } from 'node:util';
import session from 'express-session';
import { decryptSecret, deriveTokenKey, encryptSecret, EncryptingSessionStore } from '../server/tokenCrypto.js';

const key = deriveTokenKey('k'.repeat(40));

describe('token encryption at rest', () => {
  it('round-trips and rejects tampering, wrong keys and plaintext', () => {
    const sealed = encryptSecret('gho_secret', key);
    expect(sealed).not.toContain('gho_secret');
    expect(decryptSecret(sealed, key)).toBe('gho_secret');
    expect(decryptSecret(sealed, deriveTokenKey('x'.repeat(40)))).toBeUndefined();
    const tampered = Buffer.from(sealed.slice('enc:v1:'.length), 'base64url');
    tampered[12] ^= 1;
    expect(decryptSecret('enc:v1:' + tampered.toString('base64url'), key)).toBeUndefined();
    expect(decryptSecret('gho_secret', key)).toBeUndefined();
    expect(() => deriveTokenKey('short')).toThrow();
  });

  it('stores only ciphertext and reads sessions back decrypted', async () => {
    const inner = new session.MemoryStore();
    const store = new EncryptingSessionStore(inner, key);
    const data = {
      cookie: { originalMaxAge: 1000 }, csrfToken: 'c',
      github: { userId: 1, login: 'a', avatarUrl: 'u', token: { accessToken: 'gho_access', refreshToken: 'ghr_refresh', scope: 'repo' } },
    } as unknown as session.SessionData;
    await promisify(store.set.bind(store))('sid', data);
    const raw = await promisify(inner.get.bind(inner))('sid');
    expect(JSON.stringify(raw)).not.toMatch(/gho_access|ghr_refresh/);
    const back = await promisify(store.get.bind(store))('sid');
    expect(back?.github?.token).toMatchObject({ accessToken: 'gho_access', refreshToken: 'ghr_refresh' });
    await promisify(inner.set.bind(inner))('old', data);
    expect(await promisify(store.get.bind(store))('old')).toBeNull();
  });
});
