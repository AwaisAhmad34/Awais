import type { AccountantNotePriority, QuickNotePrefillPayload } from './accountantQuickNotes';

export interface PeriodLockTransactionLike {
  id: string;
  voucherNo: string;
  voucherType?: string;
  campusId?: string;
  date?: string;
  narration?: string;
  status?: string;
  totalDebit?: number;
  totalCredit?: number;
}

export interface PeriodLockCashRecordLike {
  id: string;
  certificateNo?: string;
  campusId: string;
  campusName?: string;
  date?: string;
  createdAt?: string;
  status: 'Balanced' | 'Shortage' | 'Overage';
  varianceAmount: number;
  targetBookLabel?: string;
}

export interface PeriodLockQuickNoteLike {
  id: string;
  campusId: string;
  category: string;
  priority: AccountantNotePriority | string;
  completed: boolean;
  text: string;
  voucherRef?: string;
}

export interface CampusPeriodLockRecord {
  id: string;
  key: string;
  clientId?: string;
  campusId: string;
  campusName: string;
  campusCode?: string;
  yearMonth: string; // YYYY-MM
  monthLabel: string;
  periodId?: string;
  status: 'Open' | 'Locked';
  lockedAt?: string;
  lockedBy?: string;
  lockedByRole?: string;
  overrideUsed?: boolean;
  overrideReason?: string;
  unresolvedAtClose?: number;
  closingSummary?: {
    totalVouchers: number;
    approvedVouchers: number;
    pendingVouchers: number;
    unreconciledBankVouchers: number;
    totalDebit: number;
    totalCredit: number;
    latestCashCertNo?: string;
    cashVarianceAmount?: number;
  };
  reopenedAt?: string;
  reopenedBy?: string;
  updatedAt: string;
}

export interface ClosingBlockerItem {
  id: 'pending_vouchers' | 'bank_reconciliation' | 'physical_cash' | 'quick_notes';
  title: string;
  passed: boolean;
  severity: 'critical' | 'warning' | 'ok';
  count: number;
  amount: number;
  detail: string;
  actionTab: 'alltransactions' | 'reconciliation' | 'cashreconciliation' | 'quicknotes';
  actionLabel: string;
  previewRefs: string[];
}

export interface MonthClosingReadinessReport {
  campusId: string;
  campusName: string;
  yearMonth: string;
  monthLabel: string;
  startDate: string;
  endDate: string;
  readyToClose: boolean;
  totalBlockers: number;
  blockerItems: ClosingBlockerItem[];
  stats: {
    totalVouchers: number;
    approvedVouchers: number;
    pendingVouchers: number;
    rejectedVouchers: number;
    totalDebit: number;
    totalCredit: number;
    bankVoucherCount: number;
    bankClearedCount: number;
    unreconciledBankCount: number;
    unreconciledBankAmount: number;
    openHighPriorityNotesCount: number;
    latestCashCertNo?: string;
    latestCashDate?: string;
    latestCashStatus?: 'Balanced' | 'Shortage' | 'Overage';
    cashVarianceAmount: number;
    cashCountMissingOrOverdue: boolean;
  };
}

export const FISCAL_PERIOD_LOCKS_STORAGE_KEY = 'aplus_fiscal_period_locks_v1';
export const PERIOD_LOCKS_UPDATED_EVENT = 'aplus-period-locks-updated';

export function buildPeriodLockKey(campusId: string, yearMonth: string): string {
  const cId = String(campusId || 'all').trim() || 'all';
  const ym = String(yearMonth || '').slice(0, 7);
  return `${cId}__${ym}`;
}

export function getMonthDateBounds(yearMonth: string): {
  yearMonth: string;
  startDate: string;
  endDate: string;
  monthLabel: string;
} {
  const cleaned = /^\d{4}-\d{2}$/.test(String(yearMonth || '').trim())
    ? String(yearMonth).trim()
    : new Date().toISOString().slice(0, 7);
  const [yStr, mStr] = cleaned.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = Number(mStr) || 1;
  const lastDay = new Date(year, month, 0).getDate();
  const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
  const endDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  const monthLabel = new Date(year, month - 1, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
  return { yearMonth: `${year}-${String(month).padStart(2, '0')}`, startDate, endDate, monthLabel };
}

export function listMonthsForFiscalPeriod(
  startDate?: string,
  endDate?: string
): Array<{ yearMonth: string; monthLabel: string; startDate: string; endDate: string }> {
  const start = startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : `${new Date().getFullYear()}-07-01`;
  const end = endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate) ? endDate : `${new Date().getFullYear() + 1}-06-30`;

  const [sy, sm] = start.slice(0, 7).split('-').map(Number);
  const [ey, em] = end.slice(0, 7).split('-').map(Number);
  const months: Array<{ yearMonth: string; monthLabel: string; startDate: string; endDate: string }> = [];

  let y = sy;
  let m = sm;
  let guard = 0;
  while ((y < ey || (y === ey && m <= em)) && guard < 24) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    months.push(getMonthDateBounds(ym));
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }

  return months;
}

export function readStoredPeriodLocks(): Record<string, CampusPeriodLockRecord> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(FISCAL_PERIOD_LOCKS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeStoredPeriodLocks(locks: Record<string, CampusPeriodLockRecord>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(FISCAL_PERIOD_LOCKS_STORAGE_KEY, JSON.stringify(locks || {}));
    window.dispatchEvent(new CustomEvent(PERIOD_LOCKS_UPDATED_EVENT, { detail: locks }));
  } catch {}
}

export function canOverridePeriodCloseBlockers(
  user: { role?: string; permissionLevel?: string; isSuperAdmin?: boolean } | null | undefined,
  isSuperAdminFlag?: boolean
): boolean {
  if (isSuperAdminFlag || user?.isSuperAdmin) return true;
  if (!user) return false;
  const role = String(user.role || '').toLowerCase().trim();
  const perm = String(user.permissionLevel || '').toLowerCase().trim();
  if (
    perm === 'level_1_platform_super_admin' ||
    perm === 'level_2_client_super_admin' ||
    perm === 'level_3_main_campus_admin'
  ) {
    return true;
  }
  return (
    role === 'level_1_platform_super_admin' ||
    role === 'level_2_client_super_admin' ||
    role === 'level_3_main_campus_admin' ||
    role === 'superadmin' ||
    role === 'super_admin' ||
    role === 'admin' ||
    role === 'owner'
  );
}

export function isTransactionDateLockedByPolicy(params: {
  date?: string | null;
  campusId?: string | null;
  locks?: Record<string, CampusPeriodLockRecord>;
  periods?: Array<{ id?: string; name?: string; startDate?: string; endDate?: string; status?: string }>;
}): { locked: boolean; reason?: string; lockRecord?: CampusPeriodLockRecord } {
  const { date, campusId, periods } = params;
  const isoDate = String(date || '').slice(0, 10);
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return { locked: false };
  }

  const ym = isoDate.slice(0, 7);
  const locksMap = params.locks ?? readStoredPeriodLocks();

  const candidateKeys: string[] = [];
  if (campusId && campusId !== 'all') {
    candidateKeys.push(buildPeriodLockKey(campusId, ym));
  }
  candidateKeys.push(buildPeriodLockKey('all', ym));

  for (const key of candidateKeys) {
    const rec = locksMap[key];
    if (rec && rec.status === 'Locked') {
      return {
        locked: true,
        lockRecord: rec,
        reason: `Accounting month ${rec.monthLabel} is CLOSED & LOCKED for ${rec.campusName} (locked by ${rec.lockedBy || 'Finance Controller'}). Unlock the period first or post into an open month.`,
      };
    }
  }

  if (Array.isArray(periods)) {
    const matchedClosed = periods.find(
      (p) =>
        p &&
        p.status === 'Closed' &&
        p.startDate &&
        p.endDate &&
        isoDate >= p.startDate.slice(0, 10) &&
        isoDate <= p.endDate.slice(0, 10)
    );
    if (matchedClosed) {
      return {
        locked: true,
        reason: `Fiscal period "${matchedClosed.name || 'Closed Period'}" is currently CLOSED. Reopen the period in Month-End Close & Periods to modify transactions dated ${isoDate}.`,
      };
    }
  }

  return { locked: false };
}

export function evaluateMonthClosingReadiness(params: {
  campusId: string;
  campusName: string;
  yearMonth: string;
  transactions: PeriodLockTransactionLike[];
  reconciledBankTxIds?: Record<string, boolean>;
  cashReconciliationRecords?: PeriodLockCashRecordLike[];
  quickNotes?: PeriodLockQuickNoteLike[];
  now?: Date;
}): MonthClosingReadinessReport {
  const {
    campusId,
    campusName,
    yearMonth,
    transactions = [],
    reconciledBankTxIds = {},
    cashReconciliationRecords = [],
    quickNotes = [],
    now = new Date(),
  } = params;

  const { startDate, endDate, monthLabel, yearMonth: normalizedYm } = getMonthDateBounds(yearMonth);
  const isAll = !campusId || campusId === 'all';

  const scopedMonthVouchers = (transactions || []).filter((tx) => {
    if (!tx) return false;
    if (!isAll && tx.campusId && tx.campusId !== campusId) return false;
    const d = String(tx.date || '').slice(0, 10);
    return Boolean(d && d >= startDate && d <= endDate);
  });

  const nonRejectedVouchers = scopedMonthVouchers.filter((tx) => {
    const st = String(tx.status || '').toLowerCase();
    return !st.includes('reject') && !st.includes('cancel');
  });

  const pendingOrDraftVouchers = scopedMonthVouchers.filter((tx) => {
    const st = String(tx.status || 'Pending').toLowerCase();
    return st.includes('pending') || st.includes('draft') || st.includes('submit');
  });

  const approvedVouchers = scopedMonthVouchers.filter((tx) => {
    const st = String(tx.status || '').toLowerCase();
    return st.includes('approv') || st.includes('posted') || st.includes('paid');
  });

  const rejectedVouchers = scopedMonthVouchers.filter((tx) => {
    const st = String(tx.status || '').toLowerCase();
    return st.includes('reject') || st.includes('cancel');
  });

  const totalDebit = nonRejectedVouchers.reduce((s, t) => s + (Number(t.totalDebit) || 0), 0);
  const totalCredit = nonRejectedVouchers.reduce((s, t) => s + (Number(t.totalCredit) || 0), 0);
  const pendingAmount = pendingOrDraftVouchers.reduce(
    (s, t) => s + (Number(t.totalDebit) || Number(t.totalCredit) || 0),
    0
  );

  // Bank vouchers in month (BPV & BRV, excluding rejected)
  const bankVouchers = nonRejectedVouchers.filter(
    (tx) => tx.voucherType === 'BPV' || tx.voucherType === 'BRV'
  );
  const unreconciledBank = bankVouchers.filter((tx) => !reconciledBankTxIds[tx.id]);
  const bankClearedCount = bankVouchers.length - unreconciledBank.length;
  const unreconciledBankAmount = unreconciledBank.reduce(
    (s, t) => s + (Number(t.totalDebit) || Number(t.totalCredit) || 0),
    0
  );

  // Physical cash reconciliation check (certified count in/for month or within 7 days of reference point)
  const scopedCashCounts = (cashReconciliationRecords || [])
    .filter((rec) => rec && (isAll || rec.campusId === campusId || rec.campusId === 'all'))
    .sort((a, b) => {
      const tA = Date.parse(a.createdAt || a.date || '') || 0;
      const tB = Date.parse(b.createdAt || b.date || '') || 0;
      return tB - tA;
    });

  const monthCashCounts = scopedCashCounts.filter((rec) => {
    const d = String(rec.date || rec.createdAt || '').slice(0, 10);
    return d >= startDate && d <= endDate;
  });

  const latestCash = monthCashCounts[0] || scopedCashCounts[0] || null;
  const hasCashActivityInMonth = nonRejectedVouchers.some(
    (tx) => tx.voucherType === 'CPV' || tx.voucherType === 'CRV'
  );

  let cashCountMissingOrOverdue = false;
  let cashIssueDetail = '';
  let cashVarianceAmount = 0;

  if (!latestCash) {
    if (hasCashActivityInMonth) {
      cashCountMissingOrOverdue = true;
      cashIssueDetail = `Cash vouchers exist in ${monthLabel}, but no certified Physical Cash Count has been recorded for ${campusName}.`;
    } else {
      cashCountMissingOrOverdue = true;
      cashIssueDetail = `No certified Physical Cash Safe Count found on file for ${campusName}.`;
    }
  } else {
    const refMs = Math.min(now.getTime(), Date.parse(`${endDate}T23:59:59Z`) || now.getTime());
    const latestMs = Date.parse(latestCash.createdAt || latestCash.date || '') || 0;
    const daysElapsed = latestMs > 0 ? Math.floor(Math.max(0, refMs - latestMs) / 86400000) : 99;
    cashVarianceAmount = Math.round(Number(latestCash.varianceAmount) || 0);

    if (latestCash.status !== 'Balanced' && Math.abs(cashVarianceAmount) > 0) {
      cashCountMissingOrOverdue = true;
      cashIssueDetail = `Latest certificate ${latestCash.certificateNo || ''} shows ${latestCash.status} variance of PKR ${Math.abs(cashVarianceAmount).toLocaleString('en-PK')} (${latestCash.date}).`;
    } else if (monthCashCounts.length === 0 && daysElapsed >= 7) {
      cashCountMissingOrOverdue = true;
      cashIssueDetail = `Last cash count (${latestCash.certificateNo || latestCash.date}) was ${daysElapsed} days ago — exceeds 7-day policy and covers no count inside ${monthLabel}.`;
    } else {
      cashIssueDetail = `Verified balanced via ${latestCash.certificateNo || 'Cash Certificate'} on ${latestCash.date || 'file'}.`;
    }
  }

  // Open High-Priority / Audit Quick Notes check
  const openHighNotes = (quickNotes || []).filter((n) => {
    if (!n || n.completed) return false;
    if (!isAll && n.campusId !== 'all' && n.campusId !== campusId) return false;
    const prio = String(n.priority || '').toLowerCase();
    return prio === 'high' || n.category === 'audit_followup';
  });

  const blockerItems: ClosingBlockerItem[] = [
    {
      id: 'pending_vouchers',
      title: 'Voucher Approvals & Postings',
      passed: pendingOrDraftVouchers.length === 0,
      severity: pendingOrDraftVouchers.length > 0 ? 'critical' : 'ok',
      count: pendingOrDraftVouchers.length,
      amount: pendingAmount,
      detail:
        pendingOrDraftVouchers.length === 0
          ? `All ${scopedMonthVouchers.length} vouchers in ${monthLabel} are finalized (${approvedVouchers.length} approved).`
          : `${pendingOrDraftVouchers.length} pending or draft voucher(s) totaling PKR ${Math.round(pendingAmount).toLocaleString('en-PK')} require approval or rejection.`,
      actionTab: 'alltransactions',
      actionLabel: 'Review Pending Queue',
      previewRefs: pendingOrDraftVouchers.slice(0, 4).map((v) => v.voucherNo),
    },
    {
      id: 'bank_reconciliation',
      title: 'Bank Book & Statement Clearance (BPV/BRV)',
      passed: unreconciledBank.length === 0,
      severity: unreconciledBank.length > 0 ? 'critical' : 'ok',
      count: unreconciledBank.length,
      amount: unreconciledBankAmount,
      detail:
        unreconciledBank.length === 0
          ? bankVouchers.length === 0
            ? `No BPV/BRV bank vouchers recorded in ${monthLabel}.`
            : `All ${bankVouchers.length} bank vouchers in ${monthLabel} are cleared against bank statements.`
          : `${unreconciledBank.length} of ${bankVouchers.length} bank voucher(s) totaling PKR ${Math.round(unreconciledBankAmount).toLocaleString('en-PK')} remain uncleared.`,
      actionTab: 'reconciliation',
      actionLabel: 'Reconcile Bank',
      previewRefs: unreconciledBank.slice(0, 4).map((v) => v.voucherNo),
    },
    {
      id: 'physical_cash',
      title: 'Physical Cash Safe Certification (7-Day Rule)',
      passed: !cashCountMissingOrOverdue,
      severity:
        latestCash && latestCash.status !== 'Balanced'
          ? 'critical'
          : cashCountMissingOrOverdue
          ? 'warning'
          : 'ok',
      count: cashCountMissingOrOverdue ? 1 : 0,
      amount: Math.abs(cashVarianceAmount),
      detail: cashIssueDetail,
      actionTab: 'cashreconciliation',
      actionLabel: 'Open Cash Count',
      previewRefs: latestCash?.certificateNo ? [latestCash.certificateNo] : [],
    },
    {
      id: 'quick_notes',
      title: 'High-Priority & Audit Follow-Up Quick Notes',
      passed: openHighNotes.length === 0,
      severity: openHighNotes.length > 0 ? 'warning' : 'ok',
      count: openHighNotes.length,
      amount: 0,
      detail:
        openHighNotes.length === 0
          ? `Zero open high-priority or audit follow-up reminders for ${campusName}.`
          : `${openHighNotes.length} open high-priority or audit follow-up note(s) should be resolved or documented before close.`,
      actionTab: 'quicknotes',
      actionLabel: 'Open Quick Notes',
      previewRefs: openHighNotes
        .map((n) => n.voucherRef || n.text.slice(0, 28))
        .slice(0, 3),
    },
  ];

  const totalBlockers = blockerItems.filter((b) => !b.passed).length;

  return {
    campusId,
    campusName,
    yearMonth: normalizedYm,
    monthLabel,
    startDate,
    endDate,
    readyToClose: totalBlockers === 0,
    totalBlockers,
    blockerItems,
    stats: {
      totalVouchers: scopedMonthVouchers.length,
      approvedVouchers: approvedVouchers.length,
      pendingVouchers: pendingOrDraftVouchers.length,
      rejectedVouchers: rejectedVouchers.length,
      totalDebit,
      totalCredit,
      bankVoucherCount: bankVouchers.length,
      bankClearedCount,
      unreconciledBankCount: unreconciledBank.length,
      unreconciledBankAmount,
      openHighPriorityNotesCount: openHighNotes.length,
      latestCashCertNo: latestCash?.certificateNo,
      latestCashDate: latestCash?.date,
      latestCashStatus: latestCash?.status,
      cashVarianceAmount,
      cashCountMissingOrOverdue,
    },
  };
}

export function buildBlockerAuditNotePrefills(
  report: MonthClosingReadinessReport
): QuickNotePrefillPayload[] {
  const payloads: QuickNotePrefillPayload[] = [];
  for (const item of report.blockerItems) {
    if (item.passed || item.id === 'quick_notes') continue;
    const refsSuffix =
      item.previewRefs.length > 0 ? ` [Refs: ${item.previewRefs.join(', ')}]` : '';
    const category =
      item.id === 'pending_vouchers'
        ? 'voucher_reminder'
        : item.id === 'bank_reconciliation' || item.id === 'physical_cash'
        ? 'reconciliation'
        : 'audit_followup';
    payloads.push({
      campusId: report.campusId || 'all',
      campusName: report.campusName,
      category,
      priority: 'high',
      voucherRef:
        item.id === 'pending_vouchers' || item.id === 'bank_reconciliation'
          ? item.previewRefs[0]
          : undefined,
      cashCountCertNo:
        item.id === 'physical_cash' ? report.stats.latestCashCertNo : undefined,
      amount: item.amount > 0 ? item.amount : undefined,
      text: `[${report.monthLabel} Close] ${item.title}: ${item.detail}${refsSuffix}`.slice(
        0,
        590
      ),
    });
  }
  return payloads;
}
