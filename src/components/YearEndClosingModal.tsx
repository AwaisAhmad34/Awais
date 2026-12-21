import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  Lock,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAccounting, type Campus, type Transaction } from '../core/aplusEngine';
import { formatAccountingNumber } from '../utils/accountingFormat';
import {
  buildPeriodLockKey,
  canOverridePeriodCloseBlockers,
  listMonthsForFiscalPeriod,
  writeStoredPeriodLocks,
  type CampusPeriodLockRecord,
  type PeriodLockQuickNoteLike,
} from '../utils/fiscalPeriodClosing';
import {
  buildYearClosingKey,
  computeYearEndRolloverPreview,
  evaluateFiscalYearClosingReadiness,
  findRetainedEarningsAccount,
  resolveNextFiscalPeriodDates,
  writeStoredYearClosings,
  type FiscalPeriodLike,
  type FiscalYearClosingRecord,
} from '../utils/fiscalYearClosing';
import { generateYearEndClosingPdf } from '../utils/yearEndClosingPdfExport';
import {
  saveFiscalPeriodLocksToCloud,
  saveFiscalYearClosingsToCloud,
} from '../services/firebaseSync';

interface YearEndClosingModalProps {
  isOpen: boolean;
  onClose: () => void;
  campusId: string;
  campusLabel: string;
  targetCampusObj: Campus | null;
  scopedCampuses: Campus[];
  activePeriod: FiscalPeriodLike | null;
  schoolName: string;
  clientId: string;
  locksMap: Record<string, CampusPeriodLockRecord>;
  closingsMap: Record<string, FiscalYearClosingRecord>;
  quickNotes: PeriodLockQuickNoteLike[];
  onLocksUpdated: (next: Record<string, CampusPeriodLockRecord>) => void;
  onClosingsUpdated: (next: Record<string, FiscalYearClosingRecord>) => void;
  onSuccessMessage?: (msg: string) => void;
}

type ModalStep = 'readiness' | 'preview' | 'execute';

export const YearEndClosingModal: React.FC<YearEndClosingModalProps> = ({
  isOpen,
  onClose,
  campusId,
  campusLabel,
  targetCampusObj,
  scopedCampuses,
  activePeriod,
  schoolName,
  clientId,
  locksMap,
  closingsMap,
  quickNotes,
  onLocksUpdated,
  onClosingsUpdated,
  onSuccessMessage,
}) => {
  const {
    accountHeads = [],
    transactions = [],
    reconciledBankTxIds = {},
    periods = [],
    currentUser,
    isSuperAdmin,
    addTransaction,
    getNextVoucherNumber,
    updateCampusOpeningDrCr,
    addPeriod,
    closePeriod,
    setActivePeriod,
    logActivity,
  } = useAccounting() as any;

  const equityAccounts = useMemo(
    () => (accountHeads || []).filter((h: any) => h?.category === 'Equity'),
    [accountHeads]
  );

  const [step, setStep] = useState<ModalStep>('readiness');
  const [selectedEquityId, setSelectedEquityId] = useState<string>('');
  const [postClosingJv, setPostClosingJv] = useState(true);
  const [rollForwardBalances, setRollForwardBalances] = useState(true);
  const [autoLockOpenMonths, setAutoLockOpenMonths] = useState(true);
  const [createNextFy, setCreateNextFy] = useState(true);
  const [overrideEnabled, setOverrideEnabled] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [isExecuting, setIsExecuting] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [completedRecord, setCompletedRecord] = useState<FiscalYearClosingRecord | null>(null);

  const resolvedPeriod: FiscalPeriodLike = useMemo(
    () =>
      activePeriod || {
        id: 'fy-active',
        name: 'Active Fiscal Year',
        startDate: `${new Date().getFullYear()}-07-01`,
        endDate: `${new Date().getFullYear() + 1}-06-30`,
        status: 'Open',
      },
    [activePeriod]
  );

  const nextFyMeta = useMemo(
    () => resolveNextFiscalPeriodDates(resolvedPeriod),
    [resolvedPeriod]
  );

  const closingKey = buildYearClosingKey(campusId, resolvedPeriod.id);
  const existingClosingRecord = closingsMap[closingKey] || completedRecord || null;
  const isAlreadyClosed = existingClosingRecord?.status === 'Closed';

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setOverrideEnabled(false);
    setOverrideReason('');
    setCompletedRecord(null);
    const defaultEq = findRetainedEarningsAccount(accountHeads);
    setSelectedEquityId(defaultEq?.id || '');
    setStep(closingsMap[closingKey]?.status === 'Closed' ? 'execute' : 'readiness');
  }, [isOpen, closingKey, accountHeads, closingsMap]);

  const preview = useMemo(
    () =>
      computeYearEndRolloverPreview({
        campusId,
        campuses: scopedCampuses,
        accountHeads,
        transactions: transactions as Transaction[],
        period: resolvedPeriod,
        retainedEarningsAccountId: selectedEquityId || null,
      }),
    [campusId, scopedCampuses, accountHeads, transactions, resolvedPeriod, selectedEquityId]
  );

  const readiness = useMemo(
    () =>
      evaluateFiscalYearClosingReadiness({
        campusId,
        campusName: campusLabel,
        period: resolvedPeriod,
        transactions: transactions as Transaction[],
        reconciledBankTxIds,
        locksMap,
        quickNotes,
        preview,
      }),
    [campusId, campusLabel, resolvedPeriod, transactions, reconciledBankTxIds, locksMap, quickNotes, preview]
  );

  const canOverride = canOverridePeriodCloseBlockers(currentUser, isSuperAdmin);
  const isReadOnly = Boolean(
    currentUser?.readOnly === true ||
      ['auditor', 'viewer', 'viewer_auditor', 'read_only'].includes(
        String(currentUser?.role || '').toLowerCase()
      )
  );

  const requiresOverride = !readiness.readyToClose && !readiness.hasHardMathBlock;
  const overrideValid = overrideEnabled && overrideReason.trim().length >= 15;
  const canExecute =
    !isAlreadyClosed &&
    !isReadOnly &&
    !isExecuting &&
    !readiness.hasHardMathBlock &&
    (readiness.readyToClose || (canOverride && overrideValid));

  if (!isOpen) return null;

  const handleExportPdf = async () => {
    setIsExportingPdf(true);
    setErrorMsg(null);
    try {
      await generateYearEndClosingPdf({
        schoolName,
        campusLabel,
        readiness,
        preview,
        closingRecord: existingClosingRecord,
        preparedBy: currentUser?.name || currentUser?.username || 'Finance Controller',
      });
    } catch (err: any) {
      setErrorMsg(`Could not generate Year-End PDF pack: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExecuteYearEndClose = async () => {
    if (!canExecute) return;
    setIsExecuting(true);
    setErrorMsg(null);

    try {
      const targetCampuses: Campus[] =
        campusId === 'all'
          ? scopedCampuses
          : targetCampusObj
          ? [targetCampusObj]
          : scopedCampuses.filter((c) => c.id === campusId);

      const nowIso = new Date().toISOString();
      const actorName = currentUser?.name || currentUser?.username || 'Finance Controller';
      const actorRole = currentUser?.designation || currentUser?.role || 'Controller';

      let lastVoucherId: string | undefined;
      let lastVoucherNo: string | undefined;
      let rolledOverAccountsCount = 0;

      // 1. Per-campus closing JV and opening balance rollover (strictly isolated per campus)
      for (const camp of targetCampuses) {
        const campusPreview =
          campusId === 'all'
            ? computeYearEndRolloverPreview({
                campusId: camp.id,
                campuses: scopedCampuses,
                accountHeads,
                transactions: transactions as Transaction[],
                period: resolvedPeriod,
                retainedEarningsAccountId: selectedEquityId || null,
              })
            : preview;

        if (
          postClosingJv &&
          campusPreview.closingJournalEntries.length > 0 &&
          campusPreview.closingJournalBalanced &&
          typeof addTransaction === 'function'
        ) {
          const suggestedNo =
            typeof getNextVoucherNumber === 'function'
              ? getNextVoucherNumber('JV', camp.id)
              : `JV-YEC-${resolvedPeriod.endDate?.slice(0, 4) || 'END'}`;
          const closingVoucherNo = `YEC-${suggestedNo}`;
          const created = addTransaction({
            voucherNo: closingVoucherNo,
            voucherType: 'JV',
            campusId: camp.id,
            clientId,
            date: campusPreview.endDate,
            accountingPeriod: resolvedPeriod.name,
            narration: `Year-End Closing Entry (${resolvedPeriod.name} / ${resolvedPeriod.id}) — Net ${
              campusPreview.netSurplus >= 0 ? 'Surplus' : 'Deficit'
            } PKR ${formatAccountingNumber(Math.abs(campusPreview.netSurplus))} transferred to ${
              campusPreview.retainedEarningsHead?.name || 'Retained Earnings'
            }${requiresOverride ? ` [Controller Override: ${overrideReason.trim()}]` : ''}`,
            entries: campusPreview.closingJournalEntries,
            totalDebit: campusPreview.closingJournalTotalDr,
            totalCredit: campusPreview.closingJournalTotalCr,
            status: 'Approved',
            preparedBy: actorName,
            approvedBy: actorName,
          });
          lastVoucherId = created?.id;
          lastVoucherNo = created?.voucherNo || closingVoucherNo;
        }

        if (
          rollForwardBalances &&
          campusPreview.nextOpeningBalanced &&
          typeof updateCampusOpeningDrCr === 'function'
        ) {
          for (const upd of campusPreview.openingUpdates) {
            updateCampusOpeningDrCr(
              upd.accountId,
              camp.id,
              upd.nextOpeningDr,
              upd.nextOpeningCr
            );
            rolledOverAccountsCount += 1;
          }
        }
      }

      // 2. Auto-lock remaining open months in this FY
      let autoLockedMonthsCount = 0;
      if (autoLockOpenMonths) {
        const fyMonths = listMonthsForFiscalPeriod(resolvedPeriod.startDate, resolvedPeriod.endDate);
        const nextLocks = { ...locksMap };
        for (const m of fyMonths) {
          const mKey = buildPeriodLockKey(campusId, m.yearMonth);
          if (nextLocks[mKey]?.status !== 'Locked') {
            nextLocks[mKey] = {
              id: mKey,
              key: mKey,
              clientId,
              campusId,
              campusName: campusLabel,
              campusCode: targetCampusObj?.code || (campusId === 'all' ? 'ALL' : campusId),
              yearMonth: m.yearMonth,
              monthLabel: m.monthLabel,
              periodId: resolvedPeriod.id,
              status: 'Locked',
              lockedAt: nowIso,
              lockedBy: actorName,
              lockedByRole: actorRole,
              overrideUsed: requiresOverride,
              overrideReason: requiresOverride
                ? `Year-End Close Override: ${overrideReason.trim()}`
                : 'Auto-locked during Fiscal Year-End Close',
              unresolvedAtClose: readiness.totalBlockers,
              updatedAt: nowIso,
            };
            autoLockedMonthsCount += 1;
          }
        }
        if (autoLockedMonthsCount > 0) {
          writeStoredPeriodLocks(nextLocks);
          onLocksUpdated(nextLocks);
          await saveFiscalPeriodLocksToCloud(nextLocks);
        }
      }

      // 3. Create / activate next fiscal period when requested
      let nextPeriodId: string | undefined;
      let nextPeriodName: string | undefined;
      if (createNextFy && typeof addPeriod === 'function') {
        const existingNext = (periods || []).find(
          (p: any) =>
            p &&
            String(p.startDate || '').slice(0, 10) === nextFyMeta.startDate &&
            String(p.endDate || '').slice(0, 10) === nextFyMeta.endDate
        );
        if (existingNext) {
          nextPeriodId = existingNext.id;
          nextPeriodName = existingNext.name;
        } else {
          const createdPeriod = addPeriod({
            name: nextFyMeta.name,
            startDate: nextFyMeta.startDate,
            endDate: nextFyMeta.endDate,
            status: 'Open',
          });
          nextPeriodId = createdPeriod?.id;
          nextPeriodName = createdPeriod?.name || nextFyMeta.name;
        }

        if (campusId === 'all' && typeof closePeriod === 'function' && resolvedPeriod.id && resolvedPeriod.id !== 'fy-active') {
          closePeriod(resolvedPeriod.id);
        }
        if (nextPeriodId && campusId === 'all' && typeof setActivePeriod === 'function') {
          setActivePeriod(nextPeriodId);
        }
      }

      // 4. Persist FiscalYearClosingRecord locally & to Firestore
      const reHead = preview.retainedEarningsHead;
      const closingRecord: FiscalYearClosingRecord = {
        id: closingKey,
        key: closingKey,
        clientId,
        campusId,
        campusName: campusLabel,
        campusCode: targetCampusObj?.code || (campusId === 'all' ? 'ALL' : campusId),
        periodId: resolvedPeriod.id,
        periodName: resolvedPeriod.name || `${resolvedPeriod.startDate} to ${resolvedPeriod.endDate}`,
        startDate: preview.startDate,
        endDate: preview.endDate,
        nextPeriodId,
        nextPeriodName: nextPeriodName || nextFyMeta.name,
        nextStartDate: nextFyMeta.startDate,
        nextEndDate: nextFyMeta.endDate,
        retainedEarningsAccountId: reHead?.id || '',
        retainedEarningsAccountCode: reHead?.code || '',
        retainedEarningsAccountName: reHead?.name || 'Retained Earnings',
        closingVoucherId: lastVoucherId,
        closingVoucherNo: lastVoucherNo,
        totalRevenue: preview.totalRevenue,
        totalExpense: preview.totalExpense,
        netSurplus: preview.netSurplus,
        closingJournalTotal: preview.closingJournalTotalDr,
        rolledOverAccountsCount,
        status: 'Closed',
        overrideUsed: requiresOverride,
        overrideReason: requiresOverride ? overrideReason.trim() : undefined,
        unresolvedAtClose: readiness.totalBlockers,
        autoLockedMonthsCount,
        closedAt: nowIso,
        closedBy: actorName,
        closedByRole: actorRole,
      };

      const nextClosings = { ...closingsMap, [closingKey]: closingRecord };
      writeStoredYearClosings(nextClosings);
      onClosingsUpdated(nextClosings);
      setCompletedRecord(closingRecord);
      await saveFiscalYearClosingsToCloud(nextClosings);

      logActivity?.(
        'PERIOD_ACTION',
        'Period',
        closingKey,
        `Executed Year-End Close & Rollover for ${closingRecord.periodName} (${campusLabel})${
          lastVoucherNo ? ` · Closing JV ${lastVoucherNo}` : ''
        }${requiresOverride ? ` [Override: ${overrideReason.trim()}]` : ''}`,
        campusId === 'all' ? undefined : campusId,
        preview.closingJournalTotalDr,
        {
          periodId: resolvedPeriod.id,
          closingVoucherNo: lastVoucherNo,
          netSurplus: preview.netSurplus,
          rolledOverAccountsCount,
          autoLockedMonthsCount,
          overrideUsed: requiresOverride,
        }
      );

      onSuccessMessage?.(
        `Fiscal Year ${closingRecord.periodName} closed for ${campusLabel}. Rolled over ${rolledOverAccountsCount} account balance(s)${
          lastVoucherNo ? ` and posted ${lastVoucherNo}` : ''
        }.`
      );
    } catch (err: any) {
      setErrorMsg(`Year-end close failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Fiscal Year-End Closing and Balance Rollover"
      data-testid="year-end-closing-modal"
    >
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-[#E8ECF4] dark:border-slate-800 flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-indigo-600 dark:text-indigo-400 font-semibold">
              <Lock className="w-3.5 h-3.5" />
              <span>Year-End Close & Rollover</span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-600 dark:text-slate-300">{campusLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                {preview.startDate} to {preview.endDate}
              </span>
            </div>
            <h2 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">
              {preview.periodName} Closing & Opening Balance Rollover
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Navigation Bar */}
        <div className="px-5 py-2.5 border-b border-[#E8ECF4] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800">
            {(
              [
                { id: 'readiness', label: '1. Readiness & Gates' },
                { id: 'preview', label: '2. Closing JV & Rollover' },
                { id: 'execute', label: isAlreadyClosed ? '3. Completed Summary' : '3. Execute Close' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStep(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  step === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExportingPdf}
            data-testid="year-end-export-pdf-btn"
            className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isExportingPdf ? 'Generating...' : 'Download Audit Pack PDF'}</span>
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-xl border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/50 text-xs font-medium text-rose-800 dark:text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Top Financial Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pb-4 border-b border-[#E8ECF4] dark:border-slate-800">
            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Total Revenue (400)
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                Rs. {formatAccountingNumber(preview.totalRevenue)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Total Expense (500)
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                Rs. {formatAccountingNumber(preview.totalExpense)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {preview.netSurplus >= 0 ? 'Net Surplus to Equity' : 'Net Deficit to Equity'}
              </div>
              <div
                className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                  preview.netSurplus >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                Rs. {formatAccountingNumber(preview.netSurplus)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Rolled-Forward TB
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                Rs. {formatAccountingNumber(preview.nextOpeningTotalDr)}
              </div>
              <div
                className={`text-[11px] font-medium ${
                  preview.nextOpeningBalanced
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {preview.nextOpeningBalanced
                  ? 'Balanced Dr = Cr'
                  : `Diff Rs. ${formatAccountingNumber(Math.abs(preview.nextOpeningDiff))}`}
              </div>
            </div>
          </div>

          {/* STEP 1: Readiness & Gates */}
          {step === 'readiness' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="space-y-1 flex-1 min-w-[240px]">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Retained Earnings / Accumulated Surplus Target Head
                  </label>
                  <select
                    value={selectedEquityId}
                    onChange={(e) => setSelectedEquityId(e.target.value)}
                    disabled={isAlreadyClosed}
                    className="w-full max-w-md px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  >
                    {equityAccounts.length === 0 && (
                      <option value="">No Equity Account Heads Found</option>
                    )}
                    {equityAccounts.map((eq: any) => (
                      <option key={eq.id} value={eq.id}>
                        {eq.code} — {eq.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="text-xs text-slate-600 dark:text-slate-300">
                  {readiness.stats.lockedMonths}/{readiness.stats.totalMonths} months locked
                  <span className="mx-2" aria-hidden="true">·</span>
                  {readiness.stats.totalVouchers} vouchers in FY
                </div>
              </div>

              <div className="divide-y divide-[#E8ECF4] dark:divide-slate-800 border border-[#E8ECF4] dark:border-slate-800 rounded-xl overflow-hidden">
                {readiness.gates.map((gate) => (
                  <div
                    key={gate.id}
                    className="px-4 py-3 flex items-start justify-between gap-4 bg-white dark:bg-slate-900"
                  >
                    <div className="flex items-start gap-3">
                      {gate.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                      ) : !gate.overridable ? (
                        <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 mt-0.5 shrink-0" />
                      ) : (
                        <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                      )}
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs font-bold text-slate-900 dark:text-white">
                          <span>{gate.title}</span>
                          {!gate.passed && (
                            <span
                              className={
                                !gate.overridable
                                  ? 'text-rose-700 dark:text-rose-400 font-semibold'
                                  : 'text-amber-700 dark:text-amber-400 font-semibold'
                              }
                            >
                              · {!gate.overridable ? 'Hard Block' : 'Override Eligible'}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300">{gate.detail}</p>
                        {gate.previewRefs.length > 0 && !gate.passed && (
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 pt-0.5">
                            Items: {gate.previewRefs.join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-semibold shrink-0 ${
                        gate.passed
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : !gate.overridable
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {gate.passed ? 'Passed' : 'Attention'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* STEP 2: Closing JV & Rollover Preview */}
          {step === 'preview' && (
            <div className="space-y-5">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Closing Journal Voucher Preview (JV · {preview.endDate})
                  </h3>
                  <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {preview.closingJournalEntries.length} line(s) · Dr {formatAccountingNumber(preview.closingJournalTotalDr)} / Cr {formatAccountingNumber(preview.closingJournalTotalCr)}
                  </span>
                </div>

                {preview.closingJournalEntries.length === 0 ? (
                  <div className="p-4 rounded-xl border border-[#E8ECF4] dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    No non-zero Revenue or Expense balances found for {preview.periodName}.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-[#E8ECF4] dark:border-slate-800 rounded-xl">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-[#E8ECF4] dark:border-slate-800">
                          <th className="py-2 px-3 text-left font-semibold">Code</th>
                          <th className="py-2 px-3 text-left font-semibold">Account Head</th>
                          <th className="py-2 px-3 text-right font-semibold">Debit (PKR)</th>
                          <th className="py-2 px-3 text-right font-semibold">Credit (PKR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E8ECF4] dark:divide-slate-800">
                        {preview.closingJournalEntries.map((line) => (
                          <tr key={line.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="py-2 px-3 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {line.accountCode}
                            </td>
                            <td className="py-2 px-3 text-slate-900 dark:text-slate-100">
                              <div className="font-medium">{line.accountName}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {line.description}
                              </div>
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                              {line.debit > 0 ? formatAccountingNumber(line.debit) : '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                              {line.credit > 0 ? formatAccountingNumber(line.credit) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 border-t border-[#E8ECF4] dark:border-slate-800 font-bold">
                          <td colSpan={2} className="py-2 px-3 text-right text-slate-700 dark:text-slate-200">
                            Closing Journal Total
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                            {formatAccountingNumber(preview.closingJournalTotalDr)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                            {formatAccountingNumber(preview.closingJournalTotalCr)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Next FY Carried-Forward Opening Balances ({nextFyMeta.name})
                  </h3>
                  <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {preview.permanentAccounts.length} permanent head(s)
                  </span>
                </div>
                <div className="overflow-x-auto border border-[#E8ECF4] dark:border-slate-800 rounded-xl">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-[#E8ECF4] dark:border-slate-800">
                        <th className="py-2 px-3 text-left font-semibold">Code</th>
                        <th className="py-2 px-3 text-left font-semibold">Account Head</th>
                        <th className="py-2 px-3 text-left font-semibold">Class</th>
                        <th className="py-2 px-3 text-right font-semibold">Next Open Dr</th>
                        <th className="py-2 px-3 text-right font-semibold">Next Open Cr</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8ECF4] dark:divide-slate-800">
                      {preview.permanentAccounts.slice(0, 60).map((row) => (
                        <tr key={row.head.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-2 px-3 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {row.head.code}
                          </td>
                          <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                            {row.head.name}
                          </td>
                          <td className="py-2 px-3 text-slate-500 dark:text-slate-400">
                            {row.category}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                            {row.nextOpeningDr > 0 ? formatAccountingNumber(row.nextOpeningDr) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                            {row.nextOpeningCr > 0 ? formatAccountingNumber(row.nextOpeningCr) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: Execute or Completed Summary */}
          {step === 'execute' && (
            <div className="space-y-4">
              {isAlreadyClosed && existingClosingRecord ? (
                <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/30 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-emerald-900 dark:text-emerald-200">
                    <ShieldCheck className="w-4 h-4" />
                    <span>{existingClosingRecord.periodName} Closed & Rolled Over</span>
                  </div>
                  <div className="text-xs text-slate-700 dark:text-slate-300 space-y-1">
                    <p>
                      Closed by <strong>{existingClosingRecord.closedBy}</strong> on{' '}
                      <span className="font-mono">{existingClosingRecord.closedAt.slice(0, 10)}</span>
                      {existingClosingRecord.closingVoucherNo && (
                        <>
                          {' '}· Closing JV:{' '}
                          <span className="font-mono font-semibold">
                            {existingClosingRecord.closingVoucherNo}
                          </span>
                        </>
                      )}
                    </p>
                    <p>
                      Net {existingClosingRecord.netSurplus >= 0 ? 'Surplus' : 'Deficit'}:{' '}
                      <span className="font-mono tabular-nums font-semibold">
                        Rs. {formatAccountingNumber(existingClosingRecord.netSurplus)}
                      </span>{' '}
                      → {existingClosingRecord.retainedEarningsAccountCode} {existingClosingRecord.retainedEarningsAccountName}
                    </p>
                    <p>
                      Rolled over {existingClosingRecord.rolledOverAccountsCount} balance(s) · Auto-locked{' '}
                      {existingClosingRecord.autoLockedMonthsCount} open month(s) · Next FY:{' '}
                      {existingClosingRecord.nextPeriodName || nextFyMeta.name}
                    </p>
                    {existingClosingRecord.overrideUsed && existingClosingRecord.overrideReason && (
                      <p className="text-amber-800 dark:text-amber-300 pt-1">
                        Controller Override Reason: {existingClosingRecord.overrideReason}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  {/* Execution Options */}
                  <div className="space-y-2.5 p-4 rounded-xl border border-[#E8ECF4] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      Rollover & Period Actions
                    </div>
                    <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={postClosingJv}
                        onChange={(e) => setPostClosingJv(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-700 text-indigo-600"
                      />
                      <span>
                        <strong>Post Closing Journal Voucher (JV)</strong> dated{' '}
                        <span className="font-mono">{preview.endDate}</span> transferring Net{' '}
                        {preview.netSurplus >= 0 ? 'Surplus' : 'Deficit'} to{' '}
                        {preview.retainedEarningsHead?.name || 'Retained Earnings'}.
                      </span>
                    </label>
                    <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rollForwardBalances}
                        onChange={(e) => setRollForwardBalances(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-700 text-indigo-600"
                      />
                      <span>
                        <strong>Roll Forward Opening Balances</strong> (zero 400-Revenue / 500-Expense heads; carry forward Assets, Liabilities, and post-close Equity).
                      </span>
                    </label>
                    <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoLockOpenMonths}
                        onChange={(e) => setAutoLockOpenMonths(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-700 text-indigo-600"
                      />
                      <span>
                        <strong>Lock Remaining Open Months</strong> ({readiness.unlockedMonths.length} open month(s) inside {preview.periodName}).
                      </span>
                    </label>
                    <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createNextFy}
                        onChange={(e) => setCreateNextFy(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-700 text-indigo-600"
                      />
                      <span>
                        <strong>Prepare Next Fiscal Year</strong> ({nextFyMeta.name}:{' '}
                        <span className="font-mono">{nextFyMeta.startDate} to {nextFyMeta.endDate}</span>).
                      </span>
                    </label>
                  </div>

                  {/* Hard Mathematical Block */}
                  {readiness.hasHardMathBlock && (
                    <div className="p-4 rounded-xl border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 space-y-1 text-xs text-rose-800 dark:text-rose-200">
                      <div className="font-bold flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>Execution Blocked — Accounting Integrity Required</span>
                      </div>
                      <p>
                        Year-end closing cannot proceed while the Trial Balance is out of balance or no Retained Earnings / Equity head is configured. Controller override cannot bypass mathematical equilibrium.
                      </p>
                    </div>
                  )}

                  {/* Hard Warning + Controller Override */}
                  {!readiness.hasHardMathBlock && requiresOverride && (
                    <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/30 space-y-3 text-xs text-amber-900 dark:text-amber-200">
                      <div className="font-bold flex items-center gap-2">
                        <ShieldAlert className="w-4 h-4 shrink-0" />
                        <span>
                          Hard Warning — {readiness.overridableBlockers} Unresolved Control Gate(s)
                        </span>
                      </div>
                      {canOverride && !isReadOnly ? (
                        <div className="space-y-2.5">
                          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                            <input
                              type="checkbox"
                              checked={overrideEnabled}
                              onChange={(e) => setOverrideEnabled(e.target.checked)}
                              data-testid="year-end-override-checkbox"
                              className="w-4 h-4 rounded border-amber-400 text-amber-600"
                            />
                            <span>
                              I authorize Finance Controller Override to close with unresolved gates
                            </span>
                          </label>
                          {overrideEnabled && (
                            <textarea
                              value={overrideReason}
                              onChange={(e) => setOverrideReason(e.target.value)}
                              rows={2}
                              data-testid="year-end-override-reason"
                              placeholder="Mandatory audit justification (min 15 characters, e.g. Pending cheque clearance confirmed with bank statement post-cutoff)..."
                              className="w-full px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-amber-500"
                            />
                          )}
                        </div>
                      ) : (
                        <p>
                          Only a Main Campus Finance Controller, Organization Owner, or Super Admin can override unresolved year-end control gates. Resolve the pending items in Step 1 or escalate to your controller.
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t border-[#E8ECF4] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
          >
            Close
          </button>

          <div className="flex items-center gap-2">
            {step === 'readiness' && (
              <button
                type="button"
                onClick={() => setStep('preview')}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Preview Closing JV</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {step === 'preview' && (
              <button
                type="button"
                onClick={() => setStep('execute')}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Proceed to Execution</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {step === 'execute' && !isAlreadyClosed && (
              <button
                type="button"
                disabled={!canExecute}
                onClick={handleExecuteYearEndClose}
                data-testid="year-end-execute-btn"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>
                  {isExecuting
                    ? 'Closing & Rolling Over...'
                    : requiresOverride && overrideEnabled
                    ? 'Execute Close (Controller Override)'
                    : 'Execute Year-End Close & Rollover'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default YearEndClosingModal;
