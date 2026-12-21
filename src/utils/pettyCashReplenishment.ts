import type {
  AccountHead,
  AppUser,
  Campus,
  PettyCashTransaction,
  Transaction,
  VoucherEntry,
} from '../core/aplusEngine';
import { doesRecordMatchCampus, resolveCanonicalCampusId } from './campusBinding';
import { isLevel1SuperAdminUser, isUserReadOnlyRole } from '../services/rolePresets';

export const PETTY_CASH_REPLENISHMENT_EVENT = 'aplus-open-petty-replenishment';

export type ReplenishmentSlipStatus = 'unreplenished' | 'pending' | 'replenished';

export type CampusReplenishmentHealth =
  | 'healthy'
  | 'due'
  | 'critical'
  | 'pending_approval';

export interface ReplenishmentCategoryRow {
  category: string;
  count: number;
  amount: number;
  sharePct: number;
}

export interface CampusReplenishmentSnapshot {
  campusId: string;
  campusName: string;
  campusCode: string;
  clientId?: string;
  floatAmount: number;
  currentBalance: number;
  remainingPct: number;
  utilizationPct: number;
  unreplenishedSlips: PettyCashTransaction[];
  pendingSlips: PettyCashTransaction[];
  unreplenishedTotal: number;
  pendingTotal: number;
  suggestedAmount: number;
  categoryBreakdown: ReplenishmentCategoryRow[];
  pendingVouchers: Transaction[];
  health: CampusReplenishmentHealth;
}

export interface NetworkReplenishmentSummary {
  campusSnapshots: CampusReplenishmentSnapshot[];
  totalUnreplenishedSlips: number;
  totalUnreplenishedAmount: number;
  totalPendingVouchers: number;
  totalPendingAmount: number;
  campusesDueCount: number;
  campusesCriticalCount: number;
}

export interface ReplenishmentAccountOption {
  id: string;
  code: string;
  name: string;
  category: string;
}

export function openPettyCashReplenishmentModal(
  campusId?: string,
  tab: 'request' | 'approvals' = 'request'
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(PETTY_CASH_REPLENISHMENT_EVENT, {
      detail: { campusId: campusId || '', tab },
    })
  );
}

/**
 * Determines whether the signed-in user holds controller / approval authority
 * required to approve and post a petty cash replenishment voucher.
 */
export function canUserApproveReplenishment(
  currentUser: Partial<AppUser> | null | undefined,
  isSuperAdmin?: boolean
): boolean {
  if (isSuperAdmin) return true;
  if (!currentUser) return false;
  if (isUserReadOnlyRole(currentUser as any)) return false;
  if (isLevel1SuperAdminUser(currentUser as any)) return true;

  const perm = String((currentUser as any).permissionLevel || '').toLowerCase();
  const role = String(currentUser.role || '').toLowerCase();
  const designation = String((currentUser as any).designation || '').toLowerCase();
  const combined = `${perm} ${role} ${designation}`;

  return (
    perm === 'level_1_platform_super_admin' ||
    perm === 'level_2_client_super_admin' ||
    perm === 'level_3_main_campus_admin' ||
    combined.includes('super_admin') ||
    combined.includes('superadmin') ||
    combined.includes('controller') ||
    combined.includes('director') ||
    combined.includes('owner') ||
    combined.includes('principal') ||
    role === 'admin' ||
    role === 'manager'
  );
}

export function getPettyCashSlipReplenishmentStatus(
  slip: PettyCashTransaction & { replenishmentStatus?: string; replenishmentVoucherId?: string },
  pendingSlipIdSet?: Set<string>,
  approvedSlipIdSet?: Set<string>
): ReplenishmentSlipStatus {
  if (approvedSlipIdSet?.has(slip.id)) return 'replenished';
  if (pendingSlipIdSet?.has(slip.id)) return 'pending';
  const raw = String(slip.replenishmentStatus || '').toLowerCase().trim();
  if (raw === 'replenished' || raw === 'posted' || raw === 'approved') return 'replenished';
  if (raw === 'pending' || raw === 'submitted' || raw === 'requested') return 'pending';
  return 'unreplenished';
}

export function isReplenishmentVoucher(tx: Transaction | null | undefined): boolean {
  if (!tx) return false;
  const meta = (tx as any).metadata || {};
  if (meta.source === 'petty_cash_replenishment' || meta.isPettyCashReplenishment) return true;
  const vno = String(tx.voucherNo || '').toUpperCase();
  return vno.startsWith('PC-REP-') || vno.startsWith('PCR-');
}

export function extractReplenishmentSlipIds(tx: Transaction): string[] {
  const meta = (tx as any).metadata || {};
  if (Array.isArray(meta.coveredSlipIds)) {
    return meta.coveredSlipIds.map((id: any) => String(id)).filter(Boolean);
  }
  return [];
}

function normalizeVoucherStatus(status?: string): 'Pending' | 'Approved' | 'Rejected' {
  const st = String(status || '').toLowerCase();
  if (st === 'approved' || st === 'posted' || st === 'paid') return 'Approved';
  if (st === 'rejected' || st === 'cancelled') return 'Rejected';
  return 'Pending';
}

/**
 * Computes replenishment status for a single campus including unreplenished slips,
 * category grouping, pending replenishment vouchers, and suggested restoration amount.
 */
export function computeCampusReplenishmentSnapshot(params: {
  campus: Campus;
  allCampuses: Campus[];
  pettyCashTransactions: PettyCashTransaction[];
  transactions: Transaction[];
}): CampusReplenishmentSnapshot {
  const { campus, allCampuses, pettyCashTransactions, transactions } = params;

  const repVouchers = (transactions || []).filter(
    (tx) =>
      isReplenishmentVoucher(tx) &&
      doesRecordMatchCampus(tx.campusId, campus.id, allCampuses)
  );

  const pendingVouchers = repVouchers.filter(
    (tx) => normalizeVoucherStatus(tx.status) === 'Pending'
  );
  const approvedVouchers = repVouchers.filter(
    (tx) => normalizeVoucherStatus(tx.status) === 'Approved'
  );

  const pendingSlipIds = new Set<string>();
  const approvedSlipIds = new Set<string>();
  for (const v of pendingVouchers) {
    for (const sid of extractReplenishmentSlipIds(v)) pendingSlipIds.add(sid);
  }
  for (const v of approvedVouchers) {
    for (const sid of extractReplenishmentSlipIds(v)) approvedSlipIds.add(sid);
  }

  const campusDisbursements = (pettyCashTransactions || []).filter(
    (pc) =>
      pc &&
      pc.type === 'Disbursement' &&
      doesRecordMatchCampus(pc.campusId, campus.id, allCampuses)
  );

  const unreplenishedSlips: PettyCashTransaction[] = [];
  const pendingSlips: PettyCashTransaction[] = [];

  for (const slip of campusDisbursements) {
    const st = getPettyCashSlipReplenishmentStatus(
      slip as any,
      pendingSlipIds,
      approvedSlipIds
    );
    if (st === 'unreplenished') unreplenishedSlips.push(slip);
    else if (st === 'pending') pendingSlips.push(slip);
  }

  unreplenishedSlips.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  pendingSlips.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

  const unreplenishedTotal = Math.round(
    unreplenishedSlips.reduce((sum, s) => sum + (Number(s.amount) || 0), 0)
  );
  const pendingTotal = Math.round(
    pendingSlips.reduce((sum, s) => sum + (Number(s.amount) || 0), 0)
  );

  const rawFloat = Number(campus.pettyCashFloat);
  const floatAmount = Number.isFinite(rawFloat) && rawFloat > 0 ? Math.round(rawFloat) : 0;
  const rawCurrent =
    campus.currentPettyCash !== undefined && campus.currentPettyCash !== null
      ? Number(campus.currentPettyCash)
      : floatAmount;
  const currentBalance = Number.isFinite(rawCurrent) ? Math.round(rawCurrent) : 0;

  const remainingPct =
    floatAmount > 0
      ? Math.max(0, Math.min(100, Math.round((currentBalance / floatAmount) * 100)))
      : 100;
  const utilizationPct = floatAmount > 0 ? Math.max(0, 100 - remainingPct) : 0;

  // Prefer actual selected unreplenished spend; fall back to float shortfall if balance is negative
  const shortfall = floatAmount > 0 ? Math.max(0, floatAmount - currentBalance) : Math.max(0, -currentBalance);
  const suggestedAmount = unreplenishedTotal > 0 ? unreplenishedTotal : shortfall;

  const catTotals = new Map<string, { count: number; amount: number }>();
  for (const s of unreplenishedSlips) {
    const key = String(s.category || 'General Expense').trim() || 'General Expense';
    const prev = catTotals.get(key) || { count: 0, amount: 0 };
    catTotals.set(key, { count: prev.count + 1, amount: prev.amount + (Number(s.amount) || 0) });
  }
  const categoryBreakdown: ReplenishmentCategoryRow[] = Array.from(catTotals.entries())
    .map(([category, info]) => ({
      category,
      count: info.count,
      amount: Math.round(info.amount),
      sharePct:
        unreplenishedTotal > 0 ? Math.round((info.amount / unreplenishedTotal) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  let health: CampusReplenishmentHealth = 'healthy';
  if (pendingVouchers.length > 0 && unreplenishedSlips.length === 0) {
    health = 'pending_approval';
  } else if (
    (floatAmount > 0 && remainingPct <= 15) ||
    currentBalance < 0 ||
    (floatAmount > 0 && unreplenishedTotal >= floatAmount * 0.85)
  ) {
    health = 'critical';
  } else if (
    (floatAmount > 0 && remainingPct <= 40) ||
    unreplenishedSlips.length > 0 ||
    pendingVouchers.length > 0
  ) {
    health = 'due';
  }

  return {
    campusId: campus.id,
    campusName: campus.name || campus.code || 'Campus',
    campusCode: campus.code || 'CMP',
    clientId: campus.clientId,
    floatAmount,
    currentBalance,
    remainingPct,
    utilizationPct,
    unreplenishedSlips,
    pendingSlips,
    unreplenishedTotal,
    pendingTotal,
    suggestedAmount,
    categoryBreakdown,
    pendingVouchers,
    health,
  };
}

export function computeNetworkReplenishmentSummary(params: {
  campuses: Campus[];
  pettyCashTransactions: PettyCashTransaction[];
  transactions: Transaction[];
}): NetworkReplenishmentSummary {
  const { campuses = [], pettyCashTransactions = [], transactions = [] } = params;
  const campusSnapshots = campuses.map((campus) =>
    computeCampusReplenishmentSnapshot({
      campus,
      allCampuses: campuses,
      pettyCashTransactions,
      transactions,
    })
  );

  const totalUnreplenishedSlips = campusSnapshots.reduce(
    (s, c) => s + c.unreplenishedSlips.length,
    0
  );
  const totalUnreplenishedAmount = campusSnapshots.reduce(
    (s, c) => s + c.unreplenishedTotal,
    0
  );
  const totalPendingVouchers = campusSnapshots.reduce(
    (s, c) => s + c.pendingVouchers.length,
    0
  );
  const totalPendingAmount = campusSnapshots.reduce(
    (s, c) =>
      s +
      c.pendingVouchers.reduce(
        (vs, v) => vs + (Number(v.totalDebit) || Number(v.totalCredit) || 0),
        0
      ),
    0
  );
  const campusesDueCount = campusSnapshots.filter(
    (c) => c.health === 'due' || c.health === 'critical'
  ).length;
  const campusesCriticalCount = campusSnapshots.filter(
    (c) => c.health === 'critical'
  ).length;

  return {
    campusSnapshots,
    totalUnreplenishedSlips,
    totalUnreplenishedAmount,
    totalPendingVouchers,
    totalPendingAmount,
    campusesDueCount,
    campusesCriticalCount,
  };
}

export function resolvePettyCashAccountHead(
  accountHeads: AccountHead[] = []
): ReplenishmentAccountOption {
  const found =
    accountHeads.find((h) => String(h.name || '').toLowerCase().includes('petty cash')) ||
    accountHeads.find((h) => String(h.name || '').toLowerCase().includes('imprest')) ||
    accountHeads.find((h) => String(h.code || '') === '100-4-02');
  if (found) {
    return {
      id: found.id,
      code: found.code,
      name: found.name,
      category: found.category || 'Asset',
    };
  }
  return {
    id: 'acc-100-4-02',
    code: '100-4-02',
    name: 'Petty Cash Imprest Float',
    category: 'Asset',
  };
}

export function resolveFundingAccountOptions(
  accountHeads: AccountHead[] = [],
  fundingSource: 'CPV' | 'BPV'
): ReplenishmentAccountOption[] {
  const matches = accountHeads.filter((h) => {
    if (!h) return false;
    const name = String(h.name || '').toLowerCase();
    const code = String(h.code || '');
    if (name.includes('petty cash') || name.includes('imprest')) return false;
    if (fundingSource === 'CPV') {
      return name.includes('cash in hand') || code === '100-4-01' || code === '1031';
    }
    return (
      name.includes('bank') ||
      code.startsWith('100-3') ||
      code.startsWith('102') ||
      code.startsWith('104')
    );
  });

  if (matches.length > 0) {
    return matches.map((h) => ({
      id: h.id,
      code: h.code,
      name: h.name,
      category: h.category || 'Asset',
    }));
  }

  return fundingSource === 'CPV'
    ? [{ id: 'acc-100-4-01', code: '100-4-01', name: 'Cash in Hand', category: 'Asset' }]
    : [{ id: 'acc-100-3-01', code: '100-3-01', name: 'Main Bank Account', category: 'Asset' }];
}

export function generateReplenishmentVoucherNo(
  campusCode: string,
  dateIso: string,
  existingTransactions: Transaction[] = []
): string {
  const cleanCode = String(campusCode || 'CMP')
    .replace(/[^a-zA-Z0-9]+/g, '')
    .toUpperCase()
    .slice(0, 6);
  const compactDate = String(dateIso || new Date().toISOString().slice(0, 10))
    .slice(0, 10)
    .replace(/-/g, '');
  const prefix = `PC-REP-${cleanCode}-${compactDate}-`;
  let maxSeq = 0;
  for (const tx of existingTransactions) {
    const vno = String(tx?.voucherNo || '');
    if (vno.startsWith(prefix)) {
      const seq = Number(vno.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export interface BuildReplenishmentVoucherParams {
  campus: Campus;
  allCampuses: Campus[];
  selectedSlips: PettyCashTransaction[];
  fundingSource: 'CPV' | 'BPV';
  creditAccount: ReplenishmentAccountOption;
  debitAccount: ReplenishmentAccountOption;
  voucherDate: string;
  chequeNo?: string;
  remarks?: string;
  requestedBy: string;
  existingTransactions: Transaction[];
  overrideAmount?: number;
}

/**
 * Builds a balanced double-entry petty cash replenishment voucher strictly in Pending status
 * so a finance controller must approve it before the imprest float is restored.
 */
export function buildReplenishmentVoucherPayload(
  params: BuildReplenishmentVoucherParams
): Omit<Transaction, 'id'> & {
  id: string;
  clientId?: string;
  payee?: string;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
  metadata: Record<string, any>;
} {
  const {
    campus,
    allCampuses,
    selectedSlips,
    fundingSource,
    creditAccount,
    debitAccount,
    voucherDate,
    chequeNo,
    remarks,
    requestedBy,
    existingTransactions,
    overrideAmount,
  } = params;

  const slipsTotal = Math.round(
    selectedSlips.reduce((sum, s) => sum + (Number(s.amount) || 0), 0)
  );
  const amount =
    overrideAmount !== undefined && Number(overrideAmount) > 0
      ? Math.round(Number(overrideAmount))
      : slipsTotal;

  if (amount <= 0) {
    throw new Error('Replenishment amount must be greater than zero.');
  }

  const canonicalCampusId = resolveCanonicalCampusId(campus.id, allCampuses) || campus.id;
  const dateIso = String(voucherDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const voucherNo = generateReplenishmentVoucherNo(campus.code, dateIso, existingTransactions);
  const id = `tx-pcrep-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const nowIso = new Date().toISOString();

  const slipRefs = selectedSlips
    .map((s) => (s.trNo ? `TR-${s.trNo}` : s.voucherNo || s.id))
    .slice(0, 12);
  const refSuffix =
    selectedSlips.length > 12 ? ` (+${selectedSlips.length - 12} more)` : '';
  const narrationBase = `Petty Cash Imprest Replenishment for ${campus.name} (${campus.code}) covering ${selectedSlips.length} slip${
    selectedSlips.length === 1 ? '' : 's'
  }${slipRefs.length > 0 ? `: ${slipRefs.join(', ')}${refSuffix}` : ''}`;
  const fullNarration = remarks?.trim()
    ? `${narrationBase} — ${remarks.trim()}`
    : narrationBase;

  const entries: VoucherEntry[] = [
    {
      id: `${id}-dr`,
      accountId: debitAccount.id,
      accountCode: debitAccount.code,
      accountName: debitAccount.name,
      debit: amount,
      credit: 0,
      description: `Restore petty cash imprest float (${campus.code})`,
    },
    {
      id: `${id}-cr`,
      accountId: creditAccount.id,
      accountCode: creditAccount.code,
      accountName: creditAccount.name,
      debit: 0,
      credit: amount,
      description:
        fundingSource === 'BPV' && chequeNo?.trim()
          ? `Bank replenishment cheque/ref ${chequeNo.trim()}`
          : `Replenishment funded from ${creditAccount.name}`,
    },
  ];

  const categoryTotals: Record<string, number> = {};
  for (const s of selectedSlips) {
    const k = String(s.category || 'General Expense').trim() || 'General Expense';
    categoryTotals[k] = Math.round((categoryTotals[k] || 0) + (Number(s.amount) || 0));
  }

  return {
    id,
    voucherNo,
    voucherType: fundingSource,
    date: dateIso,
    campusId: canonicalCampusId,
    ...(campus.clientId ? { clientId: campus.clientId } : {}),
    narration: fullNarration,
    chequeNo: fundingSource === 'BPV' ? chequeNo?.trim() || '' : '',
    payee: `${campus.name} Petty Cash Custodian`,
    entries,
    totalDebit: amount,
    totalCredit: amount,
    // Strict governance: replenishment vouchers always enter Pending queue for controller approval
    status: 'Pending',
    preparedBy: requestedBy || 'Branch Accountant',
    createdBy: requestedBy || 'Branch Accountant',
    createdAt: nowIso,
    updatedAt: nowIso,
    metadata: {
      source: 'petty_cash_replenishment',
      isPettyCashReplenishment: true,
      requiresControllerApproval: true,
      coveredSlipIds: selectedSlips.map((s) => s.id),
      coveredSlipCount: selectedSlips.length,
      coveredSlipsTotal: slipsTotal,
      categoryTotals,
      requestedBy: requestedBy || 'Branch Accountant',
      requestedAt: nowIso,
      campusFloatBefore: Number(campus.pettyCashFloat) || 0,
      campusBalanceBefore: Number(campus.currentPettyCash) || 0,
      fundingSource,
    },
  };
}
