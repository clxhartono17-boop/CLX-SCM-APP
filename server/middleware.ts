import type { NextFunction, Request, Response } from 'express';
import { extractSessionFromRequest, verifySameOriginMutation } from '../lib/auth';
import { canAccessModule, type AppModule } from '../lib/rbac';
import type { AuthUser } from '../lib/types';

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const session = extractSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan login kembali.' });
    return;
  }
  req.authUser = session.user;
  next();
}

export function requireModule(module: AppModule) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (!canAccessModule(req.authUser, module)) {
      res.status(403).json({ error: 'Akses ditolak. Anda tidak memiliki izin untuk modul ini.' });
      return;
    }
    next();
  };
}

export function requireCsrfOrigin(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  if (!verifySameOriginMutation(req)) {
    res.status(403).json({ error: 'Permintaan lintas origin tidak diizinkan.' });
    return;
  }
  next();
}
