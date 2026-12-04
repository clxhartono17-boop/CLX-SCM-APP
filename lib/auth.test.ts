import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  hashPasswordScrypt,
  parseCookies,
  signSessionJwt,
  verifyPassword,
  verifySessionJwt,
} from './auth';
import { RateLimiter } from './rateLimit';
import type { AuthUser } from './types';

process.env.JWT_SECRET = 'test-secret-for-unit-tests-1234567890';

const user: AuthUser = {
  no: 1,
  email: 'budi@clx.id',
  userName: 'budi',
  role: 'SCM Manager',
  permissions: { scm: true, ga: false, procurement: false, vm: false, logistic: false },
};

test('JWT: token valid dapat diverifikasi dan membawa data user', () => {
  const token = signSessionJwt(user, 60);
  const payload = verifySessionJwt(token);
  assert.ok(payload);
  assert.equal(payload.user.email, 'budi@clx.id');
  assert.equal(payload.sub, 'budi@clx.id');
});

test('JWT: token kedaluwarsa ditolak', () => {
  const token = signSessionJwt(user, -10);
  assert.equal(verifySessionJwt(token), null);
});

test('JWT: payload yang dimanipulasi ditolak', () => {
  const token = signSessionJwt(user, 60);
  const [h, , sig] = token.split('.');
  const forgedPayload = Buffer.from(
    JSON.stringify({ sub: 'x', user: { ...user, role: 'Super Admin' }, iat: 0, exp: 9999999999 })
  ).toString('base64url');
  assert.equal(verifySessionJwt(`${h}.${forgedPayload}.${sig}`), null);
});

test('JWT: algoritma selain HS256 (mis. none) ditolak walau signature cocok', () => {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: 'x', user, iat: 0, exp: 9999999999 })
  ).toString('base64url');
  const data = `${header}.${payload}`;
  const sig = crypto
    .createHmac('sha256', process.env.JWT_SECRET!)
    .update(data)
    .digest('base64url');
  assert.equal(verifySessionJwt(`${data}.${sig}`), null);
});

test('JWT: input sampah tidak melempar error', () => {
  assert.equal(verifySessionJwt(undefined), null);
  assert.equal(verifySessionJwt(''), null);
  assert.equal(verifySessionJwt('a.b'), null);
  assert.equal(verifySessionJwt('a.b.c'), null);
});

test('password: scrypt hash terverifikasi, salah ditolak, hash unik per panggilan', () => {
  const h1 = hashPasswordScrypt('Rahasia123');
  const h2 = hashPasswordScrypt('Rahasia123');
  assert.notEqual(h1, h2);
  assert.ok(h1.startsWith('scrypt$'));
  assert.equal(verifyPassword('Rahasia123', h1), true);
  assert.equal(verifyPassword('rahasia123', h1), false);
  assert.equal(verifyPassword('', h1), false);
});

test('password: fallback plaintext dari Google Sheet tetap bekerja', () => {
  assert.equal(verifyPassword('abc123', 'abc123'), true);
  assert.equal(verifyPassword('abc124', 'abc123'), false);
  assert.equal(verifyPassword('abc', 'abc123'), false);
});

test('parseCookies: aman terhadap encoding rusak dan nilai kosong', () => {
  assert.deepEqual(parseCookies(undefined), {});
  const parsed = parseCookies('a=1; b=%E0%A4%A; clx_scm_session=tok%2Eabc; =oops');
  assert.equal(parsed.a, '1');
  assert.equal(parsed.b, '%E0%A4%A'); // tidak melempar URIError
  assert.equal(parsed.clx_scm_session, 'tok.abc');
});

test('RateLimiter: memblokir setelah batas, reset, dan window baru', () => {
  const limiter = new RateLimiter({ windowMs: 1000, max: 3 });
  const t0 = 1_000_000;
  assert.equal(limiter.hit('k', t0).allowed, true);
  assert.equal(limiter.hit('k', t0).allowed, true);
  assert.equal(limiter.hit('k', t0).allowed, true);
  const blocked = limiter.hit('k', t0 + 10);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);

  assert.equal(limiter.hit('other', t0).allowed, true); // key lain tidak terpengaruh

  limiter.reset('k');
  assert.equal(limiter.hit('k', t0 + 20).allowed, true);

  // setelah window lewat, counter dimulai lagi
  for (let i = 0; i < 5; i++) limiter.hit('w', t0);
  assert.equal(limiter.hit('w', t0 + 1001).allowed, true);
});
