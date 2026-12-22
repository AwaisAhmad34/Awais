import { Campus, Transaction, PettyCashTransaction, AccountHead, AuditLogEntry, AppUser } from '../core/aplusEngine';
import { SchoolClientOrganization, ExtendedCampusNode } from './platformSiteAdminService';
import { SubscriptionInvoice } from './billingAndSubscriptionService';

export const SEED_CLIENTS: SchoolClientOrganization[] = [];

export const SEED_MULTI_TENANT_CAMPUSES: ExtendedCampusNode[] = [];

// Scratch Setup Mode: All pre-seeded users and site owner removed
export const SEED_MULTI_TENANT_USERS: AppUser[] = [];

function isLevel1AdminUser(user: AppUser | null | undefined): boolean {
  if (!user) return false;
  const role = String(user.role || '').toLowerCase();
  const perm = String((user as any).permissionLevel || '').toLowerCase();
  return (
    role === 'level_1_platform_super_admin' ||
    perm === 'level_1_platform_super_admin' ||
    (role === 'admin' && !user.clientId && !user.campusId) ||
    ((role === 'superadmin' || role === 'super_admin') && !user.clientId && !user.campusId)
  );
}

function isLevel2ClientOwnerUser(user: AppUser | null | undefined): boolean {
  if (!user || isLevel1AdminUser(user)) return false;
  const role = String(user.role || '').toLowerCase();
  const perm = String((user as any).permissionLevel || '').toLowerCase();
  return (
    role === 'level_2_client_super_admin' ||
    role === 'level_2_client_admin' ||
    perm === 'level_2_client_super_admin' ||
    perm === 'level_2_client_admin' ||
    role.includes('client_super_admin') ||
    Boolean(user.clientId && role.includes('client_admin'))
  );
}

function buildCampusAliasLookup(campuses: Campus[]): Map<string, Campus> {
  const map = new Map<string, Campus>();
  for (const c of campuses || []) {
    if (!c) continue;
    if (c.id) map.set(String(c.id).trim().toLowerCase(), c);
    if (c.code) map.set(String(c.code).trim().toLowerCase(), c);
    if (c.name) map.set(String(c.name).trim().toLowerCase(), c);
  }
  return map;
}

function matchesCampusSet(
  rawCampusId: string | null | undefined,
  authorizedIds: Set<string>,
  authorizedKeys: Set<string>,
  lookup: Map<string, Campus>
): boolean {
  const clean = String(rawCampusId || '').trim();
  if (!clean) return false;
  const low = clean.toLowerCase();
  if (authorizedIds.has(clean) || authorizedKeys.has(low)) return true;
  const matched = lookup.get(low);
  return Boolean(matched && authorizedIds.has(matched.id));
}

function buildAuthorizedKeys(campuses: Campus[]): { ids: Set<string>; keys: Set<string> } {
  const ids = new Set<string>();
  const keys = new Set<string>();
  for (const c of campuses) {
    if (!c) continue;
    if (c.id) {
      ids.add(c.id);
      keys.add(String(c.id).trim().toLowerCase());
    }
    if (c.code) keys.add(String(c.code).trim().toLowerCase());
    if (c.name) keys.add(String(c.name).trim().toLowerCase());
  }
  return { ids, keys };
}

/**
 * Filter campuses strictly according to authenticated user's organization and permissions
 */
export function filterCampusesForUser(allCampuses: Campus[], user: AppUser | null | undefined): Campus[] {
  if (!user) return [];

  // Level 1: Platform Super Admin sees all
  if (isLevel1AdminUser(user)) {
    return allCampuses;
  }

  // Level 2: Client Owner (Main Campus Admin & Organization Owner)
  const isLevel2 = isLevel2ClientOwnerUser(user);
  const userClientId = user.clientId || (isLevel2 ? 'client-aplus' : null);

  if (isLevel2 && userClientId) {
    const rawPermitted = Array.isArray(user.permittedCampusIds)
      ? user.permittedCampusIds.filter(Boolean).map((v) => String(v).trim())
      : [];
    const isAllPermitted =
      rawPermitted.length === 0 || rawPermitted.some((v) => v.toLowerCase() === 'all');
    const orgCampuses = allCampuses.filter((c) => {
      // 1. STRICT MULTI-TENANT BOUNDARY: Must belong to user's client organization
      if (c.clientId && c.clientId !== userClientId) return false;
      if (!c.clientId && userClientId !== 'client-aplus') return false;
      return true;
    });

    // 2. Client Owner with 'all' clearance sees all subordinate branches of their client
    if (isAllPermitted) return orgCampuses;

    const permittedKeys = new Set(rawPermitted.map((v) => v.toLowerCase()));
    const userCampusKey = String(user.campusId || '').trim().toLowerCase();
    const userCampusNode = userCampusKey ? buildCampusAliasLookup(orgCampuses).get(userCampusKey) : undefined;
    const resolvedMainId = userCampusNode?.id || user.campusId || '';

    const scoped = orgCampuses.filter((c) => {
      const idLow = String(c.id || '').trim().toLowerCase();
      const codeLow = String(c.code || '').trim().toLowerCase();
      const nameLow = String(c.name || '').trim().toLowerCase();
      const parentLow = String(c.parentCampusId || '').trim().toLowerCase();

      const isOwnMain =
        c.isMainCampus ||
        (Boolean(userCampusKey) && (idLow === userCampusKey || codeLow === userCampusKey || nameLow === userCampusKey));
      const isSubOfMain =
        Boolean(resolvedMainId && c.parentCampusId === resolvedMainId) ||
        Boolean(userCampusKey && parentLow === userCampusKey);
      const isPermitted =
        permittedKeys.has(idLow) ||
        (Boolean(codeLow) && permittedKeys.has(codeLow)) ||
        (Boolean(nameLow) && permittedKeys.has(nameLow));

      return isOwnMain || isSubOfMain || isPermitted;
    });

    // If a Level 2 owner's main campus has subordinate branches in the same org that haven't set parentCampusId yet,
    // return all orgCampuses so owners never lose access to newly synced sub-campuses inside their own tenant.
    return scoped.length > 0 ? scoped : orgCampuses;
  }

  // Level 3 & 4: Sub-Campus Admin / Staff
  const rawAllowed = [
    ...(Array.isArray(user.permittedCampusIds) ? user.permittedCampusIds : []),
    user.campusId,
    (user as any).campusName,
  ]
    .filter((v) => v && String(v).trim().toLowerCase() !== 'all')
    .map((v) => String(v).trim().toLowerCase());
  const allowedKeys = new Set(rawAllowed);

  return allCampuses.filter((c) => {
    // Strict client isolation check
    if (user.clientId && c.clientId && c.clientId !== user.clientId) return false;
    const idLow = String(c.id || '').trim().toLowerCase();
    const codeLow = String(c.code || '').trim().toLowerCase();
    const nameLow = String(c.name || '').trim().toLowerCase();
    return (
      allowedKeys.has(idLow) ||
      (Boolean(codeLow) && allowedKeys.has(codeLow)) ||
      (Boolean(nameLow) && allowedKeys.has(nameLow))
    );
  });
}

/**
 * Filter transactions strictly according to authenticated user
 * Aplus NEVER sees Apex transactions; Apex NEVER sees Aplus transactions!
 */
export function filterTransactionsForUser(
  allTransactions: Transaction[],
  user: AppUser | null | undefined,
  allCampuses: Campus[]
): Transaction[] {
  if (!user) return [];

  // Level 1: Platform Super Admin
  if (isLevel1AdminUser(user)) {
    return allTransactions;
  }

  const authorizedCampuses = filterCampusesForUser(allCampuses, user);
  const { ids, keys } = buildAuthorizedKeys(authorizedCampuses);
  const lookup = buildCampusAliasLookup(allCampuses);

  return allTransactions.filter((tx) => {
    // If transaction has explicit clientId, must match user.clientId
    if (user.clientId && tx.clientId && tx.clientId !== user.clientId) {
      return false;
    }
    return matchesCampusSet(tx.campusId, ids, keys, lookup);
  });
}

/**
 * Filter petty cash transactions strictly according to authenticated user
 */
export function filterPettyCashForUser(
  allPettyCash: PettyCashTransaction[],
  user: AppUser | null | undefined,
  allCampuses: Campus[]
): PettyCashTransaction[] {
  if (!user) return [];

  if (isLevel1AdminUser(user)) {
    return allPettyCash;
  }

  const authorizedCampuses = filterCampusesForUser(allCampuses, user);
  const { ids, keys } = buildAuthorizedKeys(authorizedCampuses);
  const lookup = buildCampusAliasLookup(allCampuses);

  return allPettyCash.filter((pt) => {
    if (user.clientId && pt.clientId && pt.clientId !== user.clientId) {
      return false;
    }
    return matchesCampusSet(pt.campusId, ids, keys, lookup);
  });
}

/**
 * Filter invoices strictly according to authenticated user
 */
export function filterInvoicesForUser(
  allInvoices: SubscriptionInvoice[],
  user: AppUser | null | undefined
): SubscriptionInvoice[] {
  if (!user) return [];

  // Level 1: Platform Super Admin sees all invoices
  if (isLevel1AdminUser(user)) {
    return allInvoices;
  }

  // Level 2: Main Campus Admin sees only their own client invoices
  if (user.clientId) {
    return allInvoices.filter((inv) => inv.clientId === user.clientId);
  }

  return [];
}

/**
 * Filter audit logs strictly according to authenticated user
 */
export function filterAuditLogsForUser(
  allLogs: AuditLogEntry[],
  user: AppUser | null | undefined,
  allCampuses: Campus[]
): AuditLogEntry[] {
  if (!user) return [];

  if (isLevel1AdminUser(user)) {
    return allLogs;
  }

  const authorizedCampuses = filterCampusesForUser(allCampuses, user);
  const { ids, keys } = buildAuthorizedKeys(authorizedCampuses);
  const lookup = buildCampusAliasLookup(allCampuses);

  return allLogs.filter((log) => {
    if (user.clientId && log.clientId && log.clientId !== user.clientId) {
      return false;
    }
    return log.campusId === 'all' || matchesCampusSet(log.campusId, ids, keys, lookup);
  });
}

/**
 * Check if Main Campus Administrator is allowed to create a new sub-campus
 * (Validates subscription maximum campus limit)
 */
export function validateCampusCreationLimit(params: {
  user: AppUser;
  client: SchoolClientOrganization;
  currentCampuses: Campus[];
}): { allowed: boolean; currentCount: number; maxLimit: number; message: string } {
  const { user, client, currentCampuses } = params;

  if (
    user.role === 'level_1_platform_super_admin' ||
    user.role === 'admin'
  ) {
    return {
      allowed: true,
      currentCount: currentCampuses.length,
      maxLimit: 999,
      message: 'Platform Super Admin has unlimited campus creation clearance.',
    };
  }

  // Count existing campuses for this client
  const clientCampuses = currentCampuses.filter(
    (c) => c.clientId === client.id || (!c.clientId && client.id === 'client-aplus')
  );

  const currentCount = clientCampuses.length;
  const maxLimit = client.maxCampuses || 8;

  if (currentCount >= maxLimit) {
    return {
      allowed: false,
      currentCount,
      maxLimit,
      message: `Subscription Campus Limit Reached (${currentCount}/${maxLimit} registered). Please contact Platform Administration to upgrade your subscription tier before registering additional sub-campuses.`,
    };
  }

  return {
    allowed: true,
    currentCount,
    maxLimit,
    message: `Campus creation allowed (${currentCount}/${maxLimit} registered).`,
  };
}
