import type { AuthUser, KategoriKebutuhan, UserPermissions } from './types';

export type AppModule =
  | 'dashboard'
  | 'vendors'
  | 'spk'
  | 'procurement'
  | 'db-po'
  | 'ga-readiness'
  | 'logistics'
  | 'goods-receipt'
  | 'stock'
  | 'trace'
  | 'configuration';

export function isAdminRole(user: AuthUser | null): boolean {
  if (!user) return false;
  const roleLower = (user.role ?? '').toLowerCase();
  return (
    roleLower.includes('super admin') ||
    roleLower.includes('superadmin') ||
    roleLower === 'admin' ||
    roleLower.includes('administrator')
  );
}

export function isManagementOrConfigRole(user: AuthUser | null): boolean {
  if (!user) return false;
  if (isAdminRole(user)) return true;
  if (user.permissions.configuration) return true;
  const roleLower = (user.role ?? '').toLowerCase();
  return (
    roleLower.includes('coo') ||
    roleLower.includes('cfo') ||
    roleLower.includes('head') ||
    roleLower.includes('manager') ||
    roleLower.includes('director') ||
    roleLower.includes('direktur') ||
    roleLower.includes('lead')
  );
}

export function canAccessModule(user: AuthUser | null, module: AppModule): boolean {
  if (!user) return false;
  if (isAdminRole(user)) return true;
  const p = user.permissions;
  const coo = canApproveCOO(user);
  const cfo = canApproveCFO(user);

  switch (module) {
    case 'dashboard':
      return Boolean(p.scm || p.ga || p.procurement || p.vm || p.logistic || coo || cfo);
    case 'trace':
      return Boolean(p.scm || p.ga || p.procurement || p.vm || p.logistic || coo || cfo);
    case 'vendors':
      return Boolean(p.scm || p.vm || p.procurement);
    case 'spk':
      return Boolean(p.scm || p.vm || p.procurement || p.logistic || coo);
    case 'procurement':
      return Boolean(p.scm || p.procurement || p.logistic || cfo);
    case 'db-po':
      return Boolean(p.scm || p.procurement || p.logistic || cfo);
    case 'ga-readiness':
      return Boolean(p.scm || p.ga);
    case 'logistics':
      return Boolean(p.scm || p.logistic);
    case 'goods-receipt':
      return Boolean(p.scm || p.logistic);
    case 'stock':
      return Boolean(p.scm || p.logistic || p.ga);
    case 'configuration':
      return isManagementOrConfigRole(user);
    default:
      return false;
  }
}

export function canEditVendors(user: AuthUser | null): boolean {
  if (!user) return false;
  return isAdminRole(user) || Boolean(user.permissions.scm || user.permissions.vm);
}

export function canEditSpk(user: AuthUser | null): boolean {
  if (!user) return false;
  return isAdminRole(user) || Boolean(user.permissions.scm || user.permissions.vm);
}

export function canEditProcurement(user: AuthUser | null): boolean {
  if (!user) return false;
  return isAdminRole(user) || Boolean(user.permissions.scm || user.permissions.procurement);
}

export function canEditGeneral(user: AuthUser | null): boolean {
  if (!user) return false;
  return isAdminRole(user) || Boolean(user.permissions.scm || user.permissions.ga);
}

export function canEditLogistics(user: AuthUser | null): boolean {
  if (!user) return false;
  return isAdminRole(user) || Boolean(user.permissions.scm || user.permissions.logistic);
}

export function canAdjustStock(user: AuthUser | null, kategori?: KategoriKebutuhan): boolean {
  if (!user) return false;
  if (isAdminRole(user) || user.permissions.scm || user.permissions.logistic) return true;
  if (user.permissions.ga) {
    return kategori === undefined || kategori === 'GA';
  }
  return false;
}

export function canEditScm(user: AuthUser | null): boolean {
  if (!user) return false;
  return isAdminRole(user) || Boolean(user.permissions.scm);
}

export function canApproveCOO(user: AuthUser | null): boolean {
  if (!user) return false;
  if (isAdminRole(user)) return true;
  if (user.permissions.approvalCOO) return true;
  const roleLower = (user.role ?? '').toLowerCase();
  return (
    roleLower.includes('coo') ||
    roleLower.includes('chief operating') ||
    roleLower.includes('direktur') ||
    roleLower.includes('director')
  );
}

export function canApproveCFO(user: AuthUser | null): boolean {
  if (!user) return false;
  if (isAdminRole(user)) return true;
  if (user.permissions.approvalCFO) return true;
  const roleLower = (user.role ?? '').toLowerCase();
  return (
    roleLower.includes('cfo') ||
    roleLower.includes('chief financial') ||
    roleLower.includes('finance')
  );
}

export function getDefaultRouteForUser(user: AuthUser | null): string {
  if (!user) return '/login';
  if (canAccessModule(user, 'dashboard')) return '/dashboard';
  if (canAccessModule(user, 'spk')) return '/spk';
  if (canAccessModule(user, 'ga-readiness')) return '/ga-readiness';
  if (canAccessModule(user, 'vendors')) return '/vendors';
  if (canAccessModule(user, 'procurement')) return '/procurement';
  if (canAccessModule(user, 'logistics')) return '/logistics';
  if (canAccessModule(user, 'configuration')) return '/configuration';
  return '/dashboard';
}

const TRUTHY_FLAGS = new Set([
  'YA',
  'Y',
  'YES',
  'TRUE',
  '1',
  'V',
  '✓',
  '✔',
  '☑',
  'OK',
  'AKTIF',
  'ACTIVE',
  'ALLOW',
  'ALLOWED',
  'GRANTED',
  'FULL',
  'EDIT',
  'READ',
  'READ/WRITE',
  'WRITE',
  'X',
  'ADA',
  'BISA',
]);

export function parseSheetFlag(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  const str = String(value ?? '').trim().toUpperCase();
  if (!str) return false;
  return TRUTHY_FLAGS.has(str);
}

export function formatSheetFlag(flag: boolean): string {
  return flag ? 'YA' : 'TIDAK';
}

export function sanitizePermissions(input: Partial<UserPermissions>): UserPermissions {
  const result: UserPermissions = {
    scm: Boolean(input.scm),
    ga: Boolean(input.ga),
    procurement: Boolean(input.procurement),
    vm: Boolean(input.vm),
    logistic: Boolean(input.logistic),
  };
  if (input.approvalCOO !== undefined) result.approvalCOO = Boolean(input.approvalCOO);
  if (input.approvalCFO !== undefined) result.approvalCFO = Boolean(input.approvalCFO);
  if (input.configuration !== undefined) result.configuration = Boolean(input.configuration);
  return result;
}

export function applyRoleBaselinePermissions(
  role: string,
  parsed: UserPermissions,
  rawFlagsEmpty: boolean
): UserPermissions {
  const r = role.toLowerCase();
  const next: UserPermissions = { ...parsed };

  if (
    r.includes('super admin') ||
    r.includes('superadmin') ||
    r === 'admin' ||
    r.includes('administrator')
  ) {
    return {
      scm: true,
      ga: true,
      procurement: true,
      vm: true,
      logistic: true,
      approvalCOO: true,
      approvalCFO: true,
      configuration: true,
    };
  }

  if (rawFlagsEmpty) {
    if (r.includes('coo') || r.includes('chief operating')) {
      next.scm = true;
      next.approvalCOO = true;
      next.configuration = true;
    }
    if (r.includes('cfo') || r.includes('chief financial')) {
      next.procurement = true;
      next.approvalCFO = true;
    }
    if (r.includes('scm')) next.scm = true;
    if (r.includes('procurement')) next.procurement = true;
    if (r.includes('vendor') || r === 'vm' || r.includes('vm ')) next.vm = true;
    if (r.includes('logistic') || r.includes('logistik')) next.logistic = true;
    if (r.includes('general') || r === 'ga' || r.includes('ga ')) next.ga = true;
  }

  return next;
}
