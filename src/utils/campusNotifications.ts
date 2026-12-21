import type {
  AppUser,
  Campus,
  PettyCashTransaction,
  Transaction,
} from '../core/aplusEngine';
import {
  resolveEffectiveCampusScope,
  doesRecordMatchCampus,
  type EffectiveCampusScope,
} from './campusBinding';

import {
  buildPeriodLockKey,
  getMonthDateBounds,
  type CampusPeriodLockRecord,
  type PeriodLockCashRecordLike,
} from './fiscalPeriodClosing';

export type ProactiveAlertType =
  | 'LOW_PETTY_CASH'
  | 'PENDING_APPROVAL'
  | 'UNRECONCILED_BANK_TX'
  | 'OVERDUE_CASH_COUNT'
  | 'MONTH_CLOSE_BLOCKER';

export type ProactiveAlertCategory = 'petty_cash' | 'approvals' | 'bank' | 'cash_close';

export type ProactiveAlertSeverity = 'critical' | 'warning' | 'info';

export interface ProactiveDashboardAlert {
  id: string;
  type: ProactiveAlertType;
  category: ProactiveAlertCategory;
  severity: ProactiveAlertSeverity;
  title: string;
  message: string;
  campusId: string;
  campusName: string;
  campusCode: string;
  createdAt: string;
  actionTab: 'pettycash' | 'alltransactions' | 'reconciliation' | 'cashreconciliation' | 'periods';
  actionLabel: string;
  actionPayload: { campusId: string; filterStatus?: 'Pending' };
  read: boolean;
  metadata: {
    // Petty cash fields
    currentPettyCash?: number;
    pettyCashFloat?: number;
    remainingPercent?: number;
    utilizedPercent?: number;
    shortfallToReplenish?: number;
    unreplenishedDisbursements?: number;
    // Pending approval fields
    pendingCount?: number;
    draftCount?: number;
    totalPendingAmount?: number;
    oldestPendingDate?: string;
    maxDaysPending?: number;
    voucherNosPreview?: string[];
    voucherTypeBreakdown?: Record<string, number>;
    // Bank reconciliation fields
    unreconciledCount?: number;
    unreconciledAmount?: number;
    daysOverdue?: number;
    // Physical cash & month-end close fields
    cashVarianceAmount?: number;
    latestCashCertNo?: string;
    yearMonth?: string;
    blockerCount?: number;
  };
}

export interface ProactiveNotificationSummary {
  scope: EffectiveCampusScope;
  scopeLabel: string;
  scopedCampusCount: number;
  alerts: ProactiveDashboardAlert[];
  allActiveAlertsBeforeDismiss: ProactiveDashboardAlert[];
  dismissedInScopeCount: number;
  unreadCount: number;
  criticalCount: number;
  warningCount: number;
  lowPettyCashAlertCount: number;
  pendingApprovalAlertCount: number;
  unreconciledBankAlertCount: number;
  cashAndCloseAlertCount: number;
  totalPendingVoucherCount: number;
  totalPendingVoucherAmount: number;
  totalPettyCashShortfall: number;
}

const APPROVER_ROLES = new Set([
  'level_1_platform_super_admin',
  'level_2_client_super_admin',
  'level_3_sub_campus_admin',
  'campus_accountant',
  'principal',
  'superadmin',
  'super_admin',
  'admin',
]);

export function canUserApproveVouchers(
  user: AppUser | null | undefined,
  isSuperAdmin?: boolean
): boolean {
  if (isSuperAdmin) return true;
  if (!user) return false;
  if (user.readOnly === true) return false;
  const role = String(user.role || '').toLowerCase().trim();
  const perm = String((user as any).permissionLevel || '').toLowerCase().trim();
  if (role === 'read_only' || role === 'auditor' || role === 'viewer') return false;
  return (
    APPROVER_ROLES.has(role) ||
    APPROVER_ROLES.has(perm) ||
    role.includes('admin') ||
    role.includes('accountant') ||
    role.includes('principal')
  );
}

function parseDateMs(raw?: string): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const dmy = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(trimmed);
  const parsed = dmy
    ? Date.parse(`${dmy[3]}-${dmy[2]}-${dmy[1]}`)
    : Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}

function daysBetween(olderMs: number | null, nowMs: number): number {
  if (olderMs === null) return 0;
  const diff = Math.floor((nowMs - olderMs) / 86400000);
  return diff > 0 ? diff : 0;
}

export function formatShortPkr(amount: number): string {
  const rounded = Math.round(Number(amount) || 0);
  const abs = Math.abs(rounded).toLocaleString('en-PK');
  return rounded < 0 ? `-PKR ${abs}` : `PKR ${abs}`;
}

export function evaluateLowPettyCashAlert(params: {
  campus: Campus;
  pettyCashTransactions: PettyCashTransaction[];
  now: Date;
  readMap: Record<string, boolean>;
}): ProactiveDashboardAlert | null {
  const { campus, pettyCashTransactions, now, readMap } = params;
  if (campus.status === 'inactive') return null;

  const rawFloat = Number(campus.pettyCashFloat ?? 0);
  const rawCurrent =
    campus.currentPettyCash !== undefined && campus.currentPettyCash !== null
      ? Number(campus.currentPettyCash)
      : rawFloat;

  const currentPettyCash = Number.isFinite(rawCurrent) ? rawCurrent : 0;
  const pettyCashFloat = Number.isFinite(rawFloat) && rawFloat > 0 ? rawFloat : 0;

  const unreplenishedDisbursements = pettyCashTransactions
    .filter(
      (pc) =>
        doesRecordMatchCampus(pc.campusId, campus.id, [campus]) &&
        pc.type === 'Disbursement'
    )
    .reduce((sum, pc) => sum + (Number(pc.amount) || 0), 0);

  // Case 1: Float configured (> 0)
  if (pettyCashFloat > 0) {
    const remainingPercent = Math.max(
      0,
      Math.min(100, Math.round((currentPettyCash / pettyCashFloat) * 100))
    );
    const utilizedPercent = Math.max(0, 100 - remainingPercent);
    const warningCeiling = Math.max(
      pettyCashFloat * 0.35,
      Math.min(15000, pettyCashFloat * 0.5)
    );
    const criticalCeiling = Math.min(pettyCashFloat * 0.15, 5000);

    const isLow = currentPettyCash <= warningCeiling || remainingPercent <= 35;
    if (!isLow) return null;

    const isCritical =
      currentPettyCash <= 0 ||
      remainingPercent <= 15 ||
      currentPettyCash <= criticalCeiling;

    const shortfallToReplenish = Math.max(0, pettyCashFloat - currentPettyCash);
    const id = `notif-pc-overdue-${campus.id}`;
    const campusLabel = campus.name || campus.code || 'Campus Branch';
    const campusCode = campus.code || 'CMP';

    return {
      id,
      type: 'LOW_PETTY_CASH',
      category: 'petty_cash',
      severity: isCritical ? 'critical' : 'warning',
      title:
        currentPettyCash <= 0
          ? `Petty Cash Depleted — ${campusLabel}`
          : `Low Petty Cash Balance — ${campusLabel}`,
      message: `${formatShortPkr(currentPettyCash)} remaining of ${formatShortPkr(
        pettyCashFloat
      )} imprest float (${remainingPercent}% left). ${
        unreplenishedDisbursements > 0
          ? `Unreplenished spend: ${formatShortPkr(unreplenishedDisbursements)}.`
          : `Replenish ${formatShortPkr(shortfallToReplenish)} to restore full float.`
      }`,
      campusId: campus.id,
      campusName: campusLabel,
      campusCode,
      createdAt: now.toISOString(),
      actionTab: 'pettycash',
      actionLabel: 'Replenish Float',
      actionPayload: { campusId: campus.id },
      read: Boolean(readMap[id]),
      metadata: {
        currentPettyCash,
        pettyCashFloat,
        remainingPercent,
        utilizedPercent,
        shortfallToReplenish,
        unreplenishedDisbursements,
      },
    };
  }

  // Case 2: No float configured (0) but petty cash balance is negative (overdrawn)
  if (currentPettyCash < 0) {
    const id = `notif-pc-overdue-${campus.id}`;
    const campusLabel = campus.name || campus.code || 'Campus Branch';
    const campusCode = campus.code || 'CMP';
    const shortfall = Math.abs(currentPettyCash);
    return {
      id,
      type: 'LOW_PETTY_CASH',
      category: 'petty_cash',
      severity: 'critical',
      title: `Overdrawn Petty Cash — ${campusLabel}`,
      message: `Current petty cash is ${formatShortPkr(
        currentPettyCash
      )} with no active imprest float. Allocate or replenish at least ${formatShortPkr(
        shortfall
      )}.`,
      campusId: campus.id,
      campusName: campusLabel,
      campusCode,
      createdAt: now.toISOString(),
      actionTab: 'pettycash',
      actionLabel: 'Replenish Float',
      actionPayload: { campusId: campus.id },
      read: Boolean(readMap[id]),
      metadata: {
        currentPettyCash,
        pettyCashFloat: 0,
        remainingPercent: 0,
        utilizedPercent: 100,
        shortfallToReplenish: shortfall,
        unreplenishedDisbursements,
      },
    };
  }

  return null;
}

export function evaluatePendingApprovalAlert(params: {
  campus: Campus;
  transactions: Transaction[];
  canApprove: boolean;
  now: Date;
  readMap: Record<string, boolean>;
}): ProactiveDashboardAlert | null {
  const { campus, transactions, canApprove, now, readMap } = params;

  const campusPending = transactions.filter(
    (tx) =>
      doesRecordMatchCampus(tx.campusId, campus.id, [campus]) &&
      tx.status === 'Pending'
  );
  const campusDrafts = transactions.filter(
    (tx) =>
      doesRecordMatchCampus(tx.campusId, campus.id, [campus]) &&
      tx.status === 'Draft'
  );

  const pendingCount = campusPending.length;
  const draftCount = campusDrafts.length;
  if (pendingCount === 0 && draftCount === 0) return null;

  const targetList = pendingCount > 0 ? campusPending : campusDrafts;
  const totalPendingAmount = targetList.reduce(
    (sum, tx) => sum + (Number(tx.totalDebit) || Number(tx.totalCredit) || 0),
    0
  );

  let oldestMs: number | null = null;
  let oldestPendingDate = '';
  const voucherTypeBreakdown: Record<string, number> = {};

  for (const tx of targetList) {
    const vType = String(tx.voucherType || 'JV').toUpperCase();
    voucherTypeBreakdown[vType] = (voucherTypeBreakdown[vType] || 0) + 1;

    const txMs = parseDateMs(tx.date);
    if (txMs !== null && (oldestMs === null || txMs < oldestMs)) {
      oldestMs = txMs;
      oldestPendingDate = tx.date;
    }
  }

  const maxDaysPending = daysBetween(oldestMs, now.getTime());
  const voucherNosPreview = targetList
    .slice(0, 3)
    .map((tx) => tx.voucherNo)
    .filter(Boolean);

  const severity: ProactiveAlertSeverity =
    pendingCount > 0 && (maxDaysPending >= 3 || pendingCount >= 5)
      ? 'critical'
      : pendingCount > 0
      ? 'warning'
      : 'info';

  const id = `notif-pending-app-${campus.id}`;
  const campusLabel = campus.name || campus.code || 'Campus Branch';
  const campusCode = campus.code || 'CMP';

  const countText =
    pendingCount > 0
      ? `${pendingCount} pending voucher${pendingCount === 1 ? '' : 's'}${
          draftCount > 0 ? ` (+${draftCount} draft)` : ''
        }`
      : `${draftCount} unsubmitted draft voucher${draftCount === 1 ? '' : 's'}`;

  const ageText =
    maxDaysPending > 0 ? ` · Oldest ${maxDaysPending}d ago` : '';

  return {
    id,
    type: 'PENDING_APPROVAL',
    category: 'approvals',
    severity,
    title:
      pendingCount > 0
        ? `Pending Voucher Approvals — ${campusLabel}`
        : `Draft Vouchers Awaiting Submission — ${campusLabel}`,
    message: `${countText} totaling ${formatShortPkr(
      totalPendingAmount
    )} awaiting ${canApprove ? 'verification and sign-off' : 'approver review'}${ageText}.`,
    campusId: campus.id,
    campusName: campusLabel,
    campusCode,
    createdAt: now.toISOString(),
    actionTab: 'alltransactions',
    actionLabel: canApprove ? 'Review & Approve' : 'View Pending Queue',
    actionPayload: { campusId: campus.id, filterStatus: 'Pending' },
    read: Boolean(readMap[id]),
    metadata: {
      pendingCount,
      draftCount,
      totalPendingAmount,
      oldestPendingDate,
      maxDaysPending,
      voucherNosPreview,
      voucherTypeBreakdown,
    },
  };
}

export function evaluateUnreconciledBankAlert(params: {
  campus: Campus;
  transactions: Transaction[];
  reconciledBankTxIds: Record<string, boolean>;
  now: Date;
  readMap: Record<string, boolean>;
}): ProactiveDashboardAlert | null {
  const { campus, transactions, reconciledBankTxIds, now, readMap } = params;

  const unreconciled = transactions.filter(
    (tx) =>
      doesRecordMatchCampus(tx.campusId, campus.id, [campus]) &&
      (tx.voucherType === 'BPV' || tx.voucherType === 'BRV') &&
      tx.status !== 'Rejected' &&
      tx.status !== 'Cancelled' &&
      !reconciledBankTxIds[tx.id]
  );

  if (unreconciled.length === 0) return null;

  const unreconciledAmount = unreconciled.reduce(
    (sum, tx) => sum + (Number(tx.totalDebit) || Number(tx.totalCredit) || 0),
    0
  );

  let maxDays = 0;
  for (const tx of unreconciled) {
    const days = daysBetween(parseDateMs(tx.date), now.getTime());
    if (days > maxDays) maxDays = days;
  }

  // Surface unreconciled bank alerts only when uncleared >= 7 days or high volume (>= 3)
  if (maxDays < 7 && unreconciled.length < 3) return null;

  const id = `notif-bank-unrec-${campus.id}`;
  const campusLabel = campus.name || campus.code || 'Campus Branch';
  const campusCode = campus.code || 'CMP';

  return {
    id,
    type: 'UNRECONCILED_BANK_TX',
    category: 'bank',
    severity: maxDays >= 14 ? 'critical' : 'warning',
    title: `Uncleared Bank Vouchers — ${campusLabel}`,
    message: `${unreconciled.length} bank voucher${
      unreconciled.length === 1 ? '' : 's'
    } totaling ${formatShortPkr(unreconciledAmount)} un-reconciled (${maxDays}d oldest).`,
    campusId: campus.id,
    campusName: campusLabel,
    campusCode,
    createdAt: now.toISOString(),
    actionTab: 'reconciliation',
    actionLabel: 'Reconcile Bank',
    actionPayload: { campusId: campus.id },
    read: Boolean(readMap[id]),
    metadata: {
      unreconciledCount: unreconciled.length,
      unreconciledAmount,
      voucherNosPreview: unreconciled.slice(0, 3).map((t) => t.voucherNo),
      daysOverdue: maxDays,
    },
  };
}

export function evaluateOverdueCashCountAlert(params: {
  campus: Campus;
  transactions: Transaction[];
  cashRecords: PeriodLockCashRecordLike[];
  now: Date;
  readMap: Record<string, boolean>;
}): ProactiveDashboardAlert | null {
  const { campus, transactions, cashRecords, now, readMap } = params;
  if (campus.status === 'inactive') return null;

  const scopedRecords = (cashRecords || [])
    .filter(
      (r) =>
        r &&
        (doesRecordMatchCampus(r.campusId, campus.id, [campus]) ||
          r.campusId === 'all')
    )
    .sort((a, b) => {
      const tA = Date.parse(a.createdAt || a.date || '') || 0;
      const tB = Date.parse(b.createdAt || b.date || '') || 0;
      return tB - tA;
    });

  const latest = scopedRecords[0] || null;
  const campusLabel = campus.name || campus.code || 'Campus Branch';
  const campusCode = campus.code || 'CMP';
  const id = `notif-cash-7day-${campus.id}`;

  if (!latest) {
    const hasCashTx = (transactions || []).some(
      (tx) =>
        doesRecordMatchCampus(tx.campusId, campus.id, [campus]) &&
        (tx.voucherType === 'CPV' || tx.voucherType === 'CRV')
    );
    if (!hasCashTx) return null;

    return {
      id,
      type: 'OVERDUE_CASH_COUNT',
      category: 'cash_close',
      severity: 'warning',
      title: `Physical Cash Safe Count Missing — ${campusLabel}`,
      message: `Cash transactions exist for ${campusLabel}, but no certified Physical Cash Safe Count is recorded under the 7-day policy.`,
      campusId: campus.id,
      campusName: campusLabel,
      campusCode,
      createdAt: now.toISOString(),
      actionTab: 'cashreconciliation',
      actionLabel: 'Count Safe Cash',
      actionPayload: { campusId: campus.id },
      read: Boolean(readMap[id]),
      metadata: {
        daysOverdue: 7,
      },
    };
  }

  const latestMs = parseDateMs(latest.createdAt || latest.date);
  const daysSince = daysBetween(latestMs, now.getTime());
  const absVar = Math.abs(Math.round(Number(latest.varianceAmount) || 0));
  const hasVariance = latest.status !== 'Balanced' && absVar > 0;
  const isOverdue = daysSince >= 7;

  if (!hasVariance && !isOverdue) return null;

  return {
    id,
    type: 'OVERDUE_CASH_COUNT',
    category: 'cash_close',
    severity: hasVariance || daysSince >= 10 ? 'critical' : 'warning',
    title: hasVariance
      ? `Cash Safe ${latest.status} Detected — ${campusLabel}`
      : `7-Day Physical Cash Count Overdue (${daysSince}d) — ${campusLabel}`,
    message: hasVariance
      ? `Certificate ${latest.certificateNo || ''} reported a ${latest.status.toLowerCase()} of ${formatShortPkr(absVar)} (${latest.date}). Review or re-count safe.`
      : `Last certified count ${latest.certificateNo || ''} was ${daysSince} days ago (${latest.date}). Institutional 7-day safe verification due.`,
    campusId: campus.id,
    campusName: campusLabel,
    campusCode,
    createdAt: now.toISOString(),
    actionTab: 'cashreconciliation',
    actionLabel: 'Verify Safe Cash',
    actionPayload: { campusId: campus.id },
    read: Boolean(readMap[id]),
    metadata: {
      daysOverdue: daysSince,
      cashVarianceAmount: absVar,
      latestCashCertNo: latest.certificateNo,
    },
  };
}

export function evaluateMonthClosePendingAlert(params: {
  campus: Campus;
  transactions: Transaction[];
  reconciledBankTxIds: Record<string, boolean>;
  periodLocks: Record<string, CampusPeriodLockRecord>;
  now: Date;
  readMap: Record<string, boolean>;
}): ProactiveDashboardAlert | null {
  const { campus, transactions, reconciledBankTxIds, periodLocks, now, readMap } = params;
  if (campus.status === 'inactive') return null;

  // Check previous calendar month for unlocked activity
  const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevYm = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;
  const prevBounds = getMonthDateBounds(prevYm);
  const campusLock = periodLocks[buildPeriodLockKey(campus.id, prevYm)];
  const allLock = periodLocks[buildPeriodLockKey('all', prevYm)];

  if (campusLock?.status === 'Locked' || allLock?.status === 'Locked') {
    return null;
  }

  const prevMonthVouchers = (transactions || []).filter((tx) => {
    if (!doesRecordMatchCampus(tx.campusId, campus.id, [campus])) return false;
    const d = String(tx.date || '').slice(0, 10);
    return Boolean(d && d >= prevBounds.startDate && d <= prevBounds.endDate);
  });

  if (prevMonthVouchers.length === 0) return null;

  const pendingCount = prevMonthVouchers.filter((t) =>
    ['pending', 'draft', 'submitted'].some((k) => String(t.status || '').toLowerCase().includes(k))
  ).length;
  const unrecBankCount = prevMonthVouchers.filter(
    (t) =>
      (t.voucherType === 'BPV' || t.voucherType === 'BRV') &&
      !String(t.status || '').toLowerCase().includes('reject') &&
      !reconciledBankTxIds[t.id]
  ).length;

  const id = `notif-month-close-${campus.id}-${prevYm}`;
  const campusLabel = campus.name || campus.code || 'Campus Branch';
  const campusCode = campus.code || 'CMP';

  return {
    id,
    type: 'MONTH_CLOSE_BLOCKER',
    category: 'cash_close',
    severity: pendingCount > 0 || unrecBankCount > 0 ? 'warning' : 'info',
    title: `${prevBounds.monthLabel} Period Still Open — ${campusLabel}`,
    message: `${prevMonthVouchers.length} posted vouchers in ${prevBounds.monthLabel} are not locked yet${
      pendingCount + unrecBankCount > 0
        ? ` (${pendingCount} pending approvals, ${unrecBankCount} uncleared bank vouchers).`
        : '. Ready to close & generate Closing Audit Pack.'
    }`,
    campusId: campus.id,
    campusName: campusLabel,
    campusCode,
    createdAt: now.toISOString(),
    actionTab: 'periods',
    actionLabel: 'Review Month Close',
    actionPayload: { campusId: campus.id },
    read: Boolean(readMap[id]),
    metadata: {
      yearMonth: prevYm,
      pendingCount,
      unreconciledCount: unrecBankCount,
      blockerCount: (pendingCount > 0 ? 1 : 0) + (unrecBankCount > 0 ? 1 : 0),
    },
  };
}

const SEVERITY_RANK: Record<ProactiveAlertSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

const CATEGORY_RANK: Record<ProactiveAlertCategory, number> = {
  petty_cash: 0,
  cash_close: 1,
  approvals: 2,
  bank: 3,
};

export function computeScopedDashboardNotifications(params: {
  campuses: Campus[];
  transactions: Transaction[];
  pettyCashTransactions: PettyCashTransaction[];
  currentUser: AppUser | null | undefined;
  isSuperAdmin?: boolean;
  currentCampusId?: string | null;
  reconciledBankTxIds?: Record<string, boolean>;
  cashReconciliationRecords?: PeriodLockCashRecordLike[];
  periodLocks?: Record<string, CampusPeriodLockRecord>;
  readMap?: Record<string, boolean>;
  dismissedMap?: Record<string, boolean>;
  now?: Date;
}): ProactiveNotificationSummary {
  const {
    campuses = [],
    transactions = [],
    pettyCashTransactions = [],
    currentUser,
    isSuperAdmin = false,
    currentCampusId = 'all',
    reconciledBankTxIds = {},
    cashReconciliationRecords,
    periodLocks,
    readMap = {},
    dismissedMap = {},
    now = new Date(),
  } = params;

  const scope = resolveEffectiveCampusScope({
    campuses,
    currentUser,
    isSuperAdmin,
    currentCampusId,
  });

  const canApprove = canUserApproveVouchers(currentUser, isSuperAdmin);

  const scopedCampuses: Campus[] =
    scope.isBranchLocked
      ? scope.authorizedCampuses.filter((c) => scope.allowedCampusIds.has(c.id))
      : scope.activeCampusId !== 'all'
      ? scope.authorizedCampuses.filter((c) => c.id === scope.activeCampusId)
      : scope.authorizedCampuses;

  let scopeLabel = 'All Authorized Campuses';
  if (scopedCampuses.length === 1 && (scope.isBranchLocked || scope.activeCampusId !== 'all')) {
    const c = scopedCampuses[0];
    scopeLabel = `${c.name} (${c.code})`;
  } else if (scope.activeCampusId !== 'all') {
    const matched = campuses.find((c) => c.id === scope.activeCampusId);
    scopeLabel = matched ? `${matched.name} (${matched.code})` : 'Selected Campus';
  } else {
    scopeLabel =
      scopedCampuses.length === 1
        ? `${scopedCampuses[0].name} (${scopedCampuses[0].code})`
        : `Consolidated (${scopedCampuses.length} Campuses)`;
  }

  const allActiveAlertsBeforeDismiss: ProactiveDashboardAlert[] = [];

  for (const campus of scopedCampuses) {
    const pettyAlert = evaluateLowPettyCashAlert({
      campus,
      pettyCashTransactions,
      now,
      readMap,
    });
    if (pettyAlert) allActiveAlertsBeforeDismiss.push(pettyAlert);

    const approvalAlert = evaluatePendingApprovalAlert({
      campus,
      transactions,
      canApprove,
      now,
      readMap,
    });
    if (approvalAlert) allActiveAlertsBeforeDismiss.push(approvalAlert);

    const bankAlert = evaluateUnreconciledBankAlert({
      campus,
      transactions,
      reconciledBankTxIds,
      now,
      readMap,
    });
    if (bankAlert) allActiveAlertsBeforeDismiss.push(bankAlert);

    if (cashReconciliationRecords !== undefined) {
      const cashAlert = evaluateOverdueCashCountAlert({
        campus,
        transactions,
        cashRecords: cashReconciliationRecords,
        now,
        readMap,
      });
      if (cashAlert) allActiveAlertsBeforeDismiss.push(cashAlert);
    }

    if (periodLocks !== undefined) {
      const closeAlert = evaluateMonthClosePendingAlert({
        campus,
        transactions,
        reconciledBankTxIds,
        periodLocks,
        now,
        readMap,
      });
      if (closeAlert) allActiveAlertsBeforeDismiss.push(closeAlert);
    }
  }

  allActiveAlertsBeforeDismiss.sort((a, b) => {
    const sevDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (sevDiff !== 0) return sevDiff;
    const catDiff = CATEGORY_RANK[a.category] - CATEGORY_RANK[b.category];
    if (catDiff !== 0) return catDiff;
    return a.campusName.localeCompare(b.campusName);
  });

  const alerts = allActiveAlertsBeforeDismiss.filter((a) => !dismissedMap[a.id]);
  const dismissedInScopeCount = allActiveAlertsBeforeDismiss.length - alerts.length;

  let unreadCount = 0;
  let criticalCount = 0;
  let warningCount = 0;
  let lowPettyCashAlertCount = 0;
  let pendingApprovalAlertCount = 0;
  let unreconciledBankAlertCount = 0;
  let cashAndCloseAlertCount = 0;
  let totalPendingVoucherCount = 0;
  let totalPendingVoucherAmount = 0;
  let totalPettyCashShortfall = 0;

  for (const alert of alerts) {
    if (!alert.read) unreadCount += 1;
    if (alert.severity === 'critical') criticalCount += 1;
    else if (alert.severity === 'warning') warningCount += 1;

    if (alert.category === 'petty_cash') {
      lowPettyCashAlertCount += 1;
      totalPettyCashShortfall += alert.metadata.shortfallToReplenish || 0;
    } else if (alert.category === 'approvals') {
      pendingApprovalAlertCount += 1;
      totalPendingVoucherCount +=
        (alert.metadata.pendingCount || 0) + (alert.metadata.draftCount || 0);
      totalPendingVoucherAmount += alert.metadata.totalPendingAmount || 0;
    } else if (alert.category === 'bank') {
      unreconciledBankAlertCount += 1;
    } else if (alert.category === 'cash_close') {
      cashAndCloseAlertCount += 1;
    }
  }

  return {
    scope,
    scopeLabel,
    scopedCampusCount: scopedCampuses.length,
    alerts,
    allActiveAlertsBeforeDismiss,
    dismissedInScopeCount,
    unreadCount,
    criticalCount,
    warningCount,
    lowPettyCashAlertCount,
    pendingApprovalAlertCount,
    unreconciledBankAlertCount,
    cashAndCloseAlertCount,
    totalPendingVoucherCount,
    totalPendingVoucherAmount,
    totalPettyCashShortfall,
  };
}
