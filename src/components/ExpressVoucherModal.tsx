import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Zap,
  Building2,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Plus,
  Sparkles,
  Printer,
  Info,
  Lock,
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

export const ExpressVoucherModal: React.FC<ExpressVoucherModalProps> = ({
  isOpen,
  onClose,
  onVoucherCreated,
}) => {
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
  const canCreateCoaHead = useMemo(
    () => resolveChartOfAccountsAccess(currentUser, isSuperAdmin).canCreate,
    [currentUser, isSuperAdmin]
  );

  // Selected campus: strictly bound for campus users, defaulted within authorized org campuses for owners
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
  const [voucherType, setVoucherType] = useState<VoucherType>('CPV');
  const [date, setDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [narration, setNarration] = useState('');
  const [chequeNo, setChequeNo] = useState('');
  const [generatedVoucherNo, setGeneratedVoucherNo] = useState('');

  // Dual entry or compound entries
  const [debitAccountId, setDebitAccountId] = useState('');
  const [creditAccountId, setCreditAccountId] = useState('');
  const [amount, setAmount] = useState<string>('');

  // Status & Success Feedback
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [createdVoucher, setCreatedVoucher] = useState<Transaction | null>(null);

  const firstInputRef = useRef<HTMLInputElement>(null);
  const printRef = useRef<HTMLDivElement>(null);
  const { printTimestamp, refreshPrintTimestamp } = usePrintRequestTimestamp();

  const effectiveCampusId = campusScope.isBranchLocked
    ? campusScope.lockedCampusId || initialCampusId
    : selectedCampusId;

  // Update campus when modal opens or branch lock shifts
  useEffect(() => {
    if (isOpen) {
      setSelectedCampusId(initialCampusId);
      setDate(new Date().toISOString().slice(0, 10));
      setErrorNotice(null);
      setCreatedVoucher(null);
      setTimeout(() => firstInputRef.current?.focus(), 80);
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

  // Generate voucher number whenever type or campus changes
  useEffect(() => {
    if (isOpen && getNextVoucherNumber && effectiveCampusId) {
      try {
        const nextNo = getNextVoucherNumber(voucherType, effectiveCampusId);
        setGeneratedVoucherNo(nextNo);
      } catch {
        const campusObj = campuses.find((c) => c.id === effectiveCampusId);
        const code = campusObj?.code || 'HQ';
        setGeneratedVoucherNo(
          `${code}-${voucherType}-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`
        );
      }
    }
  }, [isOpen, voucherType, effectiveCampusId, getNextVoucherNumber, campuses]);

  // Find standard Cash and Bank accounts from chart of accounts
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

  // Auto-fill standard accounts based on voucher type
  useEffect(() => {
    if (!isOpen) return;

    if (voucherType === 'CPV') {
      if (cashInHandAccount && !creditAccountId) {
        setCreditAccountId(cashInHandAccount.id);
      }
      const expHead = accountHeads.find((a) => a.category === 'Expense');
      if (expHead && !debitAccountId) {
        setDebitAccountId(expHead.id);
      }
    } else if (voucherType === 'CRV') {
      if (cashInHandAccount && !debitAccountId) {
        setDebitAccountId(cashInHandAccount.id);
      }
      const revHead = accountHeads.find((a) => a.category === 'Revenue');
      if (revHead && !creditAccountId) {
        setCreditAccountId(revHead.id);
      }
    } else if (voucherType === 'BPV') {
      if (primaryBankAccount && !creditAccountId) {
        setCreditAccountId(primaryBankAccount.id);
      }
      const expHead = accountHeads.find((a) => a.category === 'Expense');
      if (expHead && !debitAccountId) {
        setDebitAccountId(expHead.id);
      }
    } else if (voucherType === 'BRV') {
      if (primaryBankAccount && !debitAccountId) {
        setDebitAccountId(primaryBankAccount.id);
      }
      const revHead = accountHeads.find((a) => a.category === 'Revenue');
      if (revHead && !creditAccountId) {
        setCreditAccountId(revHead.id);
      }
    }
  }, [voucherType, isOpen, cashInHandAccount, primaryBankAccount, accountHeads, creditAccountId, debitAccountId]);

  // Quick 1-Click Templates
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

    if (dr) setDebitAccountId(dr.id);
    if (cr) setCreditAccountId(cr.id);
    setErrorNotice(null);
  };

  const numAmount = parseFloat(amount) || 0;
  const isBalanced =
    numAmount > 0 &&
    Boolean(debitAccountId) &&
    Boolean(creditAccountId) &&
    debitAccountId !== creditAccountId;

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
    if (numAmount <= 0) {
      setErrorNotice('Please enter a valid monetary amount greater than zero.');
      return;
    }
    if (!debitAccountId) {
      setErrorNotice('Please select a valid Debit Account.');
      return;
    }
    if (!creditAccountId) {
      setErrorNotice('Please select a valid Credit Account.');
      return;
    }
    if (debitAccountId === creditAccountId) {
      setErrorNotice('Debit and Credit cannot be posted to the same identical account head.');
      return;
    }

    const drHead = accountHeads.find((a) => a.id === debitAccountId);
    const crHead = accountHeads.find((a) => a.id === creditAccountId);

    if (!drHead || !crHead) {
      setErrorNotice('Selected account heads could not be found.');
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

      const entries: VoucherEntry[] = [
        {
          id: `entry-${Date.now()}-1`,
          accountId: drHead.id,
          accountCode: drHead.code,
          accountName: drHead.name,
          description: narration || `${voucherType} Entry`,
          debit: numAmount,
          credit: 0,
        },
        {
          id: `entry-${Date.now()}-2`,
          accountId: crHead.id,
          accountCode: crHead.code,
          accountName: crHead.name,
          description: narration || `${voucherType} Entry`,
          debit: 0,
          credit: numAmount,
        },
      ];

      const newTx: any = {
        voucherNo: cleanVoucherNo,
        voucherType,
        campusId: targetCampusId,
        clientId: selectedCampus?.clientId || currentUser?.clientId || undefined,
        date,
        narration: narration || `Express ${voucherType} for ${selectedCampus?.name || 'Campus'}`,
        chequeNo: chequeNo.trim() || undefined,
        entries,
        totalDebit: numAmount,
        totalCredit: numAmount,
        status: 'Posted',
        preparedBy: currentUser?.name || currentUser?.username || 'Campus Accountant',
      };

      const created = addTransaction(newTx);

      if (logActivity) {
        logActivity(
          'CREATE_VOUCHER',
          'Voucher',
          created.id || cleanVoucherNo,
          `Express posted ${voucherType} #${cleanVoucherNo} for Rs. ${numAmount.toLocaleString('en-PK')}`,
          targetCampusId,
          numAmount,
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
    setAmount('');
    setNarration('');
    setChequeNo('');
    setErrorNotice(null);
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
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/40 backdrop-blur-xs animate-in fade-in duration-150 voucher-print-modal-backdrop"
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-[#E8ECF4] w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden text-slate-800 voucher-print-modal-card">
        {/* Header */}
        <div className="px-6 py-4 bg-white text-slate-900 flex items-center justify-between border-b border-[#E8ECF4] print:hidden">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4 fill-current" />
            </div>
            <div>
              <h2 id="express-voucher-title" className="text-base font-extrabold text-slate-900 tracking-tight">
                Express Voucher Entry
              </h2>
              <p className="text-xs text-slate-500">
                Rapid double-entry posting · {currentCampusObj?.name || 'Active Campus'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-[#E8ECF4] text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
            aria-label="Close express voucher overlay"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Success Screen after Posting */}
        {createdVoucher ? (
          <div className="p-5 sm:p-6 text-center space-y-4 overflow-y-auto flex-1 print:p-0 print:overflow-visible">
            <div className="space-y-4 print:hidden">
              <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>

              <div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  Voucher Posted & Synced
                </h3>
                <p className="text-xs text-slate-600 mt-1 max-w-md mx-auto">
                  Voucher <strong className="font-mono text-indigo-700">#{createdVoucher.voucherNo}</strong> has
                  been posted to the general ledger and saved to cloud storage.
                </p>
              </div>

              <div className="bg-[#F8FAFC] border border-[#E8ECF4] rounded-xl p-3.5 max-w-md mx-auto text-xs grid grid-cols-2 gap-3 text-left">
                <div>
                  <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">Voucher Type</span>
                  <p className="font-bold text-slate-900 mt-0.5">{createdVoucher.voucherType}</p>
                </div>
                <div>
                  <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">Amount Posted</span>
                  <p className="font-mono tabular-nums font-bold text-emerald-700 mt-0.5">
                    Rs. {Number(createdVoucher.totalDebit || 0).toLocaleString('en-PK')}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">Campus Branch</span>
                  <p className="font-semibold text-slate-800 truncate mt-0.5">
                    {currentCampusObj?.name || createdVoucher.campusId}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">Posting Date</span>
                  <p className="font-mono tabular-nums text-slate-800 mt-0.5">{createdVoucher.date}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handlePrintCreatedVoucher}
                  className="px-4 py-2 rounded-xl aurora-sidebar-active hover:brightness-105 text-white font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Official Voucher</span>
                </button>

                <button
                  type="button"
                  onClick={handleResetForAnother}
                  className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-[#E2E8F0] text-slate-900 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Another Voucher</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="border border-[#E8ECF4] rounded-xl overflow-hidden text-left max-h-[340px] overflow-y-auto print:border-none print:max-h-none print:overflow-visible">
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
          /* Form Screen */
          <form onSubmit={handleSubmit} className="p-5 sm:p-6 overflow-y-auto space-y-4">
            {errorNotice && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{errorNotice}</span>
              </div>
            )}

            {/* Quick Template Presets */}
            <div className="bg-[#F8FAFC] p-3 rounded-xl border border-[#E8ECF4] space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                <span>Quick Presets</span>
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {TEMPLATES.map((t, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => applyTemplate(t)}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-indigo-50/70 border border-[#E2E8F0] hover:border-indigo-300 text-xs font-semibold text-slate-700 hover:text-indigo-900 transition-colors cursor-pointer flex items-center justify-between gap-2 text-left"
                  >
                    <span className="truncate">{t.label}</span>
                    <span className="font-mono text-[10px] font-bold text-indigo-600 shrink-0">
                      {t.type}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Top Row: Voucher Type & Campus Branch */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Voucher Type */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  1. Voucher Standard Type
                </label>
                <div className="grid grid-cols-5 gap-1.5">
                  {(['CPV', 'CRV', 'BPV', 'BRV', 'JV'] as VoucherType[]).map((t) => {
                    const isSelected = voucherType === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setVoucherType(t)}
                        className={`py-2 rounded-lg font-mono font-bold text-xs transition-all cursor-pointer border ${
                          isSelected
                            ? t === 'CPV'
                              ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                              : t === 'CRV'
                              ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                              : t === 'BPV'
                              ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                              : t === 'BRV'
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                              : 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                            : 'bg-[#F8FAFC] hover:bg-slate-100 text-slate-700 border-[#E2E8F0]'
                        }`}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>
                <span className="text-[11px] text-slate-500 mt-1.5 block">
                  {voucherType === 'CPV' && 'Cash Payment Voucher (Disbursement)'}
                  {voucherType === 'CRV' && 'Cash Receipt Voucher (Collection)'}
                  {voucherType === 'BPV' && 'Bank Payment Voucher (Cheque / Transfer)'}
                  {voucherType === 'BRV' && 'Bank Receipt Voucher (Deposit)'}
                  {voucherType === 'JV' && 'Journal Voucher (Non-cash / Adjusting)'}
                </span>
              </div>

              {/* Campus Branch (Strictly Locked for Branch Users) */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  2. Campus Branch {canSelectCampus ? '' : '(Assigned)'}
                </label>
                {canSelectCampus ? (
                  <div className="flex items-center gap-2 bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl px-3 py-2 focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/15">
                    <Building2 className="w-4 h-4 text-indigo-600 shrink-0" />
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
                    <div className="flex items-center gap-2 min-w-0">
                      <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span className="text-xs font-bold text-emerald-950 truncate">
                        {currentCampusObj?.name || effectiveCampusId}
                        {currentCampusObj?.code ? ` (${currentCampusObj.code})` : ''}
                      </span>
                    </div>
                    <span className="text-[10px] font-semibold text-emerald-800 shrink-0">
                      Locked
                    </span>
                  </div>
                )}

                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-1.5 font-mono">
                  <span className="shrink-0 font-bold text-slate-700">Voucher #</span>
                  <input
                    type="text"
                    value={generatedVoucherNo}
                    onChange={(e) => setGeneratedVoucherNo(e.target.value)}
                    placeholder="Unique Voucher No"
                    className="flex-1 min-w-0 bg-white border border-[#CBD5E1] rounded-lg px-2.5 py-1 text-xs font-bold text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 focus:outline-hidden tabular-nums"
                  />
                  {getNextVoucherNumber && effectiveCampusId && (
                    <button
                      type="button"
                      onClick={() =>
                        setGeneratedVoucherNo(getNextVoucherNumber(voucherType, effectiveCampusId))
                      }
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 border border-[#E2E8F0] text-slate-700 font-bold cursor-pointer shrink-0 transition-colors"
                    >
                      Auto
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Date, Amount & Cheque No Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Voucher Date
                </label>
                <div className="flex items-center gap-2 bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl px-3 py-2 focus-within:border-indigo-500 focus-within:bg-white">
                  <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="bg-transparent text-xs font-mono tabular-nums font-bold text-slate-900 w-full focus:outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Amount in PKR <span className="text-rose-600">*</span>
                </label>
                <div className="flex items-center gap-2 bg-white border border-indigo-400 rounded-xl px-3 py-2 focus-within:border-indigo-600 focus-within:ring-2 focus-within:ring-indigo-500/20">
                  <span className="font-semibold text-xs text-indigo-700 select-none shrink-0">
                    Rs.
                  </span>
                  <input
                    ref={firstInputRef}
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="15000"
                    className="bg-transparent text-sm font-mono tabular-nums font-extrabold text-slate-900 placeholder:font-normal placeholder:text-slate-400 w-full focus:outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  {voucherType === 'BPV' || voucherType === 'BRV' ? 'Cheque / Ref #' : 'Receipt / Ref #'}
                </label>
                <input
                  type="text"
                  value={chequeNo}
                  onChange={(e) => setChequeNo(e.target.value)}
                  placeholder={voucherType.startsWith('B') ? 'e.g. CHQ-98124' : 'Optional ref'}
                  className="bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 w-full focus:bg-white focus:border-indigo-500 focus:outline-hidden"
                />
              </div>
            </div>

            {/* Double Entry Posting Rows (Debit & Credit) */}
            <div className="bg-[#F8FAFC] p-4 rounded-xl border border-[#E8ECF4] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                  3. Double-Entry Ledger Heads (IAS 1 Balanced)
                </span>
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
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2 py-0.5 rounded-lg transition-colors cursor-pointer"
                    title="Open Chart of Accounts to create a new ledger head"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Create Account Head</span>
                  </button>
                )}
              </div>

              {/* Debit Account Head Selector */}
              <div className="space-y-1">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-bold text-emerald-800 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    DEBIT ACCOUNT (Dr)
                  </span>
                  <span className="font-mono tabular-nums text-xs text-emerald-800 font-bold">
                    {numAmount > 0 ? `Rs. ${numAmount.toLocaleString('en-PK')}` : '—'}
                  </span>
                </div>
                <select
                  value={debitAccountId}
                  onChange={(e) => setDebitAccountId(e.target.value)}
                  className="w-full bg-white border border-[#CBD5E1] rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 focus:outline-hidden cursor-pointer"
                >
                  <option value="">-- Select Debit Account Head --</option>
                  {accountHeads.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.code} — {acc.name} ({acc.category})
                    </option>
                  ))}
                </select>
              </div>

              {/* Credit Account Head Selector */}
              <div className="space-y-1">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-bold text-blue-800 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-500" />
                    CREDIT ACCOUNT (Cr)
                  </span>
                  <span className="font-mono tabular-nums text-xs text-blue-800 font-bold">
                    {numAmount > 0 ? `Rs. ${numAmount.toLocaleString('en-PK')}` : '—'}
                  </span>
                </div>
                <select
                  value={creditAccountId}
                  onChange={(e) => setCreditAccountId(e.target.value)}
                  className="w-full bg-white border border-[#CBD5E1] rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-hidden cursor-pointer"
                >
                  <option value="">-- Select Credit Account Head --</option>
                  {accountHeads.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.code} — {acc.name} ({acc.category})
                    </option>
                  ))}
                </select>
              </div>

              {/* Invariant Balance Status Strip */}
              <div
                className={`flex items-center justify-between text-xs px-3 py-2 rounded-lg font-medium border ${
                  isBalanced
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <div className="flex items-center gap-2">
                  {isBalanced ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <Info className="w-4 h-4 text-amber-600 shrink-0" />
                  )}
                  <span className="tabular-nums">
                    {isBalanced
                      ? `Double-entry balanced: Debits equal Credits (Rs. ${numAmount.toLocaleString('en-PK')})`
                      : 'Select both ledger accounts and enter an amount greater than zero.'}
                  </span>
                </div>
                <span className="font-mono text-[10px] uppercase font-bold shrink-0">
                  {isBalanced ? 'Balanced' : 'Pending'}
                </span>
              </div>
            </div>

            {/* Narration */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Voucher Narration / Description
              </label>
              <textarea
                rows={2}
                value={narration}
                onChange={(e) => setNarration(e.target.value)}
                placeholder="Enter description of transaction, payee name, or institutional reference..."
                className="w-full bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 focus:outline-hidden"
              />
            </div>

            {/* Footer Buttons */}
            <div className="pt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E8ECF4]">
              <div className="text-xs text-slate-500">
                Prepared by <strong className="text-slate-800">{currentUser?.name || 'Accountant'}</strong>
              </div>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={isSubmitting || !isBalanced}
                  className={`px-5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all shadow-sm ${
                    isBalanced && !isSubmitting
                      ? 'bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer shadow-indigo-600/20'
                      : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5 fill-current" />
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

