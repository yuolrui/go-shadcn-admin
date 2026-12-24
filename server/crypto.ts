import crypto from 'node:crypto';

const JWT_SECRET_RAW =
  process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? process.env.JWT_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

export const JWT_EXPIRE_HOURS = Math.max(1, Number(process.env.JWT_EXPIRE_HOURS) || 8);

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, original);
}

export interface JwtPayload {
  sub: number;
  username: string;
  iat: number;
  exp: number;
  jti: string;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

function base64UrlDecode(input: string): string {
  const normalized = input.replaceAll('-', '+').replaceAll('_', '/');
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function signJwt(
  userId: number,
  username: string,
  expireHoursOverride?: number,
): { token: string; expiresIn: number; jti: string } {
  const now = Math.floor(Date.now() / 1000);
  const hours = Math.min(168, Math.max(1, Number(expireHoursOverride) || JWT_EXPIRE_HOURS));
  const expiresIn = hours * 3600;
  const jti = crypto.randomUUID();

  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: userId,
      username,
      iat: now,
      exp: now + expiresIn,
      jti,
    } satisfies JwtPayload),
  );
  const signingInput = `${header}.${payload}`;
  const signature = crypto
    .createHmac('sha256', JWT_SECRET_RAW)
    .update(signingInput)
    .digest();

  return {
    token: `${signingInput}.${base64UrlEncode(signature)}`,
    expiresIn,
    jti,
  };
}

export function verifyJwt(token: string): JwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const signingInput = `${header}.${payload}`;
  const expectedSig = crypto
    .createHmac('sha256', JWT_SECRET_RAW)
    .update(signingInput)
    .digest();

  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(signature.replaceAll('-', '+').replaceAll('_', '/'), 'base64');
  } catch {
    return null;
  }
  if (expectedSig.length !== actualSig.length) return null;
  if (!crypto.timingSafeEqual(expectedSig, actualSig)) return null;

  try {
    const parsed = JSON.parse(base64UrlDecode(payload)) as JwtPayload;
    const now = Math.floor(Date.now() / 1000);
    if (typeof parsed.sub !== 'number' || typeof parsed.exp !== 'number' || parsed.exp <= now) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const SENSITIVE_KEYS = new Set([
  'password',
  'oldpassword',
  'newpassword',
  'confirmpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'authorization',
  'secret',
  'jwtsecret',
  'apikey',
  'plainkey',
  'plainsecret',
  'secretenc',
  'signingsecret',
  'x-api-key',
  'x-webhook-signature',
]);

export function maskSensitive(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => maskSensitive(item));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        out[key] = '***';
      } else {
        out[key] = maskSensitive(val);
      }
    }
    return out;
  }
  return value;
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replaceAll('"', '""')}"`;
}

export function hashApiKey(plainKey: string): string {
  return crypto.createHash('sha256').update(plainKey).digest('hex');
}

export function generateApiKey(): {
  plainKey: string;
  keyPrefix: string;
  keyMasked: string;
  keyHash: string;
} {
  const shortId = crypto.randomBytes(6).toString('hex'); // 12 hex chars
  const secret = crypto.randomBytes(16).toString('hex'); // 32 hex chars
  const keyPrefix = `gsk_${shortId}`;
  const plainKey = `${keyPrefix}_${secret}`;
  const keyMasked = `${keyPrefix}...${secret.slice(-4)}`;
  const keyHash = hashApiKey(plainKey);
  return { plainKey, keyPrefix, keyMasked, keyHash };
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

const WEBHOOK_ENC_KEY = crypto
  .createHash('sha256')
  .update(
    process.env.WEBHOOK_ENC_KEY && process.env.WEBHOOK_ENC_KEY.trim().length >= 16
      ? process.env.WEBHOOK_ENC_KEY.trim()
      : JWT_SECRET_RAW,
  )
  .digest();

export function generateWebhookSecret(): { plainSecret: string; secretMasked: string } {
  const raw = crypto.randomBytes(16).toString('hex'); // 32 hex chars
  const plainSecret = `whsec_${raw}`;
  const secretMasked = `whsec_****...${raw.slice(-4)}`;
  return { plainSecret, secretMasked };
}

export function encryptWebhookSecret(plainSecret: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', WEBHOOK_ENC_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plainSecret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptWebhookSecret(stored: string): string | null {
  if (!stored) return null;
  const parts = stored.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const [, ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      WEBHOOK_ENC_KEY,
      Buffer.from(ivHex, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function signWebhookPayload(plainSecret: string, timestamp: string, body: string): string {
  const mac = crypto
    .createHmac('sha256', plainSecret)
    .update(`${timestamp}.${body}`)
    .digest('hex');
  return `sha256=${mac}`;
}
