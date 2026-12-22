import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  Scale,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useAccounting, type Campus } from '../core/aplusEngine';
import { resolveCanonicalCampusId, resolveEffectiveCampusScope } from '../utils/campusBinding';
import { formatAccountingNumber } from '../utils/accountingFormat';
import {
  buildPairedInterCampusTransferVouchers,
  canUserApproveInterCampusTransfer,
  computeInterCampusReconciliation,
  INTER_CAMPUS_TRANSFER_EVENT,
  resolveInterCampusControlAccounts,
  resolveTransferMethodAccounts,
  type InterCampusTransferGroup,
  type TransferMethod,
} from '../utils/interCampusTransfer';

interface InterCampusTransferModalProps {
  isOpen?: boolean;
  initialFromCampusId?: string;
  onClose?: () => void;
  globalListener?: boolean;
}

type TransferTab = 'new' | 'approvals' | 'reconciliation';

export const InterCampusTransferModal: React.FC<InterCampusTransferModalProps> = ({
  isOpen: controlledOpen,
  initialFromCampusId,
  onClose,
  globalListener = false,
}) => {
  const {
    campuses,
    transactions,
    accountHeads,
    currentCampusId,
    currentUser,
    isSuperAdmin,
    addTransaction,
    updateVoucherStatus,
    logActivity,
  } = useAccounting();

  const [internalOpen, setInternalOpen] = useState(false);
  const [eventFromCampusId, setEventFromCampusId] = useState('');
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;

  const campusScope = useMemo(
    () =>
      resolveEffectiveCampusScope({
        campuses: campuses || [],
        currentUser,
        isSuperAdmin: Boolean(isSuperAdmin),
        currentCampusId,
      }),
    [campuses, currentUser, isSuperAdmin, currentCampusId]
  );

  const canApprove = useMemo(
    () => canUserApproveInterCampusTransfer(currentUser, Boolean(isSuperAdmin)),
    [currentUser, isSuperAdmin]
  );

  const [activeTab, setActiveTab] = useState<TransferTab>('new');
  const [fromCampusId, setFromCampusId] = useState('');
  const [toCampusId, setToCampusId] = useState('');
  const [method, setMethod] = useState<TransferMethod>('Bank');
  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [transferDate, setTransferDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [referenceNo, setReferenceNo] = useState('');
  const [remarks, setRemarks] = useState('');
  const [approvalNote, setApprovalNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const closeModal = () => {
    setNotice(null);
    if (controlledOpen !== undefined) onClose?.();
    else setInternalOpen(false);
  };

  useEffect(() => {
    if (!globalListener) return;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ fromCampusId?: string; tab?: TransferTab }>).detail;
      if (detail?.fromCampusId) setEventFromCampusId(detail.fromCampusId);
      if (detail?.tab === 'new' || detail?.tab === 'approvals' || detail?.tab === 'reconciliation') {
        setActiveTab(detail.tab);
      } else {
        setActiveTab('new');
      }
      setNotice(null);
      setInternalOpen(true);
    };
    window.addEventListener(INTER_CAMPUS_TRANSFER_EVENT, handler);
    return () => window.removeEventListener(INTER_CAMPUS_TRANSFER_EVENT, handler);
  }, [globalListener]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const authorizedCampuses = campusScope.authorizedCampuses;

  useEffect(() => {
    if (!isOpen) return;
    const candidate =
      eventFromCampusId ||
      initialFromCampusId ||
      (currentCampusId && currentCampusId !== 'all' ? currentCampusId : '') ||
      authorizedCampuses[0]?.id ||
      '';
    const canon = candidate ? resolveCanonicalCampusId(candidate, campuses || []) : '';
    const validFrom = authorizedCampuses.find((c) => c.id === canon) || authorizedCampuses[0];
    if (validFrom && !fromCampusId) {
      setFromCampusId(validFrom.id);
    }
  }, [
    isOpen,
    eventFromCampusId,
    initialFromCampusId,
    currentCampusId,
    authorizedCampuses,
    campuses,
    fromCampusId,
  ]);

  const fromCampus: Campus | null = useMemo(
    () => authorizedCampuses.find((c) => c.id === fromCampusId) || authorizedCampuses[0] || null,
    [authorizedCampuses, fromCampusId]
  );

  // Restrict destination options strictly to same-organization campuses excluding sender
  const destinationOptions = useMemo(() => {
    if (!fromCampus) return [];
    return authorizedCampuses.filter((c) => {
      if (c.id === fromCampus.id) return false;
      if (fromCampus.clientId && c.clientId && String(fromCampus.clientId) !== String(c.clientId)) {
        return false;
      }
      return true;
    });
  }, [authorizedCampuses, fromCampus]);

  useEffect(() => {
    if (
      destinationOptions.length > 0 &&
      !destinationOptions.some((c) => c.id === toCampusId)
    ) {
      setToCampusId(destinationOptions[0].id);
    }
  }, [destinationOptions, toCampusId]);

  const toCampus: Campus | null = useMemo(
    () => destinationOptions.find((c) => c.id === toCampusId) || destinationOptions[0] || null,
    [destinationOptions, toCampusId]
  );

  const methodAccounts = useMemo(
    () => resolveTransferMethodAccounts(accountHeads || [], method),
    [accountHeads, method]
  );
  const controlAccounts = useMemo(
    () => resolveInterCampusControlAccounts(accountHeads || []),
    [accountHeads]
  );

  useEffect(() => {
    if (methodAccounts.length > 0) {
      if (!methodAccounts.some((a) => a.id === fromAccountId)) {
        setFromAccountId(methodAccounts[0].id);
      }
      if (!methodAccounts.some((a) => a.id === toAccountId)) {
        setToAccountId(methodAccounts[0].id);
      }
    }
  }, [methodAccounts, fromAccountId, toAccountId]);

  const fromAccount = methodAccounts.find((a) => a.id === fromAccountId) || methodAccounts[0];
  const toAccount = methodAccounts.find((a) => a.id === toAccountId) || methodAccounts[0];

  const parsedAmount = Math.round(Number(amountInput) || 0);

  const reconciliation = useMemo(
    () =>
      computeInterCampusReconciliation({
        campuses: authorizedCampuses,
        transactions: transactions || [],
      }),
    [authorizedCampuses, transactions]
  );

  if (!isOpen) return null;

  const handleSubmitPairedTransfer = async () => {
    if (!fromCampus || !toCampus) {
      setNotice({
        type: 'warning',
        text: 'Select two different campuses within the same organization to create a transfer.',
      });
      return;
    }
    if (parsedAmount <= 0) {
      setNotice({ type: 'warning', text: 'Enter a valid transfer amount greater than zero.' });
      return;
    }

    setIsSubmitting(true);
    setNotice(null);

    try {
      const requestedBy = currentUser?.name || currentUser?.username || 'Finance Controller';
      const { transferRef, senderVoucher, receiverVoucher } =
        buildPairedInterCampusTransferVouchers({
          fromCampus,
          toCampus,
          allCampuses: campuses || [],
          method,
          fromAccount,
          toAccount,
          dueFromAccount: controlAccounts.dueFrom,
          dueToAccount: controlAccounts.dueTo,
          amount: parsedAmount,
          date: transferDate,
          referenceNo,
          remarks,
          requestedBy,
          existingTransactions: transactions || [],
        });

      const savedSender = addTransaction(senderVoucher);
      const savedReceiver = addTransaction(receiverVoucher);

      const cloudSync = (window as any).__APLUS_CLOUD_SYNC__;
      if (typeof cloudSync?.syncVoucher === 'function') {
        await cloudSync.syncVoucher({ ...senderVoucher, id: savedSender?.id || senderVoucher.id });
        await cloudSync.syncVoucher({
          ...receiverVoucher,
          id: savedReceiver?.id || receiverVoucher.id,
        });
      }

      if (typeof logActivity === 'function') {
        logActivity(
          'CREATE',
          'Voucher',
          transferRef,
          `Created paired inter-campus ${method.toLowerCase()} transfer ${transferRef}: ${fromCampus.code} → ${toCampus.code} for PKR ${formatAccountingNumber(
            parsedAmount
          )} (awaiting controller approval on both legs).`,
          fromCampus.id,
          parsedAmount,
          {
            source: 'inter_campus_transfer',
            transferRef,
            fromCampusId: fromCampus.id,
            toCampusId: toCampus.id,
            status: 'Pending',
          }
        );
      }

      setAmountInput('');
      setReferenceNo('');
      setRemarks('');
      setActiveTab('approvals');
      setNotice({
        type: 'success',
        text: `Created paired transfer ${transferRef} (${senderVoucher.voucherNo} & ${receiverVoucher.voucherNo}) in Pending status awaiting controller approval.`,
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || 'Unable to create paired inter-campus transfer.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGroupDecision = async (
    group: InterCampusTransferGroup,
    decision: 'Approved' | 'Rejected'
  ) => {
    if (!canApprove) {
      setNotice({
        type: 'warning',
        text: 'Controller or Administrator privileges are required to approve or reject inter-campus transfers.',
      });
      return;
    }

    setIsSubmitting(true);
    setNotice(null);

    try {
      const reviewerName = currentUser?.name || currentUser?.username || 'Finance Controller';
      const reviewerRole = currentUser?.role || 'Controller';
      const nowIso = new Date().toISOString();
      const note =
        approvalNote.trim() ||
        (decision === 'Approved'
          ? `Controller approved both legs of inter-campus transfer ${group.transferRef}.`
          : `Controller rejected paired inter-campus transfer ${group.transferRef}.`);

      const legs = [group.senderVoucher, group.receiverVoucher].filter(Boolean) as any[];
      for (const leg of legs) {
        updateVoucherStatus(leg.id, decision, reviewerName, reviewerRole, note);
        const cloudSync = (window as any).__APLUS_CLOUD_SYNC__;
        if (typeof cloudSync?.syncVoucher === 'function') {
          await cloudSync.syncVoucher({
            ...leg,
            status: decision,
            approvedBy: decision === 'Approved' ? reviewerName : leg.approvedBy,
            updatedAt: nowIso,
          });
        }
      }

      if (typeof logActivity === 'function') {
        logActivity(
          decision === 'Approved' ? 'APPROVE' : 'REJECT',
          'Voucher',
          group.transferRef,
          `${decision} both paired legs of inter-campus transfer ${group.transferRef} (${group.fromCampusCode} → ${group.toCampusCode}, PKR ${formatAccountingNumber(
            group.amount
          )}).`,
          group.fromCampusId,
          group.amount,
          {
            source: 'inter_campus_transfer',
            transferRef: group.transferRef,
            decision,
          }
        );
      }

      setApprovalNote('');
      setNotice({
        type: decision === 'Approved' ? 'success' : 'warning',
        text:
          decision === 'Approved'
            ? `Approved both legs of ${group.transferRef} (${group.fromCampusCode} → ${group.toCampusCode}, PKR ${formatAccountingNumber(
                group.amount
              )}). Due-From and Due-To remain balanced.`
            : `Rejected both legs of ${group.transferRef}.`,
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || 'Unable to process paired transfer decision.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const canCreateTransfer = destinationOptions.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 print:hidden"
      onClick={closeModal}
      role="dialog"
      aria-modal="true"
      aria-label="Inter-Campus Fund Transfers"
    >
      <div
        className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="w-4.5 h-4.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight">
                Inter-Campus Fund Transfers
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Post paired Due-From / Due-To entries across branches with atomic controller approval and real-time elimination checks.
            </p>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close inter-campus transfer modal"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'new', label: 'New Paired Transfer' },
                {
                  id: 'approvals',
                  label: `Pending Approvals (${reconciliation.pendingGroups.length})`,
                },
                { id: 'reconciliation', label: 'Due-To / Due-From Reconciliation' },
              ] as Array<{ id: TransferTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === t.id
                    ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="pb-2 text-[11px] font-semibold">
            {canApprove ? (
              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="w-3.5 h-3.5" />
                Controller approval enabled
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                <Lock className="w-3.5 h-3.5" />
                Controller approval required
              </span>
            )}
          </div>
        </div>

        {/* Notice */}
        {notice && (
          <div
            className={`mx-5 mt-3 px-3.5 py-2.5 rounded-lg border text-xs font-semibold flex items-center gap-2 ${
              notice.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : notice.type === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
            }`}
          >
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-auto p-5 space-y-4">
          {activeTab === 'new' && (
            <>
              {!canCreateTransfer ? (
                <div className="py-10 px-4 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <p className="font-bold text-slate-900 dark:text-white">
                    At least two authorized campuses in the same organization are required.
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    Switch to a Main Campus Finance Controller or Owner account with access to multiple branches to initiate an inter-campus transfer.
                  </p>
                </div>
              ) : (
                <>
                  {/* Campus pair & amount */}
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Sending Campus (OUT)
                      </label>
                      <select
                        aria-label="Sending campus"
                        value={fromCampusId}
                        onChange={(e) => setFromCampusId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                      >
                        {authorizedCampuses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Receiving Campus (IN)
                      </label>
                      <select
                        aria-label="Receiving campus"
                        value={toCampusId}
                        onChange={(e) => setToCampusId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                      >
                        {destinationOptions.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Transfer Amount (PKR)
                      </label>
                      <input
                        type="number"
                        min={1}
                        step="1"
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        placeholder="e.g. 50000"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Transfer Date
                      </label>
                      <input
                        type="date"
                        value={transferDate}
                        onChange={(e) => setTransferDate(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>

                  {/* Method & accounts */}
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Transfer Method
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['Bank', 'Cash'] as TransferMethod[]).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setMethod(m)}
                            className={`py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                              method === m
                                ? 'bg-slate-900 dark:bg-indigo-600 text-white border-slate-900 dark:border-indigo-600'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Sender {method} Account (CR)
                      </label>
                      <select
                        aria-label="Sender funding account"
                        value={fromAccountId}
                        onChange={(e) => setFromAccountId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                      >
                        {methodAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} — {a.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Receiver {method} Account (DR)
                      </label>
                      <select
                        aria-label="Receiver deposit account"
                        value={toAccountId}
                        onChange={(e) => setToAccountId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                      >
                        {methodAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} — {a.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        {method === 'Bank' ? 'Cheque / Transfer Ref' : 'Remarks'}
                      </label>
                      {method === 'Bank' ? (
                        <input
                          type="text"
                          value={referenceNo}
                          onChange={(e) => setReferenceNo(e.target.value)}
                          placeholder="e.g. IBFT-90421"
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                        />
                      ) : (
                        <input
                          type="text"
                          value={remarks}
                          onChange={(e) => setRemarks(e.target.value)}
                          placeholder="Optional handoff note..."
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                        />
                      )}
                    </div>
                  </div>

                  {/* Remarks row when Bank selected */}
                  {method === 'Bank' && (
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Remarks / Purpose (Optional)
                      </label>
                      <input
                        type="text"
                        value={remarks}
                        onChange={(e) => setRemarks(e.target.value)}
                        placeholder="e.g. Monthly payroll liquidity support from Main Campus"
                        className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  )}

                  {/* Paired Double-Entry Preview */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                      <div className="px-3.5 py-2 bg-rose-50/70 dark:bg-rose-950/35 border-b border-slate-200 dark:border-slate-700 text-[11px] font-bold uppercase text-rose-800 dark:text-rose-200 flex items-center justify-between">
                        <span>
                          Leg 1 · Sender OUT ({method === 'Bank' ? 'BPV' : 'CPV'})
                        </span>
                        <span className="font-mono">{fromCampus?.code}</span>
                      </div>
                      <div className="p-3 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-700 dark:text-slate-300 truncate">
                            <strong className="text-slate-900 dark:text-white">DR</strong>{' '}
                            {controlAccounts.dueFrom.code} — {controlAccounts.dueFrom.name}
                          </span>
                          <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white shrink-0">
                            {formatAccountingNumber(parsedAmount)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-700 dark:text-slate-300 truncate">
                            <strong className="text-slate-900 dark:text-white">CR</strong>{' '}
                            {fromAccount?.code} — {fromAccount?.name}
                          </span>
                          <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white shrink-0">
                            {formatAccountingNumber(parsedAmount)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                      <div className="px-3.5 py-2 bg-emerald-50/70 dark:bg-emerald-950/35 border-b border-slate-200 dark:border-slate-700 text-[11px] font-bold uppercase text-emerald-800 dark:text-emerald-200 flex items-center justify-between">
                        <span>
                          Leg 2 · Receiver IN ({method === 'Bank' ? 'BRV' : 'CRV'})
                        </span>
                        <span className="font-mono">{toCampus?.code}</span>
                      </div>
                      <div className="p-3 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-700 dark:text-slate-300 truncate">
                            <strong className="text-slate-900 dark:text-white">DR</strong>{' '}
                            {toAccount?.code} — {toAccount?.name}
                          </span>
                          <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white shrink-0">
                            {formatAccountingNumber(parsedAmount)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-700 dark:text-slate-300 truncate">
                            <strong className="text-slate-900 dark:text-white">CR</strong>{' '}
                            {controlAccounts.dueTo.code} — {controlAccounts.dueTo.name}
                          </span>
                          <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white shrink-0">
                            {formatAccountingNumber(parsedAmount)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {activeTab === 'approvals' && (
            <div className="space-y-3">
              {canApprove && reconciliation.pendingGroups.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center gap-2">
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
                    Controller Note:
                  </label>
                  <input
                    type="text"
                    value={approvalNote}
                    onChange={(e) => setApprovalNote(e.target.value)}
                    placeholder="Optional note stamped on both paired vouchers..."
                    className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {reconciliation.pendingGroups.length === 0 ? (
                <div className="py-12 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
                  No inter-campus fund transfers are awaiting controller approval.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {reconciliation.pendingGroups.map((g) => (
                    <div
                      key={g.transferGroupId}
                      className="p-4 rounded-xl bg-white dark:bg-slate-800/50 border border-amber-200 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-extrabold text-indigo-700 dark:text-indigo-300">
                            {g.transferRef}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="font-bold text-slate-900 dark:text-white inline-flex items-center gap-1">
                            {g.fromCampusCode || g.fromCampusName}
                            <ArrowRight className="w-3 h-3 text-slate-400" />
                            {g.toCampusCode || g.toCampusName}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                            <Clock className="w-3.5 h-3.5" />
                            {g.status === 'Partial' ? 'Partial — Out of Sync' : 'Pending Approval'}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {g.date} · {g.method} · OUT: {g.senderVoucher?.voucherNo || 'Missing'} · IN:{' '}
                          {g.receiverVoucher?.voucherNo || 'Missing'} · By {g.requestedBy}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="text-right mr-2">
                          <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                            Paired Amount
                          </div>
                          <div className="text-sm font-black font-mono tabular-nums text-slate-900 dark:text-white">
                            PKR {formatAccountingNumber(g.amount)}
                          </div>
                        </div>

                        {canApprove ? (
                          <>
                            <button
                              type="button"
                              disabled={isSubmitting}
                              onClick={() => void handleGroupDecision(g, 'Rejected')}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1 cursor-pointer disabled:opacity-40"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Reject Both</span>
                            </button>
                            <button
                              type="button"
                              disabled={isSubmitting}
                              onClick={() => void handleGroupDecision(g, 'Approved')}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Approve Both Legs</span>
                            </button>
                          </>
                        ) : (
                          <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1">
                            <Lock className="w-3 h-3" />
                            Awaiting controller
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'reconciliation' && (
            <div className="space-y-4">
              {/* Elimination strip */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                    Approved Due-From
                  </div>
                  <div className="text-base font-black font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                    PKR {formatAccountingNumber(reconciliation.totalApprovedDueFrom)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                    Approved Due-To
                  </div>
                  <div className="text-base font-black font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                    PKR {formatAccountingNumber(reconciliation.totalApprovedDueTo)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                    Pending Transfers
                  </div>
                  <div className="text-base font-black font-mono tabular-nums text-amber-700 dark:text-amber-300 mt-0.5">
                    PKR {formatAccountingNumber(reconciliation.totalPendingAmount)}
                  </div>
                </div>
                <div
                  className={`p-3 rounded-xl border ${
                    reconciliation.isBalanced
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
                      : 'bg-rose-50/70 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800'
                  }`}
                >
                  <div className="text-[11px] font-bold uppercase flex items-center gap-1 text-slate-600 dark:text-slate-300">
                    <Scale className="w-3.5 h-3.5" />
                    Elimination Check
                  </div>
                  <div
                    className={`text-base font-black font-mono tabular-nums mt-0.5 ${
                      reconciliation.isBalanced
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {reconciliation.isBalanced
                      ? 'Balanced (0)'
                      : `Off by PKR ${formatAccountingNumber(Math.abs(reconciliation.imbalance))}`}
                  </div>
                </div>
              </div>

              {/* Per-campus net positions */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="py-2.5 px-3">Campus</th>
                      <th className="py-2.5 px-3 text-right">Due From (Receivable)</th>
                      <th className="py-2.5 px-3 text-right">Due To (Payable)</th>
                      <th className="py-2.5 px-3 text-right">Net Position</th>
                      <th className="py-2.5 px-3 text-right">Pending Pairs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {reconciliation.campusPositions.map((pos) => (
                      <tr key={pos.campusId}>
                        <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">
                          {pos.campusName}{' '}
                          <span className="font-mono font-normal text-slate-500 dark:text-slate-400">
                            ({pos.campusCode})
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {formatAccountingNumber(pos.dueFrom)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {formatAccountingNumber(pos.dueTo)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold ${
                            pos.netPosition > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : pos.netPosition < 0
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {pos.netPosition > 0 ? '+' : ''}
                          {formatAccountingNumber(pos.netPosition)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {pos.pendingCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        {activeTab === 'new' && canCreateTransfer && (
          <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              Both paired legs post as <strong>Pending</strong> until approved together by a Finance Controller.
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={closeModal}
                className="px-3.5 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmitting || parsedAmount <= 0 || !fromCampus || !toCampus}
                onClick={() => void handleSubmitPairedTransfer()}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:pointer-events-none text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {isSubmitting ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                )}
                <span>
                  {isSubmitting
                    ? 'Creating Pair...'
                    : `Submit Paired Transfer (PKR ${formatAccountingNumber(parsedAmount)})`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
