import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  FileSpreadsheet,
  Landmark,
  Printer,
  RotateCcw,
  Sparkles,
  StickyNote,
  Upload,
} from 'lucide-react';
import { useAccounting } from '../core/aplusEngine';
import { formatAccountingInteger } from '../utils/accountingFormat';
import { dispatchOpenQuickNotesWithPrefill } from '../utils/accountantQuickNotes';
import { saveBankReconciliationBatchesToCloud } from '../services/firebaseSync';
import {
  buildBankDiscrepancyQuickNotePrefill,
  generateSampleBankStatementCsv,
  matchBankStatementLines,
  parseBankStatementCsv,
  type BankBookVoucherCandidate,
  type BankStatementLine,
} from '../utils/bankStatementAutoMatch';

interface BankReconciliationHubProps {
  LegacyBankReconciliation?: React.ComponentType<any>;
  onNavigate?: (tab: string) => void;
}

export const BankReconciliationHub: React.FC<BankReconciliationHubProps> = ({
  LegacyBankReconciliation,
}) => {
  const {
    accountHeads = [],
    transactions = [],
    campuses = [],
    currentCampusId,
    currentCampus,
    currentUser,
    canAccessAllCampuses,
    getAccountBalance,
    reconciledBankTxIds = {},
    toggleBankTxReconciled,
    setMultipleBankTxReconciled,
    resetAllBankTxReconciled,
    logActivity,
  } = useAccounting() as any;

  const effectiveCampusId = !canAccessAllCampuses && currentUser?.campusId ? currentUser.campusId : currentCampusId;
  const activeCampusObj =
    campuses.find((c: any) => c.id === effectiveCampusId) || currentCampus || campuses[0];

  const bankAccounts = useMemo(
    () => (accountHeads || []).filter((h: any) => h.type === 'Bank'),
    [accountHeads]
  );

  const [selectedBankId, setSelectedBankId] = useState<string>(() => bankAccounts[0]?.id || '');
  const activeBank = useMemo(
    () => bankAccounts.find((b: any) => b.id === selectedBankId) || bankAccounts[0] || null,
    [bankAccounts, selectedBankId]
  );

  const [statementBalance, setStatementBalance] = useState<number>(2450000);
  const [asOfDate, setAsOfDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [viewMode, setViewMode] = useState<'enhanced' | 'classic'>('enhanced');

  // Statement import & auto-match state
  const [rawCsvInput, setRawCsvInput] = useState<string>('');
  const [parsedLines, setParsedLines] = useState<BankStatementLine[]>([]);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [excludedVoucherIds, setExcludedVoucherIds] = useState<Record<string, boolean>>({});
  const [isApplyingMatches, setIsApplyingMatches] = useState(false);
  const [banner, setBanner] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const getTxBankAmount = (tx: any): number => {
    if (!activeBank) return Number(tx.totalDebit) || 0;
    const line = (tx.entries || []).find(
      (e: any) => e.accountId === activeBank.id || e.accountCode === activeBank.code
    );
    if (!line) return Number(tx.totalDebit) || 0;
    return (Number(line.debit) || 0) > 0 ? Number(line.debit) : Number(line.credit) || 0;
  };

  const bankTransactions = useMemo(() => {
    if (!activeBank) return [];
    return (transactions || []).filter((tx: any) => {
      if (!tx) return false;
      if (effectiveCampusId && effectiveCampusId !== 'all' && tx.campusId !== effectiveCampusId) {
        return false;
      }
      const st = String(tx.status || '').toLowerCase();
      if (st.includes('reject') || st.includes('cancel')) return false;
      return (tx.entries || []).some(
        (e: any) => e.accountId === activeBank.id || e.accountCode === activeBank.code
      );
    });
  }, [transactions, activeBank, effectiveCampusId]);

  const bookBalance = activeBank && typeof getAccountBalance === 'function'
    ? Number(getAccountBalance(activeBank, effectiveCampusId)) || 0
    : 0;

  const unpresentedCheques = useMemo(
    () =>
      bankTransactions.filter((tx: any) => {
        if (reconciledBankTxIds[tx.id]) return false;
        const line = (tx.entries || []).find(
          (e: any) => e.accountId === activeBank?.id || e.accountCode === activeBank?.code
        );
        return tx.voucherType === 'BPV' || Boolean(line && (Number(line.credit) || 0) > 0);
      }),
    [bankTransactions, reconciledBankTxIds, activeBank]
  );

  const uncreditedDeposits = useMemo(
    () =>
      bankTransactions.filter((tx: any) => {
        if (reconciledBankTxIds[tx.id]) return false;
        const line = (tx.entries || []).find(
          (e: any) => e.accountId === activeBank?.id || e.accountCode === activeBank?.code
        );
        return tx.voucherType === 'BRV' || Boolean(line && (Number(line.debit) || 0) > 0);
      }),
    [bankTransactions, reconciledBankTxIds, activeBank]
  );

  const unpresentedTotal = unpresentedCheques.reduce((sum: number, tx: any) => sum + getTxBankAmount(tx), 0);
  const uncreditedTotal = uncreditedDeposits.reduce((sum: number, tx: any) => sum + getTxBankAmount(tx), 0);
  const adjustedBankBalance = statementBalance + uncreditedTotal - unpresentedTotal;
  const reconciliationVariance = Math.abs(adjustedBankBalance - bookBalance);
  const isReconciled = reconciliationVariance < 1;

  const bookCandidates: BankBookVoucherCandidate[] = useMemo(
    () =>
      bankTransactions.map((tx: any) => {
        const line = (tx.entries || []).find(
          (e: any) => e.accountId === activeBank?.id || e.accountCode === activeBank?.code
        );
        const isPayment =
          tx.voucherType === 'BPV' || Boolean(line && (Number(line.credit) || 0) > 0);
        return {
          id: tx.id,
          voucherNo: tx.voucherNo,
          voucherType: tx.voucherType,
          date: tx.date,
          chequeNo: tx.chequeNo || line?.refCheckNo,
          narration: tx.narration,
          campusId: tx.campusId,
          bankAmount: getTxBankAmount(tx),
          side: isPayment ? 'payment' : 'receipt',
        };
      }),
    [bankTransactions, activeBank]
  );

  const matchSummary = useMemo(
    () =>
      matchBankStatementLines({
        statementLines: parsedLines,
        bookVouchers: bookCandidates,
        reconciledBankTxIds,
      }),
    [parsedLines, bookCandidates, reconciledBankTxIds]
  );

  const selectedReadyIds = useMemo(
    () => matchSummary.matchedReadyIds.filter((id) => !excludedVoucherIds[id]),
    [matchSummary.matchedReadyIds, excludedVoucherIds]
  );

  const handleParseText = (textToParse: string) => {
    setRawCsvInput(textToParse);
    setExcludedVoucherIds({});
    const res = parseBankStatementCsv(textToParse);
    setParsedLines(res.lines);
    setParseErrors(res.errors);
    if (res.lines.length === 0) {
      setBanner({
        type: 'warning',
        text: res.errors[0] || 'No valid bank statement transaction rows detected.',
      });
    } else {
      setBanner({
        type: 'success',
        text: `Parsed ${res.lines.length} statement row(s). Auto-matcher paired ${
          matchBankStatementLines({
            statementLines: res.lines,
            bookVouchers: bookCandidates,
            reconciledBankTxIds,
          }).proposals.filter((p) => p.matchedVoucher).length
        } voucher(s).`,
      });
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      handleParseText(String(reader.result || ''));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleLoadSampleStatement = () => {
    const sampleSource = [
      ...bookCandidates.filter((v) => !reconciledBankTxIds[v.id]),
      ...bookCandidates.filter((v) => reconciledBankTxIds[v.id]),
    ];
    const sampleCsv = generateSampleBankStatementCsv(sampleSource);
    handleParseText(sampleCsv);
  };

  const handleApplyMatchedClearances = async () => {
    if (selectedReadyIds.length === 0) return;
    setIsApplyingMatches(true);
    try {
      const patch: Record<string, boolean> = {};
      selectedReadyIds.forEach((id) => {
        patch[id] = true;
      });
      setMultipleBankTxReconciled?.(patch);

      const cloudSync = (window as any).__APLUS_CLOUD_SYNC__;
      if (cloudSync?.reconcileBankTx) {
        selectedReadyIds.forEach((id) => {
          try {
            cloudSync.reconcileBankTx(id, true);
          } catch {}
        });
      }

      const batchRecord = {
        id: `recon_${Date.now()}`,
        bankAccountId: activeBank?.id || '',
        bankAccountName: activeBank ? `${activeBank.code} - ${activeBank.name}` : 'Bank',
        campusId: effectiveCampusId || 'all',
        asOfDate,
        statementBalance,
        matchedCount: selectedReadyIds.length,
        matchedVoucherIds: selectedReadyIds,
        unmatchedLineCount: matchSummary.unmatchedStatementLines.length,
        appliedAt: new Date().toISOString(),
        appliedBy: currentUser?.name || currentUser?.username || 'Campus Accountant',
      };
      await saveBankReconciliationBatchesToCloud([batchRecord]);

      logActivity?.(
        'BANK_RECONCILE',
        'Bank Reconciliation',
        activeBank?.code || 'BANK',
        `Auto-matched & cleared ${selectedReadyIds.length} bank voucher(s) for ${activeBank?.name || 'Bank'}`,
        effectiveCampusId === 'all' ? undefined : effectiveCampusId
      );

      setBanner({
        type: 'success',
        text: `Cleared ${selectedReadyIds.length} matched BPV/BRV voucher(s) against bank statement and synced to cloud.`,
      });
    } finally {
      setIsApplyingMatches(false);
    }
  };

  const handleToggleCloudSingle = (txId: string) => {
    const nextState = !reconciledBankTxIds[txId];
    toggleBankTxReconciled?.(txId);
    try {
      (window as any).__APLUS_CLOUD_SYNC__?.reconcileBankTx?.(txId, nextState);
    } catch {}
  };

  if (viewMode === 'classic' && LegacyBankReconciliation) {
    return (
      <div className="space-y-4">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 flex justify-end print:hidden">
          <button
            type="button"
            onClick={() => setViewMode('enhanced')}
            className="px-3.5 py-2 rounded-xl aurora-btn-primary text-xs font-bold cursor-pointer"
          >
            Switch to Auto-Match Reconciliation Workbench
          </button>
        </div>
        <LegacyBankReconciliation />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-5 aurora-panel-enter">
      {/* Header */}
      <div className="aurora-card p-5 flex flex-wrap items-center justify-between gap-4 print:hidden">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
            <Landmark className="w-4 h-4" />
            <span>Bank Statement Auto-Matcher & BRS</span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-600 dark:text-slate-300">
              {activeCampusObj?.name || 'All Campuses'}
            </span>
          </div>
          <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
            Bank Reconciliation & Statement Auto-Matching
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
            Upload or paste CSV bank statements to auto-match BPV withdrawals and BRV deposits by cheque #, voucher #, and PKR amount, then flag unmatched bank charges into Quick Notes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {LegacyBankReconciliation && (
            <button
              type="button"
              onClick={() => setViewMode('classic')}
              className="px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Classic BRS View
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print BRS</span>
          </button>
          <button
            type="button"
            onClick={() => resetAllBankTxReconciled?.()}
            className="px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/40 text-rose-700 dark:text-rose-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Marks</span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 print:hidden ${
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

      {/* Bank Inputs & Reconciliation Summary */}
      <div className="aurora-card p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 print:hidden">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
              Bank GL Account
            </label>
            <select
              value={activeBank?.id || ''}
              onChange={(e) => setSelectedBankId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            >
              {bankAccounts.map((b: any) => (
                <option key={b.id} value={b.id} className="dark:bg-slate-900">
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
              Closing Bank Statement Balance (PKR)
            </label>
            <input
              type="number"
              value={statementBalance}
              onChange={(e) => setStatementBalance(Number(e.target.value) || 0)}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
              Reconciliation As-of Date
            </label>
            <input
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E8ECF4] dark:border-slate-800">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              System GL Balance
            </div>
            <div className="mt-1 text-base font-black font-mono tabular-nums text-slate-900 dark:text-white">
              PKR {formatAccountingInteger(bookBalance)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E8ECF4] dark:border-slate-800">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Adjusted Bank Balance
            </div>
            <div className="mt-1 text-base font-black font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
              PKR {formatAccountingInteger(adjustedBankBalance)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E8ECF4] dark:border-slate-800">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Unpresented / Uncredited
            </div>
            <div className="mt-1 text-sm font-black font-mono tabular-nums text-slate-900 dark:text-white">
              {unpresentedCheques.length} BPV · {uncreditedDeposits.length} BRV
            </div>
          </div>

          <div
            className={`p-3.5 rounded-xl border ${
              isReconciled
                ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
                : 'bg-rose-50/70 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800'
            }`}
          >
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              BRS Variance
            </div>
            <div
              className={`mt-1 text-base font-black font-mono tabular-nums flex items-center gap-1.5 ${
                isReconciled ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {isReconciled ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
              <span>PKR {formatAccountingInteger(reconciliationVariance)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Statement CSV Import & Auto-Match Engine */}
      <div className="aurora-card overflow-hidden print:hidden">
        <div className="px-5 py-4 border-b border-[#E8ECF4] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h2 className="text-sm font-black text-slate-900 dark:text-white">
                Import Bank Statement (CSV / Tab-Separated) & Auto-Match
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Supports Date, Description/Particulars, Reference/Cheque #, Debit/Withdrawal, Credit/Deposit columns.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt,.tsv"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Upload CSV Statement</span>
            </button>
            <button
              type="button"
              onClick={handleLoadSampleStatement}
              className="px-3.5 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-xs font-bold text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Load Matching Sample</span>
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-2">
            <textarea
              rows={4}
              value={rawCsvInput}
              onChange={(e) => setRawCsvInput(e.target.value)}
              placeholder="Paste CSV bank statement rows here (e.g. Date,Description,Reference,Debit,Credit) then click Parse & Auto-Match..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-[#E2E8F0] dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {parseErrors.length > 0 && (
                  <span className="text-amber-600 dark:text-amber-400 font-semibold">
                    {parseErrors[0]}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {rawCsvInput.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setRawCsvInput('');
                      setParsedLines([]);
                      setParseErrors([]);
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                  >
                    Clear Statement
                  </button>
                )}
                <button
                  type="button"
                  disabled={!rawCsvInput.trim()}
                  onClick={() => handleParseText(rawCsvInput)}
                  className="px-4 py-2 rounded-xl aurora-btn-primary disabled:opacity-45 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>Parse & Auto-Match</span>
                </button>
              </div>
            </div>
          </div>

          {matchSummary.proposals.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E8ECF4] dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <span className="font-bold text-slate-900 dark:text-white">
                    {matchSummary.proposals.length} Statement Lines
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                    {selectedReadyIds.length} Ready to Clear (PKR {formatAccountingInteger(matchSummary.matchedAmountTotal)})
                  </span>
                  <span className="text-amber-700 dark:text-amber-400 font-bold">
                    {matchSummary.unmatchedStatementLines.length} Unmatched Bank Lines
                  </span>
                </div>

                <button
                  type="button"
                  disabled={isApplyingMatches || selectedReadyIds.length === 0}
                  onClick={handleApplyMatchedClearances}
                  data-testid="apply-bank-matches-btn"
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {isApplyingMatches
                      ? 'Clearing...'
                      : `Apply ${selectedReadyIds.length} Matched Clearance(s)`}
                  </span>
                </button>
              </div>

              <div className="overflow-x-auto border border-[#E8ECF4] dark:border-slate-800 rounded-xl">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-[#E8ECF4] dark:border-slate-800">
                      <th className="py-2.5 px-3">Statement Date & Particulars</th>
                      <th className="py-2.5 px-3 text-right">Amount (PKR)</th>
                      <th className="py-2.5 px-3">Matched Book Voucher</th>
                      <th className="py-2.5 px-3">Confidence</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8ECF4] dark:divide-slate-800">
                    {matchSummary.proposals.map((prop) => {
                      const amt =
                        prop.statementLine.debit > 0
                          ? prop.statementLine.debit
                          : prop.statementLine.credit;
                      const isExcluded = prop.matchedVoucher
                        ? Boolean(excludedVoucherIds[prop.matchedVoucher.id])
                        : false;

                      return (
                        <tr
                          key={prop.statementLine.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
                        >
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900 dark:text-white">
                              {prop.statementLine.description}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {prop.statementLine.date}
                              {prop.statementLine.reference ? ` · Ref: ${prop.statementLine.reference}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums">
                            <span
                              className={
                                prop.statementLine.debit > 0
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }
                            >
                              {prop.statementLine.debit > 0 ? '-' : '+'}
                              {formatAccountingInteger(amt)}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            {prop.matchedVoucher ? (
                              <div>
                                <div className="font-mono font-bold text-slate-900 dark:text-white">
                                  {prop.matchedVoucher.voucherNo} ({prop.matchedVoucher.voucherType})
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {prop.matchReasons.join(' · ')}
                                </div>
                              </div>
                            ) : (
                              <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                No BPV/BRV Book Match Found
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {prop.matchedVoucher ? (
                              <span
                                className={`font-bold ${
                                  prop.alreadyCleared
                                    ? 'text-slate-500 dark:text-slate-400'
                                    : prop.confidence === 'exact'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : prop.confidence === 'high'
                                    ? 'text-indigo-700 dark:text-indigo-400'
                                    : 'text-amber-700 dark:text-amber-400'
                                }`}
                              >
                                {prop.alreadyCleared
                                  ? 'Already Cleared'
                                  : `${prop.confidence.toUpperCase()} (${prop.score}%)`}
                              </span>
                            ) : (
                              <span className="font-bold text-rose-700 dark:text-rose-400">
                                Unmatched
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {prop.matchedVoucher && !prop.alreadyCleared ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setExcludedVoucherIds((prev) => ({
                                    ...prev,
                                    [prop.matchedVoucher!.id]: !isExcluded,
                                  }))
                                }
                                className="px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                {isExcluded ? 'Include Match' : 'Skip'}
                              </button>
                            ) : !prop.matchedVoucher ? (
                              <button
                                type="button"
                                onClick={() =>
                                  dispatchOpenQuickNotesWithPrefill(
                                    buildBankDiscrepancyQuickNotePrefill({
                                      line: prop.statementLine,
                                      campusId: effectiveCampusId || 'all',
                                      campusName: activeCampusObj?.name || 'Campus',
                                      bankAccountName: activeBank?.name,
                                    })
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <StickyNote className="w-3 h-3" />
                                <span>Flag in Notes</span>
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Outstanding Book Items (BPV Unpresented Cheques & BRV Uncredited Deposits) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="aurora-card overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-xs font-black uppercase tracking-wide text-slate-900 dark:text-white">
                Unpresented Cheques / Payments (BPV)
              </h3>
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {unpresentedCheques.length} item(s) · PKR {formatAccountingInteger(unpresentedTotal)}
              </p>
            </div>
          </div>
          <div className="divide-y divide-[#E8ECF4] dark:divide-slate-800 max-h-96 overflow-y-auto">
            {unpresentedCheques.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No unpresented payment vouchers remaining.
              </div>
            ) : (
              unpresentedCheques.map((tx: any) => {
                const amt = getTxBankAmount(tx);
                return (
                  <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {tx.voucherNo} · PKR {formatAccountingInteger(amt)}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {tx.date} {tx.chequeNo ? `· Chq ${tx.chequeNo}` : ''} · {tx.narration}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          dispatchOpenQuickNotesWithPrefill(
                            buildBankDiscrepancyQuickNotePrefill({
                              unpresentedVoucher: {
                                id: tx.id,
                                voucherNo: tx.voucherNo,
                                voucherType: tx.voucherType,
                                date: tx.date,
                                chequeNo: tx.chequeNo,
                                narration: tx.narration,
                                campusId: tx.campusId,
                                bankAmount: amt,
                                side: 'payment',
                              },
                              campusId: effectiveCampusId || 'all',
                              campusName: activeCampusObj?.name,
                              bankAccountName: activeBank?.name,
                            })
                          )
                        }
                        title="Flag in Quick Notes"
                        className="p-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                      >
                        <StickyNote className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleCloudSingle(tx.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="aurora-card overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-xs font-black uppercase tracking-wide text-slate-900 dark:text-white">
                Uncredited Deposits / Receipts (BRV)
              </h3>
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {uncreditedDeposits.length} item(s) · PKR {formatAccountingInteger(uncreditedTotal)}
              </p>
            </div>
          </div>
          <div className="divide-y divide-[#E8ECF4] dark:divide-slate-800 max-h-96 overflow-y-auto">
            {uncreditedDeposits.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No uncredited deposit vouchers remaining.
              </div>
            ) : (
              uncreditedDeposits.map((tx: any) => {
                const amt = getTxBankAmount(tx);
                return (
                  <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {tx.voucherNo} · PKR {formatAccountingInteger(amt)}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {tx.date} {tx.chequeNo ? `· Ref ${tx.chequeNo}` : ''} · {tx.narration}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          dispatchOpenQuickNotesWithPrefill(
                            buildBankDiscrepancyQuickNotePrefill({
                              unpresentedVoucher: {
                                id: tx.id,
                                voucherNo: tx.voucherNo,
                                voucherType: tx.voucherType,
                                date: tx.date,
                                chequeNo: tx.chequeNo,
                                narration: tx.narration,
                                campusId: tx.campusId,
                                bankAmount: amt,
                                side: 'receipt',
                              },
                              campusId: effectiveCampusId || 'all',
                              campusName: activeCampusObj?.name,
                              bankAccountName: activeBank?.name,
                            })
                          )
                        }
                        title="Flag in Quick Notes"
                        className="p-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                      >
                        <StickyNote className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleCloudSingle(tx.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default BankReconciliationHub;
