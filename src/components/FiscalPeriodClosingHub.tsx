import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  Download,
  FileCheck2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  StickyNote,
  Unlock,
} from 'lucide-react';
import { useAccounting } from '../core/aplusEngine';
import { useTenantAuth } from '../context/TenantAuthContext';
import { resolveOrganizationBrand } from '../utils/organizationBrand';
import { formatAccountingInteger } from '../utils/accountingFormat';
import {
  buildBlockerAuditNotePrefills,
  buildPeriodLockKey,
  canOverridePeriodCloseBlockers,
  evaluateMonthClosingReadiness,
  getMonthDateBounds,
  listMonthsForFiscalPeriod,
  PERIOD_LOCKS_UPDATED_EVENT,
  readStoredPeriodLocks,
  writeStoredPeriodLocks,
  type CampusPeriodLockRecord,
} from '../utils/fiscalPeriodClosing';
import {
  getStoredCashReconciliations,
  type CertifiedCashCountRecord,
} from './PhysicalCashReconciliation';
import {
  fetchCashReconciliationsFromCloud,
  loadFiscalPeriodLocksFromCloud,
  loadFiscalYearClosingsFromCloud,
  saveFiscalPeriodLocksToCloud,
} from '../services/firebaseSync';
import {
  dispatchOpenQuickNotesWithPrefill,
  filterQuickNotes,
  sanitizeQuickNotePayload,
  type AccountantQuickNote,
} from '../utils/accountantQuickNotes';
import {
  saveAccountantQuickNote,
  subscribeAccountantQuickNotes,
} from '../services/accountantNotesService';
import { generateClosingAuditPackPdf } from '../utils/periodClosingPdfExport';
import {
  buildYearClosingKey,
  readStoredYearClosings,
  writeStoredYearClosings,
  YEAR_CLOSINGS_UPDATED_EVENT,
  type FiscalYearClosingRecord,
} from '../utils/fiscalYearClosing';
import { YearEndClosingModal } from './YearEndClosingModal';

interface FiscalPeriodClosingHubProps {
  LegacyPeriodsHub?: React.ComponentType<any>;
  onNavigate?: (tab: string) => void;
}

export const FiscalPeriodClosingHub: React.FC<FiscalPeriodClosingHubProps> = ({
  LegacyPeriodsHub,
  onNavigate,
}) => {
  const {
    periods = [],
    activePeriod,
    transactions = [],
    campuses = [],
    currentCampusId,
    setCurrentCampusId,
    currentUser,
    isSuperAdmin,
    reconciledBankTxIds = {},
    logActivity,
    orgSettings,
  } = useAccounting() as any;

  const {
    authorizedCampuses,
    activeCampusId,
    isSuperAdmin: isTenantSuperAdmin,
    isClientOwner,
  } = useTenantAuth();

  const canSwitchCampuses = Boolean(isSuperAdmin || isTenantSuperAdmin || isClientOwner);
  const scopedCampuses = useMemo(
    () => (authorizedCampuses.length > 0 ? authorizedCampuses : campuses || []),
    [authorizedCampuses, campuses]
  );

  const [viewMode, setViewMode] = useState<'month_close' | 'fiscal_calendar'>('month_close');
  const [selectedCampusId, setSelectedCampusId] = useState<string>(() => {
    if (!canSwitchCampuses && activeCampusId && activeCampusId !== 'all') {
      return activeCampusId;
    }
    if (currentCampusId && currentCampusId !== 'all') {
      return currentCampusId;
    }
    return scopedCampuses[0]?.id || 'all';
  });

  useEffect(() => {
    if (!canSwitchCampuses && activeCampusId && activeCampusId !== 'all') {
      setSelectedCampusId(activeCampusId);
    } else if (currentCampusId && currentCampusId !== 'all') {
      setSelectedCampusId(currentCampusId);
    }
  }, [canSwitchCampuses, activeCampusId, currentCampusId]);

  const fiscalMonths = useMemo(
    () => listMonthsForFiscalPeriod(activePeriod?.startDate, activePeriod?.endDate),
    [activePeriod?.startDate, activePeriod?.endDate]
  );

  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    new Date().toISOString().slice(0, 7)
  );

  const [locksMap, setLocksMap] = useState<Record<string, CampusPeriodLockRecord>>(() =>
    readStoredPeriodLocks()
  );
  const [closingsMap, setClosingsMap] = useState<Record<string, FiscalYearClosingRecord>>(() =>
    readStoredYearClosings()
  );
  const [isYearEndModalOpen, setIsYearEndModalOpen] = useState(false);
  const [cashRecords, setCashRecords] = useState<CertifiedCashCountRecord[]>(() =>
    getStoredCashReconciliations()
  );
  const [quickNotes, setQuickNotes] = useState<AccountantQuickNote[]>([]);

  const [overrideEnabled, setOverrideEnabled] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [isBusyLock, setIsBusyLock] = useState(false);
  const [isBusyNotes, setIsBusyNotes] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [banner, setBanner] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const clientId = useMemo(
    () =>
      currentUser?.clientId ||
      scopedCampuses.find((c: any) => c.id === selectedCampusId)?.clientId ||
      'client-aplus',
    [currentUser?.clientId, scopedCampuses, selectedCampusId]
  );

  // Sync period locks from localStorage & Firestore
  useEffect(() => {
    const syncLocal = () => setLocksMap(readStoredPeriodLocks());
    const syncClosings = () => setClosingsMap(readStoredYearClosings());
    window.addEventListener(PERIOD_LOCKS_UPDATED_EVENT, syncLocal);
    window.addEventListener(YEAR_CLOSINGS_UPDATED_EVENT, syncClosings);

    loadFiscalPeriodLocksFromCloud().then((remote) => {
      if (remote && Object.keys(remote).length > 0) {
        const merged = { ...readStoredPeriodLocks(), ...remote };
        writeStoredPeriodLocks(merged);
        setLocksMap(merged);
      }
    });

    loadFiscalYearClosingsFromCloud().then((remote) => {
      if (remote && Object.keys(remote).length > 0) {
        const merged = { ...readStoredYearClosings(), ...remote };
        writeStoredYearClosings(merged);
        setClosingsMap(merged);
      }
    });

    fetchCashReconciliationsFromCloud()
      .then((cloudCash) => {
        if (Array.isArray(cloudCash) && cloudCash.length > 0) {
          const map = new Map<string, CertifiedCashCountRecord>();
          getStoredCashReconciliations().forEach((r) => map.set(r.id, r));
          cloudCash.forEach((r: any) => {
            if (r?.id) map.set(r.id, r as CertifiedCashCountRecord);
          });
          setCashRecords(Array.from(map.values()));
        }
      })
      .catch(() => {});

    return () => {
      window.removeEventListener(PERIOD_LOCKS_UPDATED_EVENT, syncLocal);
      window.removeEventListener(YEAR_CLOSINGS_UPDATED_EVENT, syncClosings);
    };
  }, [clientId]);

  useEffect(() => {
    const unsub = subscribeAccountantQuickNotes({
      clientId,
      onNotesUpdate: (notes) => {
        setQuickNotes(notes);
      },
    });
    return () => unsub();
  }, [clientId]);

  const targetCampusObj = useMemo(
    () => scopedCampuses.find((c: any) => c.id === selectedCampusId) || null,
    [scopedCampuses, selectedCampusId]
  );

  const targetCampusLabel =
    selectedCampusId === 'all'
      ? `All Campuses Consolidated (${scopedCampuses.length})`
      : targetCampusObj
      ? `${targetCampusObj.name} (${targetCampusObj.code})`
      : selectedCampusId;

  const readiness = useMemo(
    () =>
      evaluateMonthClosingReadiness({
        campusId: selectedCampusId,
        campusName: targetCampusLabel,
        yearMonth: selectedMonth,
        transactions,
        reconciledBankTxIds,
        cashReconciliationRecords: cashRecords,
        quickNotes,
      }),
    [
      selectedCampusId,
      targetCampusLabel,
      selectedMonth,
      transactions,
      reconciledBankTxIds,
      cashRecords,
      quickNotes,
    ]
  );

  const lockKey = buildPeriodLockKey(selectedCampusId, selectedMonth);
  const currentLockRecord = locksMap[lockKey] || null;
  const isLocked = currentLockRecord?.status === 'Locked';
  const yearClosingKey = buildYearClosingKey(selectedCampusId, activePeriod?.id || 'fy-active');
  const activeYearClosingRecord = closingsMap[yearClosingKey] || null;
  const isActiveFyClosed = activeYearClosingRecord?.status === 'Closed';
  const canOverride = canOverridePeriodCloseBlockers(currentUser, isSuperAdmin);
  const isReadOnly = Boolean(
    currentUser?.readOnly === true ||
      ['auditor', 'viewer', 'viewer_auditor', 'read_only'].includes(
        String(currentUser?.role || '').toLowerCase()
      )
  );

  const resolvedOrgBrand = useMemo(
    () =>
      resolveOrganizationBrand({
        currentUser,
        campus: targetCampusObj || scopedCampuses[0] || null,
        campuses: scopedCampuses,
        currentCampusId: selectedCampusId,
        orgSettings,
      }),
    [currentUser, targetCampusObj, scopedCampuses, selectedCampusId, orgSettings]
  );

  const scopedOpenNotes = useMemo(
    () =>
      filterQuickNotes({
        notes: quickNotes,
        clientId,
        campusId: selectedCampusId,
        includeAllCampuses: selectedCampusId === 'all',
        status: 'open',
      }),
    [quickNotes, clientId, selectedCampusId]
  );

  const handleDrillDown = (actionTab: string) => {
    if (actionTab === 'quicknotes') {
      dispatchOpenQuickNotesWithPrefill({
        campusId: selectedCampusId,
        campusName: targetCampusLabel,
        category: 'audit_followup',
        priority: 'high',
        text: `[${readiness.monthLabel} Close] Follow up open blockers for ${targetCampusLabel}`,
      });
      return;
    }

    if (canSwitchCampuses && setCurrentCampusId && selectedCampusId) {
      setCurrentCampusId(selectedCampusId);
    }

    if (onNavigate) {
      onNavigate(actionTab);
    } else {
      window.dispatchEvent(new CustomEvent('aplus-navigate-tab', { detail: { tab: actionTab } }));
    }
  };

  const handleAutoLogBlockerNotes = async () => {
    const payloads = buildBlockerAuditNotePrefills(readiness);
    if (payloads.length === 0) {
      setBanner({
        type: 'warning',
        text: 'No unresolved transaction, bank, or cash blockers require new audit notes.',
      });
      return;
    }

    setIsBusyNotes(true);
    try {
      const existingOpenTexts = new Set(scopedOpenNotes.map((n) => n.text.toLowerCase()));
      let createdCount = 0;

      let rollingNotes = [...quickNotes];
      for (const p of payloads) {
        if (existingOpenTexts.has(String(p.text || '').toLowerCase())) continue;
        const note = sanitizeQuickNotePayload({
          clientId,
          campusId: selectedCampusId || 'all',
          campusName: targetCampusLabel,
          authorId: currentUser?.id || currentUser?.username || 'controller',
          authorName: currentUser?.name || currentUser?.username || 'Finance Controller',
          category: p.category || 'audit_followup',
          priority: 'high',
          text: p.text || '',
          voucherRef: p.voucherRef,
          cashCountCertNo: p.cashCountCertNo,
          amount: p.amount,
          pinned: true,
          completed: false,
        });
        const res = await saveAccountantQuickNote(note, rollingNotes);
        rollingNotes = res.notes;
        createdCount += 1;
      }
      setQuickNotes(rollingNotes);

      setBanner({
        type: 'success',
        text:
          createdCount > 0
            ? `Logged ${createdCount} high-priority closing audit note(s) to Campus Quick Notes.`
            : 'Closing audit notes for these blockers are already open in Quick Notes.',
      });
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: `Failed to log blocker notes: ${err?.message || 'Unknown error'}`,
      });
    } finally {
      setIsBusyNotes(false);
    }
  };

  const handleLockMonth = async () => {
    if (isReadOnly) return;
    if (!readiness.readyToClose) {
      if (!canOverride) {
        setBanner({
          type: 'error',
          text: `Hard Block: ${readiness.totalBlockers} unresolved closing blocker(s) must be cleared or escalated to a Finance Controller before locking ${readiness.monthLabel}.`,
        });
        return;
      }
      if (!overrideEnabled || overrideReason.trim().length < 10) {
        setBanner({
          type: 'warning',
          text: 'To close with unresolved blockers, enable Controlled Override and enter a written audit reason (at least 10 characters).',
        });
        return;
      }
    }

    setIsBusyLock(true);
    try {
      const bounds = getMonthDateBounds(selectedMonth);
      const record: CampusPeriodLockRecord = {
        id: lockKey,
        key: lockKey,
        clientId,
        campusId: selectedCampusId,
        campusName: targetCampusLabel,
        campusCode: targetCampusObj?.code || (selectedCampusId === 'all' ? 'ALL' : selectedCampusId),
        yearMonth: bounds.yearMonth,
        monthLabel: bounds.monthLabel,
        periodId: activePeriod?.id,
        status: 'Locked',
        lockedAt: new Date().toISOString(),
        lockedBy: currentUser?.name || currentUser?.username || 'Finance Controller',
        lockedByRole: currentUser?.designation || currentUser?.role || 'Controller',
        overrideUsed: !readiness.readyToClose && overrideEnabled,
        overrideReason:
          !readiness.readyToClose && overrideEnabled ? overrideReason.trim() : undefined,
        unresolvedAtClose: readiness.totalBlockers,
        closingSummary: {
          totalVouchers: readiness.stats.totalVouchers,
          approvedVouchers: readiness.stats.approvedVouchers,
          pendingVouchers: readiness.stats.pendingVouchers,
          unreconciledBankVouchers: readiness.stats.unreconciledBankCount,
          totalDebit: readiness.stats.totalDebit,
          totalCredit: readiness.stats.totalCredit,
          latestCashCertNo: readiness.stats.latestCashCertNo,
          cashVarianceAmount: readiness.stats.cashVarianceAmount,
        },
        updatedAt: new Date().toISOString(),
      };

      const nextMap = { ...locksMap, [lockKey]: record };
      writeStoredPeriodLocks(nextMap);
      setLocksMap(nextMap);
      await saveFiscalPeriodLocksToCloud(nextMap);

      logActivity?.(
        'PERIOD_ACTION',
        'Period',
        lockKey,
        `Locked month ${bounds.monthLabel} for ${targetCampusLabel}${
          record.overrideUsed ? ` [Override: ${record.overrideReason}]` : ''
        }`,
        selectedCampusId === 'all' ? undefined : selectedCampusId,
        readiness.stats.totalDebit,
        {
          yearMonth: bounds.yearMonth,
          overrideUsed: record.overrideUsed,
          unresolvedAtClose: record.unresolvedAtClose,
        }
      );

      setOverrideEnabled(false);
      setOverrideReason('');
      setBanner({
        type: 'success',
        text: `${bounds.monthLabel} is now CLOSED & LOCKED for ${targetCampusLabel}. Backdated voucher edits or entries in this month are blocked.`,
      });
    } finally {
      setIsBusyLock(false);
    }
  };

  const handleUnlockMonth = async () => {
    if (!canOverride || isReadOnly || !currentLockRecord) return;
    setIsBusyLock(true);
    try {
      const updatedRecord: CampusPeriodLockRecord = {
        ...currentLockRecord,
        status: 'Open',
        reopenedAt: new Date().toISOString(),
        reopenedBy: currentUser?.name || currentUser?.username || 'Finance Controller',
        updatedAt: new Date().toISOString(),
      };
      const nextMap = { ...locksMap, [lockKey]: updatedRecord };
      writeStoredPeriodLocks(nextMap);
      setLocksMap(nextMap);
      await saveFiscalPeriodLocksToCloud(nextMap);

      logActivity?.(
        'PERIOD_ACTION',
        'Period',
        lockKey,
        `Reopened accounting month ${currentLockRecord.monthLabel} for ${targetCampusLabel}`,
        selectedCampusId === 'all' ? undefined : selectedCampusId
      );

      setBanner({
        type: 'warning',
        text: `${currentLockRecord.monthLabel} has been reopened for ${targetCampusLabel}. Authorized staff may post adjustments before re-locking.`,
      });
    } finally {
      setIsBusyLock(false);
    }
  };

  const handleExportAuditPack = async () => {
    setIsExportingPdf(true);
    try {
      const res = await generateClosingAuditPackPdf({
        schoolName: resolvedOrgBrand.name,
        campusLabel: targetCampusLabel,
        report: readiness,
        lockRecord: currentLockRecord,
        openNotes: scopedOpenNotes,
        preparedBy: currentUser?.name || currentUser?.username || 'Campus Accountant',
      });
      setBanner({
        type: 'success',
        text: `Downloaded Month-End Closing & Audit Pack: ${res.fileName}`,
      });
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: `Could not export PDF pack: ${err?.message || 'Unknown error'}`,
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-5 aurora-panel-enter">
      {/* Header Bar */}
      <div className="aurora-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
            <Lock className="w-4 h-4" />
            <span>Financial Close Governance</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
              {activePeriod?.name || 'Active Fiscal Year'}
            </span>
          </div>
          <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
            Month-End Closing Checklist, Period Lock & Audit Pack
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
            Verify pending vouchers, bank BPV/BRV clearance, 7-day physical cash certificates, and audit quick notes before locking the accounting month against backdated changes.
          </p>
        </div>

        {/* Mode Switcher */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700">
            <button
              type="button"
              onClick={() => setViewMode('month_close')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                viewMode === 'month_close'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Month-End Close & Lock
            </button>
            {LegacyPeriodsHub && (
              <button
                type="button"
                onClick={() => setViewMode('fiscal_calendar')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  viewMode === 'fiscal_calendar'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Fiscal Years & Calendar
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsYearEndModalOpen(true)}
            data-testid="open-year-end-close-modal-btn"
            className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              isActiveFyClosed
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                : 'bg-indigo-600 hover:bg-indigo-700 text-white'
            }`}
          >
            {isActiveFyClosed ? (
              <ShieldCheck className="w-3.5 h-3.5" />
            ) : (
              <Lock className="w-3.5 h-3.5" />
            )}
            <span>
              {isActiveFyClosed
                ? 'Year-End Closed · View Pack'
                : 'Year-End Close & Rollover'}
            </span>
          </button>
        </div>
      </div>

      {viewMode === 'fiscal_calendar' && LegacyPeriodsHub ? (
        <LegacyPeriodsHub />
      ) : (
        <>
          {banner && (
            <div
              role="status"
              className={`px-4 py-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
                banner.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : banner.type === 'warning'
                  ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                  : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              }`}
            >
              <span>{banner.text}</span>
              <button
                type="button"
                onClick={() => setBanner(null)}
                className="underline font-bold cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Scope & Month Selector Card */}
          <div className="aurora-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/80 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2">
                <Building2 className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <select
                  aria-label="Closing campus scope"
                  disabled={!canSwitchCampuses}
                  value={selectedCampusId}
                  onChange={(e) => setSelectedCampusId(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-900 dark:text-white focus:outline-hidden cursor-pointer disabled:cursor-not-allowed"
                >
                  {canSwitchCampuses && (
                    <option value="all" className="dark:bg-slate-900">
                      All Campuses Consolidated ({scopedCampuses.length})
                    </option>
                  )}
                  {scopedCampuses.map((c: any) => (
                    <option key={c.id} value={c.id} className="dark:bg-slate-900">
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/80 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2">
                <Calendar className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <select
                  aria-label="Closing month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="bg-transparent text-xs font-bold font-mono text-slate-900 dark:text-white focus:outline-hidden cursor-pointer"
                >
                  {fiscalMonths.map((m) => {
                    const mKey = buildPeriodLockKey(selectedCampusId, m.yearMonth);
                    const mLocked = locksMap[mKey]?.status === 'Locked';
                    return (
                      <option key={m.yearMonth} value={m.yearMonth} className="dark:bg-slate-900">
                        {m.monthLabel} ({m.yearMonth}) {mLocked ? '· LOCKED' : '· Open'}
                      </option>
                    );
                  })}
                  {!fiscalMonths.some((m) => m.yearMonth === selectedMonth) && (
                    <option value={selectedMonth} className="dark:bg-slate-900">
                      {readiness.monthLabel} ({selectedMonth})
                    </option>
                  )}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={isBusyNotes || readiness.blockerItems.filter((b) => !b.passed && b.id !== 'quick_notes').length === 0}
                onClick={handleAutoLogBlockerNotes}
                className="px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/50 disabled:opacity-45 text-amber-900 dark:text-amber-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <StickyNote className="w-3.5 h-3.5" />
                <span>{isBusyNotes ? 'Logging...' : 'Auto-Log Blocker Audit Notes'}</span>
              </button>

              <button
                type="button"
                disabled={isExportingPdf}
                onClick={handleExportAuditPack}
                className="px-3.5 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{isExportingPdf ? 'Generating...' : 'Export Closing Audit Pack (PDF)'}</span>
              </button>
            </div>
          </div>

          {/* Metrics Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="aurora-card p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase">
                Period Status
              </div>
              <div
                className={`mt-1 text-base font-black flex items-center gap-1.5 ${
                  isLocked
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : readiness.readyToClose
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {isLocked ? (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>Closed & Locked</span>
                  </>
                ) : readiness.readyToClose ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Ready to Lock</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-4 h-4" />
                    <span>{readiness.totalBlockers} Blocker(s)</span>
                  </>
                )}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                {readiness.startDate} to {readiness.endDate}
              </div>
            </div>

            <div className="aurora-card p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase">
                Month Voucher Volume
              </div>
              <div className="mt-1 text-lg font-black font-mono tabular-nums text-slate-900 dark:text-white">
                PKR {formatAccountingInteger(readiness.stats.totalDebit)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                {readiness.stats.totalVouchers} total · {readiness.stats.approvedVouchers} approved
              </div>
            </div>

            <div className="aurora-card p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase">
                Bank Book Clearance
              </div>
              <div className="mt-1 text-lg font-black font-mono tabular-nums text-slate-900 dark:text-white">
                {readiness.stats.bankClearedCount} / {readiness.stats.bankVoucherCount} Cleared
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                {readiness.stats.unreconciledBankCount > 0
                  ? `PKR ${formatAccountingInteger(readiness.stats.unreconciledBankAmount)} uncleared`
                  : 'All BPV/BRV reconciled'}
              </div>
            </div>

            <div className="aurora-card p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase">
                Physical Cash Certificate
              </div>
              <div className="mt-1 text-base font-black font-mono tabular-nums text-slate-900 dark:text-white truncate">
                {readiness.stats.latestCashCertNo || 'Not Recorded'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                {readiness.stats.latestCashStatus
                  ? `${readiness.stats.latestCashStatus} · ${readiness.stats.latestCashDate || ''}`
                  : '7-day count required'}
              </div>
            </div>
          </div>

          {/* 4-Gate Readiness Checklist */}
          <div className="aurora-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E8ECF4] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h2 className="text-sm font-black text-slate-900 dark:text-white">
                  Live Month-End Readiness Checklist ({readiness.monthLabel})
                </h2>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {readiness.blockerItems.filter((b) => b.passed).length} of {readiness.blockerItems.length} controls verified
              </span>
            </div>

            <div className="divide-y divide-[#E8ECF4] dark:divide-slate-800">
              {readiness.blockerItems.map((item) => (
                <div
                  key={item.id}
                  data-testid={`close-gate-${item.id}`}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
                        item.passed
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400'
                          : item.severity === 'critical'
                          ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400'
                          : 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {item.passed ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <AlertTriangle className="w-4 h-4" />
                      )}
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 text-[11px]">
                        <span
                          className={`font-bold ${
                            item.passed
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : item.severity === 'critical'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {item.passed ? 'Passed' : 'Action Required'}
                        </span>
                        {item.previewRefs.length > 0 && (
                          <>
                            <span className="text-slate-400" aria-hidden="true">·</span>
                            <span className="font-mono text-slate-500 dark:text-slate-400">
                              {item.previewRefs.join(', ')}
                            </span>
                          </>
                        )}
                      </div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white">
                        {item.title}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {item.detail}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDrillDown(item.actionTab)}
                    className="px-3.5 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 self-end sm:self-center"
                  >
                    <span>{item.actionLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Lock / Sign-off & Override Control Panel */}
          <div className="aurora-card p-5 space-y-4">
            {isLocked && currentLockRecord ? (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm font-black text-slate-900 dark:text-white">
                      {currentLockRecord.monthLabel} Locked for {currentLockRecord.campusName}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Signed off by <strong>{currentLockRecord.lockedBy}</strong> ({currentLockRecord.lockedByRole}) on{' '}
                      <span className="font-mono tabular-nums">
                        {currentLockRecord.lockedAt?.slice(0, 16).replace('T', ' ')}
                      </span>
                      . Vouchers dated in this month are protected against edits and deletions.
                    </p>
                    {currentLockRecord.overrideUsed && currentLockRecord.overrideReason && (
                      <p className="text-xs text-amber-700 dark:text-amber-300 font-semibold">
                        Controlled Override Audit Note: {currentLockRecord.overrideReason}
                      </p>
                    )}
                  </div>
                </div>

                {canOverride && !isReadOnly && (
                  <button
                    type="button"
                    disabled={isBusyLock}
                    onClick={handleUnlockMonth}
                    className="px-4 py-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Unlock className="w-4 h-4" />
                    <span>{isBusyLock ? 'Reopening...' : 'Reopen Accounting Month'}</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                        readiness.readyToClose
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400'
                          : 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {readiness.readyToClose ? (
                        <Lock className="w-5 h-5" />
                      ) : (
                        <ShieldAlert className="w-5 h-5" />
                      )}
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-sm font-black text-slate-900 dark:text-white">
                        {readiness.readyToClose
                          ? `Ready to Certify & Lock ${readiness.monthLabel}`
                          : `Closing Hold — ${readiness.totalBlockers} Control Gate(s) Pending`}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {readiness.readyToClose
                          ? 'All vouchers, bank items, cash safe counts, and high-priority reminders are verified.'
                          : canOverride
                          ? 'Resolve blockers above, or use a Controller Controlled Override with a written audit reason.'
                          : 'Campus accountants must resolve or escalate all blockers before locking this accounting month.'}
                      </p>
                    </div>
                  </div>

                  {!isReadOnly && (
                    <button
                      type="button"
                      disabled={
                        isBusyLock ||
                        (!readiness.readyToClose && (!canOverride || !overrideEnabled || overrideReason.trim().length < 10))
                      }
                      onClick={handleLockMonth}
                      data-testid="lock-month-submit-btn"
                      className="px-4 py-2.5 rounded-xl aurora-btn-primary disabled:opacity-45 text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Lock className="w-4 h-4" />
                      <span>
                        {isBusyLock
                          ? 'Locking...'
                          : !readiness.readyToClose && overrideEnabled
                          ? `Lock ${readiness.monthLabel} (Controller Override)`
                          : `Close & Lock ${readiness.monthLabel}`}
                      </span>
                    </button>
                  )}
                </div>

                {!readiness.readyToClose && canOverride && !isReadOnly && (
                  <div className="pt-3 border-t border-[#E8ECF4] dark:border-slate-800 space-y-2.5">
                    <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={overrideEnabled}
                        onChange={(e) => setOverrideEnabled(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 text-indigo-600 cursor-pointer"
                      />
                      <span>Apply Controller Override to Close with Unresolved Blockers</span>
                    </label>
                    {overrideEnabled && (
                      <input
                        type="text"
                        value={overrideReason}
                        onChange={(e) => setOverrideReason(e.target.value)}
                        placeholder="Mandatory audit justification (min 10 chars, e.g. Pending cheque #4412 awaiting bank clearance next cycle)..."
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                      />
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      <YearEndClosingModal
        isOpen={isYearEndModalOpen}
        onClose={() => setIsYearEndModalOpen(false)}
        campusId={selectedCampusId}
        campusLabel={targetCampusLabel}
        targetCampusObj={targetCampusObj}
        scopedCampuses={scopedCampuses}
        activePeriod={activePeriod || null}
        schoolName={resolvedOrgBrand.name}
        clientId={clientId}
        locksMap={locksMap}
        closingsMap={closingsMap}
        quickNotes={quickNotes}
        onLocksUpdated={setLocksMap}
        onClosingsUpdated={setClosingsMap}
        onSuccessMessage={(text) => setBanner({ type: 'success', text })}
      />
    </div>
  );
};

export default FiscalPeriodClosingHub;
