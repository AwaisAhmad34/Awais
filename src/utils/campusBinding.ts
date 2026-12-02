import type { AppUser, Campus } from '../core/aplusEngine';
import { filterCampusesForUser } from '../services/multiTenantDataService';

export interface EffectiveCampusScope {
  isSuperAdmin: boolean;
  isClientOwner: boolean;
  canSwitchCampuses: boolean;
  isBranchLocked: boolean;
  lockedCampusId: string;
  activeCampusId: string; // specific campusId or 'all' (only when canSwitchCampuses)
  authorizedCampuses: Campus[];
  allowedCampusIds: Set<string>;
}

export function isPlatformSuperAdminUser(
  user: AppUser | null | undefined,
  isSuperAdminFlag?: boolean
): boolean {
  if (!user) return Boolean(isSuperAdminFlag);
  const role = String(user.role || '').toLowerCase();
  const perm = String((user as any).permissionLevel || '').toLowerCase();
  if (
    role === 'level_1_platform_super_admin' ||
    perm === 'level_1_platform_super_admin' ||
    (role === 'admin' && !user.clientId && !user.campusId) ||
    (role === 'superadmin' && !user.clientId && !user.campusId) ||
    (role === 'super_admin' && !user.clientId && !user.campusId)
  ) {
    return true;
  }
  return Boolean(isSuperAdminFlag && !user.clientId && !user.campusId);
}

export function isClientOwnerUser(
  user: AppUser | null | undefined,
  isSuperAdminFlag?: boolean
): boolean {
  if (!user || isPlatformSuperAdminUser(user, isSuperAdminFlag)) return false;
  const role = String(user.role || '').toLowerCase();
  const perm = String((user as any).permissionLevel || '').toLowerCase();
  return (
    role === 'level_2_client_super_admin' ||
    perm === 'level_2_client_super_admin' ||
    Boolean(user.clientId && role.includes('client_super_admin'))
  );
}

export function resolveCampusIdForUser(
  campuses: Campus[],
  user: AppUser | null | undefined
): string {
  if (!user) return '';
  const list = Array.isArray(campuses) ? campuses : [];
  const candidates: string[] = [];

  if (user.campusId && user.campusId !== 'all') {
    candidates.push(String(user.campusId).trim());
  }
  const permitted = Array.isArray((user as any).permittedCampusIds)
    ? (user as any).permittedCampusIds
    : [];
  for (const p of permitted) {
    if (p && p !== 'all') {
      candidates.push(String(p).trim());
    }
  }

  for (const raw of candidates) {
    const low = raw.toLowerCase();
    const matched = list.find(
      (c) =>
        c.id === raw ||
        (c.code && String(c.code).trim().toLowerCase() === low) ||
        (c.name && String(c.name).trim().toLowerCase() === low)
    );
    if (matched) return matched.id;
  }

  return candidates[0] || '';
}

export function getAuthorizedCampusesForUser(params: {
  campuses: Campus[];
  currentUser: AppUser | null | undefined;
  isSuperAdmin?: boolean;
}): Campus[] {
  const { campuses, currentUser, isSuperAdmin } = params;
  const list = Array.isArray(campuses) ? campuses : [];
  if (!currentUser) return [];

  if (isPlatformSuperAdminUser(currentUser, isSuperAdmin)) {
    return list;
  }

  if (isClientOwnerUser(currentUser, isSuperAdmin)) {
    return filterCampusesForUser(list, currentUser);
  }

  // Branch-locked user (Level 3/4 Campus Admin, Accountant, Cashier, Staff, Auditor)
  const resolvedId = resolveCampusIdForUser(list, currentUser);
  const permitted = Array.isArray((currentUser as any).permittedCampusIds)
    ? (currentUser as any).permittedCampusIds.filter((x: string) => x && x !== 'all')
    : [];

  const targetKeys = new Set(
    [
      resolvedId,
      currentUser.campusId && currentUser.campusId !== 'all' ? currentUser.campusId : '',
      ...permitted,
    ]
      .filter(Boolean)
      .map((v) => String(v).trim().toLowerCase())
  );

  if (targetKeys.size === 0) {
    return [];
  }

  const matched = list.filter((c) => {
    if (currentUser.clientId && c.clientId && c.clientId !== currentUser.clientId) {
      return false;
    }
    const idMatch = targetKeys.has(String(c.id).trim().toLowerCase());
    const codeMatch = c.code ? targetKeys.has(String(c.code).trim().toLowerCase()) : false;
    return idMatch || codeMatch;
  });

  if (matched.length > 0) return matched;
  return filterCampusesForUser(list, currentUser);
}

export function resolveEffectiveCampusScope(params: {
  campuses: Campus[];
  currentUser: AppUser | null | undefined;
  isSuperAdmin?: boolean;
  currentCampusId?: string | null;
}): EffectiveCampusScope {
  const { campuses, currentUser, isSuperAdmin, currentCampusId } = params;
  const list = Array.isArray(campuses) ? campuses : [];
  const superAdmin = isPlatformSuperAdminUser(currentUser, isSuperAdmin);
  const clientOwner = isClientOwnerUser(currentUser, isSuperAdmin);
  const canSwitchCampuses = superAdmin || clientOwner;
  const isBranchLocked = !canSwitchCampuses;

  const authorizedCampuses = getAuthorizedCampusesForUser({
    campuses: list,
    currentUser,
    isSuperAdmin: superAdmin,
  });

  const allowedCampusIds = new Set(authorizedCampuses.map((c) => c.id));
  const resolvedOwnId = resolveCampusIdForUser(list, currentUser);

  if (isBranchLocked) {
    const lockedCampusId = resolvedOwnId || authorizedCampuses[0]?.id || '';
    if (lockedCampusId && allowedCampusIds.size === 0) {
      allowedCampusIds.add(lockedCampusId);
    }
    return {
      isSuperAdmin: false,
      isClientOwner: false,
      canSwitchCampuses: false,
      isBranchLocked: true,
      lockedCampusId,
      activeCampusId: lockedCampusId,
      authorizedCampuses,
      allowedCampusIds,
    };
  }

  const requested = currentCampusId && currentCampusId !== 'all' ? currentCampusId : 'all';
  const activeCampusId =
    requested !== 'all' && (superAdmin || allowedCampusIds.has(requested))
      ? requested
      : 'all';

  return {
    isSuperAdmin: superAdmin,
    isClientOwner: clientOwner,
    canSwitchCampuses: true,
    isBranchLocked: false,
    lockedCampusId: '',
    activeCampusId,
    authorizedCampuses,
    allowedCampusIds,
  };
}

export function filterRecordsByCampusScope<
  T extends { campusId?: string; clientId?: string }
>(
  records: T[],
  scope: EffectiveCampusScope,
  currentUser?: AppUser | null
): T[] {
  const list = Array.isArray(records) ? records : [];
  const userClientId = currentUser?.clientId;

  return list.filter((rec) => {
    if (!scope.isSuperAdmin && userClientId && rec.clientId && rec.clientId !== userClientId) {
      return false;
    }

    const recCampusId = String(rec.campusId || '');

    if (scope.isBranchLocked) {
      if (scope.allowedCampusIds.size > 0) {
        return scope.allowedCampusIds.has(recCampusId);
      }
      return Boolean(scope.lockedCampusId) && recCampusId === scope.lockedCampusId;
    }

    if (scope.activeCampusId !== 'all') {
      if (recCampusId !== scope.activeCampusId) return false;
      return scope.isSuperAdmin || scope.allowedCampusIds.has(recCampusId);
    }

    if (scope.isSuperAdmin) return true;
    return scope.allowedCampusIds.has(recCampusId);
  });
}

function toSortableTimestamp(value: unknown): number {
  if (!value || typeof value !== 'string') return 0;
  const trimmed = value.trim();
  // Support DD/MM/YYYY or DD-MM-YYYY as well as ISO YYYY-MM-DD
  const dmy = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(trimmed);
  if (dmy) {
    const t = Date.parse(`${dmy[3]}-${dmy[2]}-${dmy[1]}`);
    return Number.isNaN(t) ? 0 : t;
  }
  const t = Date.parse(trimmed);
  return Number.isNaN(t) ? 0 : t;
}

export function sortRecentRecordsDesc<
  T extends { date?: string; createdAt?: string; voucherNo?: string; id?: string }
>(records: T[]): T[] {
  return [...(records || [])].sort((a, b) => {
    const dateDiff = toSortableTimestamp(b.date) - toSortableTimestamp(a.date);
    if (dateDiff !== 0) return dateDiff;

    const createdDiff =
      toSortableTimestamp(b.createdAt) - toSortableTimestamp(a.createdAt);
    if (createdDiff !== 0) return createdDiff;

    const aNo = String(a.voucherNo || a.id || '');
    const bNo = String(b.voucherNo || b.id || '');
    return bNo.localeCompare(aNo);
  });
}
