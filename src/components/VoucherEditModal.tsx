import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Save,
  Plus,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Scale,
  RotateCcw,
  Pencil,
  Search,
  Lock,
} from 'lucide-react';
import { Transaction, useAccounting } from '../core/aplusEngine';
import {
  normalizeEditableLines,
  validateAndBuildUpdatedVoucher,
  type EditableVoucherLine,
} from '../utils/voucherEditUtils';
import { formatAccountingNumber } from '../utils/accountingFormat';
import { isTransactionDateLockedByPolicy } from '../utils/fiscalPeriodClosing';
import {
  DEPARTMENT_BUDGETS_UPDATED_EVENT,
  buildBudgetExceptionQuickNotePayload,
  evaluateVoucherBudgetImpact,
} from '../utils/budgetGuardrails';
import {
  loadLocalQuickNotes,
  saveAccountantQuickNote,
} from '../services/accountantNotesService';

interface VoucherEditModalProps {
  voucher: Transaction | null;
  isOpen: boolean;
  onClose: () => void;
  onSaved?: (updatedVoucherNo: string, nextStatus: string) => void;
}

export const VoucherEditModal: React.FC<VoucherEditModalProps> = ({
  voucher,
  isOpen,
  onClose,
  onSaved,
}) => {
  const {
    accountHeads,
    campuses,
    transactions,
    pettyCashTransactions = [],
    periods,
    currentUser,
    isSuperAdmin,
    canAccessAllCampuses,
    updateTransaction,
    addVoucherAuditLog,
  } = useAccounting() as any;

  const [budgetVersion, setBudgetVersion] = useState(0);
  useEffect(() => {
    const onBudgetsUpdated = () => setBudgetVersion((v) => v + 1);
    window.addEventListener(DEPARTMENT_BUDGETS_UPDATED_EVENT, onBudgetsUpdated);
    return () => window.removeEventListener(DEPARTMENT_BUDGETS_UPDATED_EVENT, onBudgetsUpdated);
  }, []);

  const isReadOnlyUser = Boolean(
    currentUser?.readOnly === true ||
      ['auditor', 'viewer', 'viewer_auditor', 'read_only'].includes(
        String(currentUser?.role || '').toLowerCase()
      )
  );

  const canSwitchCampus = Boolean(
    isSuperAdmin ||
      canAccessAllCampuses ||
      currentUser?.permissionLevel === 'level_2_client_super_admin'
  );

  const ownCampuses = useMemo(() => {
    const list = Array.isArray(campuses) ? campuses : [];
    if (isSuperAdmin) return list;
    if (canAccessAllCampuses && currentUser?.clientId) {
      return list.filter((c: any) => !c.clientId || c.clientId === currentUser.clientId);
    }
    return list;
  }, [campuses, isSuperAdmin, canAccessAllCampuses, currentUser?.clientId]);

  const sortedAccounts = useMemo(
    () =>
      [...(accountHeads || [])].sort((a, b) =>
        String(a.code || '').localeCompare(String(b.code || ''))
      ),
    [accountHeads]
  );

  const [voucherType, setVoucherType] = useState<'BPV' | 'BRV' | 'CPV' | 'CRV' | 'JV'>('CPV');
  const [voucherNo, setVoucherNo] = useState('');
  const [date, setDate] = useState('');
  const [campusId, setCampusId] = useState('');
  const [chequeNo, setChequeNo] = useState('');
  const [narration, setNarration] = useState('');
  const [status, setStatus] = useState<Transaction['status']>('Pending');
  const [resubmitRejected, setResubmitRejected] = useState(true);
  const [lines, setLines] = useState<EditableVoucherLine[]>([]);
  const [activeSearchRowId, setActiveSearchRowId] = useState<string | null>(null);
  const [accountQuery, setAccountQuery] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen || !voucher) return;
    setVoucherType(voucher.voucherType || 'CPV');
    setVoucherNo(voucher.voucherNo || '');
    setDate(voucher.date || new Date().toISOString().split('T')[0]);
    setCampusId(voucher.campusId || ownCampuses[0]?.id || '');
    setChequeNo(voucher.chequeNo || voucher.entries?.[0]?.refCheckNo || '');
    setNarration(voucher.narration || '');
    setStatus(voucher.status || 'Pending');
    setResubmitRejected(voucher.status === 'Rejected' || voucher.status === 'Cancelled');
    setLines(normalizeEditableLines(voucher.entries || []));
    setActiveSearchRowId(null);
    setAccountQuery('');
    setErrorMsg(null);
    setIsSaving(false);
  }, [isOpen, voucher, ownCampuses]);

  const totals = useMemo(() => {
    const dr = lines.reduce((sum, l) => sum + (Number(l.debit) || 0), 0);
    const cr = lines.reduce((sum, l) => sum + (Number(l.credit) || 0), 0);
    const diff = Number((dr - cr).toFixed(2));
    return {
      debit: Number(dr.toFixed(2)),
      credit: Number(cr.toFixed(2)),
      diff,
      isBalanced: dr > 0 && Math.abs(diff) < 0.01,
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

  const originalLockCheck = useMemo(
    () =>
      isTransactionDateLockedByPolicy({
        date: voucher?.date,
        campusId: voucher?.campusId,
        periods,
      }),
    [voucher?.date, voucher?.campusId, periods]
  );

  const targetLockCheck = useMemo(
    () =>
      isTransactionDateLockedByPolicy({
        date,
        campusId,
        periods,
      }),
    [date, campusId, periods]
  );

  const isPeriodLocked = originalLockCheck.locked || targetLockCheck.locked;
  const activeLockReason = originalLockCheck.reason || targetLockCheck.reason || '';

  const budgetImpact = useMemo(() => {
    if (!isOpen || !voucher || !campusId) {
      return {
        campusId: campusId || '',
        affectedDepartments: [],
        flaggedDepartments: [],
        hasWarnings: false,
        hasOverruns: false,
      };
    }
    return evaluateVoucherBudgetImpact({
      campusId,
      campuses: campuses || [],
      accountHeads: accountHeads || [],
      transactions: transactions || [],
      pettyCashTransactions: pettyCashTransactions || [],
      draftLines: lines,
      excludeVoucherId: voucher.id,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, voucher, campusId, campuses, accountHeads, transactions, pettyCashTransactions, lines, budgetVersion]);

  if (!isOpen || !voucher) return null;

  const isRejectedVoucher = voucher.status === 'Rejected' || voucher.status === 'Cancelled';
  const campusObj = ownCampuses.find((c: any) => c.id === campusId) || ownCampuses[0];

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
    setErrorMsg(null);
  };

  const handleLineChange = (
    rowId: string,
    field: keyof EditableVoucherLine,
    value: string | number
  ) => {
    setErrorMsg(null);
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
      setErrorMsg('At least two rows are required for a double-entry voucher.');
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
    setErrorMsg(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlyUser) {
      setErrorMsg('Read-only account cannot edit vouchers.');
      return;
    }
    if (isPeriodLocked) {
      setErrorMsg(
        activeLockReason ||
          'This accounting month is CLOSED & LOCKED. Reopen the period in Month-End Close before editing.'
      );
      return;
    }

    const result = validateAndBuildUpdatedVoucher({
      originalVoucher: voucher,
      draft: {
        voucherNo,
        voucherType,
        campusId,
        date,
        chequeNo,
        narration,
        status,
        entries: lines,
      },
      existingTransactions: transactions || [],
      accountHeads: sortedAccounts,
      resubmitRejectedToPending: resubmitRejected,
      editedBy: currentUser?.name || currentUser?.username || 'Campus Accountant',
    });

    if (!result.ok || !result.patch) {
      setErrorMsg(result.error || 'Please review the voucher fields before saving.');
      return;
    }

    setIsSaving(true);
    try {
      updateTransaction(voucher.id, result.patch);

      if (budgetImpact.hasWarnings) {
        try {
          const clientId = String(
            campusObj?.clientId || (voucher as any).clientId || currentUser?.clientId || 'client-aplus'
          );
          const notePayload = buildBudgetExceptionQuickNotePayload({
            clientId,
            campusId,
            campusName: campusObj?.name || campusId,
            voucherId: voucher.id,
            voucherNo: result.patch.voucherNo || voucher.voucherNo,
            authorId: currentUser?.id || currentUser?.uid || 'accountant',
            authorName: currentUser?.name || currentUser?.username || 'Branch Accountant',
            impact: budgetImpact,
          });
          await saveAccountantQuickNote(notePayload, loadLocalQuickNotes(clientId));
        } catch {
          // Non-blocking: voucher edit stays saved even if quick note persistence fails
        }
      }

      if (typeof addVoucherAuditLog === 'function') {
        addVoucherAuditLog(voucher.id, {
          action:
            isRejectedVoucher && result.patch.status === 'Pending'
              ? 'Edited & Resubmitted'
              : 'Voucher Edited',
          performedBy: currentUser?.name || currentUser?.username || 'Campus Accountant',
          performedByRole:
            currentUser?.role === 'super_admin' || isSuperAdmin
              ? 'Super Administrator'
              : currentUser?.designation || 'Campus Accountant',
          performedByEmail: currentUser?.email,
          timestamp: result.patch.updatedAt,
          status: result.patch.status,
          notes:
            isRejectedVoucher && result.patch.status === 'Pending'
              ? `Voucher #${result.patch.voucherNo} edited and resubmitted for verification.`
              : `Voucher #${result.patch.voucherNo} updated (PKR ${formatAccountingNumber(
                  result.patch.totalDebit || 0
                )}).`,
        });
      }
      onSaved?.(result.patch.voucherNo || voucher.voucherNo, String(result.patch.status || voucher.status));
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to save voucher changes.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="voucher-edit-modal-title"
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-5 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <form
        onSubmit={handleSave}
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden text-slate-800 dark:text-slate-100"
      >
        {/* Header */}
        <div className="px-5 py-4 bg-white dark:bg-slate-900 border-b border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-violet-100 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0 border border-violet-200 dark:border-violet-800">
              <Pencil className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="voucher-edit-modal-title"
                className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-2"
              >
                <span>Edit Voucher #{voucher.voucherNo}</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800 font-mono">
                  {voucherType}
                </span>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                    voucher.status === 'Approved' || voucher.status === 'Posted'
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : isRejectedVoucher
                      ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                      : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                  }`}
                >
                  {voucher.status}
                </span>
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Modify voucher header details, line-item accounts, and debit/credit amounts
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-300 transition-colors cursor-pointer"
            aria-label="Close edit dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {isRejectedVoucher && (
            <div className="rounded-xl bg-rose-50/80 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <p className="font-bold text-rose-900 dark:text-rose-200">
                  This voucher is currently {voucher.status}
                  {voucher.rejectionReason ? `: ${voucher.rejectionReason}` : '.'}
                </p>
                <p className="text-rose-700 dark:text-rose-300 text-[11px]">
                  Correct the fields below and save to resubmit it into the verification queue.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-slate-800 dark:text-slate-100 font-semibold cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(resubmitRejected)}
                  onChange={(e) => setResubmitRejected(e.target.checked)}
                  className="w-4 h-4 rounded text-violet-600 dark:text-violet-400 border-slate-300 dark:border-slate-700 cursor-pointer"
                />
                <RotateCcw className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                <span>Resubmit as Pending Review</span>
              </label>
            </div>
          )}

          {isPeriodLocked && (
            <div className="rounded-xl bg-amber-50/90 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 font-semibold flex items-start gap-2">
              <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>{activeLockReason}</span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {budgetImpact.hasWarnings && (
            <div
              role="status"
              className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2.5 ${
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
                    · Saving remains allowed and will auto-log a linked Quick Note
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

          {/* Header Metadata Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50/80 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Voucher Type
              </label>
              <select
                value={voucherType ?? 'CPV'}
                onChange={(e) => setVoucherType(e.target.value as any)}
                className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30"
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
              <input
                type="text"
                value={voucherNo ?? ''}
                onChange={(e) => {
                  setVoucherNo(e.target.value);
                  setErrorMsg(null);
                }}
                className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                placeholder="e.g. CPV-AUG-003"
                required
              />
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
                  setErrorMsg(null);
                }}
                className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                required
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Campus
              </label>
              {canSwitchCampus && ownCampuses.length > 1 ? (
                <select
                  value={campusId ?? ''}
                  onChange={(e) => setCampusId(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                >
                  {ownCampuses.map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="w-full px-2.5 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">
                  {campusObj ? `${campusObj.code} — ${campusObj.name}` : campusId}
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
                placeholder="Voucher purpose or description..."
              />
            </div>
          </div>

          {/* Double-Entry Line Items */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-visible bg-white dark:bg-slate-900 shadow-2xs">
            <div className="px-3.5 py-2.5 bg-slate-100/90 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100">Voucher Line Entries</span>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">({lines.length} rows)</span>
              </div>
              <div className="flex items-center gap-2">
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
                  className="px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add Line</span>
                </button>
              </div>
            </div>

            <div className="table-screen-scroll-compact">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 font-bold border-b border-slate-200 dark:border-slate-800 text-[11px]">
                    <th className="py-2 px-2 w-8 text-center">#</th>
                    <th className="py-2 px-2.5 min-w-[240px]">Account Head (Code & Title)</th>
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
                              className="w-full text-left px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-violet-400 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 cursor-pointer"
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
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold text-right text-blue-900 dark:text-blue-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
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
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold text-right text-emerald-900 dark:text-emerald-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                          />
                        </td>
                        <td className="py-2 px-2 text-center pt-2.5">
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(row.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded hover:bg-rose-50 dark:hover:bg-rose-950/60 cursor-pointer"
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
                    <td colSpan={4} className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200 uppercase text-[11px]">
                      <div className="flex items-center justify-end gap-2">
                        {totals.isBalanced ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full text-[10px]">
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
                    <td className="py-2.5 px-2.5 text-right font-mono font-black text-blue-900 dark:text-blue-200">
                      {formatAccountingNumber(totals.debit)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono font-black text-emerald-900 dark:text-emerald-200">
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
            ID: {voucher.id}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 font-bold transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving || isReadOnlyUser || isPeriodLocked}
              className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white font-bold transition-colors cursor-pointer flex items-center gap-1.5 shadow-sm"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {isRejectedVoucher && resubmitRejected ? 'Save & Resubmit' : 'Save Changes'}
              </span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
