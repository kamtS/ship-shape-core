import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import session from 'express-session';

const PREFIX = 'enc:v1:';

/** Derive a 32-byte AES-256 key from the operator-supplied TOKEN_ENCRYPTION_KEY. */
export function deriveTokenKey(secret: string): Buffer {
  if (secret.length < 32) throw new Error('TOKEN_ENCRYPTION_KEY must be at least 32 characters.');
  return createHash('sha256').update(secret).digest();
}

export function encryptSecret(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

/** Returns undefined when the value is not decryptable (legacy plaintext, wrong key, tampering). */
export function decryptSecret(value: string, key: Buffer): string | undefined {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) return undefined;
  try {
    const raw = Buffer.from(value.slice(PREFIX.length), 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return undefined;
  }
}

function mapTokens(data: session.SessionData, transform: (value: string) => string | undefined): session.SessionData | undefined {
  const github = data.github;
  if (!github?.token) return data;
  const token = { ...github.token };
  const accessToken = transform(token.accessToken);
  if (accessToken === undefined) return undefined;
  token.accessToken = accessToken;
  if (token.refreshToken !== undefined) {
    const refreshToken = transform(token.refreshToken);
    if (refreshToken === undefined) return undefined;
    token.refreshToken = refreshToken;
  }
  return { ...data, github: { ...github, token } };
}

/**
 * Wraps a session store so GitHub OAuth tokens are AES-256-GCM encrypted before they
 * reach the backing store. A session whose tokens cannot be decrypted reads as missing,
 * which forces a fresh sign-in.
 */
export class EncryptingSessionStore extends session.Store {
  constructor(private readonly inner: session.Store, private readonly key: Buffer) {
    super();
  }

  get(sid: string, callback: (err: unknown, session?: session.SessionData | null) => void) {
    this.inner.get(sid, (error, data) => {
      if (error || !data) return callback(error, data);
      callback(null, mapTokens(data, (value) => decryptSecret(value, this.key)) ?? null);
    });
  }

  set(sid: string, data: session.SessionData, callback?: (err?: unknown) => void) {
    this.inner.set(sid, mapTokens(data, (value) => encryptSecret(value, this.key))!, callback);
  }

  destroy(sid: string, callback?: (err?: unknown) => void) {
    this.inner.destroy(sid, callback);
  }

  touch(sid: string, data: session.SessionData, callback?: () => void) {
    if (!this.inner.touch) return callback?.();
    this.inner.touch(sid, data, callback);
  }
}
