import type { NextFunction, Request, Response } from 'express';
import { clearSessionCookie, extractSessionFromRequest, verifySameOriginMutation } from '../lib/auth';
import { scmRepo } from '../lib/googleSheets';
import { canAccessModule, type AppModule } from '../lib/rbac';
import type { AuthUser } from '../lib/types';

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

export async function resolveLiveSessionUser(req: Request): Promise<AuthUser | null> {
  const session = extractSessionFromRequest(req);
  if (!session) return null;

  if (!scmRepo.isLiveSheets()) {
    return session.user.active === false ? null : session.user;
  }

  const users = await scmRepo.getOtorisasiUsers(false, true);
  const live = users.find(
    (u) => u.email.toLowerCase() === session.user.email.toLowerCase()
  );
  if (!live || live.active === false) {
    return null;
  }
  return {
    no: live.no,
    email: live.email,
    userName: live.userName,
    role: live.role,
    active: live.active,
    permissions: live.permissions,
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  void (async () => {
    const liveUser = await resolveLiveSessionUser(req);
    if (!liveUser) {
      clearSessionCookie(req, res);
      res.status(401).json({
        error: 'Sesi tidak valid, telah berakhir, atau akun dinonaktifkan. Silakan login kembali.',
      });
      return;
    }
    req.authUser = liveUser;
    next();
  })().catch(next);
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
