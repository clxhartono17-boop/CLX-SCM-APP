import type { NextFunction, Request, Response } from 'express';

/**
 * Header keamanan dasar (tanpa dependensi tambahan seperti helmet).
 * CSP sengaja tidak dipasang di sini karena Vite dev server memakai inline script/HMR.
 */
export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.removeHeader('X-Powered-By');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  const proto = req.headers['x-forwarded-proto'];
  const isHttps = req.secure || (typeof proto === 'string' && proto.split(',')[0].trim() === 'https');
  if (isHttps && process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  // Response API berisi data sesi/bisnis: jangan di-cache oleh browser/proxy.
  if (req.path.startsWith('/api') || req.baseUrl.startsWith('/api')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
}
