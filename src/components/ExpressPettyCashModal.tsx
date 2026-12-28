import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Wallet,
  Building2,
  CheckCircle2,
  AlertCircle,
  Plus,
  Coins,
  Lock,
  Trash2,
  Search,
  Save,
} from 'lucide-react';
import { useAccounting } from '../core/aplusEngine';
import { resolveEffectiveCampusScope } from '../utils/campusBinding';
import { formatAccountingNumber } from '../utils/accountingFormat';

interface ExpressPettyCashModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPettyCashRecorded?: (item: any) => void;
}

interface PettyDraftLine {
  id: string;
  category: string;
  description: string;
  receiptNo: string;
  amount: number;
}

const PETTY_CATEGORIES = [
  'Office Supplies & Stationery',
  'Faculty & Guest Refreshments',
  'Daily Transport & Courier',
  'Classroom Minor Repairs',
  'Sanitation & Cleaning Items',
  'Minor Emergency Utilities',
  'Science Lab Consumables',
  'Staff Welfare & Conveyance',
  'Float Replenishment',
];

export const ExpressPettyCashModal: React.FC<ExpressPettyCashModalProps> = ({
  isOpen,
  onClose,
  onPettyCashRecorded,
}) => {
  const {
    campuses,
    currentCampusId,
    currentUser,
    isSuperAdmin,
    accountHeads,
    getNextPettyCashNumber,
    addPettyCashTransaction,
    logActivity,
  } = useAccounting();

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
  const [type, setType] = useState<'Disbursement' | 'Replenishment'>('Disbursement');
  const [date, setDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [payee, setPayee] = useState('');
  const [narration, setNarration] = useState('');
  const [receiptNo, setReceiptNo] = useState('');
  const [voucherNo, setVoucherNo] = useState('');

  const [lines, setLines] = useState<PettyDraftLine[]>([]);
  const [activeSearchRowId, setActiveSearchRowId] = useState<string | null>(null);
  const [catQuery, setCatQuery] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [recordedItems, setRecordedItems] = useState<any[] | null>(null);

  const payeeInputRef = useRef<HTMLInputElement>(null);

  const effectiveCampusId = campusScope.isBranchLocked
    ? campusScope.lockedCampusId || initialCampusId
    : selectedCampusId;

  const categoryChoices = useMemo(() => {
    const expenseHeads = (accountHeads || [])
      .filter((h) => h.category === 'Expense')
      .map((h) => `${h.code} — ${h.name}`);
    const seen = new Set<string>(PETTY_CATEGORIES);
    expenseHeads.forEach((label) => seen.add(label));
    return Array.from(seen);
  }, [accountHeads]);

  const filteredCategoryChoices = useMemo(() => {
    const q = catQuery.trim().toLowerCase();
    if (!q) return categoryChoices.slice(0, 60);
    return categoryChoices.filter((c) => c.toLowerCase().includes(q)).slice(0, 60);
  }, [categoryChoices, catQuery]);

  const makeInitialLines = (entryType: 'Disbursement' | 'Replenishment'): PettyDraftLine[] => [
    {
      id: `pc-line-${Date.now()}-1`,
      category:
        entryType === 'Replenishment' ? 'Float Replenishment' : 'Office Supplies & Stationery',
      description: '',
      receiptNo: '',
      amount: 0,
    },
  ];

  useEffect(() => {
    if (isOpen) {
      setSelectedCampusId(initialCampusId || '');
      setDate(new Date().toISOString().slice(0, 10));
      setErrorNotice(null);
      setRecordedItems(null);
      setActiveSearchRowId(null);
      setCatQuery('');
      setLines(makeInitialLines(type));
      setTimeout(() => payeeInputRef.current?.focus(), 80);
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
        const form = document.querySelector<HTMLFormElement>('#express-petty-cash-form');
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
    if (isOpen && getNextPettyCashNumber && effectiveCampusId) {
      try {
        const nextNo = getNextPettyCashNumber(effectiveCampusId);
        setVoucherNo(nextNo || '');
      } catch {
        const c = campuses.find((x) => x.id === effectiveCampusId);
        setVoucherNo(`${c?.code || 'HQ'}-PC-${Date.now().toString().slice(-4)}`);
      }
    }
  }, [isOpen, effectiveCampusId, getNextPettyCashNumber, campuses]);

  const campus =
    authorizedCampuses.find((c) => c.id === effectiveCampusId) ||
    campuses.find((c) => c.id === effectiveCampusId);
  const currentFloat = Number(campus?.pettyCashFloat ?? 25000);
  const currentBalance = Number(campus?.currentPettyCash ?? currentFloat);

  const totalAmount = useMemo(
    () =>
      Number(
        lines.reduce((sum, l) => sum + (Number(l.amount) || 0), 0).toFixed(2)
      ),
    [lines]
  );

  const projectedBalance =
    type === 'Disbursement'
      ? currentBalance - totalAmount
      : currentBalance + totalAmount;

  const handleTypeSwitch = (nextType: 'Disbursement' | 'Replenishment') => {
    setType(nextType);
    setErrorNotice(null);
    setLines((prev) =>
      prev.map((row) => ({
        ...row,
        category:
          nextType === 'Replenishment'
            ? 'Float Replenishment'
            : row.category === 'Float Replenishment'
            ? 'Office Supplies & Stationery'
            : row.category,
      }))
    );
  };

  const handleLineChange = (
    rowId: string,
    field: keyof PettyDraftLine,
    value: string | number
  ) => {
    setErrorNotice(null);
    setLines((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        if (field === 'amount') {
          return { ...row, amount: Math.max(0, Number(value) || 0) };
        }
        return { ...row, [field]: value };
      })
    );
  };

  const handleAddLine = () => {
    setLines((prev) => [
      ...prev,
      {
        id: `pc-line-${Date.now()}-${prev.length + 1}`,
        category:
          type === 'Replenishment' ? 'Float Replenishment' : 'Office Supplies & Stationery',
        description: narration,
        receiptNo,
        amount: 0,
      },
    ]);
  };

  const handleRemoveLine = (rowId: string) => {
    if (lines.length <= 1) {
      setErrorNotice('At least one line entry is required.');
      return;
    }
    setLines((prev) => prev.filter((r) => r.id !== rowId));
  };

  const handleSubmit = (e: React.FormEvent) => {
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
      setErrorNotice(
        'Access denied: You can only record or refill petty cash for your assigned campus.'
      );
      return;
    }
    const activeLines = lines.filter((l) => (Number(l.amount) || 0) > 0);
    if (activeLines.length === 0 || totalAmount <= 0) {
      setErrorNotice('Please enter a valid amount greater than zero on at least one row.');
      return;
    }
    if (!payee.trim()) {
      setErrorNotice('Please enter payee name or custodian receiving payment.');
      return;
    }
    if (type === 'Disbursement' && projectedBalance < 0) {
      setErrorNotice(
        `Disbursement of Rs. ${totalAmount.toLocaleString()} exceeds available petty cash balance (Rs. ${currentBalance.toLocaleString()}). Replenishment required.`
      );
      return;
    }

    setIsSubmitting(true);

    try {
      const targetCampusId = effectiveCampusId;
      const baseVoucherNo = voucherNo.trim() || `PC-${Date.now().toString().slice(-4)}`;
      const createdPayloads: any[] = [];

      activeLines.forEach((row, idx) => {
        const lineVoucherNo =
          activeLines.length > 1 ? `${baseVoucherNo}-${idx + 1}` : baseVoucherNo;
        const resolvedCat =
          type === 'Replenishment' ? 'Float Replenishment' : row.category || 'Office Supplies & Stationery';
        const payload: any = {
          voucherNo: lineVoucherNo,
          campusId: targetCampusId,
          clientId: campus?.clientId || currentUser?.clientId || undefined,
          date,
          type,
          payee: payee.trim(),
          category: resolvedCat,
          amount: Number(row.amount),
          narration:
            row.description.trim() ||
            narration.trim() ||
            `${type === 'Replenishment' ? 'Float Refill' : resolvedCat} - ${payee.trim()}`,
          receiptNo: row.receiptNo.trim() || receiptNo.trim() || undefined,
          approvedBy: currentUser?.name || 'Campus Accountant',
        };
        addPettyCashTransaction(payload);
        createdPayloads.push(payload);
        onPettyCashRecorded?.(payload);
      });

      if (logActivity) {
        logActivity(
          type === 'Disbursement' ? 'PETTY_CASH_EXPENSE' : 'PETTY_CASH_REPLENISH',
          'PettyCash',
          baseVoucherNo,
          `Recorded Petty Cash ${type} #${baseVoucherNo} for Rs. ${totalAmount.toLocaleString('en-PK')} (${payee})`,
          targetCampusId,
          totalAmount,
          { lineCount: activeLines.length, payee }
        );
      }

      setRecordedItems(createdPayloads);
    } catch (err: any) {
      setErrorNotice(err?.message || 'Could not record petty cash. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetAnother = () => {
    setRecordedItems(null);
    setPayee('');
    setNarration('');
    setReceiptNo('');
    setErrorNotice(null);
    setLines(makeInitialLines(type));
    if (getNextPettyCashNumber && effectiveCampusId) {
      setVoucherNo(getNextPettyCashNumber(effectiveCampusId) || '');
    }
  };

  if (!isOpen) return null;

  const isReadyToSave =
    !isSubmitting &&
    totalAmount > 0 &&
    Boolean(payee.trim()) &&
    !(type === 'Disbursement' && projectedBalance < 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="express-petty-cash-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/50 backdrop-blur-xs"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden text-slate-800 dark:text-slate-100 aurora-modal-enter">
        {/* Header — Matched to Edit Voucher Style */}
        <div className="aurora-header-wash px-5 py-4 bg-white dark:bg-slate-900 border-b border-[#E8ECF4] dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-violet-100 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800 flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="express-petty-cash-title"
                className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-2"
              >
                <span>
                  {type === 'Replenishment'
                    ? `Refill Petty Cash Float #${voucherNo || 'AUTO'}`
                    : `Record Petty Cash #${voucherNo || 'AUTO'}`}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800 font-mono">
                  {type === 'Replenishment' ? 'REFILL' : 'IMPREST'}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold border bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800">
                  Safe: PKR {formatAccountingNumber(currentBalance)}
                </span>
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Modify slip header details, expense categories, and imprest cash amounts ·{' '}
                {campus?.name || 'Assigned Campus'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-300 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Success View */}
        {recordedItems && recordedItems.length > 0 ? (
          <div className="p-6 text-center space-y-4 my-auto overflow-y-auto aurora-success-pop">
            <div className="w-14 h-14 rounded-2xl aurora-kpi-emerald border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>

            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                Petty Cash Entry Saved
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 max-w-sm mx-auto">
                Slip <strong className="font-mono text-violet-700 dark:text-violet-300">#{voucherNo}</strong> (
                {recordedItems.length} {recordedItems.length === 1 ? 'item' : 'items'}) recorded
                for <span className="font-semibold text-slate-900 dark:text-white">{recordedItems[0].payee}</span>.
              </p>
            </div>

            <div className="aurora-kpi-card aurora-kpi-emerald p-3.5 max-w-md mx-auto text-xs grid grid-cols-2 gap-3 text-left">
              <div>
                <span className="text-slate-500 dark:text-slate-400 text-[10px] uppercase font-bold tracking-wider">
                  Total Amount
                </span>
                <p className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">
                  PKR {formatAccountingNumber(totalAmount)}
                </p>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 text-[10px] uppercase font-bold tracking-wider">
                  Primary Category
                </span>
                <p className="font-semibold text-slate-800 dark:text-slate-100 truncate mt-0.5">
                  {recordedItems[0].category}
                </p>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 text-[10px] uppercase font-bold tracking-wider">
                  Campus
                </span>
                <p className="font-semibold text-slate-800 dark:text-slate-100 truncate mt-0.5">
                  {campus?.name || recordedItems[0].campusId}
                </p>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 text-[10px] uppercase font-bold tracking-wider">
                  Date
                </span>
                <p className="font-mono tabular-nums text-slate-800 dark:text-slate-100 mt-0.5">
                  {recordedItems[0].date}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={handleResetAnother}
                className="px-4 py-2 rounded-xl aurora-btn-primary text-white font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer aurora-interactive-card"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Record Another Slip</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-800 dark:text-slate-100 font-bold text-xs transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          /* Structured Form Matching Edit Voucher Layout */
          <form id="express-petty-cash-form" onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 aurora-panel-enter">
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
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
                    Transaction Type
                  </label>
                  <select
                    value={type ?? 'Disbursement'}
                    onChange={(e) =>
                      handleTypeSwitch(e.target.value as 'Disbursement' | 'Replenishment')
                    }
                    className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30 cursor-pointer"
                  >
                    <option value="Disbursement">Expense — Imprest Disbursement</option>
                    <option value="Replenishment">Refill — Float Replenishment</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Slip / Voucher #
                  </label>
                  <input
                    type="text"
                    value={voucherNo ?? ''}
                    onChange={(e) => {
                      setVoucherNo(e.target.value);
                      setErrorNotice(null);
                    }}
                    className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                    placeholder="e.g. PC-001"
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
                        {campus ? `${campus.code} — ${campus.name}` : effectiveCampusId}
                      </span>
                    </div>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    {type === 'Replenishment'
                      ? 'Custodian / Bank Source *'
                      : 'Payee / Recipient *'}
                  </label>
                  <input
                    ref={payeeInputRef}
                    type="text"
                    required
                    value={payee ?? ''}
                    onChange={(e) => setPayee(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                    placeholder={
                      type === 'Replenishment'
                        ? 'e.g. Campus Safe Replenishment'
                        : 'e.g. Aslam Khan / Gatekeeper'
                    }
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Receipt / Bill #
                  </label>
                  <input
                    type="text"
                    value={receiptNo ?? ''}
                    onChange={(e) => setReceiptNo(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                    placeholder="e.g. SLIP-104"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    General Memo
                  </label>
                  <input
                    type="text"
                    value={narration ?? ''}
                    onChange={(e) => setNarration(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                    placeholder="Overall slip memo..."
                  />
                </div>
              </div>

              {/* Imprest Float Balance Strip */}
              <div className="aurora-kpi-card aurora-kpi-emerald border border-emerald-200 dark:border-emerald-800 rounded-xl px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Coins className="w-4 h-4 text-emerald-700 dark:text-emerald-300 shrink-0" />
                  <div>
                    <span className="text-[10px] text-emerald-800 dark:text-emerald-200 font-bold uppercase tracking-wider mr-2">
                      Available Safe Float:
                    </span>
                    <span className="font-mono tabular-nums font-extrabold text-emerald-950 dark:text-emerald-200">
                      PKR {formatAccountingNumber(currentBalance)}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 ml-1.5">
                      / Limit {formatAccountingNumber(currentFloat)}
                    </span>
                  </div>
                </div>

                {totalAmount > 0 && (
                  <div className="flex items-center gap-2 aurora-success-pop">
                    <span className="text-[10px] text-slate-600 dark:text-slate-300 font-bold uppercase tracking-wider">
                      Projected After {type === 'Disbursement' ? 'Expense' : 'Refill'}:
                    </span>
                    <span
                      className={`font-mono tabular-nums font-extrabold ${
                        projectedBalance < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-900 dark:text-emerald-200'
                      }`}
                    >
                      PKR {formatAccountingNumber(projectedBalance)}
                    </span>
                  </div>
                )}
              </div>

              {/* Petty Cash Line Entries Table */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-visible bg-white dark:bg-slate-900 shadow-2xs">
                <div className="px-3.5 py-2.5 bg-slate-100/90 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Petty Cash Line Entries
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      ({lines.length} {lines.length === 1 ? 'row' : 'rows'})
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddLine}
                    className="px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors aurora-interactive-card"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Line</span>
                  </button>
                </div>

                <div className="table-screen-scroll-compact">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 font-bold border-b border-slate-200 dark:border-slate-800 text-[11px]">
                        <th className="py-2 px-2 w-8 text-center">#</th>
                        <th className="py-2 px-2.5 min-w-[230px]">
                          Expense Category / Account Head
                        </th>
                        <th className="py-2 px-2.5 min-w-[180px]">Line Description</th>
                        <th className="py-2 px-2.5 w-28">Ref / Bill #</th>
                        <th className="py-2 px-2.5 w-36 text-right">Amount (PKR)</th>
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
                              {type === 'Replenishment' ? (
                                <div className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200">
                                  Float Replenishment
                                </div>
                              ) : isSearching ? (
                                <div className="relative">
                                  <div className="flex items-center border border-violet-500 rounded-lg bg-white dark:bg-slate-900 px-2 py-1">
                                    <Search className="w-3.5 h-3.5 text-violet-500 mr-1.5 shrink-0" />
                                    <input
                                      type="text"
                                      autoFocus
                                      value={catQuery}
                                      onChange={(e) => setCatQuery(e.target.value)}
                                      placeholder="Search expense head or category..."
                                      className="w-full text-xs focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveSearchRowId(null);
                                        setCatQuery('');
                                      }}
                                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 ml-1 cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                  <div className="mt-1 max-h-44 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg shadow-lg divide-y divide-slate-100 dark:divide-slate-800 z-50">
                                    {filteredCategoryChoices.length === 0 ? (
                                      <div className="p-2.5 text-[11px] text-slate-400 text-center">
                                        No matching category
                                      </div>
                                    ) : (
                                      filteredCategoryChoices.map((cat) => (
                                        <button
                                          key={cat}
                                          type="button"
                                          onClick={() => {
                                            handleLineChange(row.id, 'category', cat);
                                            setActiveSearchRowId(null);
                                            setCatQuery('');
                                          }}
                                          className="w-full px-2.5 py-1.5 text-left hover:bg-violet-50 dark:hover:bg-violet-950/60 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer"
                                        >
                                          {cat}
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
                                    setCatQuery('');
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-violet-400 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                                  title="Click to select or search expense category"
                                >
                                  <span className="truncate font-medium text-slate-900 dark:text-white">
                                    {row.category || 'Select Expense Category...'}
                                  </span>
                                  <Search className="w-3 h-3 text-slate-400 shrink-0" />
                                </button>
                              )}
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="text"
                                value={row.description ?? ''}
                                onChange={(e) =>
                                  handleLineChange(row.id, 'description', e.target.value)
                                }
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                                placeholder="Item / purpose details..."
                              />
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="text"
                                value={row.receiptNo ?? ''}
                                onChange={(e) =>
                                  handleLineChange(row.id, 'receiptNo', e.target.value)
                                }
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                                placeholder="Slip #"
                              />
                            </td>
                            <td className="py-2 px-2.5">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.amount || ''}
                                onChange={(e) => handleLineChange(row.id, 'amount', e.target.value)}
                                placeholder="0.00"
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-mono tabular-nums font-bold text-right text-blue-900 dark:text-blue-200 focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                              />
                            </td>
                            <td className="py-2 px-2 text-center pt-2.5">
                              <button
                                type="button"
                                onClick={() => handleRemoveLine(row.id)}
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
                            {type === 'Disbursement' && projectedBalance < 0 ? (
                              <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-2 py-0.5 rounded-full text-[10px]">
                                <AlertCircle className="w-3 h-3" />
                                Exceeds Available Safe Float
                              </span>
                            ) : totalAmount > 0 ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full text-[10px] aurora-success-pop">
                                <CheckCircle2 className="w-3 h-3" />
                                Imprest Float Verified
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2 py-0.5 rounded-full text-[10px]">
                                Enter Slip Amount
                              </span>
                            )}
                            <span>Total (PKR):</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-black text-blue-900 dark:text-blue-200">
                          {formatAccountingNumber(totalAmount)}
                        </td>
                        <td></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                  <span className="font-semibold text-slate-500 dark:text-slate-400 mr-1">Quick amounts:</span>
                  {[500, 1000, 2500, 5000, 10000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        const target = lines[lines.length - 1];
                        if (target) handleLineChange(target.id, 'amount', String(preset));
                      }}
                      className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-violet-50 dark:hover:bg-violet-950/60 hover:border-violet-300 dark:hover:border-violet-700 font-mono font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                    >
                      {preset.toLocaleString()}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0 text-xs">
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Slip #{voucherNo} · Custodian: {currentUser?.name || 'Campus Accountant'} · Ctrl+Enter to save · Esc to close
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
                  disabled={!isReadyToSave}
                  className={`px-4 py-2 rounded-xl font-bold flex items-center gap-1.5 shadow-sm transition-all aurora-interactive-card ${
                    isReadyToSave
                      ? 'bg-violet-600 hover:bg-violet-700 text-white cursor-pointer'
                      : 'bg-slate-300 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {isSubmitting
                      ? 'Saving...'
                      : type === 'Replenishment'
                      ? 'Save Refill to Cloud'
                      : 'Record & Save to Cloud'}
                  </span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
