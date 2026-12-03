import type { AccountHead, AppUser } from '../core/aplusEngine';
import {
  isClientOwnerUser,
  isPlatformSuperAdminUser,
  resolveCampusIdForUser,
} from './campusBinding';

export interface ChartOfAccountsAccess {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canDeleteCustom: boolean;
  canSyncOfficial: boolean;
  canSwitchCampusValues: boolean;
  roleLabel: string;
}

const RBAC_STORAGE_KEY = 'aplus_campus_rbac_master_v1';

function readStoredCoaOverride(): {
  create?: boolean;
  edit?: boolean;
  delete?: boolean;
} | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(RBAC_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const ov = parsed?.featurePolicyOverrides?.create_account_heads;
    return ov && typeof ov === 'object' ? ov : null;
  } catch {
    return null;
  }
}

export function resolveChartOfAccountsAccess(
  user: AppUser | null | undefined,
  isSuperAdminFlag?: boolean,
  featureOverrides?: Record<string, any> | null
): ChartOfAccountsAccess {
  if (isPlatformSuperAdminUser(user, isSuperAdminFlag)) {
    return {
      canCreate: true,
      canEdit: true,
      canDelete: true,
      canDeleteCustom: true,
      canSyncOfficial: true,
      canSwitchCampusValues: true,
      roleLabel: 'Platform Super Admin',
    };
  }

  if (isClientOwnerUser(user, isSuperAdminFlag)) {
    return {
      canCreate: true,
      canEdit: true,
      canDelete: false,
      canDeleteCustom: true,
      canSyncOfficial: true,
      canSwitchCampusValues: true,
      roleLabel: 'Level 2 Organization Owner',
    };
  }

  const role = String(user?.role || '').toLowerCase();
  const perm = String((user as any)?.permissionLevel || '').toLowerCase();
  const isMainCampusAdmin =
    role === 'level_3_main_campus_admin' || perm === 'level_3_main_campus_admin';

  const override =
    (featureOverrides && typeof featureOverrides === 'object'
      ? featureOverrides.create_account_heads
      : null) || readStoredCoaOverride();

  const overrideCreate = Boolean(override && override.create === true);
  const overrideEdit = Boolean(override && override.edit === true);

  return {
    canCreate: overrideCreate,
    canEdit: overrideCreate || overrideEdit,
    canDelete: false,
    canDeleteCustom: false,
    canSyncOfficial: isMainCampusAdmin || overrideCreate,
    canSwitchCampusValues: false,
    roleLabel: isMainCampusAdmin ? 'Main Campus Admin' : 'Branch User',
  };
}

export function isCreditNormalAccount(
  category: string,
  code?: string,
  accountType?: string,
  name?: string
): boolean {
  const c = String(code || '').toLowerCase();
  const t = String(accountType || '').toLowerCase();
  const n = String(name || '').toLowerCase();
  const isAssetContra =
    c.startsWith('100-2') ||
    t.includes('depreciation') ||
    n.includes('accumulated') ||
    n.includes('depreciation reserve');
  if (category === 'Asset') return isAssetContra;
  if (category === 'Expense') return false;
  return true;
}

export function suggestNextAccountCode(
  accountHeads: Pick<AccountHead, 'code'>[],
  groupCode: string
): string {
  const prefix = String(groupCode || '').trim();
  if (!prefix) return '';
  let maxNum = 0;
  for (const head of accountHeads || []) {
    const code = String(head?.code || '').trim();
    if (!code.startsWith(`${prefix}-`)) continue;
    const parts = code.split('-');
    const last = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(last) && last > maxNum) {
      maxNum = last;
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(2, '0')}`;
}

export function buildNewAccountHeadPayload(
  input: Partial<AccountHead> & { campusId?: string },
  options: {
    currentUser?: AppUser | null;
    activeCampusId?: string | null;
    campuses?: Array<{ id: string }>;
  } = {}
): AccountHead {
  const code = String(input.code || input.ledgerCode || '').trim();
  const name = String(input.name || '').trim();
  if (!code || !name) {
    throw new Error('Account code and account title are required.');
  }

  const category = (input.category || 'Expense') as AccountHead['category'];
  const openingAmount = Number(input.balance) || 0;
  const slug = code.replace(/[^a-zA-Z0-9_-]/g, '-');
  const id = input.id || `acc-${slug}-${Date.now()}`;

  const rawCampusId =
    input.campusId ||
    (options.activeCampusId && options.activeCampusId !== 'all'
      ? options.activeCampusId
      : '') ||
    resolveCampusIdForUser(
      (options.campuses || []) as any,
      options.currentUser || undefined
    );

  const targetCampusId =
    rawCampusId && rawCampusId !== 'all' ? String(rawCampusId).trim() : '';

  const creditNormal = isCreditNormalAccount(
    category,
    code,
    input.accountType || input.type,
    name
  );

  const campusBalances: Record<string, number> = {
    ...(input.campusBalances || {}),
  };
  const campusDebitBalances: Record<string, number> = {
    ...(input.campusDebitBalances || {}),
  };
  const campusCreditBalances: Record<string, number> = {
    ...(input.campusCreditBalances || {}),
  };

  if (openingAmount !== 0 && targetCampusId && campusBalances[targetCampusId] === undefined) {
    campusBalances[targetCampusId] = openingAmount;
    const dr = !creditNormal ? Math.max(0, openingAmount) : Math.max(0, -openingAmount);
    const cr = !creditNormal ? Math.max(0, -openingAmount) : Math.max(0, openingAmount);
    campusDebitBalances[targetCampusId] = dr;
    campusCreditBalances[targetCampusId] = cr;
  }

  const totalBalance =
    Object.keys(campusBalances).length > 0
      ? Object.values(campusBalances).reduce((sum, v) => sum + (Number(v) || 0), 0)
      : openingAmount;

  return {
    id,
    code,
    ledgerCode: String(input.ledgerCode || code).trim(),
    accountId: String(input.accountId || code).trim(),
    name,
    category,
    type: String(
      input.type || (category === 'Revenue' ? 'Income' : category)
    ).trim(),
    balance: totalBalance,
    mainCode: String(input.mainCode || code.split('-')[0] || '500').trim(),
    mainAccount: String(input.mainAccount || '').trim(),
    groupCode: String(
      input.groupCode || code.split('-').slice(0, 2).join('-') || '500-1'
    ).trim(),
    groupName: String(
      input.groupName || input.accountType || category
    ).trim(),
    accountType: String(
      input.accountType || input.groupName || input.type || category
    ).trim(),
    description: input.description ? String(input.description).trim() : undefined,
    parentAccountId: input.parentAccountId ? String(input.parentAccountId).trim() : undefined,
    parentAccountCode: input.parentAccountCode ? String(input.parentAccountCode).trim() : undefined,
    clientId:
      input.clientId ||
      (options.currentUser?.clientId ? String(options.currentUser.clientId) : undefined),
    ...(Object.keys(campusBalances).length > 0 ? { campusBalances } : {}),
    ...(Object.keys(campusDebitBalances).length > 0 ? { campusDebitBalances } : {}),
    ...(Object.keys(campusCreditBalances).length > 0 ? { campusCreditBalances } : {}),
    ...( { isCustom: true } as any ),
  };
}
