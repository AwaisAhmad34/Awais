import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Wallet,
  Building2,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Plus,
  Coins,
  Lock,
} from 'lucide-react';
import { useAccounting } from '../core/aplusEngine';
import { resolveEffectiveCampusScope } from '../utils/campusBinding';

interface ExpressPettyCashModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPettyCashRecorded?: (item: any) => void;
}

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
  const [category, setCategory] = useState('Office Supplies & Stationery');
  const [payee, setPayee] = useState('');
  const [amount, setAmount] = useState<string>('');
  const [narration, setNarration] = useState('');
  const [receiptNo, setReceiptNo] = useState('');
  const [voucherNo, setVoucherNo] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [recordedItem, setRecordedItem] = useState<any | null>(null);

  const amountInputRef = useRef<HTMLInputElement>(null);

  const effectiveCampusId = campusScope.isBranchLocked
    ? campusScope.lockedCampusId || initialCampusId
    : selectedCampusId;

  useEffect(() => {
    if (isOpen) {
      setSelectedCampusId(initialCampusId);
      setDate(new Date().toISOString().slice(0, 10));
      setErrorNotice(null);
      setRecordedItem(null);
      setTimeout(() => amountInputRef.current?.focus(), 80);
    }
  }, [isOpen, initialCampusId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen && getNextPettyCashNumber && effectiveCampusId) {
      try {
        const nextNo = getNextPettyCashNumber(effectiveCampusId);
        setVoucherNo(nextNo);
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

  const numAmount = parseFloat(amount) || 0;
  const projectedBalance =
    type === 'Disbursement'
      ? currentBalance - numAmount
      : currentBalance + numAmount;

  const CATEGORIES = [
    'Office Supplies & Stationery',
    'Faculty & Guest Refreshments',
    'Daily Transport & Courier',
    'Classroom Minor Repairs',
    'Sanitation & Cleaning Items',
    'Minor Emergency Utilities',
    'Science Lab Consumables',
    'Float Replenishment',
  ];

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
      setErrorNotice('Access denied: You can only record or refill petty cash for your assigned campus.');
      return;
    }
    if (numAmount <= 0) {
      setErrorNotice('Please enter a valid amount greater than zero.');
      return;
    }
    if (!payee.trim()) {
      setErrorNotice('Please enter payee name or custodian receiving payment.');
      return;
    }
    if (type === 'Disbursement' && projectedBalance < 0) {
      setErrorNotice(
        `Disbursement of Rs. ${numAmount.toLocaleString()} exceeds available petty cash balance (Rs. ${currentBalance.toLocaleString()}). Replenishment required.`
      );
      return;
    }

    setIsSubmitting(true);

    try {
      const targetCampusId = effectiveCampusId;
      const payload: any = {
        voucherNo: voucherNo || `PC-${Date.now().toString().slice(-4)}`,
        campusId: targetCampusId,
        clientId: campus?.clientId || currentUser?.clientId || undefined,
        date,
        type,
        payee: payee.trim(),
        category: type === 'Replenishment' ? 'Float Replenishment' : category,
        amount: numAmount,
        narration:
          narration.trim() ||
          `${type === 'Replenishment' ? 'Float Refill' : category} - ${payee.trim()}`,
        receiptNo: receiptNo.trim() || undefined,
        approvedBy: currentUser?.name || 'Campus Accountant',
      };

      addPettyCashTransaction(payload);

      if (logActivity) {
        logActivity(
          type === 'Disbursement' ? 'PETTY_CASH_EXPENSE' : 'PETTY_CASH_REPLENISH',
          'PettyCash',
          payload.voucherNo,
          `Recorded Petty Cash ${type} #${payload.voucherNo} for Rs. ${numAmount.toLocaleString('en-PK')} (${payee})`,
          targetCampusId,
          numAmount,
          { category: payload.category, payee }
        );
      }

      setRecordedItem(payload);
      onPettyCashRecorded?.(payload);
    } catch (err: any) {
      setErrorNotice(err?.message || 'Could not record petty cash. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetAnother = () => {
    setRecordedItem(null);
    setAmount('');
    setPayee('');
    setNarration('');
    setReceiptNo('');
    setErrorNotice(null);
    if (getNextPettyCashNumber && effectiveCampusId) {
      setVoucherNo(getNextPettyCashNumber(effectiveCampusId));
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="express-petty-cash-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/40 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-[#E8ECF4] w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden text-slate-800">
        {/* Header */}
        <div className="px-6 py-4 bg-white text-slate-900 flex items-center justify-between border-b border-[#E8ECF4]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4" />
            </div>
            <div>
              <h2 id="express-petty-cash-title" className="text-base font-extrabold text-slate-900 tracking-tight">
                {type === 'Replenishment' ? 'Refill Petty Cash Float' : 'Record Petty Cash'}
              </h2>
              <p className="text-xs text-slate-500">
                {campus?.name || 'Assigned Campus'} · Real-time imprest balance
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-[#E8ECF4] text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Success View */}
        {recordedItem ? (
          <div className="p-6 text-center space-y-4 my-auto overflow-y-auto">
            <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>

            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Petty Cash Entry Saved
              </h3>
              <p className="text-xs text-slate-600 mt-1 max-w-sm mx-auto">
                Slip <strong className="font-mono text-emerald-700">#{recordedItem.voucherNo}</strong> recorded
                for <span className="font-semibold text-slate-900">{recordedItem.payee}</span>.
              </p>
            </div>

            <div className="bg-[#F8FAFC] border border-[#E8ECF4] rounded-xl p-3.5 max-w-sm mx-auto text-xs grid grid-cols-2 gap-3 text-left">
              <div>
                <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">Amount</span>
                <p className="font-mono tabular-nums font-bold text-emerald-700 mt-0.5">
                  Rs. {Number(recordedItem.amount).toLocaleString('en-PK')}
                </p>
              </div>
              <div>
                <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">Category</span>
                <p className="font-semibold text-slate-800 truncate mt-0.5">{recordedItem.category}</p>
              </div>
              <div>
                <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">Campus</span>
                <p className="font-semibold text-slate-800 truncate mt-0.5">{campus?.name || recordedItem.campusId}</p>
              </div>
              <div>
                <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">Date</span>
                <p className="font-mono tabular-nums text-slate-800 mt-0.5">{recordedItem.date}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={handleResetAnother}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-[#E2E8F0] text-slate-900 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Record Another Slip</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          /* Input Form */
          <form onSubmit={handleSubmit} className="p-5 sm:p-6 overflow-y-auto space-y-4">
            {errorNotice && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{errorNotice}</span>
              </div>
            )}

            {/* Type & Campus */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Transaction Type
                </label>
                <div className="grid grid-cols-2 gap-1 bg-[#F8FAFC] border border-[#E2E8F0] p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setType('Disbursement')}
                    className={`py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      type === 'Disbursement'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'text-slate-700 hover:bg-slate-200/70'
                    }`}
                  >
                    Expense
                  </button>
                  <button
                    type="button"
                    onClick={() => setType('Replenishment')}
                    className={`py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      type === 'Replenishment'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-700 hover:bg-slate-200/70'
                    }`}
                  >
                    Refill
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Campus Branch {canSelectCampus ? '' : '(Assigned)'}
                </label>
                {canSelectCampus ? (
                  <div className="flex items-center gap-2 bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl px-3 py-2 focus-within:border-emerald-500">
                    <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <select
                      value={selectedCampusId}
                      onChange={(e) => setSelectedCampusId(e.target.value)}
                      className="bg-transparent text-xs font-bold text-slate-900 w-full focus:outline-hidden cursor-pointer"
                    >
                      {authorizedCampuses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div
                    className="flex items-center justify-between gap-2 bg-emerald-50/70 border border-emerald-200 rounded-xl px-3 py-2"
                    title="Campus is strictly bound to your signed-in branch account"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span className="text-xs font-bold text-emerald-950 truncate">
                        {campus?.name || effectiveCampusId}
                        {campus?.code ? ` (${campus.code})` : ''}
                      </span>
                    </div>
                    <span className="text-[10px] font-semibold text-emerald-800 shrink-0">
                      Locked
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Float Balance Indicator Strip */}
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5 text-xs flex items-center justify-between gap-3">
              <div>
                <span className="text-[10px] text-emerald-800 font-bold uppercase tracking-wider block">
                  Available Petty Cash Float
                </span>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="font-mono tabular-nums text-sm font-extrabold text-emerald-950">
                    Rs. {currentBalance.toLocaleString('en-PK')}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    / Float Rs. {currentFloat.toLocaleString('en-PK')}
                  </span>
                </div>
              </div>

              {numAmount > 0 && (
                <div className="text-right">
                  <span className="text-[10px] text-slate-600 font-bold uppercase tracking-wider block">
                    After {type === 'Disbursement' ? 'Expense' : 'Refill'}
                  </span>
                  <span
                    className={`font-mono tabular-nums font-extrabold text-sm ${
                      projectedBalance < 0 ? 'text-rose-600' : 'text-slate-900'
                    }`}
                  >
                    Rs. {projectedBalance.toLocaleString('en-PK')}
                  </span>
                </div>
              )}
            </div>

            {/* Amount & Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Amount in PKR <span className="text-rose-600">*</span>
                </label>
                <div className="flex items-center gap-2 bg-white border border-emerald-500 rounded-xl px-3 py-2 focus-within:ring-2 focus-within:ring-emerald-500/20">
                  <span className="font-semibold text-xs text-emerald-700 select-none shrink-0">
                    Rs.
                  </span>
                  <input
                    ref={amountInputRef}
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="1200"
                    className="bg-transparent text-sm font-mono tabular-nums font-extrabold text-slate-900 placeholder:font-normal placeholder:text-slate-400 w-full focus:outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Voucher Date
                </label>
                <div className="flex items-center gap-2 bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl px-3 py-2 focus-within:border-emerald-500 focus-within:bg-white">
                  <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="bg-transparent text-xs font-mono tabular-nums font-bold text-slate-900 w-full focus:outline-hidden"
                  />
                </div>
              </div>
            </div>

            {/* Payee & Category */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  {type === 'Replenishment' ? 'Custodian / Bank Source' : 'Payee / Recipient'}{' '}
                  <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={payee}
                  onChange={(e) => setPayee(e.target.value)}
                  placeholder={
                    type === 'Replenishment'
                      ? 'e.g. Campus Safe Replenishment'
                      : 'e.g. Aslam Khan / Gatekeeper'
                  }
                  className="bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 w-full focus:bg-white focus:border-emerald-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Category
                </label>
                <select
                  value={type === 'Replenishment' ? 'Float Replenishment' : category}
                  disabled={type === 'Replenishment'}
                  onChange={(e) => setCategory(e.target.value)}
                  className="bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 w-full focus:bg-white focus:border-emerald-500 focus:outline-hidden cursor-pointer disabled:opacity-75"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Narration & Receipt # */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  {type === 'Replenishment' ? 'Refill Memo / Cheque Ref' : 'Expense Narration / Purpose'}
                </label>
                <input
                  type="text"
                  value={narration}
                  onChange={(e) => setNarration(e.target.value)}
                  placeholder={
                    type === 'Replenishment'
                      ? 'e.g. Imprest top-up for campus expenses...'
                      : 'Brief reason for expense...'
                  }
                  className="bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 w-full focus:bg-white focus:border-emerald-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Receipt / Bill #
                </label>
                <input
                  type="text"
                  value={receiptNo}
                  onChange={(e) => setReceiptNo(e.target.value)}
                  placeholder="Slip #"
                  className="bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 w-full focus:bg-white focus:border-emerald-500 focus:outline-hidden font-mono"
                />
              </div>
            </div>

            {/* Action Buttons */}
            <div className="pt-3 flex items-center justify-between gap-2 border-t border-[#E8ECF4]">
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                Slip # <strong className="text-slate-800">{voucherNo}</strong>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={isSubmitting || numAmount <= 0 || !payee.trim()}
                  className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm ${
                    numAmount > 0 && payee.trim() && !isSubmitting
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shadow-emerald-600/20'
                      : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <Coins className="w-3.5 h-3.5" />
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

