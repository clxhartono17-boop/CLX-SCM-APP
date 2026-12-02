import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import type { AuthUser } from './types';

export const SESSION_COOKIE_NAME = 'clx_scm_session';

// Read JWT_SECRET from environment or generate an ephemeral per-process fallback secret
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getJwtSecret(): string {
  const envSecret = process.env.JWT_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;
  const sheetSeed = `${process.env.GOOGLE_SHEET_ID ?? ''}:${process.env.GOOGLE_PRIVATE_KEY ?? ''}`.trim();
  if (sheetSeed.length > 10) {
    return crypto.createHash('sha256').update(`clx-scm-jwt:${sheetSeed}`).digest('hex');
  }
  return EPHEMERAL_SECRET;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

export interface SessionPayload {
  sub: string;
  user: AuthUser;
  iat: number;
  exp: number;
}

export function signSessionJwt(user: AuthUser, ttlSeconds = 60 * 60 * 2): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: user.email,
    user,
    iat: now,
    exp: now + ttlSeconds,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const data = `${header}.${encodedPayload}`;
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', getJwtSecret()).update(data).digest()
  );
  return `${data}.${signature}`;
}

export function verifySessionJwt(token: string | undefined | null): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, encodedPayload, signature] = parts;
  const data = `${header}.${encodedPayload}`;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', getJwtSecret()).update(data).digest()
  );

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(encodedPayload)) as SessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(inputPassword: string, storedPassword: string): boolean {
  if (!inputPassword || !storedPassword) return false;
  if (storedPassword.startsWith('scrypt$')) {
    const parts = storedPassword.split('$');
    if (parts.length !== 3) return false;
    const [, salt, storedHashHex] = parts;
    try {
      const derived = crypto.scryptSync(inputPassword, salt, 64);
      const storedBuf = Buffer.from(storedHashHex, 'hex');
      return derived.length === storedBuf.length && crypto.timingSafeEqual(derived, storedBuf);
    } catch {
      return false;
    }
  }

  // Fallback for existing Google Sheet plaintext entries using constant-time comparison
  const inputBuf = Buffer.from(inputPassword, 'utf8');
  const storedBuf = Buffer.from(storedPassword, 'utf8');
  return inputBuf.length === storedBuf.length && crypto.timingSafeEqual(inputBuf, storedBuf);
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = decodeURIComponent(part.slice(0, eqIndex).trim());
    const val = decodeURIComponent(part.slice(eqIndex + 1).trim());
    result[key] = val;
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.startsWith('https://')) {
    return true;
  }
  return Boolean(req.secure);
}

function isCrossSiteFrameRequest(req: Request): boolean {
  const secFetchSite = req.headers['sec-fetch-site'];
  return typeof secFetchSite === 'string' && secFetchSite.toLowerCase() === 'cross-site';
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const https = isHttpsRequest(req);
  const crossSite = isCrossSiteFrameRequest(req);
  const maxAge = 60 * 60 * 2;
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (https && crossSite) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else if (https) {
    parts.push('SameSite=Lax', 'Secure');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const crossSite = isCrossSiteFrameRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (https && crossSite) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else if (https) {
    parts.push('SameSite=Lax', 'Secure');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function extractSessionFromRequest(req: Request): SessionPayload | null {
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const verified = verifySessionJwt(cookieToken);
    if (verified) return verified;
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    return verifySessionJwt(bearer);
  }
  return null;
}

export function verifySameOriginMutation(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) {
    // Allow requests carrying explicit custom header when Origin is omitted by non-browser clients
    return Boolean(req.headers['x-requested-with'] || req.headers.authorization);
  }
  const forwardedHost = req.headers['x-forwarded-host'];
  const host = (typeof forwardedHost === 'string' ? forwardedHost.split(',')[0] : req.headers.host)?.trim();
  if (!host) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}
