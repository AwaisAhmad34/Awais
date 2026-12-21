import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Calculator,
  Check,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  Link2Off,
  Loader2,
  Search,
  StickyNote,
  Unlink,
  X,
} from 'lucide-react';
import type { Transaction } from '../core/aplusEngine';
import { fetchCashReconciliationsFromCloud } from '../services/firebaseSync';
import {
  type CertifiedCashCountRecord,
  getStoredCashReconciliations,
  subscribeCashReconciliationEvents,
} from './PhysicalCashReconciliation';
import {
  type AccountantNoteCategory,
  type AccountantNotePriority,
  type AccountantQuickNote,
  type CashCountCrossLinkStatusFilter,
  QUICK_NOTE_CATEGORY_META,
  QUICK_NOTE_PRIORITY_META,
  type VoucherCrossLinkStatusFilter,
  filterLinkableCashCounts,
  filterLinkableVouchers,
  findNotesLinkedToCashCount,
  findNotesLinkedToVoucher,
  normalizeQuickNotePriority,
  resolveLinkedCashCountForNote,
  resolveLinkedVoucherForNote,
} from '../utils/accountantQuickNotes';
import { formatAccountingNumber } from '../utils/accountingFormat';

export interface QuickNoteCrossLinkDraftContext {
  mode: 'draft' | 'note';
  note?: AccountantQuickNote;
  text: string;
  category: AccountantNoteCategory;
  priority: AccountantNotePriority;
  campusId: string;
  campusName: string;
  voucherId?: string;
  voucherRef?: string;
  cashCountCertNo?: string;
  amount?: number;
}

export interface CrossLinkSavePayload {
  voucherId?: string;
  voucherRef?: string;
  cashCountCertNo?: string;
  amount?: number;
}

interface QuickNoteCrossLinkModalProps {
  isOpen: boolean;
  context: QuickNoteCrossLinkDraftContext | null;
  notes: AccountantQuickNote[];
  transactions: Transaction[];
  campuses: Array<{ id: string; name: string; code?: string }>;
  canAccessAllCampuses: boolean;
  onClose: () => void;
  onSaveLinks: (payload: CrossLinkSavePayload) => Promise<void> | void;
  onInspectVoucher?: (voucher: Transaction) => void;
  onOpenCashCount?: (certificateNo: string, campusId: string) => void;
  onNavigateToCashModule?: () => void;
  onSelectRelatedNote?: (note: AccountantQuickNote) => void;
}

type DirectoryTab = 'vouchers' | 'cash_counts';

export const QuickNoteCrossLinkModal: React.FC<QuickNoteCrossLinkModalProps> = ({
  isOpen,
  context,
  notes,
  transactions,
  campuses,
  canAccessAllCampuses,
  onClose,
  onSaveLinks,
  onInspectVoucher,
  onOpenCashCount,
  onNavigateToCashModule,
  onSelectRelatedNote,
}) => {
  const [activeTab, setActiveTab] = useState<DirectoryTab>('vouchers');
  const [searchQuery, setSearchQuery] = useState('');
  const [campusFilter, setCampusFilter] = useState<string>('all');
  const [voucherStatusFilter, setVoucherStatusFilter] =
    useState<VoucherCrossLinkStatusFilter>('all');
  const [cashStatusFilter, setCashStatusFilter] =
    useState<CashCountCrossLinkStatusFilter>('all');

  // Pending selection state inside modal
  const [pendingVoucherId, setPendingVoucherId] = useState<string | undefined>(undefined);
  const [pendingVoucherRef, setPendingVoucherRef] = useState<string | undefined>(undefined);
  const [pendingCashCertNo, setPendingCashCertNo] = useState<string | undefined>(undefined);
  const [pendingAmount, setPendingAmount] = useState<number | undefined>(undefined);
  const [syncAmountOnSelect, setSyncAmountOnSelect] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState(false);

  // Physical Cash Count Records (localStorage + Cloud Firestore)
  const [cashRecords, setCashRecords] = useState<CertifiedCashCountRecord[]>(() =>
    getStoredCashReconciliations()
  );
  const [isLoadingCashCloud, setIsLoadingCashCloud] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Hydrate modal working state whenever target context changes or opens
  useEffect(() => {
    if (!isOpen || !context) return;

    const initialRef = String(context.voucherRef || '').trim();
    const isLegacyCashRefOnly =
      !context.voucherId && initialRef.toUpperCase().startsWith('CSH-');

    setPendingVoucherId(context.voucherId);
    setPendingVoucherRef(isLegacyCashRefOnly ? undefined : initialRef || undefined);
    setPendingCashCertNo(
      context.cashCountCertNo || (isLegacyCashRefOnly ? initialRef : undefined)
    );
    setPendingAmount(context.amount);
    setSyncAmountOnSelect(context.amount === undefined);
    setSearchQuery('');
    setVoucherStatusFilter('all');
    setCashStatusFilter('all');
    setCampusFilter(
      context.campusId && context.campusId !== 'all' ? context.campusId : 'all'
    );

    const preferCashTab =
      context.category === 'reconciliation' ||
      Boolean(context.cashCountCertNo) ||
      isLegacyCashRefOnly;
    setActiveTab(preferCashTab ? 'cash_counts' : 'vouchers');

    const timer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
    return () => clearTimeout(timer);
  }, [isOpen, context]);

  // Sync physical cash reconciliations from local storage, event bus, and Firestore cloud
  useEffect(() => {
    if (!isOpen) return;

    setCashRecords(getStoredCashReconciliations());
    const unsub = subscribeCashReconciliationEvents((nextRecords) => {
      if (Array.isArray(nextRecords)) {
        setCashRecords(nextRecords);
      }
    });

    let cancelled = false;
    setIsLoadingCashCloud(true);
    fetchCashReconciliationsFromCloud()
      .then((cloudList) => {
        if (cancelled || !Array.isArray(cloudList) || cloudList.length === 0) return;
        setCashRecords((prev) => {
          const map = new Map<string, CertifiedCashCountRecord>();
          prev.forEach((r) => {
            if (r?.id) map.set(r.id, r);
          });
          cloudList.forEach((r: any) => {
            if (r?.id) {
              map.set(r.id, r as CertifiedCashCountRecord);
            }
          });
          return Array.from(map.values()).sort((a, b) => {
            const tA = Date.parse(a.createdAt || a.date || '') || 0;
            const tB = Date.parse(b.createdAt || b.date || '') || 0;
            return tB - tA;
          });
        });
      })
      .finally(() => {
        if (!cancelled) setIsLoadingCashCloud(false);
      });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [isOpen]);

  // Resolve currently linked Voucher & Cash Count record from directories
  const linkedVoucher = useMemo(
    () =>
      pendingVoucherId || pendingVoucherRef
        ? resolveLinkedVoucherForNote(
            {
              voucherId: pendingVoucherId,
              voucherRef: pendingVoucherRef,
              campusId: context?.campusId || 'all',
            },
            transactions
          )
        : null,
    [pendingVoucherId, pendingVoucherRef, context?.campusId, transactions]
  );

  const linkedCashCount = useMemo(
    () =>
      pendingCashCertNo
        ? resolveLinkedCashCountForNote(
            {
              cashCountCertNo: pendingCashCertNo,
              voucherRef: undefined,
              campusId: context?.campusId || 'all',
            },
            cashRecords
          )
        : null,
    [pendingCashCertNo, context?.campusId, cashRecords]
  );

  const campusNameMap = useMemo(() => {
    const map = new Map<string, string>();
    (campuses || []).forEach((c) => {
      map.set(c.id, c.code ? `${c.name} (${c.code})` : c.name);
    });
    return map;
  }, [campuses]);

  const filteredVouchers = useMemo(
    () =>
      filterLinkableVouchers({
        transactions,
        campusId: campusFilter,
        statusFilter: voucherStatusFilter,
        searchQuery: activeTab === 'vouchers' ? searchQuery : '',
      }),
    [transactions, campusFilter, voucherStatusFilter, activeTab, searchQuery]
  );

  const filteredCashCounts = useMemo(
    () =>
      filterLinkableCashCounts({
        records: cashRecords,
        campusId: campusFilter,
        statusFilter: cashStatusFilter,
        searchQuery: activeTab === 'cash_counts' ? searchQuery : '',
      }),
    [cashRecords, campusFilter, cashStatusFilter, activeTab, searchQuery]
  );

  // Sibling notes connected to the selected voucher or cash count certificate
  const siblingVoucherNotes = useMemo(() => {
    if (!linkedVoucher && !pendingVoucherId && !pendingVoucherRef) return [];
    return findNotesLinkedToVoucher(
      notes,
      {
        id: linkedVoucher?.id || pendingVoucherId || '',
        voucherNo: linkedVoucher?.voucherNo || pendingVoucherRef || '',
        campusId: linkedVoucher?.campusId || context?.campusId,
      },
      context?.note?.id
    );
  }, [notes, linkedVoucher, pendingVoucherId, pendingVoucherRef, context?.campusId, context?.note?.id]);

  const siblingCashNotes = useMemo(() => {
    if (!pendingCashCertNo) return [];
    return findNotesLinkedToCashCount(notes, pendingCashCertNo, context?.note?.id);
  }, [notes, pendingCashCertNo, context?.note?.id]);

  const combinedSiblingNotes = useMemo(() => {
    const map = new Map<string, AccountantQuickNote>();
    siblingVoucherNotes.forEach((n) => map.set(n.id, n));
    siblingCashNotes.forEach((n) => map.set(n.id, n));
    return Array.from(map.values());
  }, [siblingVoucherNotes, siblingCashNotes]);

  if (!isOpen || !context) return null;

  const pMeta =
    QUICK_NOTE_PRIORITY_META[normalizeQuickNotePriority(context.priority)];
  const cMeta = QUICK_NOTE_CATEGORY_META[context.category];

  const handleToggleVoucherLink = (tx: Transaction) => {
    const isSame = pendingVoucherId === tx.id;
    if (isSame) {
      setPendingVoucherId(undefined);
      setPendingVoucherRef(undefined);
      return;
    }
    setPendingVoucherId(tx.id);
    setPendingVoucherRef(tx.voucherNo);
    const txAmount = Number(tx.totalDebit || tx.totalCredit || 0);
    if (syncAmountOnSelect && txAmount > 0) {
      setPendingAmount(txAmount);
    }
  };

  const handleToggleCashCountLink = (rec: CertifiedCashCountRecord) => {
    const isSame =
      pendingCashCertNo &&
      pendingCashCertNo.toLowerCase() === rec.certificateNo.toLowerCase();
    if (isSame) {
      setPendingCashCertNo(undefined);
      return;
    }
    setPendingCashCertNo(rec.certificateNo);
    const recAmount = Math.abs(Math.round(Number(rec.varianceAmount) || 0));
    const fallbackTotal = Math.round(Number(rec.adjustedPhysicalTotal || rec.physicalCurrencyTotal) || 0);
    if (syncAmountOnSelect) {
      if (recAmount > 0) setPendingAmount(recAmount);
      else if (fallbackTotal > 0) setPendingAmount(fallbackTotal);
    }
  };

  const handleClearAllLinks = () => {
    setPendingVoucherId(undefined);
    setPendingVoucherRef(undefined);
    setPendingCashCertNo(undefined);
  };

  const handleCommit = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const effectiveRef =
        pendingVoucherRef ||
        linkedVoucher?.voucherNo ||
        pendingCashCertNo ||
        undefined;
      await onSaveLinks({
        voucherId: pendingVoucherId,
        voucherRef: effectiveRef,
        cashCountCertNo: pendingCashCertNo,
        amount: pendingAmount,
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const hasAnyLink = Boolean(pendingVoucherId || pendingVoucherRef || pendingCashCertNo);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-note-crosslink-title"
      data-testid="quick-note-crosslink-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/60 backdrop-blur-xs print:hidden"
    >
      <div className="w-full max-w-5xl max-h-[92vh] bg-white dark:bg-slate-900 rounded-2xl border border-[#E8ECF4] dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden text-slate-800 dark:text-slate-100">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-[#E8ECF4] dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <h3
                id="quick-note-crosslink-title"
                className="text-base font-bold text-slate-900 dark:text-white tracking-tight truncate"
              >
                Cross-Link Daily Note to Vouchers &amp; Cash Reconciliations
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              <span className={`font-semibold ${cMeta.accentTextClass}`}>{cMeta.label}</span>
              <span aria-hidden="true">·</span>
              <span className={`inline-flex items-center gap-1 font-semibold ${pMeta.tagTextClass}`}>
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-[2px] shrink-0 ${pMeta.swatchClass}`}
                />
                <span>{pMeta.label} Priority</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>{context.campusName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {context.mode === 'note' ? 'Saved Note' : 'Active Composer Draft'}
              </span>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-200 line-clamp-2 pt-0.5">
              {context.text.trim()
                ? context.text
                : 'New note draft — attach a canonical Voucher ID and/or a Certified Physical Cash Count record.'}
            </p>
          </div>

          <button
            type="button"
            data-testid="crosslink-modal-close-btn"
            onClick={onClose}
            aria-label="Close Cross-Linking Modal"
            className="w-8 h-8 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Active Connections Summary Bar (Dual Voucher ID + Cash Count Cert Slots) */}
        <div className="px-5 py-3.5 border-b border-[#E8ECF4] dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Slot 1: Linked GL Voucher */}
          <div
            data-testid="crosslink-slot-voucher"
            className="rounded-xl border border-[#E8ECF4] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/70 px-3.5 py-2.5 flex items-center justify-between gap-3"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Linked GL Voucher ID
              </div>
              {linkedVoucher ? (
                <>
                  <div className="text-xs font-bold text-slate-900 dark:text-white font-mono tabular-nums truncate">
                    #{linkedVoucher.voucherNo} · ID {linkedVoucher.id}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate font-mono tabular-nums">
                    {linkedVoucher.voucherType} · {linkedVoucher.status || 'Posted'} · PKR{' '}
                    {formatAccountingNumber(
                      Number(linkedVoucher.totalDebit || linkedVoucher.totalCredit || 0)
                    )}
                  </div>
                </>
              ) : pendingVoucherId || pendingVoucherRef ? (
                <>
                  <div className="text-xs font-bold text-amber-700 dark:text-amber-300 font-mono tabular-nums truncate">
                    Ref {pendingVoucherRef || pendingVoucherId}
                    {pendingVoucherId ? ` · ID ${pendingVoucherId}` : ''}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Reference recorded (select matching voucher below to verify)
                  </div>
                </>
              ) : (
                <div className="text-xs text-slate-400 dark:text-slate-500">
                  No voucher ID connected yet
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {linkedVoucher && onInspectVoucher && (
                <button
                  type="button"
                  data-testid="crosslink-inspect-linked-voucher-btn"
                  onClick={() => onInspectVoucher(linkedVoucher)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Inspect</span>
                </button>
              )}
              {(pendingVoucherId || pendingVoucherRef) && (
                <button
                  type="button"
                  data-testid="crosslink-unlink-voucher-btn"
                  onClick={() => {
                    setPendingVoucherId(undefined);
                    setPendingVoucherRef(undefined);
                  }}
                  aria-label="Unlink voucher"
                  title="Remove voucher link"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Unlink className="w-3 h-3" />
                  <span>Unlink</span>
                </button>
              )}
            </div>
          </div>

          {/* Slot 2: Linked Physical Cash Reconciliation */}
          <div
            data-testid="crosslink-slot-cash"
            className="rounded-xl border border-[#E8ECF4] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/70 px-3.5 py-2.5 flex items-center justify-between gap-3"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Linked Physical Cash Reconciliation
              </div>
              {linkedCashCount ? (
                <>
                  <div className="text-xs font-bold text-slate-900 dark:text-white font-mono tabular-nums truncate">
                    {linkedCashCount.certificateNo} · {linkedCashCount.status}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate font-mono tabular-nums">
                    {linkedCashCount.date || 'Certified'} ·{' '}
                    {linkedCashCount.status === 'Balanced'
                      ? `Safe PKR ${formatAccountingNumber(
                          linkedCashCount.adjustedPhysicalTotal ||
                            linkedCashCount.physicalCurrencyTotal ||
                            0
                        )}`
                      : `Variance PKR ${formatAccountingNumber(
                          Math.abs(linkedCashCount.varianceAmount || 0)
                        )}`}
                  </div>
                </>
              ) : pendingCashCertNo ? (
                <>
                  <div className="text-xs font-bold text-indigo-700 dark:text-indigo-300 font-mono tabular-nums truncate">
                    {pendingCashCertNo}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Certificate tag attached (select matching record below if synced)
                  </div>
                </>
              ) : (
                <div className="text-xs text-slate-400 dark:text-slate-500">
                  No physical cash count linked yet
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {pendingCashCertNo && onOpenCashCount && (
                <button
                  type="button"
                  data-testid="crosslink-open-linked-cash-btn"
                  onClick={() =>
                    onOpenCashCount(
                      pendingCashCertNo,
                      linkedCashCount?.campusId || context.campusId
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Calculator className="w-3 h-3" />
                  <span>Open Count</span>
                </button>
              )}
              {pendingCashCertNo && (
                <button
                  type="button"
                  data-testid="crosslink-unlink-cash-btn"
                  onClick={() => setPendingCashCertNo(undefined)}
                  aria-label="Unlink physical cash count"
                  title="Remove cash reconciliation link"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Unlink className="w-3 h-3" />
                  <span>Unlink</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Directory Switcher + Search + Filters Toolbar */}
        <div className="px-5 py-3 border-b border-[#E8ECF4] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Directory Segmented Tabs */}
            <div
              role="tablist"
              aria-label="Record directory selector"
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/75 dark:bg-slate-800"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'vouchers'}
                data-testid="crosslink-tab-vouchers"
                onClick={() => setActiveTab('vouchers')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 font-mono tabular-nums ${
                  activeTab === 'vouchers'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>GL Vouchers ({filteredVouchers.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'cash_counts'}
                data-testid="crosslink-tab-cash-counts"
                onClick={() => setActiveTab('cash_counts')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 font-mono tabular-nums ${
                  activeTab === 'cash_counts'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Calculator className="w-3.5 h-3.5" />
                <span>Physical Cash Counts ({filteredCashCounts.length})</span>
                {isLoadingCashCloud && <Loader2 className="w-3 h-3 animate-spin" />}
              </button>
            </div>

            {/* Campus Filter */}
            {campuses.length > 0 && (
              <div className="flex items-center gap-2">
                <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <select
                  data-testid="crosslink-campus-select"
                  aria-label="Filter directory by campus"
                  value={campusFilter}
                  onChange={(e) => setCampusFilter(e.target.value)}
                  className="rounded-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500 cursor-pointer"
                >
                  {(canAccessAllCampuses || campuses.length > 1) && (
                    <option value="all">All Authorized Campuses</option>
                  )}
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code ? `${c.code} · ` : ''}
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Search & Status Filter Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                data-testid="crosslink-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  activeTab === 'vouchers'
                    ? 'Search voucher #, ID, cheque #, narration, or PKR amount...'
                    : 'Search CSH- certificate #, custodian, safe book, date, or variance...'
                }
                aria-label="Search records to cross-link"
                className="w-full pl-8 pr-8 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-hidden focus:border-indigo-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear directory search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {activeTab === 'vouchers' ? (
              <div
                role="group"
                aria-label="Filter vouchers by approval status"
                className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800"
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'pending', label: 'Pending' },
                    { id: 'approved', label: 'Approved' },
                    { id: 'rejected', label: 'Rejected' },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    data-testid={`crosslink-voucher-status-${st.id}`}
                    onClick={() => setVoucherStatusFilter(st.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      voucherStatusFilter === st.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            ) : (
              <div
                role="group"
                aria-label="Filter physical cash counts by status"
                className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800"
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'variances', label: 'Variances' },
                    { id: 'Shortage', label: 'Shortage' },
                    { id: 'Overage', label: 'Overage' },
                    { id: 'Balanced', label: 'Balanced' },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    data-testid={`crosslink-cash-status-${st.id}`}
                    onClick={() => setCashStatusFilter(st.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      cashStatusFilter === st.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Directory Listing Area */}
        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#E8ECF4] dark:divide-slate-800">
          {activeTab === 'vouchers' ? (
            filteredVouchers.length === 0 ? (
              <div className="px-6 py-12 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No matching vouchers found
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Adjust the campus selector, approval status filter, or search keywords to locate the GL voucher ID you want to link.
                </p>
              </div>
            ) : (
              filteredVouchers.slice(0, 80).map((tx) => {
                const isSelected = pendingVoucherId === tx.id;
                const amount = Number(tx.totalDebit || tx.totalCredit || 0);
                const campusLabel =
                  campusNameMap.get(tx.campusId || '') || tx.campusId || 'Campus';
                const statusLower = String(tx.status || 'Posted').toLowerCase();
                const statusTone = statusLower.includes('reject')
                  ? 'text-rose-600 dark:text-rose-400'
                  : statusLower.includes('pending')
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400';

                return (
                  <div
                    key={tx.id}
                    data-testid={`crosslink-voucher-row-${tx.id}`}
                    className={`px-5 py-3 flex items-center justify-between gap-4 transition-colors ${
                      isSelected
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                          #{tx.voucherNo}
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                          ID: {tx.id}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-slate-600 dark:text-slate-300">
                          {tx.voucherType}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-semibold ${statusTone}`}>
                          {tx.status || 'Posted'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {tx.date}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-500 dark:text-slate-400 truncate max-w-[14rem]">
                          {campusLabel}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-200 truncate">
                        {tx.narration || 'No narration entered'}
                        {tx.chequeNo ? ` · Chq ${tx.chequeNo}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          PKR {formatAccountingNumber(amount)}
                        </div>
                      </div>

                      {onInspectVoucher && (
                        <button
                          type="button"
                          onClick={() => onInspectVoucher(tx)}
                          title={`Inspect voucher #${tx.voucherNo}`}
                          aria-label={`Inspect voucher ${tx.voucherNo}`}
                          className="p-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        data-testid={`crosslink-select-voucher-${tx.id}`}
                        onClick={() => handleToggleVoucherLink(tx)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          isSelected
                            ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                            : 'border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-indigo-500 hover:text-indigo-600 dark:hover:text-indigo-400'
                        }`}
                      >
                        {isSelected ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Linked</span>
                          </>
                        ) : (
                          <>
                            <Link2 className="w-3.5 h-3.5" />
                            <span>Link Voucher</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })
            )
          ) : filteredCashCounts.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                {cashRecords.length === 0
                  ? 'No certified physical cash reconciliations recorded yet'
                  : 'No matching cash reconciliation records found'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {cashRecords.length === 0
                  ? 'Certify a denomination cash count in Physical Cash Reconciliation to cross-link safe variances or audit certificates directly to daily notes.'
                  : 'Try broadening your campus filter, reconciliation status tab, or search keywords.'}
              </p>
              {cashRecords.length === 0 && onNavigateToCashModule && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateToCashModule();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span>Go to Physical Cash Reconciliation</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : (
            filteredCashCounts.map((rec) => {
              const isSelected =
                Boolean(pendingCashCertNo) &&
                pendingCashCertNo!.toLowerCase() === rec.certificateNo.toLowerCase();
              const absVariance = Math.abs(Math.round(Number(rec.varianceAmount) || 0));
              const statusTone =
                rec.status === 'Balanced'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : rec.status === 'Shortage'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-amber-600 dark:text-amber-400';

              return (
                <div
                  key={rec.id}
                  data-testid={`crosslink-cash-row-${rec.certificateNo}`}
                  className={`px-5 py-3 flex items-center justify-between gap-4 transition-colors ${
                    isSelected
                      ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                        {rec.certificateNo}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={`inline-flex items-center gap-1 font-semibold ${statusTone}`}>
                        {rec.status === 'Balanced' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : (
                          <AlertTriangle className="w-3 h-3" />
                        )}
                        <span>{rec.status}</span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {rec.date}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-600 dark:text-slate-300">
                        {rec.targetBookLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-500 dark:text-slate-400 truncate max-w-[12rem]">
                        {rec.campusName}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 truncate font-mono tabular-nums">
                      Physical Safe: PKR {formatAccountingNumber(rec.adjustedPhysicalTotal || rec.physicalCurrencyTotal || 0)}
                      {' · '}
                      Ledger Book: PKR {formatAccountingNumber(rec.systemLedgerBalance || 0)}
                      {rec.custodianName ? ` · Custodian: ${rec.custodianName}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="text-right font-mono tabular-nums">
                      <div className={`text-xs font-bold ${statusTone}`}>
                        {rec.status === 'Balanced'
                          ? 'PKR 0.00 var'
                          : `${rec.status === 'Shortage' ? '-' : '+'}PKR ${formatAccountingNumber(absVariance)}`}
                      </div>
                    </div>

                    {onOpenCashCount && (
                      <button
                        type="button"
                        onClick={() => onOpenCashCount(rec.certificateNo, rec.campusId)}
                        title={`Load ${rec.certificateNo} in Cash Reconciliation`}
                        aria-label={`Open cash count ${rec.certificateNo}`}
                        className="p-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid={`crosslink-select-cash-${rec.certificateNo}`}
                      onClick={() => handleToggleCashCountLink(rec)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        isSelected
                          ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                          : 'border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-indigo-500 hover:text-indigo-600 dark:hover:text-indigo-400'
                      }`}
                    >
                      {isSelected ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Linked</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="w-3.5 h-3.5" />
                          <span>Link Cash Count</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Sibling Connected Notes Section (only rendered when related notes exist) */}
        {combinedSiblingNotes.length > 0 && (
          <div
            data-testid="crosslink-sibling-notes"
            className="px-5 py-2.5 border-t border-[#E8ECF4] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-1.5"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <StickyNote className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                Other Accountant Notes Linked to Selected Record ({combinedSiblingNotes.length})
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {combinedSiblingNotes.slice(0, 4).map((sib) => {
                const sibPriority =
                  QUICK_NOTE_PRIORITY_META[normalizeQuickNotePriority(sib.priority)];
                return (
                  <button
                    key={sib.id}
                    type="button"
                    onClick={() => onSelectRelatedNote?.(sib)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition-colors cursor-pointer max-w-xs"
                  >
                    <span
                      aria-hidden="true"
                      className={`w-1.5 h-1.5 rounded-[2px] shrink-0 ${sibPriority.swatchClass}`}
                    />
                    <span className="truncate">{sib.text}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Modal Action Footer */}
        <div className="px-5 py-3.5 border-t border-[#E8ECF4] dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid="crosslink-sync-amount-checkbox"
              checked={syncAmountOnSelect}
              onChange={(e) => setSyncAmountOnSelect(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>Auto-sync PKR amount from newly selected record</span>
            {pendingAmount !== undefined && (
              <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-100">
                (PKR {formatAccountingNumber(pendingAmount)})
              </span>
            )}
          </label>

          <div className="flex items-center gap-2 shrink-0">
            {hasAnyLink && (
              <button
                type="button"
                data-testid="crosslink-clear-all-btn"
                onClick={handleClearAllLinks}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Link2Off className="w-3.5 h-3.5" />
                <span>Clear Links</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="crosslink-save-btn"
              onClick={handleCommit}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg aurora-sidebar-active text-white text-xs font-semibold disabled:opacity-50 transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <Check className="w-3.5 h-3.5" />
              <span>
                {context.mode === 'note' ? 'Save Cross-Links' : 'Apply Links to Draft'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default QuickNoteCrossLinkModal;
