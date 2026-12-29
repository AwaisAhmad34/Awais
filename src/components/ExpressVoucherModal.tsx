import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Plus,
  Trash2,
  Printer,
  CheckCircle2,
  AlertCircle,
  Scale,
  Search,
  Lock,
  Building2,
  RefreshCw,
  FileSpreadsheet,
  Save,
  Sparkles,
} from 'lucide-react';
import {
  useAccounting,
  Transaction,
  VoucherEntry,
  printOrDownloadElement,
} from '../core/aplusEngine';
import { PrintableVoucherA4Layout } from './PrintableVoucherA4Layout';
import { usePrintRequestTimestamp } from '../utils/voucherPrintUtils';
import { resolveEffectiveCampusScope } from '../utils/campusBinding';
import { resolveChartOfAccountsAccess } from '../utils/coaPermissions';
import { formatAccountingNumber } from '../utils/accountingFormat';
import {
  DEPARTMENT_BUDGETS_UPDATED_EVENT,
  buildBudgetExceptionQuickNotePayload,
  evaluateVoucherBudgetImpact,
} from '../utils/budgetGuardrails';
import {
  loadLocalQuickNotes,
  saveAccountantQuickNote,
} from '../services/accountantNotesService';

interface ExpressVoucherModalProps {
  isOpen: boolean;
  onClose: () => void;
  onVoucherCreated?: (voucher: Transaction) => void;
}

type VoucherType = 'CPV' | 'CRV' | 'BPV' | 'BRV' | 'JV';

interface TemplatePreset {
  label: string;
  type: VoucherType;
  debitAccountCode: string;
  creditAccountCode: string;
  narration: string;
}

interface DraftLine {
  id: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  description: string;
  refCheckNo: string;
  debit: number;
  credit: number;
}

export const ExpressVoucherModal: React.FC<ExpressVoucherModalProps> = ({
  isOpen,
  onClose,
  onVoucherCreated,
}) => {
  const accountingCtx = useAccounting();
  const {
    campuses,
    currentCampusId,
    currentUser,
    isSuperAdmin,
    orgSettings,
    accountHeads,
    transactions,
    getNextVoucherNumber,
    addTransaction,
    logActivity,
  } = accountingCtx;
  const pettyCashTransactions = (accountingCtx as any)?.pettyCashTransactions || [];

  const campusScope = useMemo(
    () =>
      resolveEffectiveCampusScope({
        campuses,
        currentUser,
        isSuperAdmin,
        currentCampusId,
      }),
    [campuses, currentUser, isSuperAdmin, currentCampusId]
  );

  const authorizedCampuses = campusScope.authorizedCampuses;
  const canSelectCampus = campusScope.canSwitchCampuses && authorizedCampuses.length > 1;
  const canCreateCoaHead = useMemo(
    () => resolveChartOfAccountsAccess(currentUser, isSuperAdmin).canCreate,
    [currentUser, isSuperAdmin]
  );

  const sortedAccounts = useMemo(
    () =>
      [...(accountHeads || [])].sort((a, b) =>
        String(a.code || '').localeCompare(String(b.code || ''))
      ),
    [accountHeads]
  );

  const initialCampusId = useMemo(() => {
    if (campusScope.isBranchLocked) {
      return campusScope.lockedCampusId || authorizedCampuses[0]?.id || '';
    }
    if (campusScope.activeCampusId && campusScope.activeCampusId !== 'all') {
      return campusScope.activeCampusId;
    }
    return authorizedCampuses[0]?.id || campuses[0]?.id || 'campus-khiali';
  }, [campusScope, authorizedCampuses, campuses]);

  const [selectedCampusId, setSelectedCampusId] = useState<string>(initialCampusId);
  const [voucherType, setVoucherType] = useState<VoucherType>('CRV');
  const [date, setDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [narration, setNarration] = useState('');
  const [chequeNo, setChequeNo] = useState('');
  const [generatedVoucherNo, setGeneratedVoucherNo] = useState('');

  const [lines, setLines] = useState<DraftLine[]>([]);
  const [activeSearchRowId, setActiveSearchRowId] = useState<string | null>(null);
  const [accountQuery, setAccountQuery] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [createdVoucher, setCreatedVoucher] = useState<Transaction | null>(null);
  const [budgetNoteLoggedMsg, setBudgetNoteLoggedMsg] = useState<string | null>(null);
  const [budgetVersion, setBudgetVersion] = useState(0);

  const printRef = useRef<HTMLDivElement>(null);
  const { printTimestamp, refreshPrintTimestamp } = usePrintRequestTimestamp();

  useEffect(() => {
    const onBudgetsUpdated = () => setBudgetVersion((v) => v + 1);
    window.addEventListener(DEPARTMENT_BUDGETS_UPDATED_EVENT, onBudgetsUpdated);
    return () => window.removeEventListener(DEPARTMENT_BUDGETS_UPDATED_EVENT, onBudgetsUpdated);
  }, []);

  const effectiveCampusId = campusScope.isBranchLocked
    ? campusScope.lockedCampusId || initialCampusId
    : selectedCampusId;

  const budgetImpact = useMemo(() => {
    if (!isOpen || !effectiveCampusId) {
      return {
        campusId: effectiveCampusId || '',
        affectedDepartments: [],
        flaggedDepartments: [],
        hasWarnings: false,
        hasOverruns: false,
      };
    }
    return evaluateVoucherBudgetImpact({
      campusId: effectiveCampusId,
      campuses: campuses || [],
      accountHeads: accountHeads || [],
      transactions: transactions || [],
      pettyCashTransactions: pettyCashTransactions || [],
      draftLines: lines,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, effectiveCampusId, campuses, accountHeads, transactions, pettyCashTransactions, lines, budgetVersion]);

  const cashInHandAccount = useMemo(() => {
    return (
      accountHeads.find(
        (a) => a.code === '100-4-01' || a.name.toLowerCase().includes('cash in hand')
      ) || accountHeads.find((a) => a.category === 'Asset' && a.type === 'Bank')
    );
  }, [accountHeads]);

  const primaryBankAccount = useMemo(() => {
    return (
      accountHeads.find(
        (a) => a.code === '100-4-02' || a.name.toLowerCase().includes('meezan')
      ) ||
      accountHeads.find(
        (a) => a.category === 'Asset' && a.type === 'Bank' && a.id !== cashInHandAccount?.id
      ) ||
      cashInHandAccount
    );
  }, [accountHeads, cashInHandAccount]);

  const buildDefaultLinesForType = (vType: VoucherType): DraftLine[] => {
    const drDefault =
      vType === 'CRV'
        ? cashInHandAccount
        : vType === 'BRV'
        ? primaryBankAccount
        : accountHeads.find((a) => a.category === 'Expense');
    const crDefault =
      vType === 'CPV'
        ? cashInHandAccount
        : vType === 'BPV'
        ? primaryBankAccount
        : accountHeads.find((a) => a.category === 'Revenue');

    return [
      {
        id: `line-${Date.now()}-1`,
        accountId: drDefault?.id || '',
        accountCode: drDefault?.code || '',
        accountName: drDefault?.name || '',
        description: '',
        refCheckNo: '',
        debit: 0,
        credit: 0,
      },
      {
        id: `line-${Date.now()}-2`,
        accountId: crDefault?.id || '',
        accountCode: crDefault?.code || '',
        accountName: crDefault?.name || '',
        description: '',
        refCheckNo: '',
        debit: 0,
        credit: 0,
      },
    ];
  };

  useEffect(() => {
    if (isOpen) {
      setSelectedCampusId(initialCampusId || '');
      setDate(new Date().toISOString().slice(0, 10));
      setErrorNotice(null);
      setCreatedVoucher(null);
      setBudgetNoteLoggedMsg(null);
      setActiveSearchRowId(null);
      setAccountQuery('');
      setLines(buildDefaultLinesForType(voucherType));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialCampusId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (activeSearchRowId) {
          setActiveSearchRowId(null);
        } else {
          onClose();
        }
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
        const form = document.querySelector<HTMLFormElement>('#express-voucher-form');
        if (form) {
          ev.preventDefault();
          form.requestSubmit();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, activeSearchRowId]);

  useEffect(() => {
    if (isOpen && getNextVoucherNumber && effectiveCampusId) {
      try {
        const nextNo = getNextVoucherNumber(voucherType, effectiveCampusId);
        setGeneratedVoucherNo(nextNo || '');
      } catch {
        const campusObj = campuses.find((c) => c.id === effectiveCampusId);
        const code = campusObj?.code || 'HQ';
        setGeneratedVoucherNo(
          `${code}-${voucherType}-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`
        );
      }
    }
  }, [isOpen, voucherType, effectiveCampusId, getNextVoucherNumber, campuses]);

  const handleVoucherTypeChange = (nextType: VoucherType) => {
    setVoucherType(nextType);
    const hasEnteredAmounts = lines.some((l) => l.debit > 0 || l.credit > 0);
    if (!hasEnteredAmounts) {
      setLines(buildDefaultLinesForType(nextType));
    }
  };

  const TEMPLATES: TemplatePreset[] = useMemo(
    () => [
      {
        label: 'Electricity / Utility Bill',
        type: 'CPV',
        debitAccountCode: '500-2-01',
        creditAccountCode: '100-4-01',
        narration: 'Monthly electricity bill paid in cash',
      },
      {
        label: 'Student Tuition Fee Collection',
        type: 'CRV',
        debitAccountCode: '100-4-01',
        creditAccountCode: '400-1-01',
        narration: 'Student monthly tuition fee collected via official receipt',
      },
      {
        label: 'Faculty & Staff Salary (Bank)',
        type: 'BPV',
        debitAccountCode: '300-5-01',
        creditAccountCode: '100-4-02',
        narration: 'Staff monthly salaries disbursed via bank transfer',
      },
      {
        label: 'Stationery & Repairs Expense',
        type: 'CPV',
        debitAccountCode: '500-4-01',
        creditAccountCode: '100-4-01',
        narration: 'Classroom stationery and minor maintenance expense',
      },
    ],
    []
  );

  const applyTemplate = (t: TemplatePreset) => {
    setVoucherType(t.type);
    setNarration(t.narration);

    const dr =
      accountHeads.find((a) => a.code === t.debitAccountCode) ||
      accountHeads.find(
        (a) => a.category === (t.type === 'CPV' || t.type === 'BPV' ? 'Expense' : 'Asset')
      );
    const cr =
      accountHeads.find((a) => a.code === t.creditAccountCode) ||
      accountHeads.find(
        (a) => a.category === (t.type === 'CRV' || t.type === 'BRV' ? 'Revenue' : 'Asset')
      );

    setLines([
      {
        id: `line-${Date.now()}-1`,
        accountId: dr?.id || '',
        accountCode: dr?.code || '',
        accountName: dr?.name || '',
        description: t.narration,
        refCheckNo: chequeNo,
        debit: lines[0]?.debit || 0,
        credit: 0,
      },
      {
        id: `line-${Date.now()}-2`,
        accountId: cr?.id || '',
        accountCode: cr?.code || '',
        accountName: cr?.name || '',
        description: t.narration,
        refCheckNo: chequeNo,
        debit: 0,
        credit: lines[0]?.debit || 0,
      },
    ]);
    setErrorNotice(null);
  };

  const totals = useMemo(() => {
    const dr = lines.reduce((sum, l) => sum + (Number(l.debit) || 0), 0);
    const cr = lines.reduce((sum, l) => sum + (Number(l.credit) || 0), 0);
    const diff = Number((dr - cr).toFixed(2));
    const validLineCount = lines.filter(
      (l) => Boolean(l.accountId || l.accountName) && ((l.debit || 0) > 0 || (l.credit || 0) > 0)
    ).length;
    return {
      debit: Number(dr.toFixed(2)),
      credit: Number(cr.toFixed(2)),
      diff,
      isBalanced: dr > 0 && Math.abs(diff) < 0.01 && validLineCount >= 2,
    };
  }, [lines]);

  const filteredAccountSuggestions = useMemo(() => {
    const q = accountQuery.trim().toLowerCase();
    if (!q) return sortedAccounts.slice(0, 80);
    return sortedAccounts
      .filter(
        (h) =>
          String(h.code || '').toLowerCase().includes(q) ||
          String(h.name || '').toLowerCase().includes(q) ||
          String(h.accountType || '').toLowerCase().includes(q)
      )
      .slice(0, 80);
  }, [sortedAccounts, accountQuery]);

  const handleSelectAccountForRow = (rowId: string, head: any) => {
    setLines((prev) =>
      prev.map((row) =>
        row.id === rowId
          ? {
              ...row,
              accountId: head.id,
              accountCode: head.code,
              accountName: head.name,
            }
          : row
      )
    );
    setActiveSearchRowId(null);
    setAccountQuery('');
    setErrorNotice(null);
  };

  const handleLineChange = (
    rowId: string,
    field: keyof DraftLine,
    value: string | number
  ) => {
    setErrorNotice(null);
    setLines((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        if (field === 'debit') {
          const num = Math.max(0, Number(value) || 0);
          return { ...row, debit: num, ...(num > 0 ? { credit: 0 } : {}) };
        }
        if (field === 'credit') {
          const num = Math.max(0, Number(value) || 0);
          return { ...row, credit: num, ...(num > 0 ? { debit: 0 } : {}) };
        }
        return { ...row, [field]: value };
      })
    );
  };

  const handleAddRow = () => {
    setLines((prev) => [
      ...prev,
      {
        id: `line-${Date.now()}-${prev.length + 1}`,
        accountId: '',
        accountCode: '',
        accountName: '',
        description: narration,
        refCheckNo: chequeNo,
        debit: 0,
        credit: 0,
      },
    ]);
  };

  const handleRemoveRow = (rowId: string) => {
    if (lines.length <= 2) {
      setErrorNotice('At least two rows are required for a double-entry voucher.');
      return;
    }
    setLines((prev) => prev.filter((r) => r.id !== rowId));
  };

  const handleAutoBalance = () => {
    const diff = Number((totals.debit - totals.credit).toFixed(2));
    if (Math.abs(diff) < 0.01) return;
    const emptyIdx = lines.findIndex(
      (l) => (Number(l.debit) || 0) === 0 && (Number(l.credit) || 0) === 0
    );
    if (emptyIdx >= 0) {
      const targetId = lines[emptyIdx].id;
      setLines((prev) =>
        prev.map((r) =>
          r.id === targetId
            ? diff > 0
              ? { ...r, debit: 0, credit: Math.abs(diff) }
              : { ...r, debit: Math.abs(diff), credit: 0 }
            : r
        )
      );
    } else {
      setLines((prev) => [
        ...prev,
        {
          id: `line-${Date.now()}-${prev.length + 1}`,
          accountId: '',
          accountCode: '',
          accountName: '',
          description: narration,
          refCheckNo: chequeNo,
          debit: diff < 0 ? Math.abs(diff) : 0,
          credit: diff > 0 ? Math.abs(diff) : 0,
        },
      ]);
    }
    setErrorNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorNotice(null);

    if (!effectiveCampusId) {
      setErrorNotice('Assigned campus branch could not be resolved for this user.');
      return;
    }
    if (
      !campusScope.isSuperAdmin &&
      campusScope.allowedCampusIds.size > 0 &&
      !campusScope.allowedCampusIds.has(effectiveCampusId)
    ) {
      setErrorNotice('Access denied: You can only post vouchers for your assigned campus.');
      return;
    }

    const activeLines = lines.filter(
      (l) => Boolean(l.accountId) && ((Number(l.debit) || 0) > 0 || (Number(l.credit) || 0) > 0)
    );
    if (activeLines.length < 2) {
      setErrorNotice('Please select Account Heads and enter amounts on at least two rows.');
      return;
    }
    if (totals.debit <= 0 || Math.abs(totals.diff) >= 0.01) {
      setErrorNotice(
        `Double-entry mismatch: Total Debit (PKR ${formatAccountingNumber(
          totals.debit
        )}) must equal Total Credit (PKR ${formatAccountingNumber(totals.credit)}).`
      );
      return;
    }

    setIsSubmitting(true);

    try {
      const targetCampusId = effectiveCampusId;
      const selectedCampus =
        authorizedCampuses.find((c) => c.id === targetCampusId) ||
        campuses.find((c) => c.id === targetCampusId);
      const campusCode = selectedCampus?.code || 'HQ';
      const cleanVoucherNo = (
        generatedVoucherNo.trim() ||
        (getNextVoucherNumber
          ? getNextVoucherNumber(voucherType, targetCampusId)
          : `${campusCode}-${voucherType}-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`)
      ).trim();

      const duplicateTx = (transactions || []).find(
        (tx) =>
          tx.campusId === targetCampusId &&
          String(tx.voucherNo || '').trim().toLowerCase() === cleanVoucherNo.toLowerCase()
      );
      if (duplicateTx) {
        setErrorNotice(
          `Voucher number "${cleanVoucherNo}" already exists (${duplicateTx.voucherType} on ${duplicateTx.date}). Please use a unique voucher number or click Auto.`
        );
        setIsSubmitting(false);
        return;
      }

      const entries: VoucherEntry[] = activeLines.map((row, idx) => ({
        id: `entry-${Date.now()}-${idx + 1}`,
        accountId: row.accountId,
        accountCode: row.accountCode,
        accountName: row.accountName,
        description: row.description.trim() || narration.trim() || `${voucherType} Entry`,
        refCheckNo: row.refCheckNo.trim() || chequeNo.trim() || undefined,
        debit: Number(row.debit) || 0,
        credit: Number(row.credit) || 0,
      }));

      const newTx: any = {
        voucherNo: cleanVoucherNo,
        voucherType,
        campusId: targetCampusId,
        clientId: selectedCampus?.clientId || currentUser?.clientId || undefined,
        date,
        narration:
          narration.trim() || `${voucherType} transaction recorded for ${selectedCampus?.name || 'campus'}`,
        chequeNo: chequeNo.trim() || undefined,
        entries,
        totalDebit: totals.debit,
        totalCredit: totals.credit,
        status: 'Pending',
        preparedBy: currentUser?.name || currentUser?.username || 'Campus Accountant',
      };

      const created = addTransaction(newTx);

      if (budgetImpact.hasWarnings) {
        try {
          const clientId = String(selectedCampus?.clientId || currentUser?.clientId || 'client-aplus');
          const notePayload = buildBudgetExceptionQuickNotePayload({
            clientId,
            campusId: targetCampusId,
            campusName: selectedCampus?.name || targetCampusId,
            voucherId: created?.id,
            voucherNo: cleanVoucherNo,
            authorId: currentUser?.id || currentUser?.uid || 'accountant',
            authorName: currentUser?.name || currentUser?.username || 'Branch Accountant',
            impact: budgetImpact,
          });
          await saveAccountantQuickNote(notePayload, loadLocalQuickNotes(clientId));
          const label = budgetImpact.hasOverruns ? 'budget overrun' : 'budget threshold';
          setBudgetNoteLoggedMsg(
            `Auto-logged a linked ${label} Quick Note for voucher ${cleanVoucherNo} (${budgetImpact.flaggedDepartments
              .map((d) => `${d.groupCode} ${d.projectedUtilizationPct}%`)
              .join(', ')}).`
          );
        } catch {
          setBudgetNoteLoggedMsg(null);
        }
      } else {
        setBudgetNoteLoggedMsg(null);
      }

      if (logActivity) {
        logActivity(
          'CREATE_VOUCHER',
          'Voucher',
          created.id || cleanVoucherNo,
          `Posted ${voucherType} #${cleanVoucherNo} for Rs. ${totals.debit.toLocaleString('en-PK')}`,
          targetCampusId,
          totals.debit,
          { voucherNo: cleanVoucherNo, voucherType }
        );
      }

      setCreatedVoucher(created);
      onVoucherCreated?.(created);
    } catch (err: any) {
      setErrorNotice(err?.message || 'Could not post voucher. Check fields and retry.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetForAnother = () => {
    setCreatedVoucher(null);
    setBudgetNoteLoggedMsg(null);
    setNarration('');
    setChequeNo('');
    setErrorNotice(null);
    setLines(buildDefaultLinesForType(voucherType));
    if (getNextVoucherNumber && effectiveCampusId) {
      setGeneratedVoucherNo(getNextVoucherNumber(voucherType, effectiveCampusId));
    }
  };

  if (!isOpen) return null;

  const currentCampusObj =
    authorizedCampuses.find((c) => c.id === effectiveCampusId) ||
    campuses.find((c) => c.id === effectiveCampusId);

  const handlePrintCreatedVoucher = async () => {
    refreshPrintTimestamp();
    await new Promise((r) => setTimeout(r, 30));
    if (printRef.current && createdVoucher) {
      try {
        await printOrDownloadElement(printRef.current, {
          title: `${createdVoucher.voucherType}_${createdVoucher.voucherNo}`,
          fallbackFileName: `Voucher_${createdVoucher.voucherNo}`,
          orientation: 'portrait',
        });
        return;
      } catch {}
    }
    window.print();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="express-voucher-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/50 backdrop-blur-xs voucher-print-modal-backdrop"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden text-slate-800 dark:text-slate-100 aurora-modal-enter voucher-print-modal-card">
        {/* Header — Matched to Edit Voucher Style */}
        <div className="aurora-header-wash px-5 py-4 bg-white dark:bg-slate-900 border-b border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-violet-100 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="express-voucher-title"
                className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-2"
              >
                <span>New Voucher #{generatedVoucherNo || 'AUTO'}</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800 font-mono">
                  {voucherType}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold border bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800">
                  Direct Post
                </span>
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Enter voucher header details, line-item accounts, and debit/credit amounts ·{' '}
                {currentCampusObj?.name || 'Active Campus'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-300 transition-colors cursor-pointer"
            aria-label="Close voucher entry dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Success Screen after Posting */}
        {createdVoucher ? (
          <div className="p-5 sm:p-6 text-center space-y-4 overflow-y-auto flex-1 print:p-0 print:overflow-visible">
            <div className="space-y-4 print:hidden aurora-success-pop">
              <div className="w-14 h-14 rounded-2xl aurora-kpi-emerald border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>

              <div>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  Voucher Posted &amp; Synced
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 max-w-md mx-auto">
                  Voucher <strong className="font-mono text-violet-700 dark:text-violet-300">#{createdVoucher.voucherNo}</strong> has
                  been posted to the general ledger and saved to cloud storage.
                </p>
              </div>

              <div className="aurora-kpi-card aurora-kpi-indigo p-3.5 max-w-md mx-auto text-xs grid grid-cols-2 gap-3 text-left">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 text-[10px] uppercase font-bold tracking-wider">
                    Voucher Type
                  </span>
                  <p className="font-bold text-slate-900 dark:text-white mt-0.5">{createdVoucher.voucherType}</p>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 text-[10px] uppercase font-bold tracking-wider">
                    Amount Posted
                  </span>
                  <p className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">
                    PKR {formatAccountingNumber(Number(createdVoucher.totalDebit || 0))}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 text-[10px] uppercase font-bold tracking-wider">
                    Campus Branch
                  </span>
                  <p className="font-semibold text-slate-800 dark:text-slate-100 truncate mt-0.5">
                    {currentCampusObj?.name || createdVoucher.campusId}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 text-[10px] uppercase font-bold tracking-wider">
                    Posting Date
                  </span>
                  <p className="font-mono tabular-nums text-slate-800 dark:text-slate-100 mt-0.5">{createdVoucher.date}</p>
                </div>
              </div>

              {budgetNoteLoggedMsg && (
                <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40 px-3.5 py-2.5 text-left text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <span>{budgetNoteLoggedMsg}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handlePrintCreatedVoucher}
                  className="px-4 py-2 rounded-xl aurora-btn-primary text-white font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer aurora-interactive-card"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Official Voucher</span>
                </button>

                <button
                  type="button"
                  onClick={handleResetForAnother}
                  className="px-4 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer aurora-interactive-card"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Another Voucher</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden text-left max-h-[340px] overflow-y-auto print:border-none print:max-h-none print:overflow-visible">
              <div ref={printRef} id="printable-voucher-document">
                <PrintableVoucherA4Layout
                  voucher={createdVoucher}
                  campus={currentCampusObj}
                  campuses={campuses}
                  currentCampusId={effectiveCampusId}
                  orgSettings={orgSettings}
                  printTimestamp={printTimestamp}
                  showConfigureBar={false}
                />
              </div>
            </div>
          </div>
        ) : (
          /* Structured Form Screen Matching Edit Voucher */
          <form id="express-voucher-form" onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 aurora-panel-enter">
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* Quick Template Presets Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                  <span>Quick Presets:</span>
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {TEMPLATES.map((t, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => applyTemplate(t)}
                      className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/70 hover:bg-violet-50 dark:hover:bg-violet-950/60 border border-slate-200 dark:border-slate-800 hover:border-violet-300 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:text-violet-800 dark:hover:text-violet-200 cursor-pointer flex items-center gap-1.5 transition-colors aurora-interactive-card"
                    >
                      <span>{t.label}</span>
                      <span className="font-mono text-[10px] font-bold text-violet-600 dark:text-violet-400">
                        {t.type}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {errorNotice && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 font-semibold flex items-center gap-2 aurora-success-pop">
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span>{errorNotice}</span>
                </div>
              )}

              {/* Header Metadata Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50/80 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Voucher Type
                  </label>
                  <select
                    value={voucherType ?? 'CPV'}
                    onChange={(e) => handleVoucherTypeChange(e.target.value as VoucherType)}
                    className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30 cursor-pointer"
                  >
                    <option value="CPV">CPV — Cash Payment</option>
                    <option value="CRV">CRV — Cash Receipt</option>
                    <option value="BPV">BPV — Bank Payment</option>
                    <option value="BRV">BRV — Bank Receipt</option>
                    <option value="JV">JV — Journal Voucher</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Voucher #
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={generatedVoucherNo ?? ''}
                      onChange={(e) => {
                        setGeneratedVoucherNo(e.target.value);
                        setErrorNotice(null);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                      placeholder="e.g. CRV-ASS-KH-01"
                      required
                    />
                    {getNextVoucherNumber && effectiveCampusId && (
                      <button
                        type="button"
                        onClick={() =>
                          setGeneratedVoucherNo(getNextVoucherNumber(voucherType, effectiveCampusId) || '')
                        }
                        title="Auto-generate next voucher number"
                        className="p-2 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-violet-700 dark:hover:text-violet-300 cursor-pointer shrink-0 transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Transaction Date
                  </label>
                  <input
                    type="date"
                    value={date ?? ''}
                    onChange={(e) => {
                      setDate(e.target.value);
                      setErrorNotice(null);
                    }}
                    className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Campus {canSelectCampus ? '' : '(Assigned)'}
                  </label>
                  {canSelectCampus ? (
                    <div className="relative flex items-center bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 focus-within:ring-2 focus-within:ring-violet-500/30">
                      <Building2 className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 mr-1.5 shrink-0" />
                      <select
                        value={selectedCampusId ?? ''}
                        onChange={(e) => setSelectedCampusId(e.target.value)}
                        className="w-full py-2 bg-transparent text-xs font-semibold text-slate-900 dark:text-white focus:outline-none cursor-pointer"
                      >
                        {authorizedCampuses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} — {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div
                      className="w-full px-2.5 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 truncate"
                      title="Campus is strictly bound to your signed-in branch account"
                    >
                      <Lock className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="truncate">
                        {currentCampusObj
                          ? `${currentCampusObj.code} — ${currentCampusObj.name}`
                          : effectiveCampusId}
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Cheque / Reference #
                  </label>
                  <input
                    type="text"
                    value={chequeNo ?? ''}
                    onChange={(e) => setChequeNo(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                    placeholder="e.g. CASH-AUG-003"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    General Narration / Particulars
                  </label>
                  <input
                    type="text"
                    value={narration ?? ''}
                    onChange={(e) => setNarration(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                    placeholder="Voucher purpose, payee name, or institutional description..."
                  />
                </div>
              </div>

              {/* Double-Entry Line Items Table */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-visible bg-white dark:bg-slate-900 shadow-2xs">
                <div className="px-3.5 py-2.5 bg-slate-100/90 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">Voucher Line Entries</span>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">({lines.length} rows)</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canCreateCoaHead && (
                      <button
                        type="button"
                        onClick={() => {
                          (window as any).__APLUS_OPEN_CREATE_COA__ = true;
                          onClose();
                          window.dispatchEvent(
                            new CustomEvent('aplus-navigate-tab', { detail: { tab: 'accounts' } })
                          );
                          window.dispatchEvent(new CustomEvent('aplus-open-create-coa'));
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-700 dark:text-violet-300 hover:text-violet-900 dark:hover:text-violet-200 bg-white dark:bg-slate-900 hover:bg-violet-50 dark:hover:bg-violet-950/60 border border-violet-200 dark:border-violet-800 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                        title="Open Chart of Accounts to create a new ledger head"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Create Account Head</span>
                      </button>
                    )}

                    {!totals.isBalanced && Math.abs(totals.diff) > 0 && (
                      <button
                        type="button"
                        onClick={handleAutoBalance}
                        className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 dark:text-amber-200 border border-amber-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Scale className="w-3 h-3" />
                        <span>Auto-Balance (PKR {formatAccountingNumber(Math.abs(totals.diff))})</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleAddRow}
                      className="px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors aurora-interactive-card"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Line</span>
                    </button>
                  </div>
                </div>

                {budgetImpact.hasWarnings && (
                  <div
                    role="status"
                    className={`mx-3 mt-2.5 mb-1 rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2.5 ${
                      budgetImpact.hasOverruns
                        ? 'border-rose-300 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
                        : 'border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                    }`}
                  >
                    <AlertCircle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        budgetImpact.hasOverruns
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    />
                    <div className="space-y-1 min-w-0 flex-1">
                      <p className="font-bold">
                        {budgetImpact.hasOverruns
                          ? 'Live Budget Overrun Notice'
                          : 'Live Budget Threshold Notice'}{' '}
                        <span className="font-normal opacity-90">
                          · Posting remains allowed and will auto-log a linked Quick Note
                        </span>
                      </p>
                      <div className="space-y-0.5 font-mono tabular-nums text-[11px]">
                        {budgetImpact.flaggedDepartments.map((dept) => (
                          <p key={dept.groupCode} className="truncate">
                            {dept.groupCode} · {dept.departmentName} · {dept.projectedUtilizationPct}% of PKR{' '}
                            {formatAccountingNumber(dept.budgetAmount)}
                            {dept.overrunAmount > 0
                              ? ` · Over by PKR ${formatAccountingNumber(dept.overrunAmount)}`
                              : ` · Remaining PKR ${formatAccountingNumber(Math.max(0, dept.remainingAfter))}`}
                          </p>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div className="table-screen-scroll-compact">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 font-bold border-b border-slate-200 dark:border-slate-800 text-[11px]">
                        <th className="py-2 px-2 w-8 text-center">#</th>
                        <th className="py-2 px-2.5 min-w-[240px]">Account Head (Code &amp; Title)</th>
                        <th className="py-2 px-2.5 min-w-[160px]">Line Description</th>
                        <th className="py-2 px-2.5 w-28">Ref / Chq #</th>
                        <th className="py-2 px-2.5 w-32 text-right">Debit (PKR)</th>
                        <th className="py-2 px-2.5 w-32 text-right">Credit (PKR)</th>
                        <th className="py-2 px-2 w-10 text-center"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {lines.map((row, idx) => {
                        const isSearching = activeSearchRowId === row.id;
                        return (
                          <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 align-top">
                            <td className="py-2 px-2 text-center font-mono font-bold text-slate-500 dark:text-slate-400 pt-3">
                              {idx + 1}
                            </td>
                            <td className="py-2 px-2.5 relative">
                              {isSearching ? (
                                <div className="relative">
                                  <div className="flex items-center border border-violet-500 rounded-lg bg-white dark:bg-slate-900 px-2 py-1">
                                    <Search className="w-3.5 h-3.5 text-violet-500 mr-1.5 shrink-0" />
                                    <input
                                      type="text"
                                      autoFocus
                                      value={accountQuery}
                                      onChange={(e) => setAccountQuery(e.target.value)}
                                      placeholder="Search code or account name..."
                                      className="w-full text-xs focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveSearchRowId(null);
                                        setAccountQuery('');
                                      }}
                                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 ml-1 cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                  <div className="mt-1 max-h-48 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg shadow-lg divide-y divide-slate-100 dark:divide-slate-800 z-50">
                                    {filteredAccountSuggestions.length === 0 ? (
                                      <div className="p-2.5 text-[11px] text-slate-400 text-center">
                                        No matching account heads
                                      </div>
                                    ) : (
                                      filteredAccountSuggestions.map((h) => (
                                        <button
                                          key={h.id}
                                          type="button"
                                          onClick={() => handleSelectAccountForRow(row.id, h)}
                                          className="w-full px-2.5 py-1.5 text-left hover:bg-violet-50 dark:hover:bg-violet-950/60 flex items-center justify-between gap-2 text-xs cursor-pointer"
                                        >
                                          <span className="font-mono font-bold text-violet-700 dark:text-violet-300 shrink-0">
                                            {h.code}
                                          </span>
                                          <span className="font-medium text-slate-800 dark:text-slate-100 truncate flex-1">
                                            {h.name}
                                          </span>
                                          <span className="text-[10px] text-slate-400 shrink-0">
                                            {h.category}
                                          </span>
                                        </button>
                                      ))
                                    )}
                                  </div>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveSearchRowId(row.id);
                                    setAccountQuery('');
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-violet-400 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                                  title="Click to pick or search Chart of Accounts head"
                                >
                                  {row.accountCode || row.accountName ? (
                                    <span className="truncate">
                                      <span className="font-mono font-bold text-violet-700 dark:text-violet-300 mr-1.5">
                                        {row.accountCode}
                                      </span>
                                      <span className="font-medium text-slate-900 dark:text-white">
                                        {row.accountName}
                                      </span>
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">Select Account Head...</span>
                                  )}
                                  <Search className="w-3 h-3 text-slate-400 shrink-0" />
                                </button>
                              )}
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="text"
                                value={row.description ?? ''}
                                onChange={(e) => handleLineChange(row.id, 'description', e.target.value)}
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                                placeholder="Line details..."
                              />
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="text"
                                value={row.refCheckNo ?? ''}
                                onChange={(e) => handleLineChange(row.id, 'refCheckNo', e.target.value)}
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                                placeholder="Ref #"
                              />
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.debit || ''}
                                onChange={(e) => handleLineChange(row.id, 'debit', e.target.value)}
                                placeholder="0.00"
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-mono tabular-nums font-bold text-right text-blue-900 dark:text-blue-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                              />
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.credit || ''}
                                onChange={(e) => handleLineChange(row.id, 'credit', e.target.value)}
                                placeholder="0.00"
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-mono tabular-nums font-bold text-right text-emerald-900 dark:text-emerald-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                              />
                            </td>
                            <td className="py-2 px-2 text-center pt-2.5">
                              <button
                                type="button"
                                onClick={() => handleRemoveRow(row.id)}
                                className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded hover:bg-rose-50 dark:hover:bg-rose-950/60 cursor-pointer transition-colors"
                                title="Remove line item"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100/90 dark:bg-slate-800 border-t border-slate-300 dark:border-slate-700 font-bold text-xs">
                        <td
                          colSpan={4}
                          className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200 uppercase text-[11px]"
                        >
                          <div className="flex items-center justify-end gap-2">
                            {totals.isBalanced ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full text-[10px] aurora-success-pop">
                                <CheckCircle2 className="w-3 h-3" />
                                Double-Entry Balanced
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-2 py-0.5 rounded-full text-[10px]">
                                <AlertCircle className="w-3 h-3" />
                                Diff: PKR {formatAccountingNumber(Math.abs(totals.diff))}
                              </span>
                            )}
                            <span>Totals:</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-black text-blue-900 dark:text-blue-200">
                          {formatAccountingNumber(totals.debit)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-black text-emerald-900 dark:text-emerald-200">
                          {formatAccountingNumber(totals.credit)}
                        </td>
                        <td></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0 text-xs">
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Prepared by: {currentUser?.name || 'Campus Accountant'} ·{' '}
                {currentCampusObj?.code || effectiveCampusId} · Ctrl+Enter to save · Esc to close
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-800 dark:text-slate-100 font-bold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !totals.isBalanced}
                  className={`px-4 py-2 rounded-xl font-bold flex items-center gap-1.5 shadow-sm transition-all aurora-interactive-card ${
                    totals.isBalanced && !isSubmitting
                      ? 'bg-violet-600 hover:bg-violet-700 text-white cursor-pointer'
                      : 'bg-slate-300 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSubmitting ? 'Posting...' : 'Post & Save to Cloud'}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
