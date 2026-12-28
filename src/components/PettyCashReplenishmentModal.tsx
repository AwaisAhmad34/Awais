import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  FileText,
  Lock,
  RefreshCw,
  ShieldCheck,
  Square,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { useAccounting, type PettyCashTransaction, type Transaction } from '../core/aplusEngine';
import { resolveCanonicalCampusId, resolveEffectiveCampusScope } from '../utils/campusBinding';
import { formatAccountingNumber } from '../utils/accountingFormat';
import { resolveOrganizationBrand } from '../utils/organizationBrand';
import {
  buildReplenishmentVoucherPayload,
  canUserApproveReplenishment,
  computeCampusReplenishmentSnapshot,
  computeNetworkReplenishmentSummary,
  extractReplenishmentSlipIds,
  PETTY_CASH_REPLENISHMENT_EVENT,
  resolveFundingAccountOptions,
  resolvePettyCashAccountHead,
} from '../utils/pettyCashReplenishment';
import { generatePettyCashReplenishmentPdf } from '../utils/pettyCashReplenishmentPdfExport';

interface PettyCashReplenishmentModalProps {
  isOpen?: boolean;
  initialCampusId?: string;
  onClose?: () => void;
  /** When true, listens to global PETTY_CASH_REPLENISHMENT_EVENT to open from anywhere. */
  globalListener?: boolean;
}

type ModalTab = 'request' | 'approvals';

export const PettyCashReplenishmentModal: React.FC<PettyCashReplenishmentModalProps> = ({
  isOpen: controlledOpen,
  initialCampusId,
  onClose,
  globalListener = false,
}) => {
  const {
    campuses,
    transactions,
    pettyCashTransactions,
    accountHeads,
    currentCampusId,
    currentUser,
    isSuperAdmin,
    orgSettings,
    addTransaction,
    updateVoucherStatus,
    addPettyCashTransaction,
    updatePettyCashTransaction,
    logActivity,
  } = useAccounting();

  const [internalOpen, setInternalOpen] = useState(false);
  const [eventCampusId, setEventCampusId] = useState('');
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
    () => canUserApproveReplenishment(currentUser, Boolean(isSuperAdmin)),
    [currentUser, isSuperAdmin]
  );

  const [activeTab, setActiveTab] = useState<ModalTab>('request');
  const [selectedCampusId, setSelectedCampusId] = useState('');
  const [fundingSource, setFundingSource] = useState<'CPV' | 'BPV'>('CPV');
  const [creditAccountId, setCreditAccountId] = useState('');
  const [voucherDate, setVoucherDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [chequeNo, setChequeNo] = useState('');
  const [remarks, setRemarks] = useState('');
  const [selectedSlipIds, setSelectedSlipIds] = useState<string[]>([]);
  const [slipSearch, setSlipSearch] = useState('');
  const [approvalNotes, setApprovalNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(
    null
  );

  const closeModal = () => {
    setNotice(null);
    if (controlledOpen !== undefined) {
      onClose?.();
    } else {
      setInternalOpen(false);
    }
  };

  useEffect(() => {
    if (!globalListener) return;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ campusId?: string; tab?: ModalTab }>).detail;
      if (detail?.campusId) {
        setEventCampusId(detail.campusId);
      }
      if (detail?.tab === 'approvals' || detail?.tab === 'request') {
        setActiveTab(detail.tab);
      } else {
        setActiveTab('request');
      }
      setNotice(null);
      setInternalOpen(true);
    };
    window.addEventListener(PETTY_CASH_REPLENISHMENT_EVENT, handler);
    return () => window.removeEventListener(PETTY_CASH_REPLENISHMENT_EVENT, handler);
  }, [globalListener]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeModal();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && activeTab === 'request' && !isSubmitting) {
        if (selectedSlips.length > 0 && selectedTotal > 0) {
          e.preventDefault();
          void handleSubmitRequest();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const authorizedCampuses = campusScope.authorizedCampuses;

  useEffect(() => {
    if (!isOpen) return;
    const candidate =
      eventCampusId ||
      initialCampusId ||
      (campusScope.isBranchLocked ? campusScope.lockedCampusId : '') ||
      (currentCampusId && currentCampusId !== 'all' ? currentCampusId : '') ||
      authorizedCampuses[0]?.id ||
      '';
    const canon = candidate ? resolveCanonicalCampusId(candidate, campuses || []) : '';
    const valid = authorizedCampuses.find((c) => c.id === canon) || authorizedCampuses[0];
    if (valid && valid.id !== selectedCampusId) {
      setSelectedCampusId(valid.id);
    }
  }, [
    isOpen,
    eventCampusId,
    initialCampusId,
    campusScope.isBranchLocked,
    campusScope.lockedCampusId,
    currentCampusId,
    authorizedCampuses,
    campuses,
    selectedCampusId,
  ]);

  const activeCampus = useMemo(
    () =>
      authorizedCampuses.find((c) => c.id === selectedCampusId) ||
      (campuses || []).find((c) => c.id === selectedCampusId) ||
      authorizedCampuses[0] ||
      null,
    [authorizedCampuses, campuses, selectedCampusId]
  );

  const networkSummary = useMemo(
    () =>
      computeNetworkReplenishmentSummary({
        campuses: authorizedCampuses,
        pettyCashTransactions: pettyCashTransactions || [],
        transactions: transactions || [],
      }),
    [authorizedCampuses, pettyCashTransactions, transactions]
  );

  const snapshot = useMemo(() => {
    if (!activeCampus) return null;
    return computeCampusReplenishmentSnapshot({
      campus: activeCampus,
      allCampuses: campuses || [],
      pettyCashTransactions: pettyCashTransactions || [],
      transactions: transactions || [],
    });
  }, [activeCampus, campuses, pettyCashTransactions, transactions]);

  // Auto-select all unreplenished slips whenever campus changes or modal opens
  useEffect(() => {
    if (!isOpen || !snapshot) return;
    setSelectedSlipIds(snapshot.unreplenishedSlips.map((s) => s.id));
  }, [isOpen, snapshot?.campusId, snapshot?.unreplenishedSlips.length]);

  const debitAccount = useMemo(
    () => resolvePettyCashAccountHead(accountHeads || []),
    [accountHeads]
  );

  const fundingAccountOptions = useMemo(
    () => resolveFundingAccountOptions(accountHeads || [], fundingSource),
    [accountHeads, fundingSource]
  );

  useEffect(() => {
    if (
      fundingAccountOptions.length > 0 &&
      !fundingAccountOptions.some((o) => o.id === creditAccountId)
    ) {
      setCreditAccountId(fundingAccountOptions[0].id);
    }
  }, [fundingAccountOptions, creditAccountId]);

  const selectedCreditAccount =
    fundingAccountOptions.find((o) => o.id === creditAccountId) || fundingAccountOptions[0];

  const selectedSlips = useMemo(() => {
    if (!snapshot) return [];
    const set = new Set(selectedSlipIds);
    return snapshot.unreplenishedSlips.filter((s) => set.has(s.id));
  }, [snapshot, selectedSlipIds]);

  const filteredUnreplenishedSlips = useMemo(() => {
    if (!snapshot) return [];
    const q = slipSearch.trim().toLowerCase();
    if (!q) return snapshot.unreplenishedSlips;
    return snapshot.unreplenishedSlips.filter((s) => {
      const hay = `${s.date || ''} ${s.trNo ? `tr-${s.trNo}` : ''} ${s.voucherNo || ''} ${s.category || ''} ${s.narration || ''} ${s.payee || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [snapshot, slipSearch]);

  const selectedTotal = useMemo(
    () => Math.round(selectedSlips.reduce((sum, s) => sum + (Number(s.amount) || 0), 0)),
    [selectedSlips]
  );

  const floatShortage = useMemo(() => {
    if (!snapshot) return 0;
    return Math.max(0, Math.round((Number(snapshot.floatAmount) || 0) - (Number(snapshot.currentBalance) || 0)));
  }, [snapshot]);

  const allPendingVouchers = useMemo(
    () =>
      networkSummary.campusSnapshots.flatMap((cs) =>
        cs.pendingVouchers.map((v) => ({
          voucher: v,
          campusName: cs.campusName,
          campusCode: cs.campusCode,
          snapshot: cs,
        }))
      ),
    [networkSummary]
  );

  const orgBrand = useMemo(
    () =>
      resolveOrganizationBrand({
        currentUser,
        campus: activeCampus,
        campuses: authorizedCampuses,
        currentCampusId: activeCampus?.id || currentCampusId,
        orgSettings,
      }),
    [currentUser, activeCampus, authorizedCampuses, currentCampusId, orgSettings]
  );

  if (!isOpen) return null;

  const allSelected =
    Boolean(snapshot?.unreplenishedSlips.length) &&
    snapshot!.unreplenishedSlips.every((s) => selectedSlipIds.includes(s.id));

  const toggleAllSlips = () => {
    if (!snapshot) return;
    if (allSelected) {
      setSelectedSlipIds([]);
    } else {
      setSelectedSlipIds(snapshot.unreplenishedSlips.map((s) => s.id));
    }
  };

  const toggleOneSlip = (id: string) => {
    setSelectedSlipIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectOldestToMatchShortage = () => {
    if (!snapshot) return;
    const sorted = [...snapshot.unreplenishedSlips].sort((a, b) =>
      String(a.date || '').localeCompare(String(b.date || ''))
    );
    const target = floatShortage > 0 ? floatShortage : Infinity;
    const picked: string[] = [];
    let running = 0;
    for (const s of sorted) {
      const amt = Number(s.amount) || 0;
      if (picked.length > 0 && running + amt > target) continue;
      picked.push(s.id);
      running += amt;
      if (running >= target) break;
    }
    setSelectedSlipIds(picked);
  };

  const handleSubmitRequest = async () => {
    if (!activeCampus || !snapshot) return;
    if (selectedSlips.length === 0 || selectedTotal <= 0) {
      setNotice({
        type: 'warning',
        text: 'Select one or more unreplenished petty cash slips to generate a replenishment voucher.',
      });
      return;
    }
    if (fundingSource === 'BPV' && !selectedCreditAccount) {
      setNotice({ type: 'warning', text: 'Select a bank account for BPV replenishment.' });
      return;
    }

    setIsSubmitting(true);
    setNotice(null);

    try {
      const requestedBy = currentUser?.name || currentUser?.username || 'Branch Accountant';
      const voucherPayload = buildReplenishmentVoucherPayload({
        campus: activeCampus,
        allCampuses: campuses || [],
        selectedSlips,
        fundingSource,
        creditAccount: selectedCreditAccount,
        debitAccount,
        voucherDate,
        chequeNo,
        remarks,
        requestedBy,
        existingTransactions: transactions || [],
      });

      const savedVoucher = addTransaction(voucherPayload);
      const effectiveVoucherId = savedVoucher?.id || voucherPayload.id;
      const effectiveVoucherNo = savedVoucher?.voucherNo || voucherPayload.voucherNo;
      const nowIso = new Date().toISOString();

      const updatedSlips: PettyCashTransaction[] = [];
      for (const slip of selectedSlips) {
        const patch = {
          replenishmentStatus: 'pending',
          replenishmentVoucherId: effectiveVoucherId,
          replenishmentVoucherNo: effectiveVoucherNo,
          updatedAt: nowIso,
        };
        if (typeof updatePettyCashTransaction === 'function') {
          updatePettyCashTransaction(slip.id, patch);
        }
        updatedSlips.push({ ...slip, ...patch });
      }

      const cloudSync = (window as any).__APLUS_CLOUD_SYNC__;
      if (typeof cloudSync?.syncVoucher === 'function') {
        await cloudSync.syncVoucher({
          ...voucherPayload,
          id: effectiveVoucherId,
          voucherNo: effectiveVoucherNo,
        });
      }
      if (typeof cloudSync?.syncPettyCashBatch === 'function' && updatedSlips.length > 0) {
        await cloudSync.syncPettyCashBatch(updatedSlips);
      }

      if (typeof logActivity === 'function') {
        logActivity(
          'CREATE',
          'PettyCash',
          effectiveVoucherNo,
          `Submitted ${fundingSource} petty cash replenishment request ${effectiveVoucherNo} for ${activeCampus.name} (${selectedSlips.length} slips, PKR ${formatAccountingNumber(selectedTotal)}) — awaiting controller approval.`,
          activeCampus.id,
          selectedTotal,
          {
            source: 'petty_cash_replenishment',
            voucherId: effectiveVoucherId,
            voucherNo: effectiveVoucherNo,
            coveredSlipCount: selectedSlips.length,
            status: 'Pending',
          }
        );
      }

      setRemarks('');
      setChequeNo('');
      setSelectedSlipIds([]);
      setActiveTab('approvals');
      setNotice({
        type: 'success',
        text: `Replenishment voucher ${effectiveVoucherNo} (PKR ${formatAccountingNumber(
          selectedTotal
        )}) created in Pending status and routed for controller approval.`,
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || 'Unable to generate petty cash replenishment voucher.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleApproveVoucher = async (voucher: Transaction) => {
    if (!canApprove) {
      setNotice({
        type: 'warning',
        text: 'Controller or Administrator approval rights are required to post replenishment vouchers.',
      });
      return;
    }

    setIsSubmitting(true);
    setNotice(null);

    try {
      const approverName = currentUser?.name || currentUser?.username || 'Finance Controller';
      const approverRole = currentUser?.role || 'Controller';
      const amount = Math.round(Number(voucher.totalDebit) || Number(voucher.totalCredit) || 0);
      const nowIso = new Date().toISOString();
      const slipIds = new Set(extractReplenishmentSlipIds(voucher));

      updateVoucherStatus(
        voucher.id,
        'Approved',
        approverName,
        approverRole,
        approvalNotes.trim() || 'Controller approved petty cash imprest replenishment.'
      );

      // Mark covered slips as replenished
      const updatedSlips: PettyCashTransaction[] = [];
      for (const pc of pettyCashTransactions || []) {
        const metaVoucherMatch = (pc as any).replenishmentVoucherId === voucher.id;
        if (slipIds.has(pc.id) || metaVoucherMatch) {
          const patch = {
            replenishmentStatus: 'replenished',
            replenishedAt: nowIso,
            replenishmentVoucherId: voucher.id,
            replenishmentVoucherNo: voucher.voucherNo,
            updatedAt: nowIso,
          };
          if (typeof updatePettyCashTransaction === 'function') {
            updatePettyCashTransaction(pc.id, patch);
          }
          updatedSlips.push({ ...pc, ...patch });
        }
      }

      // Record corresponding Replenishment slip in petty cash ledger (restores campus float)
      const targetCampus = (campuses || []).find((c) => c.id === voucher.campusId);
      const replenishmentEntry: any = {
        id: `pc-rep-entry-${Date.now()}`,
        date: voucher.date || nowIso.slice(0, 10),
        voucherNo: voucher.voucherNo,
        campusId: voucher.campusId,
        ...(targetCampus?.clientId ? { clientId: targetCampus.clientId } : {}),
        type: 'Replenishment',
        category: 'Imprest Replenishment',
        payee: `${targetCampus?.name || 'Campus'} Petty Cash Safe`,
        narration: `Float restored via approved ${voucher.voucherType} ${voucher.voucherNo} (${slipIds.size} slips)`,
        amount,
        replenishmentStatus: 'replenished',
        replenishmentVoucherId: voucher.id,
        replenishmentVoucherNo: voucher.voucherNo,
        updatedAt: nowIso,
      };
      addPettyCashTransaction(replenishmentEntry);

      const cloudSync = (window as any).__APLUS_CLOUD_SYNC__;
      if (typeof cloudSync?.syncVoucher === 'function') {
        await cloudSync.syncVoucher({
          ...voucher,
          status: 'Approved',
          approvedBy: approverName,
          updatedAt: nowIso,
        });
      }
      if (typeof cloudSync?.syncPettyCashBatch === 'function') {
        await cloudSync.syncPettyCashBatch([...updatedSlips, replenishmentEntry]);
      }

      if (typeof logActivity === 'function') {
        logActivity(
          'APPROVE',
          'PettyCash',
          voucher.voucherNo,
          `Controller ${approverName} approved replenishment voucher ${voucher.voucherNo} and restored PKR ${formatAccountingNumber(
            amount
          )} to ${targetCampus?.name || voucher.campusId}.`,
          voucher.campusId,
          amount,
          {
            source: 'petty_cash_replenishment',
            voucherId: voucher.id,
            voucherNo: voucher.voucherNo,
            status: 'Approved',
          }
        );
      }

      setApprovalNotes('');
      setNotice({
        type: 'success',
        text: `Approved ${voucher.voucherNo} and restored PKR ${formatAccountingNumber(
          amount
        )} to the campus petty cash float.`,
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || 'Unable to approve replenishment voucher.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRejectVoucher = async (voucher: Transaction) => {
    if (!canApprove) {
      setNotice({
        type: 'warning',
        text: 'Controller or Administrator approval rights are required to reject replenishment requests.',
      });
      return;
    }

    setIsSubmitting(true);
    setNotice(null);

    try {
      const reviewerName = currentUser?.name || currentUser?.username || 'Finance Controller';
      const reviewerRole = currentUser?.role || 'Controller';
      const nowIso = new Date().toISOString();
      const slipIds = new Set(extractReplenishmentSlipIds(voucher));

      updateVoucherStatus(
        voucher.id,
        'Rejected',
        reviewerName,
        reviewerRole,
        approvalNotes.trim() || 'Returned by controller for correction.'
      );

      // Release covered slips back to unreplenished pool
      const releasedSlips: PettyCashTransaction[] = [];
      for (const pc of pettyCashTransactions || []) {
        if (slipIds.has(pc.id) || (pc as any).replenishmentVoucherId === voucher.id) {
          const patch = {
            replenishmentStatus: 'unreplenished',
            replenishmentVoucherId: '',
            replenishmentVoucherNo: '',
            updatedAt: nowIso,
          };
          if (typeof updatePettyCashTransaction === 'function') {
            updatePettyCashTransaction(pc.id, patch);
          }
          releasedSlips.push({ ...pc, ...patch });
        }
      }

      const cloudSync = (window as any).__APLUS_CLOUD_SYNC__;
      if (typeof cloudSync?.syncVoucher === 'function') {
        await cloudSync.syncVoucher({ ...voucher, status: 'Rejected', updatedAt: nowIso });
      }
      if (typeof cloudSync?.syncPettyCashBatch === 'function' && releasedSlips.length > 0) {
        await cloudSync.syncPettyCashBatch(releasedSlips);
      }

      setApprovalNotes('');
      setNotice({
        type: 'warning',
        text: `Rejected ${voucher.voucherNo}. ${releasedSlips.length} covered slip${
          releasedSlips.length === 1 ? '' : 's'
        } returned to the unreplenished pool.`,
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || 'Unable to reject replenishment voucher.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExportPdf = async (overrideVoucher?: Transaction) => {
    if (!snapshot) return;
    setIsExportingPdf(true);
    try {
      const targetSlips = overrideVoucher
        ? (pettyCashTransactions || []).filter(
            (pc) =>
              extractReplenishmentSlipIds(overrideVoucher).includes(pc.id) ||
              (pc as any).replenishmentVoucherId === overrideVoucher.id
          )
        : selectedSlips;
      const targetAmt = overrideVoucher
        ? Math.round(Number(overrideVoucher.totalDebit) || Number(overrideVoucher.totalCredit) || 0)
        : selectedTotal;
      const { fileName } = await generatePettyCashReplenishmentPdf({
        schoolName: orgBrand.name || orgSettings?.schoolName || 'Institutional Ledger',
        snapshot,
        selectedSlips: targetSlips,
        fundingSource:
          (overrideVoucher?.voucherType === 'BPV' ? 'BPV' : fundingSource) as 'CPV' | 'BPV',
        debitAccount,
        creditAccount: selectedCreditAccount,
        replenishmentAmount: targetAmt,
        voucherNoPreview: overrideVoucher?.voucherNo || 'PENDING-DRAFT',
        voucherStatus: overrideVoucher
          ? `${overrideVoucher.status} (${overrideVoucher.voucherNo})`
          : 'Draft Request — Requires Controller Approval',
        preparedBy: currentUser?.name || currentUser?.username || 'Branch Accountant',
        chequeNo: overrideVoucher?.chequeNo || chequeNo,
        remarks: overrideVoucher?.narration || remarks,
        linkedVoucher: overrideVoucher || null,
      });
      setNotice({ type: 'success', text: `Downloaded PDF handoff sheet: ${fileName}` });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || 'Unable to generate PDF handoff sheet.',
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 print:hidden"
      onClick={closeModal}
      role="dialog"
      aria-modal="true"
      aria-label="Petty Cash Imprest Replenishment"
    >
      <div
        className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Wallet className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight">
                Petty Cash Replenishment Vouchers
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Bundle unreplenished slips into a balanced voucher requiring controller approval before restoring the campus float.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isExportingPdf || !snapshot}
              onClick={() => void handleExportPdf()}
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isExportingPdf ? 'Exporting...' : 'PDF Handoff'}</span>
            </button>
            <button
              type="button"
              onClick={closeModal}
              aria-label="Close replenishment modal"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('request')}
              className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                activeTab === 'request'
                  ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              New Replenishment Request
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('approvals')}
              className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'approvals'
                  ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <span>Pending Controller Approvals</span>
              <span className="font-mono tabular-nums text-[11px] font-extrabold text-amber-700 dark:text-amber-300">
                ({allPendingVouchers.length})
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2 pb-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            {canApprove ? (
              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="w-3.5 h-3.5" />
                Controller approval enabled
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                <Lock className="w-3.5 h-3.5" />
                Submitter mode — controller approves posting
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
          {activeTab === 'request' && snapshot && (
            <>
              {/* Campus & Float Summary */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase block mb-1">
                    Campus
                  </label>
                  {campusScope.isBranchLocked ? (
                    <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span className="truncate">{snapshot.campusName}</span>
                    </div>
                  ) : (
                    <select
                      aria-label="Select campus for replenishment"
                      value={selectedCampusId}
                      onChange={(e) => setSelectedCampusId(e.target.value)}
                      className="w-full px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                    >
                      {authorizedCampuses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase">
                    Imprest Float
                  </div>
                  <div className="text-base font-black font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                    PKR {formatAccountingNumber(snapshot.floatAmount)}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase">
                    Current Safe Balance
                  </div>
                  <div
                    className={`text-base font-black font-mono tabular-nums mt-0.5 ${
                      snapshot.currentBalance <= 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : snapshot.remainingPct <= 35
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    PKR {formatAccountingNumber(snapshot.currentBalance)}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {snapshot.remainingPct}% remaining
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800">
                  <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 uppercase">
                    Selected to Replenish
                  </div>
                  <div className="text-base font-black font-mono tabular-nums text-indigo-900 dark:text-indigo-100 mt-0.5">
                    PKR {formatAccountingNumber(selectedTotal)}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                    {selectedSlips.length} of {snapshot.unreplenishedSlips.length} unreplenished slips
                  </div>
                </div>
              </div>

              {/* Voucher Controls */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Funding Source
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['CPV', 'BPV'] as const).map((src) => (
                      <button
                        key={src}
                        type="button"
                        onClick={() => setFundingSource(src)}
                        className={`py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                          fundingSource === src
                            ? 'bg-slate-900 dark:bg-indigo-600 text-white border-slate-900 dark:border-indigo-600'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {src === 'CPV' ? 'Cash (CPV)' : 'Bank (BPV)'}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Credit Account
                  </label>
                  <select
                    aria-label="Funding credit account"
                    value={creditAccountId}
                    onChange={(e) => setCreditAccountId(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  >
                    {fundingAccountOptions.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.code} — {acc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Voucher Date
                  </label>
                  <input
                    type="date"
                    value={voucherDate}
                    onChange={(e) => setVoucherDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    {fundingSource === 'BPV' ? 'Cheque / Ref #' : 'Remarks (Optional)'}
                  </label>
                  {fundingSource === 'BPV' ? (
                    <input
                      type="text"
                      value={chequeNo}
                      onChange={(e) => setChequeNo(e.target.value)}
                      placeholder="Cheque or transfer ref..."
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                    />
                  ) : (
                    <input
                      type="text"
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      placeholder="Optional note for controller..."
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                    />
                  )}
                </div>
              </div>

              {/* Balanced Journal Preview */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300 flex items-center justify-between">
                  <span>Balanced Double-Entry Preview ({fundingSource})</span>
                  <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    Dr = Cr = PKR {formatAccountingNumber(selectedTotal)}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700 text-xs">
                  <div className="px-3.5 py-2 flex items-center justify-between gap-2">
                    <span className="text-slate-700 dark:text-slate-300 truncate">
                      <strong className="text-slate-900 dark:text-white">DR</strong> {debitAccount.code} — {debitAccount.name}
                    </span>
                    <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white shrink-0">
                      {formatAccountingNumber(selectedTotal)}
                    </span>
                  </div>
                  <div className="px-3.5 py-2 flex items-center justify-between gap-2">
                    <span className="text-slate-700 dark:text-slate-300 truncate">
                      <strong className="text-slate-900 dark:text-white">CR</strong> {selectedCreditAccount?.code} — {selectedCreditAccount?.name}
                    </span>
                    <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white shrink-0">
                      {formatAccountingNumber(selectedTotal)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Unreplenished Slips Selection Table */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    value={slipSearch}
                    onChange={(e) => setSlipSearch(e.target.value)}
                    placeholder="Filter slips by TR #, category, payee..."
                    aria-label="Filter unreplenished petty cash slips"
                    className="flex-1 min-w-[200px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                    {floatShortage > 0 && snapshot.unreplenishedSlips.length > 0 && (
                      <button
                        type="button"
                        data-testid="match-float-shortage-btn"
                        onClick={selectOldestToMatchShortage}
                        className="px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 cursor-pointer"
                        title="Auto-select oldest slips up to current float shortage"
                      >
                        Match Shortage ({formatAccountingNumber(floatShortage)})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedSlipIds(filteredUnreplenishedSlips.map((s) => s.id))}
                      className="px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Select Visible
                    </button>
                    {selectedSlipIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedSlipIds([])}
                        className="px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <div className="max-h-64 overflow-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="py-2 px-3 w-10">
                          <button
                            type="button"
                            onClick={toggleAllSlips}
                            aria-label="Toggle select all unreplenished slips"
                            className="cursor-pointer"
                          >
                            {allSelected ? (
                              <CheckSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                        </th>
                        <th className="py-2 px-3">Date</th>
                        <th className="py-2 px-3">TR / Slip</th>
                        <th className="py-2 px-3">Category</th>
                        <th className="py-2 px-3">Description / Payee</th>
                        <th className="py-2 px-3 text-right">Amount (PKR)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredUnreplenishedSlips.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-500 dark:text-slate-400">
                            {snapshot.unreplenishedSlips.length === 0
                              ? 'No unreplenished petty cash slips remaining for this campus.'
                              : 'No slips match your filter query.'}
                          </td>
                        </tr>
                      ) : (
                        filteredUnreplenishedSlips.map((s) => {
                          const checked = selectedSlipIds.includes(s.id);
                          return (
                            <tr
                              key={s.id}
                              onClick={() => toggleOneSlip(s.id)}
                              className={`cursor-pointer transition-colors ${
                                checked
                                  ? 'bg-indigo-50/70 dark:bg-indigo-950/35'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <td className="py-2 px-3">
                                {checked ? (
                                  <CheckSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                                ) : (
                                  <Square className="w-4 h-4 text-slate-400" />
                                )}
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {s.date || '-'}
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                {s.trNo ? `TR-${s.trNo}` : s.voucherNo || s.id}
                              </td>
                              <td className="py-2 px-3 text-slate-700 dark:text-slate-300">
                                {s.category || '-'}
                              </td>
                              <td className="py-2 px-3 text-slate-800 dark:text-slate-200 max-w-[260px] truncate">
                                {s.narration || s.payee || '-'}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                {formatAccountingNumber(Number(s.amount) || 0)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {activeTab === 'approvals' && (
            <div className="space-y-3">
              {canApprove && allPendingVouchers.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center gap-2">
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
                    Controller Approval Note:
                  </label>
                  <input
                    type="text"
                    value={approvalNotes}
                    onChange={(e) => setApprovalNotes(e.target.value)}
                    placeholder="Optional note recorded on approved or rejected vouchers..."
                    className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {allPendingVouchers.length === 0 ? (
                <div className="py-12 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
                  No petty cash replenishment vouchers are awaiting controller approval right now.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {allPendingVouchers.map(({ voucher, campusName, campusCode }) => {
                    const amount = Math.round(
                      Number(voucher.totalDebit) || Number(voucher.totalCredit) || 0
                    );
                    const slipCount =
                      Number((voucher as any).metadata?.coveredSlipCount) ||
                      extractReplenishmentSlipIds(voucher).length;

                    return (
                      <div
                        key={voucher.id}
                        className="p-4 rounded-xl bg-white dark:bg-slate-800/50 border border-amber-200 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono font-extrabold text-indigo-700 dark:text-indigo-300">
                              {voucher.voucherNo}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="font-bold text-slate-900 dark:text-white">
                              {campusName} ({campusCode})
                            </span>
                            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-bold text-[11px]">
                              <Clock className="w-3.5 h-3.5" />
                              Pending Controller Approval
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                            {voucher.narration}
                          </p>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {voucher.date} · {voucher.voucherType} · {slipCount} slips · Prepared by{' '}
                            {voucher.preparedBy || 'Branch Accountant'}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <div className="text-right mr-2">
                            <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                              Amount
                            </div>
                            <div className="text-sm font-black font-mono tabular-nums text-slate-900 dark:text-white">
                              PKR {formatAccountingNumber(amount)}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isExportingPdf}
                            onClick={() => void handleExportPdf(voucher)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>

                          {canApprove ? (
                            <>
                              <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => void handleRejectVoucher(voucher)}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1 cursor-pointer disabled:opacity-40"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                              <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => void handleApproveVoucher(voucher)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Approve &amp; Restore Float</span>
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
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {activeTab === 'request' && (
          <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              Voucher posts as <strong>Pending</strong> until approved by a Finance Controller.{' '}
              <span className="text-[11px] text-slate-400 font-mono">Ctrl+Enter to submit · Esc to close</span>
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
                disabled={isSubmitting || selectedSlips.length === 0 || selectedTotal <= 0}
                onClick={() => void handleSubmitRequest()}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:pointer-events-none text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {isSubmitting ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {isSubmitting
                    ? 'Submitting...'
                    : `Submit Replenishment (PKR ${formatAccountingNumber(selectedTotal)})`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
