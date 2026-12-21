import type { AccountHead, Campus, Transaction, VoucherEntry } from '../core/aplusEngine';
import { resolveEffectiveAccountOpeningDrCr, isDebitNormalAccount } from './campusOpeningBalance';
import {
  buildPeriodLockKey,
  listMonthsForFiscalPeriod,
  type CampusPeriodLockRecord,
  type PeriodLockQuickNoteLike,
} from './fiscalPeriodClosing';

export interface FiscalPeriodLike {
  id: string;
  name?: string;
  startDate?: string;
  endDate?: string;
  status?: string;
}

export interface YearEndClosingGate {
  id: 'months_locked' | 'pending_vouchers' | 'bank_reconciliation' | 'quick_notes' | 'equity_head' | 'trial_balance';
  title: string;
  passed: boolean;
  overridable: boolean;
  severity: 'critical' | 'warning' | 'ok';
  count: number;
  amount: number;
  detail: string;
  previewRefs: string[];
}

export interface YearEndReadinessReport {
  campusId: string;
  campusName: string;
  periodId: string;
  periodName: string;
  startDate: string;
  endDate: string;
  readyToClose: boolean;
  hasHardMathBlock: boolean;
  totalBlockers: number;
  overridableBlockers: number;
  unlockedMonths: Array<{ yearMonth: string; monthLabel: string }>;
  gates: YearEndClosingGate[];
  stats: {
    totalMonths: number;
    lockedMonths: number;
    totalVouchers: number;
    pendingVouchers: number;
    unreconciledBankCount: number;
    unreconciledBankAmount: number;
    openHighNotesCount: number;
  };
}

export interface YearEndAccountRollup {
  head: AccountHead;
  category: AccountHead['category'];
  isTemporary: boolean;
  openingDr: number;
  openingCr: number;
  periodDr: number;
  periodCr: number;
  closingDr: number;
  closingCr: number;
  closingNet: number; // Debit-positive for Asset/Expense; Credit-positive for Liability/Equity/Revenue
  closingEntryDr: number;
  closingEntryCr: number;
  nextOpeningDr: number;
  nextOpeningCr: number;
}

export interface YearEndCampusOpeningUpdate {
  accountId: string;
  accountCode: string;
  accountName: string;
  campusId: string;
  prevOpeningDr: number;
  prevOpeningCr: number;
  nextOpeningDr: number;
  nextOpeningCr: number;
}

export interface YearEndRolloverPreview {
  campusId: string;
  periodId: string;
  periodName: string;
  startDate: string;
  endDate: string;
  retainedEarningsHead: AccountHead | null;
  totalRevenue: number;
  totalExpense: number;
  netSurplus: number; // positive = surplus (profit), negative = deficit (loss)
  revenueAccounts: YearEndAccountRollup[];
  expenseAccounts: YearEndAccountRollup[];
  permanentAccounts: YearEndAccountRollup[];
  allAccounts: YearEndAccountRollup[];
  closingJournalEntries: VoucherEntry[];
  closingJournalTotalDr: number;
  closingJournalTotalCr: number;
  closingJournalBalanced: boolean;
  currentTrialBalanceDr: number;
  currentTrialBalanceCr: number;
  currentTrialBalanceDiff: number;
  currentTrialBalanceBalanced: boolean;
  nextOpeningTotalDr: number;
  nextOpeningTotalCr: number;
  nextOpeningDiff: number;
  nextOpeningBalanced: boolean;
  openingUpdates: YearEndCampusOpeningUpdate[];
}

export interface FiscalYearClosingRecord {
  id: string;
  key: string;
  clientId?: string;
  campusId: string;
  campusName: string;
  campusCode?: string;
  periodId: string;
  periodName: string;
  startDate: string;
  endDate: string;
  nextPeriodId?: string;
  nextPeriodName?: string;
  nextStartDate?: string;
  nextEndDate?: string;
  retainedEarningsAccountId: string;
  retainedEarningsAccountCode: string;
  retainedEarningsAccountName: string;
  closingVoucherId?: string;
  closingVoucherNo?: string;
  totalRevenue: number;
  totalExpense: number;
  netSurplus: number;
  closingJournalTotal: number;
  rolledOverAccountsCount: number;
  status: 'Closed';
  overrideUsed: boolean;
  overrideReason?: string;
  unresolvedAtClose: number;
  autoLockedMonthsCount: number;
  closedAt: string;
  closedBy: string;
  closedByRole?: string;
}

export const FISCAL_YEAR_CLOSINGS_STORAGE_KEY = 'aplus_fiscal_year_closings_v1';
export const YEAR_CLOSINGS_UPDATED_EVENT = 'aplus-year-closings-updated';

export function buildYearClosingKey(campusId: string, periodId: string): string {
  const cId = String(campusId || 'all').trim() || 'all';
  const pId = String(periodId || 'fy').trim() || 'fy';
  return `${cId}__${pId}`;
}

export function readStoredYearClosings(): Record<string, FiscalYearClosingRecord> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(FISCAL_YEAR_CLOSINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeStoredYearClosings(
  closings: Record<string, FiscalYearClosingRecord>
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(
      FISCAL_YEAR_CLOSINGS_STORAGE_KEY,
      JSON.stringify(closings || {})
    );
    window.dispatchEvent(
      new CustomEvent(YEAR_CLOSINGS_UPDATED_EVENT, { detail: closings })
    );
  } catch {}
}

function roundMoney(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  const rounded = Math.round(num * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

function addYearsIso(isoDate: string, years: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y + years, (m || 1) - 1, d || 1));
  return dt.toISOString().slice(0, 10);
}

export function resolveNextFiscalPeriodDates(activePeriod?: FiscalPeriodLike | null): {
  name: string;
  startDate: string;
  endDate: string;
} {
  const start =
    activePeriod?.startDate && /^\d{4}-\d{2}-\d{2}$/.test(activePeriod.startDate.slice(0, 10))
      ? activePeriod.startDate.slice(0, 10)
      : `${new Date().getFullYear()}-07-01`;
  const end =
    activePeriod?.endDate && /^\d{4}-\d{2}-\d{2}$/.test(activePeriod.endDate.slice(0, 10))
      ? activePeriod.endDate.slice(0, 10)
      : addDaysIso(addYearsIso(start, 1), -1);

  const nextStartDate = addDaysIso(end, 1);
  const nextEndDate = addDaysIso(addYearsIso(nextStartDate, 1), -1);
  const sYear = nextStartDate.slice(0, 4);
  const eYear = nextEndDate.slice(0, 4);
  const name =
    sYear === eYear
      ? `FY ${sYear}`
      : `FY ${sYear}-${eYear.slice(-2)}`;

  return { name, startDate: nextStartDate, endDate: nextEndDate };
}

export function findRetainedEarningsAccount(
  accountHeads: AccountHead[] = []
): AccountHead | null {
  const list = accountHeads || [];
  const equityHeads = list.filter((h) => h && h.category === 'Equity');
  if (equityHeads.length === 0) return null;

  const preferredKeywords = [
    'retained earnings',
    'accumulated surplus',
    'accumulated fund',
    'general reserve',
    'surplus / deficit',
    'unappropriated profit',
    'capital funds',
    'capital fund',
    'owners equity',
    'capital',
  ];

  for (const kw of preferredKeywords) {
    const match = equityHeads.find((h) =>
      String(h.name || '').toLowerCase().includes(kw)
    );
    if (match) return match;
  }

  return equityHeads[0] || null;
}

function getEffectiveTxAmount(tx: Transaction): number {
  const dr = Number(tx.totalDebit) || 0;
  const cr = Number(tx.totalCredit) || 0;
  if (dr > 0 || cr > 0) return Math.max(dr, cr);
  return (tx.entries || []).reduce((s, e) => s + (Number(e.debit) || 0), 0);
}

function isTxInPeriod(tx: Transaction, startDate: string, endDate: string): boolean {
  const d = String(tx.date || '').slice(0, 10);
  if (!d) return false;
  return d >= startDate && d <= endDate;
}

function isTxExcluded(tx: Transaction): boolean {
  const st = String(tx.status || '').toLowerCase();
  return st.includes('reject') || st.includes('cancel');
}

function isTxClosingEntryForPeriod(tx: Transaction, periodId: string, periodName: string): boolean {
  const nar = String(tx.narration || '').toLowerCase();
  const ref = String(tx.voucherNo || '').toLowerCase();
  if (tx.voucherType !== 'JV') return false;
  return (
    ref.includes('yec-') ||
    (nar.includes('year-end closing') &&
      (nar.includes(periodId.toLowerCase()) ||
        (Boolean(periodName) && nar.includes(periodName.toLowerCase()))))
  );
}

export function computeYearEndRolloverPreview(params: {
  campusId: string;
  campuses: Campus[];
  accountHeads: AccountHead[];
  transactions: Transaction[];
  period: FiscalPeriodLike;
  retainedEarningsAccountId?: string | null;
}): YearEndRolloverPreview {
  const {
    campusId,
    campuses = [],
    accountHeads = [],
    transactions = [],
    period,
    retainedEarningsAccountId,
  } = params;

  const startDate = String(period?.startDate || '2026-07-01').slice(0, 10);
  const endDate = String(period?.endDate || '2027-06-30').slice(0, 10);
  const periodId = String(period?.id || 'fy-active');
  const periodName = String(period?.name || `${startDate} to ${endDate}`);
  const isAll = !campusId || campusId === 'all';

  const retainedEarningsHead =
    (retainedEarningsAccountId
      ? accountHeads.find((h) => h.id === retainedEarningsAccountId && h.category === 'Equity')
      : null) || findRetainedEarningsAccount(accountHeads);

  const periodVouchers = (transactions || []).filter((tx) => {
    if (!tx) return false;
    if (!isAll && tx.campusId && tx.campusId !== campusId) return false;
    if (isTxExcluded(tx)) return false;
    if (!isTxInPeriod(tx, startDate, endDate)) return false;
    if (isTxClosingEntryForPeriod(tx, periodId, periodName)) return false;
    return true;
  });

  // Aggregate period Dr/Cr by account id and code fallback
  const movementById = new Map<string, { dr: number; cr: number }>();
  const codeToId = new Map<string, string>();
  for (const h of accountHeads) {
    if (h?.id) {
      if (h.code) codeToId.set(String(h.code).trim(), h.id);
      if (h.ledgerCode) codeToId.set(String(h.ledgerCode).trim(), h.id);
      if (h.accountId) codeToId.set(String(h.accountId).trim(), h.id);
    }
  }

  for (const tx of periodVouchers) {
    for (const entry of tx.entries || []) {
      const targetId =
        (entry.accountId && accountHeads.some((h) => h.id === entry.accountId)
          ? entry.accountId
          : codeToId.get(String(entry.accountCode || '').trim())) || '';
      if (!targetId) continue;
      const cur = movementById.get(targetId) || { dr: 0, cr: 0 };
      cur.dr = roundMoney(cur.dr + (Number(entry.debit) || 0));
      cur.cr = roundMoney(cur.cr + (Number(entry.credit) || 0));
      movementById.set(targetId, cur);
    }
  }

  const allAccounts: YearEndAccountRollup[] = [];
  const revenueAccounts: YearEndAccountRollup[] = [];
  const expenseAccounts: YearEndAccountRollup[] = [];
  const permanentAccounts: YearEndAccountRollup[] = [];

  let currentTrialBalanceDr = 0;
  let currentTrialBalanceCr = 0;
  let totalRevenue = 0;
  let totalExpense = 0;

  for (const head of accountHeads) {
    if (!head || !head.id) continue;
    const opening = resolveEffectiveAccountOpeningDrCr(head, campusId || 'all', campuses, accountHeads);
    const mv = movementById.get(head.id) || { dr: 0, cr: 0 };

    const rawDr = roundMoney(opening.debit + mv.dr);
    const rawCr = roundMoney(opening.credit + mv.cr);
    const netDrMinusCr = roundMoney(rawDr - rawCr);
    const closingDr = netDrMinusCr > 0 ? netDrMinusCr : 0;
    const closingCr = netDrMinusCr < 0 ? Math.abs(netDrMinusCr) : 0;

    const isTemporary = head.category === 'Revenue' || head.category === 'Expense';
    const isDebitNorm = isDebitNormalAccount(head);
    const closingNet = isDebitNorm
      ? roundMoney(closingDr - closingCr)
      : roundMoney(closingCr - closingDr);

    currentTrialBalanceDr = roundMoney(currentTrialBalanceDr + closingDr);
    currentTrialBalanceCr = roundMoney(currentTrialBalanceCr + closingCr);

    // For closing JV: reverse the existing balance so account closes to zero
    let closingEntryDr = 0;
    let closingEntryCr = 0;
    if (isTemporary) {
      if (closingCr > 0) closingEntryDr = closingCr;
      if (closingDr > 0) closingEntryCr = closingDr;

      if (head.category === 'Revenue') {
        totalRevenue = roundMoney(totalRevenue + (closingCr - closingDr));
      } else {
        totalExpense = roundMoney(totalExpense + (closingDr - closingCr));
      }
    }

    const row: YearEndAccountRollup = {
      head,
      category: head.category,
      isTemporary,
      openingDr: roundMoney(opening.debit),
      openingCr: roundMoney(opening.credit),
      periodDr: mv.dr,
      periodCr: mv.cr,
      closingDr,
      closingCr,
      closingNet,
      closingEntryDr,
      closingEntryCr,
      nextOpeningDr: isTemporary ? 0 : closingDr,
      nextOpeningCr: isTemporary ? 0 : closingCr,
    };

    allAccounts.push(row);
    if (head.category === 'Revenue') {
      revenueAccounts.push(row);
    } else if (head.category === 'Expense') {
      expenseAccounts.push(row);
    } else {
      permanentAccounts.push(row);
    }
  }

  const netSurplus = roundMoney(totalRevenue - totalExpense);

  // Build balanced Closing Journal Voucher (JV)
  const closingJournalEntries: VoucherEntry[] = [];
  let lineIdx = 1;
  for (const row of revenueAccounts) {
    if (row.closingEntryDr <= 0 && row.closingEntryCr <= 0) continue;
    closingJournalEntries.push({
      id: `yec-rev-${lineIdx++}`,
      accountId: row.head.id,
      accountCode: row.head.code,
      accountName: row.head.name,
      description: `Close revenue head to ${retainedEarningsHead?.name || 'Retained Earnings'} (${periodName})`,
      debit: row.closingEntryDr,
      credit: row.closingEntryCr,
    });
  }
  for (const row of expenseAccounts) {
    if (row.closingEntryDr <= 0 && row.closingEntryCr <= 0) continue;
    closingJournalEntries.push({
      id: `yec-exp-${lineIdx++}`,
      accountId: row.head.id,
      accountCode: row.head.code,
      accountName: row.head.name,
      description: `Close expense head to ${retainedEarningsHead?.name || 'Retained Earnings'} (${periodName})`,
      debit: row.closingEntryDr,
      credit: row.closingEntryCr,
    });
  }

  // Plug Net Surplus / (Deficit) into Retained Earnings & compute its rolled-forward opening balance
  if (retainedEarningsHead) {
    const reRow = permanentAccounts.find((r) => r.head.id === retainedEarningsHead.id);
    if (reRow) {
      const preNetCrMinusDr = roundMoney(reRow.closingCr - reRow.closingDr);
      const postNetCrMinusDr = roundMoney(preNetCrMinusDr + netSurplus);
      reRow.nextOpeningCr = postNetCrMinusDr >= 0 ? postNetCrMinusDr : 0;
      reRow.nextOpeningDr = postNetCrMinusDr < 0 ? Math.abs(postNetCrMinusDr) : 0;
    }

    if (Math.abs(netSurplus) >= 0.01) {
      closingJournalEntries.push({
        id: `yec-re-${lineIdx++}`,
        accountId: retainedEarningsHead.id,
        accountCode: retainedEarningsHead.code,
        accountName: retainedEarningsHead.name,
        description:
          netSurplus >= 0
            ? `Net Surplus transferred for ${periodName}`
            : `Net Deficit transferred for ${periodName}`,
        debit: netSurplus < 0 ? Math.abs(netSurplus) : 0,
        credit: netSurplus > 0 ? netSurplus : 0,
      });
    }
  }

  const closingJournalTotalDr = roundMoney(
    closingJournalEntries.reduce((s, e) => s + (Number(e.debit) || 0), 0)
  );
  const closingJournalTotalCr = roundMoney(
    closingJournalEntries.reduce((s, e) => s + (Number(e.credit) || 0), 0)
  );
  const closingJournalBalanced =
    Math.abs(closingJournalTotalDr - closingJournalTotalCr) < 0.05;

  const nextOpeningTotalDr = roundMoney(
    allAccounts.reduce((s, r) => s + r.nextOpeningDr, 0)
  );
  const nextOpeningTotalCr = roundMoney(
    allAccounts.reduce((s, r) => s + r.nextOpeningCr, 0)
  );
  const nextOpeningDiff = roundMoney(nextOpeningTotalDr - nextOpeningTotalCr);
  const nextOpeningBalanced = Math.abs(nextOpeningDiff) < 0.05;

  const currentTrialBalanceDiff = roundMoney(
    currentTrialBalanceDr - currentTrialBalanceCr
  );
  const currentTrialBalanceBalanced = Math.abs(currentTrialBalanceDiff) < 0.05;

  // Build opening balance updates strictly for affected accounts on the target campus
  const openingUpdates: YearEndCampusOpeningUpdate[] = [];
  if (!isAll) {
    for (const row of allAccounts) {
      const changed =
        Math.abs(row.nextOpeningDr - row.openingDr) >= 0.01 ||
        Math.abs(row.nextOpeningCr - row.openingCr) >= 0.01;
      if (changed) {
        openingUpdates.push({
          accountId: row.head.id,
          accountCode: row.head.code,
          accountName: row.head.name,
          campusId,
          prevOpeningDr: row.openingDr,
          prevOpeningCr: row.openingCr,
          nextOpeningDr: row.nextOpeningDr,
          nextOpeningCr: row.nextOpeningCr,
        });
      }
    }
  }

  return {
    campusId,
    periodId,
    periodName,
    startDate,
    endDate,
    retainedEarningsHead,
    totalRevenue,
    totalExpense,
    netSurplus,
    revenueAccounts: revenueAccounts.filter(
      (r) => r.openingDr !== 0 || r.openingCr !== 0 || r.periodDr !== 0 || r.periodCr !== 0
    ),
    expenseAccounts: expenseAccounts.filter(
      (r) => r.openingDr !== 0 || r.openingCr !== 0 || r.periodDr !== 0 || r.periodCr !== 0
    ),
    permanentAccounts: permanentAccounts.filter(
      (r) =>
        r.nextOpeningDr !== 0 ||
        r.nextOpeningCr !== 0 ||
        r.openingDr !== 0 ||
        r.openingCr !== 0 ||
        r.head.id === retainedEarningsHead?.id
    ),
    allAccounts,
    closingJournalEntries,
    closingJournalTotalDr,
    closingJournalTotalCr,
    closingJournalBalanced,
    currentTrialBalanceDr,
    currentTrialBalanceCr,
    currentTrialBalanceDiff,
    currentTrialBalanceBalanced,
    nextOpeningTotalDr,
    nextOpeningTotalCr,
    nextOpeningDiff,
    nextOpeningBalanced,
    openingUpdates,
  };
}

export function evaluateFiscalYearClosingReadiness(params: {
  campusId: string;
  campusName: string;
  period: FiscalPeriodLike;
  transactions: Transaction[];
  reconciledBankTxIds?: Record<string, boolean>;
  locksMap: Record<string, CampusPeriodLockRecord>;
  quickNotes?: PeriodLockQuickNoteLike[];
  preview: YearEndRolloverPreview;
}): YearEndReadinessReport {
  const {
    campusId,
    campusName,
    period,
    transactions = [],
    reconciledBankTxIds = {},
    locksMap = {},
    quickNotes = [],
    preview,
  } = params;

  const startDate = String(period?.startDate || '2026-07-01').slice(0, 10);
  const endDate = String(period?.endDate || '2027-06-30').slice(0, 10);
  const periodId = String(period?.id || 'fy-active');
  const periodName = String(period?.name || `${startDate} to ${endDate}`);
  const isAll = !campusId || campusId === 'all';

  const fyMonths = listMonthsForFiscalPeriod(startDate, endDate);
  const unlockedMonths: Array<{ yearMonth: string; monthLabel: string }> = [];
  for (const m of fyMonths) {
    const campusLock = !isAll ? locksMap[buildPeriodLockKey(campusId, m.yearMonth)] : null;
    const allLock = locksMap[buildPeriodLockKey('all', m.yearMonth)];
    const isMonthLocked = campusLock?.status === 'Locked' || allLock?.status === 'Locked';
    if (!isMonthLocked) {
      unlockedMonths.push({ yearMonth: m.yearMonth, monthLabel: m.monthLabel });
    }
  }

  const scopedVouchers = (transactions || []).filter((tx) => {
    if (!tx) return false;
    if (!isAll && tx.campusId && tx.campusId !== campusId) return false;
    if (!isTxInPeriod(tx, startDate, endDate)) return false;
    if (isTxClosingEntryForPeriod(tx, periodId, periodName)) return false;
    return true;
  });

  const pendingVouchers = scopedVouchers.filter((tx) => {
    const st = String(tx.status || 'Pending').toLowerCase();
    return st.includes('pending') || st.includes('draft') || st.includes('submit');
  });

  const nonRejectedBank = scopedVouchers.filter(
    (tx) => !isTxExcluded(tx) && (tx.voucherType === 'BPV' || tx.voucherType === 'BRV')
  );
  const unreconciledBank = nonRejectedBank.filter((tx) => !reconciledBankTxIds[tx.id]);
  const unreconciledBankAmount = roundMoney(
    unreconciledBank.reduce((s, t) => s + getEffectiveTxAmount(t), 0)
  );

  const openHighNotes = (quickNotes || []).filter((n) => {
    if (!n || n.completed) return false;
    if (!isAll && n.campusId && n.campusId !== campusId && n.campusId !== 'all') return false;
    const pr = String(n.priority || '').toLowerCase();
    const cat = String(n.category || '').toLowerCase();
    return pr === 'high' || pr === 'urgent' || cat === 'audit_followup' || cat === 'audit';
  });

  const hasEquityHead = Boolean(preview.retainedEarningsHead);
  const isTbBalanced = preview.currentTrialBalanceBalanced && preview.nextOpeningBalanced;

  const gates: YearEndClosingGate[] = [
    {
      id: 'months_locked',
      title: 'All Fiscal Months Closed & Locked',
      passed: unlockedMonths.length === 0,
      overridable: true,
      severity: unlockedMonths.length > 0 ? 'warning' : 'ok',
      count: unlockedMonths.length,
      amount: 0,
      detail:
        unlockedMonths.length === 0
          ? `All ${fyMonths.length} month(s) in ${periodName} are formally locked.`
          : `${unlockedMonths.length} of ${fyMonths.length} month(s) remain open. Locking on close seals them automatically.`,
      previewRefs: unlockedMonths.slice(0, 4).map((m) => m.monthLabel),
    },
    {
      id: 'pending_vouchers',
      title: 'Zero Pending / Draft Vouchers',
      passed: pendingVouchers.length === 0,
      overridable: true,
      severity: pendingVouchers.length > 0 ? 'critical' : 'ok',
      count: pendingVouchers.length,
      amount: roundMoney(pendingVouchers.reduce((s, t) => s + getEffectiveTxAmount(t), 0)),
      detail:
        pendingVouchers.length === 0
          ? `No unapproved vouchers pending across ${periodName}.`
          : `${pendingVouchers.length} voucher(s) remain Pending, Draft, or Submitted.`,
      previewRefs: pendingVouchers.slice(0, 4).map((v) => v.voucherNo),
    },
    {
      id: 'bank_reconciliation',
      title: 'Bank BPV / BRV Clearance Complete',
      passed: unreconciledBank.length === 0,
      overridable: true,
      severity: unreconciledBank.length > 0 ? 'warning' : 'ok',
      count: unreconciledBank.length,
      amount: unreconciledBankAmount,
      detail:
        unreconciledBank.length === 0
          ? `All ${nonRejectedBank.length} bank voucher(s) cleared for ${periodName}.`
          : `${unreconciledBank.length} bank voucher(s) totaling PKR ${Math.round(unreconciledBankAmount).toLocaleString('en-PK')} remain uncleared.`,
      previewRefs: unreconciledBank.slice(0, 4).map((v) => v.voucherNo),
    },
    {
      id: 'quick_notes',
      title: 'High-Priority & Audit Follow-Up Notes',
      passed: openHighNotes.length === 0,
      overridable: true,
      severity: openHighNotes.length > 0 ? 'warning' : 'ok',
      count: openHighNotes.length,
      amount: 0,
      detail:
        openHighNotes.length === 0
          ? `No open high-priority or audit follow-up notes for ${campusName}.`
          : `${openHighNotes.length} open audit or high-priority note(s) remain unresolved.`,
      previewRefs: openHighNotes.slice(0, 3).map((n) => n.voucherRef || n.text.slice(0, 28)),
    },
    {
      id: 'equity_head',
      title: 'Retained Earnings / Equity Target Head',
      passed: hasEquityHead,
      overridable: false,
      severity: hasEquityHead ? 'ok' : 'critical',
      count: hasEquityHead ? 0 : 1,
      amount: 0,
      detail: hasEquityHead
        ? `Target head: ${preview.retainedEarningsHead?.code} — ${preview.retainedEarningsHead?.name}.`
        : 'Add at least one Equity account head (e.g. Retained Earnings / Capital Funds) before closing.',
      previewRefs: preview.retainedEarningsHead ? [preview.retainedEarningsHead.code] : [],
    },
    {
      id: 'trial_balance',
      title: 'Trial Balance & Rollover Equilibrium',
      passed: isTbBalanced,
      overridable: false,
      severity: isTbBalanced ? 'ok' : 'critical',
      count: isTbBalanced ? 0 : 1,
      amount: Math.abs(preview.currentTrialBalanceDiff),
      detail: isTbBalanced
        ? `Balanced at PKR ${Math.round(preview.currentTrialBalanceDr).toLocaleString('en-PK')} Dr / Cr (closing JV & rollover verified).`
        : `Out of balance by PKR ${Math.round(Math.abs(preview.currentTrialBalanceDiff)).toLocaleString('en-PK')}. Reconcile opening balances or unbalanced vouchers before closing.`,
      previewRefs: [],
    },
  ];

  const failing = gates.filter((g) => !g.passed);
  const hasHardMathBlock = failing.some((g) => !g.overridable);
  const overridableBlockers = failing.filter((g) => g.overridable).length;

  return {
    campusId,
    campusName,
    periodId,
    periodName,
    startDate,
    endDate,
    readyToClose: failing.length === 0,
    hasHardMathBlock,
    totalBlockers: failing.length,
    overridableBlockers,
    unlockedMonths,
    gates,
    stats: {
      totalMonths: fyMonths.length,
      lockedMonths: fyMonths.length - unlockedMonths.length,
      totalVouchers: scopedVouchers.length,
      pendingVouchers: pendingVouchers.length,
      unreconciledBankCount: unreconciledBank.length,
      unreconciledBankAmount,
      openHighNotesCount: openHighNotes.length,
    },
  };
}
