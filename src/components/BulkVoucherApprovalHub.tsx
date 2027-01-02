import React, { useState, useMemo } from 'react';
import {
  CheckSquare,
  Square,
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  Building2,
  Filter,
  Calendar,
  ChevronDown,
  ChevronUp,
  CloudCheck,
  AlertCircle,
  FileText,
  Printer,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  RefreshCw,
  X,
  History,
  Trash2,
  FileSpreadsheet,
  Pencil,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
} from 'lucide-react';
import {
  useAccounting,
  Transaction,
  Campus,
} from '../core/aplusEngine';
import {
  syncVoucher,
  autoSaveMasterState,
  triggerInstantCloudSyncAndLoad,
  subscribeCloudSync,
  type CloudSyncStats,
} from '../services/firebaseSync';
import { PettyCashAccountFilter } from './PettyCashAccountFilter';
import { CampusReportBrandingButton } from './CampusReportBrandingModal';
import {
  CAMPUS_REPORT_BRANDING_EVENT,
  resolveEffectiveCampusReportBranding,
} from '../utils/campusReportBranding';
import {
  buildVoucherLedgerStyledPayload,
  downloadStyledInstitutionalExcel,
  downloadStyledInstitutionalPdf,
  extractVoucherAccountOptions,
  filterTransactionsBySelectedAccounts,
} from '../utils/styledInstitutionalExport';
import {
  getRecentVoucherSearches,
  saveRecentVoucherSearch,
  deleteRecentVoucherSearch,
  clearAllRecentVoucherSearches,
  RecentVoucherSearch,
} from '../services/recentSearchesIndexedDb';
import { VoucherDetailModal } from './VoucherDetailModal';
import { VoucherEditModal } from './VoucherEditModal';
import { matchesLedgerSearch } from '../utils/ledgerSearch';
import { useTenantAuth } from '../context/TenantAuthContext';
import {
  LedgerSortKey,
  LedgerSortState,
  nextLedgerSortState,
  sortLedgerTransactions,
} from '../utils/ledgerSort';
import { LedgerRowDetailPanel } from './LedgerRowDetailPanel';
import { doesRecordMatchCampus } from '../utils/campusBinding';
import { LedgerExportToolbarButton } from './LedgerExportToolbarButton';
import { resolveOrganizationBrand } from '../utils/organizationBrand';
import {
  LEDGER_SEARCH_EVENT,
  buildVoucherQuickNotePrefill,
  consumePendingLedgerSearch,
  dispatchOpenQuickNotesWithPrefill,
} from '../utils/accountantQuickNotes';
import {
  evaluateVoucherApprovalAuthorization,
  subscribeApprovalMatrixConfig,
  type ApprovalMatrixConfig,
  type EvaluationResult,
  type VoucherTypeCode,
} from '../services/approvalMatrixService';
import { ShieldAlert } from 'lucide-react';

interface BulkVoucherApprovalHubProps {
  onNavigate?: (tab: string) => void;
  embedded?: boolean;
}

export const BulkVoucherApprovalHub: React.FC<BulkVoucherApprovalHubProps> = ({
  onNavigate,
  embedded = false,
}) => {
  const {
    transactions,
    campuses,
    currentCampusId,
    setCurrentCampusId,
    currentUser,
    isSuperAdmin,
    updateVoucherStatus,
    logActivity,
    exportSystemState,
    orgSettings,
  } = useAccounting();

  const {
    isSuperAdmin: isTenantSuperAdmin,
    isClientOwner,
    authorizedCampuses,
    activeCampusId,
  } = useTenantAuth();

  const canSwitchCampuses = isSuperAdmin || isTenantSuperAdmin || isClientOwner;

  const scopedCampuses = useMemo(
    () => (authorizedCampuses.length > 0 ? authorizedCampuses : campuses || []),
    [authorizedCampuses, campuses]
  );

  const authorizedCampusIdSet = useMemo(
    () => new Set(scopedCampuses.map((c) => c.id)),
    [scopedCampuses]
  );

  // Active status queue tab
  const [activeQueue, setActiveQueue] = useState<'Pending' | 'Approved' | 'Rejected' | 'ALL'>('Pending');

  const resolveBranchCampusId = useMemo(() => {
    if (canSwitchCampuses) return null;
    const raw =
      currentUser?.campusId && currentUser.campusId !== 'all'
        ? currentUser.campusId
        : Array.isArray((currentUser as any)?.permittedCampusIds)
        ? (currentUser as any).permittedCampusIds.find((x: string) => x && x !== 'all')
        : null;
    if (!raw) return null;
    const matched = (campuses || []).find(
      (c) =>
        c.id === raw ||
        (c.code && String(c.code).toLowerCase() === String(raw).toLowerCase())
    );
    return matched?.id || raw;
  }, [canSwitchCampuses, currentUser, campuses]);

  // Filters
  const [selectedCampus, setSelectedCampus] = useState<string>(() => {
    if (!canSwitchCampuses && resolveBranchCampusId) {
      return resolveBranchCampusId;
    }
    return currentCampusId || activeCampusId || 'all';
  });

  React.useEffect(() => {
    if (!canSwitchCampuses && resolveBranchCampusId) {
      setSelectedCampus(resolveBranchCampusId);
    } else if (canSwitchCampuses && currentCampusId) {
      setSelectedCampus(currentCampusId);
    }
  }, [canSwitchCampuses, resolveBranchCampusId, currentCampusId]);

  const lockedCampusObj = useMemo(() => {
    if (canSwitchCampuses) return null;
    const matchId = resolveBranchCampusId || selectedCampus;
    return (
      scopedCampuses.find((c) => c.id === matchId) ||
      (campuses || []).find(
        (c) =>
          c.id === matchId ||
          (c.code && String(c.code).toLowerCase() === String(matchId).toLowerCase())
      ) ||
      scopedCampuses[0] ||
      null
    );
  }, [canSwitchCampuses, resolveBranchCampusId, selectedCampus, scopedCampuses, campuses]);

  const lockedCampusLabel = lockedCampusObj?.code
    ? `${lockedCampusObj.code} — ${lockedCampusObj.name}`
    : lockedCampusObj?.name || currentUser?.campusName || resolveBranchCampusId || 'Assigned Campus';
  const [voucherTypeFilter, setVoucherTypeFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  React.useEffect(() => {
    const applySearch = (payload: { query?: string; campusId?: string } | null | undefined) => {
      const q = String(payload?.query || '').trim();
      if (q) {
        setSearchQuery(q);
        setActiveQueue('ALL');
      }
      const cId = payload?.campusId;
      if (canSwitchCampuses && cId && (cId === 'all' || authorizedCampusIdSet.has(cId))) {
        setSelectedCampus(cId);
      }
    };
    const pending = consumePendingLedgerSearch();
    if (pending) {
      applySearch(pending);
    }
    const handleLedgerSearch = (ev: Event) => {
      applySearch((ev as CustomEvent<{ query?: string; campusId?: string }>)?.detail);
    };
    window.addEventListener(LEDGER_SEARCH_EVENT, handleLedgerSearch);
    return () => window.removeEventListener(LEDGER_SEARCH_EVENT, handleLedgerSearch);
  }, [canSwitchCampuses, authorizedCampusIdSet]);
  const [dateFilter, setDateFilter] = useState<'ALL' | 'TODAY' | 'WEEK' | 'MONTH' | 'CUSTOM'>('ALL');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [sortState, setSortState] = useState<LedgerSortState>({ key: null, direction: 'desc' });
  const [recentSearches, setRecentSearches] = useState<RecentVoucherSearch[]>([]);
  const [showRecentSearches, setShowRecentSearches] = useState(false);
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);
  const [pageSize, setPageSize] = useState<number>(50);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [showReportSignatures, setShowReportSignatures] = useState<boolean>(false);
  const [isExportingStyledPdf, setIsExportingStyledPdf] = useState(false);
  const [brandingVer, setBrandingVer] = useState(0);
  const [cloudSyncStats, setCloudSyncStats] = useState<CloudSyncStats | null>(null);
  React.useEffect(() => subscribeCloudSync((st) => setCloudSyncStats(st)), []);
  React.useEffect(() => {
    const onBrand = () => setBrandingVer((v) => v + 1);
    window.addEventListener(CAMPUS_REPORT_BRANDING_EVENT, onBrand);
    return () => window.removeEventListener(CAMPUS_REPORT_BRANDING_EVENT, onBrand);
  }, []);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const autoSyncInFlightRef = React.useRef(false);
  const [autoSync10s, setAutoSync10s] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return window.localStorage.getItem('aplus_auto_sync_10s_enabled') !== 'false';
    } catch {
      return true;
    }
  });

  const toggleAutoSync10s = () => {
    setAutoSync10s((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('aplus_auto_sync_10s_enabled', String(next));
        window.dispatchEvent(new CustomEvent('aplus-auto-sync-10s-changed', { detail: next }));
      } catch {}
      return next;
    });
  };

  React.useEffect(() => {
    const onPrefChange = (ev: Event) => {
      const detail = (ev as CustomEvent<boolean>).detail;
      if (typeof detail === 'boolean') setAutoSync10s(detail);
    };
    window.addEventListener('aplus-auto-sync-10s-changed', onPrefChange);
    return () => window.removeEventListener('aplus-auto-sync-10s-changed', onPrefChange);
  }, []);

  React.useEffect(() => {
    if (!autoSync10s) return;
    const timer = window.setInterval(() => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (autoSyncInFlightRef.current || isSyncingCloud) return;
      autoSyncInFlightRef.current = true;
      setIsSyncingCloud(true);
      void triggerInstantCloudSyncAndLoad({ deltaOnly: true })
        .catch(() => {})
        .finally(() => {
          autoSyncInFlightRef.current = false;
          setIsSyncingCloud(false);
        });
    }, 10000);
    return () => window.clearInterval(timer);
  }, [autoSync10s, isSyncingCloud]);

  const handleForceCloudSync = async () => {
    if (isSyncingCloud) return;
    setIsSyncingCloud(true);
    try {
      const summary = await triggerInstantCloudSyncAndLoad({ forceRefresh: true });
      if (summary?.hadPermissionError) {
        const scopeText =
          summary.campusScopeLabel ||
          `${summary.campusesSynced} ${summary.campusesSynced === 1 ? 'campus' : 'campuses'}`;
        setToastMessage({
          type: 'error',
          text:
            summary.errorMessage ||
            `Partial sync completed (${scopeText} · ${summary.vouchersSynced} vouchers · ${summary.pettyCashSynced} petty cash) — some collections denied access.`,
        });
      } else if (summary) {
        const scopeText =
          summary.campusScopeLabel ||
          `${summary.campusesSynced} ${summary.campusesSynced === 1 ? 'campus' : 'campuses'}`;
        setToastMessage({
          type: 'success',
          text: `Force-synced ${scopeText} · ${summary.vouchersSynced} vouchers · ${summary.pettyCashSynced} petty cash entries from cloud.`,
        });
      } else {
        setToastMessage({
          type: 'success',
          text: 'Latest campus vouchers and petty cash entries refreshed from cloud.',
        });
      }
      setTimeout(() => setToastMessage(null), 5000);
    } catch (err: any) {
      setToastMessage({
        type: 'error',
        text: `Cloud sync failed: ${err?.message || 'Unable to reach cloud datastore.'}`,
      });
      setTimeout(() => setToastMessage(null), 6000);
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const handleToggleSort = (column: LedgerSortKey) => {
    setSortState((prev) => nextLedgerSortState(prev, column));
  };

  const renderSortIcon = (column: LedgerSortKey) => {
    if (sortState.key !== column) {
      return <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 opacity-75 group-hover/sort:opacity-100 transition-opacity" />;
    }
    return sortState.direction === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
    );
  };

  const applyDatePreset = (preset: 'ALL' | 'TODAY' | 'WEEK' | 'MONTH') => {
    setDateFilter(preset);
    const now = new Date();
    const toIso = (d: Date) => d.toISOString().split('T')[0];
    if (preset === 'ALL') {
      setDateFrom('');
      setDateTo('');
    } else if (preset === 'TODAY') {
      const todayStr = toIso(now);
      setDateFrom(todayStr);
      setDateTo(todayStr);
    } else if (preset === 'WEEK') {
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      setDateFrom(toIso(weekAgo));
      setDateTo(toIso(now));
    } else if (preset === 'MONTH') {
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      setDateFrom(toIso(monthStart));
      setDateTo(toIso(now));
    }
  };

  // Load recent searches from IndexedDB on initial mount
  React.useEffect(() => {
    getRecentVoucherSearches().then((list) => {
      setRecentSearches(list);
    });
  }, []);

  // Save search query to IndexedDB on debounce when query length >= 2
  React.useEffect(() => {
    if (!searchQuery || searchQuery.trim().length < 2) return;
    const timer = setTimeout(() => {
      saveRecentVoucherSearch({
        query: searchQuery.trim(),
        campusId: selectedCampus,
        voucherType: voucherTypeFilter,
        dateFilter,
      }).then((updated) => {
        setRecentSearches(updated);
      });
    }, 700);
    return () => clearTimeout(timer);
  }, [searchQuery, selectedCampus, voucherTypeFilter, dateFilter]);

  // Selection & Batch Action State
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchRemarks, setBatchRemarks] = useState<string>('');
  const [expandedRowIds, setExpandedRowIds] = useState<string[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [toastMessage, setToastMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  // Detail & Edit Modal inspection
  const [inspectVoucher, setInspectVoucher] = useState<Transaction | null>(null);
  const [editingVoucher, setEditingVoucher] = useState<Transaction | null>(null);
  const [rejectionPromptState, setRejectionPromptState] = useState<{
    targets: Transaction[];
    reason: string;
    error?: string;
  } | null>(null);
  const [approvalMatrix, setApprovalMatrix] = useState<ApprovalMatrixConfig | null>(null);

  React.useEffect(() => {
    return subscribeApprovalMatrixConfig((cfg) => setApprovalMatrix(cfg));
  }, []);

  const isReadOnlyUser = Boolean(
    (currentUser as any)?.readOnly === true ||
      ['auditor', 'viewer', 'viewer_auditor', 'read_only'].includes(
        String(currentUser?.role || '').toLowerCase()
      )
  );

  const evaluateTxAuth = React.useCallback(
    (tx: Transaction): EvaluationResult => {
      if (isReadOnlyUser) {
        return {
          isAuthorized: false,
          requiresDualApproval: false,
          requiresEscalation: false,
          reason: 'Read-only auditor profile cannot approve vouchers.',
          maxAuthorizedAmount: 0,
          excessAmount: Number(tx.totalDebit) || Number(tx.totalCredit) || 0,
        };
      }
      const campusMeta = campuses.find((c) => c.id === tx.campusId);
      return evaluateVoucherApprovalAuthorization({
        amount: Number(tx.totalDebit) || Number(tx.totalCredit) || 0,
        voucherType: (tx.voucherType || 'JV') as VoucherTypeCode,
        userRole: currentUser?.role || (currentUser as any)?.designation || 'Accountant',
        permissionLevel: (currentUser as any)?.permissionLevel,
        isSuperAdmin,
        voucherCreator: tx.preparedBy,
        currentUserUsername: currentUser?.name || currentUser?.username,
        isMainCampus: Boolean((campusMeta as any)?.isMainCampus),
      });
    },
    [isReadOnlyUser, campuses, currentUser, isSuperAdmin, approvalMatrix]
  );

  // Normalize status
  const getNormalizedStatus = (status?: string): 'Pending' | 'Approved' | 'Rejected' => {
    if (!status) return 'Pending';
    const s = status.toLowerCase();
    if (s.includes('approv') || s.includes('posted')) return 'Approved';
    if (s.includes('reject') || s.includes('cancel')) return 'Rejected';
    return 'Pending';
  };

  // Filtered transactions
  const baseFilteredTransactions = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    const weekAgoStr = weekAgo.toISOString().split('T')[0];
    const monthStart = new Date();
    monthStart.setDate(1);
    const monthStartStr = monthStart.toISOString().split('T')[0];

    const filtered = (transactions || []).filter((tx) => {
      // 1. Campus scoping (matches canonical id, code, or name aliases)
      if (selectedCampus !== 'all') {
        if (!doesRecordMatchCampus(tx.campusId, selectedCampus, campuses || [])) return false;
      } else if (!isTenantSuperAdmin && !isSuperAdmin && authorizedCampusIdSet.size > 0) {
        if (!scopedCampuses.some((c) => doesRecordMatchCampus(tx.campusId, c.id, scopedCampuses))) {
          return false;
        }
      }

      // 2. Queue Status
      const st = getNormalizedStatus(tx.status);
      if (activeQueue !== 'ALL' && st !== activeQueue) {
        return false;
      }

      // 3. Voucher Type
      if (voucherTypeFilter !== 'ALL' && tx.voucherType !== voucherTypeFilter) {
        return false;
      }

      // 4. Date-range filter (presets + custom range)
      const txDate = (tx.date || '').slice(0, 10);
      if (dateFilter === 'TODAY' && txDate !== todayStr) {
        return false;
      }
      if (dateFilter === 'WEEK' && (txDate < weekAgoStr || txDate > todayStr)) {
        return false;
      }
      if (dateFilter === 'MONTH' && (txDate < monthStartStr || txDate > todayStr)) {
        return false;
      }
      if (dateFilter === 'CUSTOM') {
        if (dateFrom && txDate && txDate < dateFrom) return false;
        if (dateTo && txDate && txDate > dateTo) return false;
      }

      // 5. Real-time search query (narration, voucher #, account title, refs, amount)
      if (searchQuery.trim()) {
        const campusMeta = campuses.find((c) => c.id === tx.campusId);
        if (!matchesLedgerSearch(tx, searchQuery, campusMeta)) {
          return false;
        }
      }

      return true;
    });

    return filtered;
  }, [transactions, campuses, selectedCampus, activeQueue, voucherTypeFilter, dateFilter, dateFrom, dateTo, searchQuery, isTenantSuperAdmin, isSuperAdmin, authorizedCampusIdSet]);

  const availableAccountOptions = useMemo(
    () => extractVoucherAccountOptions(baseFilteredTransactions),
    [baseFilteredTransactions]
  );

  const activeSelectedAccounts = useMemo(() => {
    if (selectedAccounts.length === 0) return [];
    const availSet = new Set(availableAccountOptions.map((o) => o.category.toLowerCase()));
    return selectedAccounts.filter((a) => availSet.has(a.toLowerCase()));
  }, [selectedAccounts, availableAccountOptions]);

  const filteredTransactions = useMemo(() => {
    const acctFiltered = filterTransactionsBySelectedAccounts(
      baseFilteredTransactions,
      activeSelectedAccounts
    );
    return sortState.key
      ? sortLedgerTransactions(acctFiltered, sortState.key, sortState.direction)
      : acctFiltered;
  }, [baseFilteredTransactions, activeSelectedAccounts, sortState]);

  const rowFilterTransitionKey = `${activeQueue}-${selectedCampus}-${voucherTypeFilter}-${activeSelectedAccounts.join('|')}-${dateFilter}-${dateFrom}-${dateTo}-${sortState.key || 'none'}-${sortState.direction}`;

  const campusById = useMemo(() => {
    const map = new Map<string, Campus>();
    for (const c of campuses || []) {
      map.set(c.id, c);
    }
    return map;
  }, [campuses]);

  React.useEffect(() => {
    setCurrentPage(1);
  }, [rowFilterTransitionKey, searchQuery, pageSize]);

  const totalPages = useMemo(() => {
    if (pageSize <= 0) return 1;
    return Math.max(1, Math.ceil(filteredTransactions.length / pageSize));
  }, [filteredTransactions.length, pageSize]);

  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedTransactions = useMemo(() => {
    if (pageSize <= 0) return filteredTransactions;
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredTransactions.slice(start, start + pageSize);
  }, [filteredTransactions, pageSize, safeCurrentPage]);

  // Counts for tabs
  const queueCounts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;

    (transactions || []).forEach((tx) => {
      if (selectedCampus !== 'all') {
        if (!doesRecordMatchCampus(tx.campusId, selectedCampus, campuses)) return;
      } else if (!isTenantSuperAdmin && !isSuperAdmin && authorizedCampusIdSet.size > 0) {
        const matchesAny = Array.from(authorizedCampusIdSet).some((cid) =>
          doesRecordMatchCampus(tx.campusId, cid, campuses)
        );
        if (!matchesAny) return;
      }
      const st = getNormalizedStatus(tx.status);
      if (st === 'Pending') pending++;
      else if (st === 'Approved') approved++;
      else if (st === 'Rejected') rejected++;
    });

    return {
      pending,
      approved,
      rejected,
      all: pending + approved + rejected,
    };
  }, [transactions, campuses, selectedCampus, isTenantSuperAdmin, isSuperAdmin, authorizedCampusIdSet]);

  // Selected vouchers details
  const selectedVouchers = useMemo(() => {
    const set = new Set(selectedIds);
    return (transactions || []).filter((tx) => set.has(tx.id));
  }, [transactions, selectedIds]);

  const selectedTotalDebit = useMemo(() => {
    return selectedVouchers.reduce((sum, v) => sum + (Number(v.totalDebit) || 0), 0);
  }, [selectedVouchers]);

  const selectedTotalCredit = useMemo(() => {
    return selectedVouchers.reduce((sum, v) => sum + (Number(v.totalCredit) || 0), 0);
  }, [selectedVouchers]);

  // Toggle selection
  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  // Select all pending in current view
  const handleSelectAllPendingInView = () => {
    const pendingIds = filteredTransactions
      .filter((tx) => getNormalizedStatus(tx.status) === 'Pending')
      .map((tx) => tx.id);
    setSelectedIds(pendingIds);
  };

  const handleClearSelection = () => {
    setSelectedIds([]);
  };

  // Toggle row expansion for line items
  const handleToggleExpandRow = (id: string) => {
    setExpandedRowIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  // Execute Batch Approval or Rejection with Automatic Cloud Sync & Approval Matrix Enforcement
  const handleExecuteBulkAction = async (
    newStatus: 'Approved' | 'Rejected' | 'Pending',
    explicitTargets?: Transaction[],
    explicitRemarks?: string
  ) => {
    const rawTargets = explicitTargets && explicitTargets.length > 0 ? explicitTargets : selectedVouchers;
    if (rawTargets.length === 0) return;

    const effectiveRemarks = (explicitRemarks !== undefined ? explicitRemarks : batchRemarks).trim();

    if (newStatus === 'Rejected' && !effectiveRemarks) {
      setRejectionPromptState({ targets: rawTargets, reason: '' });
      return;
    }

    let targetsToProcess = rawTargets;
    let skippedCount = 0;
    let firstBlockedReason = '';

    if (newStatus === 'Approved') {
      const authorized: Transaction[] = [];
      for (const tx of rawTargets) {
        const auth = evaluateTxAuth(tx);
        if (auth.isAuthorized) {
          authorized.push(tx);
        } else {
          skippedCount += 1;
          if (!firstBlockedReason) firstBlockedReason = auth.reason;
        }
      }
      if (authorized.length === 0) {
        setToastMessage({
          type: 'error',
          text:
            firstBlockedReason ||
            'Approval blocked by multi-tier authorization policy. Escalate to higher controller.',
        });
        setTimeout(() => setToastMessage(null), 6500);
        return;
      }
      targetsToProcess = authorized;
    }

    setIsProcessing(true);
    const count = targetsToProcess.length;
    const approverName = currentUser?.name || currentUser?.username || 'Campus Administrator';
    const approverRole = currentUser?.role || 'Campus Admin';
    const remarks = effectiveRemarks || `Bulk ${newStatus.toLowerCase()} execution`;

    try {
      // 1. Update in-memory state and log activity
      targetsToProcess.forEach((voucher) => {
        if (updateVoucherStatus) {
          updateVoucherStatus(voucher.id, newStatus, approverName, approverRole, remarks);
        }

        if (logActivity) {
          logActivity(
            `${newStatus === 'Approved' ? 'APPROVED' : newStatus === 'Rejected' ? 'REJECTED' : 'RESET'}_VOUCHER`,
            'Voucher',
            voucher.id,
            `Voucher #${voucher.voucherNo} marked as ${newStatus} (${remarks})`,
            voucher.campusId,
            voucher.totalDebit
          );
        }

        // 2. Direct automatic Firestore sync for each voucher
        const updatedVoucher = {
          ...voucher,
          status: newStatus,
          approvedBy: approverName,
          approverRole,
          approvalRemarks: remarks,
          approvedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        syncVoucher(updatedVoucher).catch((err: any) => {
          console.warn('Voucher auto-sync notice:', err);
        });
      });

      // 3. Trigger debounced master cloud snapshot auto-save
      if (exportSystemState) {
        autoSaveMasterState(exportSystemState());
      }

      // 4. Feedback
      const skippedNotice =
        skippedCount > 0
          ? ` Skipped ${skippedCount} voucher(s) exceeding your authorization limit (${firstBlockedReason}).`
          : '';
      setToastMessage({
        type: skippedCount > 0 ? 'info' : newStatus === 'Approved' ? 'success' : newStatus === 'Rejected' ? 'error' : 'info',
        text: `${newStatus} ${count} voucher(s) and synced to Cloud datastore.${skippedNotice}`,
      });

      setSelectedIds([]);
      setBatchRemarks('');
      setTimeout(() => setToastMessage(null), 6000);
    } catch (err: any) {
      console.error('Bulk action error:', err);
      setToastMessage({
        type: 'error',
        text: `Error during batch update: ${err?.message || 'Operation failed'}`,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  // Helper formatting
  const formatPKR = (amount: number) => {
    return `Rs. ${(amount || 0).toLocaleString('en-PK')}`;
  };

  const getVoucherTypeBadge = (type: string) => {
    switch (type) {
      case 'BPV':
        return { label: 'BPV', full: 'Bank Payment', bg: 'bg-blue-600', text: 'text-white' };
      case 'BRV':
        return { label: 'BRV', full: 'Bank Receipt', bg: 'bg-emerald-600', text: 'text-white' };
      case 'CPV':
        return { label: 'CPV', full: 'Cash Payment', bg: 'bg-amber-600', text: 'text-white' };
      case 'CRV':
        return { label: 'CRV', full: 'Cash Receipt', bg: 'bg-teal-600', text: 'text-white' };
      case 'JV':
        return { label: 'JV', full: 'Journal Voucher', bg: 'bg-purple-600', text: 'text-white' };
      default:
        return { label: type, full: type, bg: 'bg-slate-700', text: 'text-white' };
    }
  };

  return (
    <div className={`space-y-4 ${embedded ? '' : 'max-w-7xl mx-auto p-4 sm:p-6'}`}>
      {/* Header Banner */}
      <div className="aurora-card bg-gradient-to-r from-violet-50/90 via-white to-sky-50/80 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/50 border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-4 sm:p-5 text-slate-800 dark:text-slate-100 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-indigo-500 text-white font-bold">
              <CheckSquare className="w-5 h-5" />
            </span>
            <h2 className="text-base sm:text-lg font-black tracking-tight text-slate-900 dark:text-white">
              Bulk Voucher Approval & Batch Verification
            </h2>
            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-400 text-slate-950">
              {queueCounts.pending} Pending
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
            Campus administrators can select multiple pending vouchers simultaneously, review line-item debit/credit integrity, and batch approve or reject them in a single operation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <LedgerExportToolbarButton
            transactions={filteredTransactions}
            selectedTransactions={selectedVouchers}
            campuses={scopedCampuses}
            organizationName={
              resolveOrganizationBrand({
                currentUser,
                campus:
                  selectedCampus !== 'all'
                    ? scopedCampuses.find((c) => c.id === selectedCampus)
                    : scopedCampuses[0],
                campuses: scopedCampuses,
                currentCampusId: selectedCampus,
                orgSettings,
              }).name
            }
            campusScopeLabel={
              selectedCampus === 'all'
                ? `All Authorized Campuses (${scopedCampuses.length})`
                : scopedCampuses.find((c) => c.id === selectedCampus)?.code || selectedCampus
            }
            statusFilterLabel={activeQueue}
            voucherTypeFilterLabel={voucherTypeFilter}
            dateRangeLabel={
              dateFrom || dateTo
                ? `${dateFrom || 'Start'} to ${dateTo || 'Latest'}`
                : dateFilter === 'ALL'
                ? 'All Dates'
                : dateFilter
            }
            searchQuery={searchQuery}
            exportedBy={currentUser?.name || currentUser?.username || 'Campus Admin'}
            reportTitle="Voucher Approval Queue Audit Register"
            filePrefix="Voucher_Approval_List"
            onExported={(format, res) => {
              logActivity?.(
                'BACKUP_EXPORT',
                'Voucher',
                res.filename,
                `Exported ${res.rowCount} voucher(s) (${format.toUpperCase()}) from Approval Queue`,
                selectedCampus === 'all' ? 'all' : selectedCampus,
                res.totalDebit
              );
              setToastMessage({
                type: 'success',
                text: `Exported ${res.rowCount} voucher(s) to ${res.filename} for offline auditing.`,
              });
              setTimeout(() => setToastMessage(null), 4000);
            }}
          />

          <button
            type="button"
            data-testid="voucher-styled-excel-btn"
            onClick={() => {
              const cObj = selectedCampus !== 'all' ? scopedCampuses.find((c) => c.id === selectedCampus) : scopedCampuses[0];
              const orgBrand = resolveOrganizationBrand({ currentUser, campus: cObj, campuses: scopedCampuses, currentCampusId: selectedCampus, orgSettings });
              const eff = resolveEffectiveCampusReportBranding({ campusId: cObj?.id, fallbackOrgName: orgBrand.name, fallbackSubTitle: orgSettings?.subTitle, fallbackLogoUrl: orgBrand.logoUrl, fallbackSignatures: orgSettings?.signatures });
              const fname = downloadStyledInstitutionalExcel(buildVoucherLedgerStyledPayload({
                transactions: filteredTransactions,
                campuses: scopedCampuses,
                organizationName: eff.organizationName,
                campusName: selectedCampus === 'all' ? `All Authorized Campuses (${scopedCampuses.length})` : cObj?.name,
                campusCode: selectedCampus === 'all' ? 'ALL' : cObj?.code,
                subTitle: eff.subTitle,
                logoUrl: eff.logoUrl,
                periodLabel: dateFrom || dateTo ? `Dated: ${dateFrom || 'Start'} to ${dateTo || 'Latest'}` : `Queue: ${activeQueue} · ${dateFilter}`,
                selectedAccounts: activeSelectedAccounts,
                signatures: eff.signatures,
                showSignatures: showReportSignatures,
              }));
              setToastMessage({ type: 'success', text: `Downloaded styled Excel: ${fname}` });
              setTimeout(() => setToastMessage(null), 4000);
            }}
            className="px-3 py-2 rounded-xl bg-[#7ca22a] hover:bg-[#6a8c22] text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
            title="Download styled olive-green Excel (.xlsx) matching Petty Cash report design"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Styled Excel</span>
          </button>

          <button
            type="button"
            disabled={isExportingStyledPdf}
            data-testid="voucher-styled-pdf-btn"
            onClick={() => {
              void (async () => {
                setIsExportingStyledPdf(true);
                try {
                  const cObj = selectedCampus !== 'all' ? scopedCampuses.find((c) => c.id === selectedCampus) : scopedCampuses[0];
                  const orgBrand = resolveOrganizationBrand({ currentUser, campus: cObj, campuses: scopedCampuses, currentCampusId: selectedCampus, orgSettings });
                  const eff = resolveEffectiveCampusReportBranding({ campusId: cObj?.id, fallbackOrgName: orgBrand.name, fallbackSubTitle: orgSettings?.subTitle, fallbackLogoUrl: orgBrand.logoUrl, fallbackSignatures: orgSettings?.signatures });
                  const fname = await downloadStyledInstitutionalPdf(buildVoucherLedgerStyledPayload({
                    transactions: filteredTransactions,
                    campuses: scopedCampuses,
                    organizationName: eff.organizationName,
                    campusName: selectedCampus === 'all' ? `All Authorized Campuses (${scopedCampuses.length})` : cObj?.name,
                    campusCode: selectedCampus === 'all' ? 'ALL' : cObj?.code,
                    subTitle: eff.subTitle,
                    logoUrl: eff.logoUrl,
                    periodLabel: dateFrom || dateTo ? `Dated: ${dateFrom || 'Start'} to ${dateTo || 'Latest'}` : `Queue: ${activeQueue} · ${dateFilter}`,
                    selectedAccounts: activeSelectedAccounts,
                    signatures: eff.signatures,
                    showSignatures: showReportSignatures,
                  }));
                  setToastMessage({ type: 'success', text: `Downloaded styled PDF: ${fname}` });
                  setTimeout(() => setToastMessage(null), 4000);
                } finally {
                  setIsExportingStyledPdf(false);
                }
              })();
            }}
            className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
            title="Download crisp vector A4 PDF matching Petty Cash report design"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{isExportingStyledPdf ? 'PDF...' : 'Styled PDF'}</span>
          </button>

          <button
            type="button"
            disabled={isSyncingCloud}
            data-testid="manual-ledger-sync-btn"
            onClick={() => void handleForceCloudSync()}
            title={
              canSwitchCampuses
                ? 'Force-refresh cached vouchers, petty cash entries, and campuses from cloud'
                : 'Force-refresh your assigned campus vouchers and petty cash entries from cloud'
            }
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncingCloud ? 'animate-spin' : ''}`} />
            <span>{isSyncingCloud ? 'Syncing...' : 'Sync Now'}</span>
          </button>

          <button
            type="button"
            data-testid="ledger-auto-sync-toggle"
            aria-pressed={autoSync10s}
            onClick={toggleAutoSync10s}
            title={
              autoSync10s
                ? 'Auto-sync runs every 10 seconds while online. Click to pause.'
                : 'Auto-sync is paused. Click to resume every 10 seconds.'
            }
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border shadow-2xs transition-colors cursor-pointer ${
              autoSync10s
                ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                : 'bg-white dark:bg-slate-800 border-[#E2E8F0] dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{autoSync10s ? 'Auto 10s' : 'Auto Off'}</span>
          </button>

          {cloudSyncStats && (
            <div
              data-testid="ledger-sync-status-badge"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300"
            >
              <CloudCheck className={`w-3.5 h-3.5 shrink-0 ${cloudSyncStats.status === 'sync_failed' || cloudSyncStats.status === 'offline' ? 'text-amber-600' : 'text-emerald-600'}`} />
              <span>
                {cloudSyncStats.lastSyncedAt
                  ? `Synced ${new Date(cloudSyncStats.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
                  : 'Sync ready'}
              </span>
              {(cloudSyncStats.offlinePendingCount || 0) > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-bold text-[10px] tabular-nums">
                  {cloudSyncStats.offlinePendingCount} pending
                </span>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => (window as any).__APLUS_OPEN_TOOL__?.('voucher_import_export')}
            className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-[#E2E8F0] dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Import / Export Vouchers</span>
          </button>
        </div>
      </div>

      {/* Toast Notification Banner */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs font-bold transition-all shadow-md animate-in fade-in slide-in-from-top-2 ${
            toastMessage.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 text-emerald-800 dark:text-emerald-300'
              : toastMessage.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-500 text-rose-800 dark:text-rose-300'
              : 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500 text-indigo-800 dark:text-indigo-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {toastMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            )}
            <span>{toastMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-slate-500 hover:text-slate-900 dark:hover:text-slate-400 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Toolbar: Queue Tabs + Filter Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-4">
        {/* Row 1: Status Queue Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveQueue('Pending')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                activeQueue === 'Pending'
                  ? 'bg-amber-500 text-slate-950 shadow-md ring-2 ring-amber-400/30'
                  : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Pending Approvals</span>
              <span className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-black ${
                activeQueue === 'Pending' ? 'bg-white/95 dark:bg-slate-900 text-amber-800 dark:text-amber-300' : 'bg-slate-300 dark:bg-slate-700 text-slate-800 dark:text-slate-200'
              }`}>
                {queueCounts.pending}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveQueue('Approved')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                activeQueue === 'Approved'
                  ? 'bg-emerald-600 text-white shadow-md ring-2 ring-emerald-500/30'
                  : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Approved Queue</span>
              <span className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-black ${
                activeQueue === 'Approved' ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200' : 'bg-slate-300 dark:bg-slate-700 text-slate-800 dark:text-slate-200'
              }`}>
                {queueCounts.approved}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveQueue('Rejected')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                activeQueue === 'Rejected'
                  ? 'bg-rose-600 text-white shadow-md ring-2 ring-rose-500/30'
                  : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Rejected Queue</span>
              <span className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-black ${
                activeQueue === 'Rejected' ? 'bg-rose-50 dark:bg-rose-950 text-rose-800 dark:text-rose-200' : 'bg-slate-300 dark:bg-slate-700 text-slate-800 dark:text-slate-200'
              }`}>
                {queueCounts.rejected}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveQueue('ALL')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                activeQueue === 'ALL'
                  ? 'aurora-sidebar-active text-white shadow-md'
                  : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <span>All Vouchers</span>
              <span className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-black ${
                activeQueue === 'ALL' ? 'bg-slate-100 dark:bg-slate-900/80 text-slate-800 dark:text-white' : 'bg-slate-300 dark:bg-slate-700 text-slate-800 dark:text-slate-200'
              }`}>
                {queueCounts.all}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <LedgerExportToolbarButton
              compact
              transactions={filteredTransactions}
              selectedTransactions={selectedVouchers}
              campuses={scopedCampuses}
              organizationName={
                resolveOrganizationBrand({
                  currentUser,
                  campus:
                    selectedCampus !== 'all'
                      ? scopedCampuses.find((c) => c.id === selectedCampus)
                      : scopedCampuses[0],
                  campuses: scopedCampuses,
                  currentCampusId: selectedCampus,
                  orgSettings,
                }).name
              }
              campusScopeLabel={
                selectedCampus === 'all'
                  ? `All Authorized Campuses (${scopedCampuses.length})`
                  : scopedCampuses.find((c) => c.id === selectedCampus)?.code || selectedCampus
              }
              statusFilterLabel={activeQueue}
              voucherTypeFilterLabel={voucherTypeFilter}
              dateRangeLabel={
                dateFrom || dateTo
                  ? `${dateFrom || 'Start'} to ${dateTo || 'Latest'}`
                  : dateFilter === 'ALL'
                  ? 'All Dates'
                  : dateFilter
              }
              searchQuery={searchQuery}
              exportedBy={currentUser?.name || currentUser?.username || 'Campus Admin'}
              reportTitle="Voucher Approval Queue Audit Register"
              filePrefix="Voucher_Approval_List"
              onExported={(format, res) => {
                logActivity?.(
                  'BACKUP_EXPORT',
                  'Voucher',
                  res.filename,
                  `Exported ${res.rowCount} voucher(s) (${format.toUpperCase()}) from Approval Queue`,
                  selectedCampus === 'all' ? 'all' : selectedCampus,
                  res.totalDebit
                );
                setToastMessage({
                  type: 'success',
                  text: `Exported ${res.rowCount} voucher(s) to ${res.filename} for offline auditing.`,
                });
                setTimeout(() => setToastMessage(null), 4000);
              }}
            />

            <button
              type="button"
              onClick={handleSelectAllPendingInView}
              className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700/60 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>Select All Pending ({queueCounts.pending})</span>
            </button>
          </div>
        </div>

        {/* Row 2: Search, Campus Scope, Type & Date Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-center">
          {/* Search bar with Recent Searches History Dropdown */}
          <div className="lg:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              data-testid="hub-search-input"
              aria-label="Search vouchers by narration, voucher number, or account title"
              value={searchQuery}
              onFocus={() => setShowRecentSearches(true)}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by narration, voucher #, account title, or amount..."
              className="w-full pl-10 pr-16 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-hidden focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-indigo-500 transition-colors"
            />
            <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {recentSearches.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowRecentSearches((prev) => !prev)}
                  className={`p-1 rounded-md transition-colors cursor-pointer ${
                    showRecentSearches ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300' : 'text-slate-500 dark:text-slate-400 hover:text-indigo-600'
                  }`}
                  title="View Recent Voucher Searches"
                >
                  <History className="w-3.5 h-3.5" />
                </button>
              )}
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer p-1"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Recent Searches Flyout Panel */}
            {showRecentSearches && recentSearches.length > 0 && (
              <div
                className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 animate-in fade-in zoom-in-95 duration-100"
                onMouseDown={(e) => e.preventDefault()}
              >
                <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/80 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-semibold">
                  <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-bold">
                    <History className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>Recent Searches</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        clearAllRecentVoucherSearches().then(() => setRecentSearches([]));
                      }}
                      className="text-[10px] text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 font-mono transition-colors cursor-pointer"
                      title="Clear search history"
                    >
                      Clear All
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRecentSearches(false)}
                      className="text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {recentSearches.map((rec) => (
                    <div
                      key={rec.id}
                      className="px-3.5 py-2 flex items-center justify-between hover:bg-indigo-50/70 dark:hover:bg-slate-800 transition-colors group cursor-pointer"
                      onClick={() => {
                        setSearchQuery(rec.query || '');
                        if (rec.campusId && rec.campusId !== 'all') {
                          setSelectedCampus(rec.campusId || 'all');
                        }
                        if (rec.voucherType && rec.voucherType !== 'ALL') {
                          setVoucherTypeFilter(rec.voucherType || 'ALL');
                        }
                        if (rec.dateFilter && (rec.dateFilter as any) !== 'ALL') {
                          setDateFilter((rec.dateFilter as any) || 'ALL');
                        }
                        setShowRecentSearches(false);
                      }}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Clock className="w-3 h-3 text-slate-500 dark:text-slate-400 group-hover:text-indigo-600 shrink-0" />
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate group-hover:text-indigo-700 dark:group-hover:text-indigo-300">
                          {rec.query}
                        </span>
                        {rec.voucherType && rec.voucherType !== 'ALL' && (
                          <span className="px-1.5 py-0.2 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[9px] font-mono font-bold">
                            {rec.voucherType}
                          </span>
                        )}
                        {rec.campusId && rec.campusId !== 'all' && (
                          <span className="px-1.5 py-0.2 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-[9px] font-mono">
                            {campuses.find((c) => c.id === rec.campusId)?.code || rec.campusId}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0 ml-2">
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                          {new Date(rec.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteRecentVoucherSearch(rec.id).then((updated) => setRecentSearches(updated));
                          }}
                          className="p-1 rounded text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
                          title="Remove this search"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Campus Scoping Display / Dropdown */}
          {!canSwitchCampuses ? (
            <div
              className="lg:col-span-3 flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 cursor-default select-none"
              title="Campus is locked to your assigned login branch"
            >
              <Building2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span className="w-full text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                {lockedCampusLabel}
              </span>
            </div>
          ) : (
            <div className="lg:col-span-3 flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2">
              <Building2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <select
                value={selectedCampus}
                onChange={(e) => {
                  if (!canSwitchCampuses) return;
                  setSelectedCampus(e.target.value);
                  if (setCurrentCampusId) setCurrentCampusId(e.target.value);
                }}
                className="w-full bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden cursor-pointer"
              >
                <option value="all" className="dark:bg-slate-900">All Campuses ({scopedCampuses.length})</option>
                {scopedCampuses.map((c) => (
                  <option key={c.id} value={c.id} className="dark:bg-slate-900">
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Voucher Type Filter */}
          <div className="lg:col-span-4 flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2">
            <Filter className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
            <select
              value={voucherTypeFilter}
              onChange={(e) => setVoucherTypeFilter(e.target.value)}
              className="w-full bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden cursor-pointer"
            >
              <option value="ALL" className="dark:bg-slate-900">All 5 Voucher Types</option>
              <option value="BPV" className="dark:bg-slate-900">BPV (Bank Payment)</option>
              <option value="BRV" className="dark:bg-slate-900">BRV (Bank Receipt)</option>
              <option value="CPV" className="dark:bg-slate-900">CPV (Cash Payment)</option>
              <option value="CRV" className="dark:bg-slate-900">CRV (Cash Receipt)</option>
              <option value="JV" className="dark:bg-slate-900">JV (Journal Voucher)</option>
            </select>
          </div>
        </div>

        {/* Row 3: Enhanced Date-Range Picker + Quick Presets + Live Filtered Entry Count Badge */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 mr-1">
              <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Date Range</span>
            </span>

            {/* Quick Presets */}
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg border border-slate-200/80 dark:border-slate-700">
              {(
                [
                  { id: 'ALL', label: 'All Dates' },
                  { id: 'TODAY', label: 'Today' },
                  { id: 'WEEK', label: 'Last 7 Days' },
                  { id: 'MONTH', label: 'This Month' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyDatePreset(preset.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all duration-200 cursor-pointer ${
                    dateFilter === preset.id
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Custom Date Inputs */}
            <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 transition-colors focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">From</span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setDateFilter(e.target.value || dateTo ? 'CUSTOM' : 'ALL');
                }}
                aria-label="Filter queue from date"
                className="bg-transparent text-xs font-mono font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden cursor-pointer"
              />
            </div>

            <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 transition-colors focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">To</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setDateFilter(dateFrom || e.target.value ? 'CUSTOM' : 'ALL');
                }}
                aria-label="Filter queue to date"
                className="bg-transparent text-xs font-mono font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden cursor-pointer"
              />
            </div>

            {(dateFilter !== 'ALL' || dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => applyDatePreset('ALL')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-bold transition-colors cursor-pointer"
                title="Clear date-range filter"
              >
                <X className="w-3 h-3" />
                <span>Clear Date</span>
              </button>
            )}

            {(dateFilter !== 'ALL' ||
              dateFrom ||
              dateTo ||
              voucherTypeFilter !== 'ALL' ||
              searchQuery.trim() !== '' ||
              activeSelectedAccounts.length > 0) && (
              <button
                type="button"
                data-testid="reset-all-filters-btn"
                onClick={() => {
                  applyDatePreset('ALL');
                  setVoucherTypeFilter('ALL');
                  setSearchQuery('');
                  setSelectedAccounts([]);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 text-[11px] font-bold transition-colors cursor-pointer"
                title="Reset search, voucher type, account, and date filters"
              >
                <X className="w-3 h-3" />
                <span>Reset All Filters</span>
              </button>
            )}

            <PettyCashAccountFilter
              options={availableAccountOptions}
              selected={activeSelectedAccounts}
              onChange={setSelectedAccounts}
            />

            <label className="inline-flex items-center gap-1.5 pl-2 border-l border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={showReportSignatures}
                onChange={(e) => setShowReportSignatures(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-slate-300 text-[#7ca22a] focus:ring-[#94b83d] cursor-pointer"
              />
              <span>Show Signatures</span>
            </label>

            <CampusReportBrandingButton
              key={`brand-${brandingVer}-${selectedCampus}`}
              campusId={selectedCampus !== 'all' ? selectedCampus : scopedCampuses[0]?.id || ''}
              campusName={scopedCampuses.find((c) => c.id === selectedCampus)?.name}
              campuses={scopedCampuses}
              canSwitchCampus={canSwitchCampuses}
              fallbackOrgName={orgSettings?.schoolName}
              fallbackSubTitle={orgSettings?.subTitle}
              fallbackSignatures={orgSettings?.signatures}
              compact
            />
          </div>

          {/* Quick Badge: Total Count of Filtered Entries */}
          <div
            key={`hub-filtered-count-${filteredTransactions.length}-${rowFilterTransitionKey}`}
            data-testid="filtered-entries-badge"
            className="ledger-badge-pop inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-indigo-50/90 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 text-xs font-semibold text-indigo-900 dark:text-indigo-200 tabular-nums shrink-0"
          >
            <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
              {filteredTransactions.length}
            </span>
            <span className="text-slate-700 dark:text-slate-200">
              {filteredTransactions.length === 1 ? 'filtered entry' : 'filtered entries'}
            </span>
            {(dateFilter !== 'ALL' || dateFrom || dateTo || searchQuery.trim() || voucherTypeFilter !== 'ALL') && (
              <>
                <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">·</span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  of {queueCounts.all} in scope
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Sticky Batch Action Bar (Appears when 1 or more vouchers are selected) */}
      {selectedVouchers.length > 0 && (
        <div className="sticky top-2 z-30 bg-white dark:bg-slate-900 border-2 border-indigo-400 dark:border-indigo-600 text-slate-800 dark:text-slate-100 rounded-2xl p-4 shadow-[0_14px_32px_-10px_rgba(79,70,229,0.22)] flex flex-wrap items-center justify-between gap-4 animate-in fade-in slide-in-from-top-2">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-amber-400 text-slate-950 font-mono font-black text-sm flex items-center justify-center">
                {selectedVouchers.length}
              </span>
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  {selectedVouchers.length === 1 ? '1 Voucher Selected' : `${selectedVouchers.length} Vouchers Selected for Batch Action`}
                </div>
                <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                  Total Dr: <strong className="text-emerald-600 dark:text-emerald-400">{formatPKR(selectedTotalDebit)}</strong> · Total Cr: <strong className="text-emerald-600 dark:text-emerald-400">{formatPKR(selectedTotalCredit)}</strong>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleClearSelection}
              className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white underline cursor-pointer"
            >
              Deselect All
            </button>
          </div>

          {/* Action controls */}
          <div className="flex flex-wrap items-center gap-2.5 flex-1 max-w-xl justify-end">
            <input
              type="text"
              value={batchRemarks}
              onChange={(e) => setBatchRemarks(e.target.value)}
              placeholder="Optional approval note or rejection reason..."
              className="flex-1 min-w-[200px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-hidden focus:border-indigo-400"
            />

            <button
              type="button"
              disabled={isProcessing}
              onClick={() => handleExecuteBulkAction('Approved')}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-xs flex items-center gap-1.5 shadow-lg shadow-emerald-600/30 transition-all cursor-pointer"
            >
              {isProcessing ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>Approve Selected ({selectedVouchers.length})</span>
            </button>

            <button
              type="button"
              disabled={isProcessing}
              onClick={() => handleExecuteBulkAction('Rejected')}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-black text-xs flex items-center gap-1.5 shadow-lg shadow-rose-600/30 transition-all cursor-pointer"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Reject Selected ({selectedVouchers.length})</span>
            </button>
          </div>
        </div>
      )}

      {/* Vouchers Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
        <div className="table-screen-scroll">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-bold">
              <tr>
                <th className="py-3 px-3.5 w-10 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedIds.length === filteredTransactions.length) {
                        setSelectedIds([]);
                      } else {
                        setSelectedIds(filteredTransactions.map((tx) => tx.id));
                      }
                    }}
                    className="p-1 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                    title="Toggle select all in current filtered view"
                  >
                    {filteredTransactions.length > 0 && selectedIds.length === filteredTransactions.length ? (
                      <CheckSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                </th>
                <th
                  className="py-3 px-3"
                  aria-sort={
                    sortState.key === 'voucherNo'
                      ? sortState.direction === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => handleToggleSort('voucherNo')}
                    data-testid="sort-header-voucherNo"
                    className={`group/sort inline-flex items-center gap-1.5 font-bold transition-colors cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 ${
                      sortState.key === 'voucherNo' ? 'text-indigo-700 dark:text-indigo-300' : ''
                    }`}
                    title="Sort by Voucher Number"
                  >
                    <span>Voucher #</span>
                    {renderSortIcon('voucherNo')}
                  </button>
                </th>
                <th className="py-3 px-3">Type</th>
                <th
                  className="py-3 px-3"
                  aria-sort={
                    sortState.key === 'date'
                      ? sortState.direction === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => handleToggleSort('date')}
                    data-testid="sort-header-date"
                    className={`group/sort inline-flex items-center gap-1.5 font-bold transition-colors cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 ${
                      sortState.key === 'date' ? 'text-indigo-700 dark:text-indigo-300' : ''
                    }`}
                    title="Sort by Date"
                  >
                    <span>Date</span>
                    {renderSortIcon('date')}
                  </button>
                </th>
                <th className="py-3 px-3">Campus</th>
                <th className="py-3 px-3">Description / Narration</th>
                <th
                  className="py-3 px-3 text-right"
                  aria-sort={
                    sortState.key === 'amount'
                      ? sortState.direction === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => handleToggleSort('amount')}
                    data-testid="sort-header-amount-debit"
                    className={`group/sort inline-flex items-center justify-end gap-1.5 w-full font-bold transition-colors cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 ${
                      sortState.key === 'amount' ? 'text-indigo-700 dark:text-indigo-300' : ''
                    }`}
                    title="Sort by Amount (Debit PKR)"
                  >
                    <span>Debit (PKR)</span>
                    {renderSortIcon('amount')}
                  </button>
                </th>
                <th
                  className="py-3 px-3 text-right"
                  aria-sort={
                    sortState.key === 'amount'
                      ? sortState.direction === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                >
                  <button
                    type="button"
                    onClick={() => handleToggleSort('amount')}
                    data-testid="sort-header-amount-credit"
                    className={`group/sort inline-flex items-center justify-end gap-1.5 w-full font-bold transition-colors cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 ${
                      sortState.key === 'amount' ? 'text-indigo-700 dark:text-indigo-300' : ''
                    }`}
                    title="Sort by Amount (Credit PKR)"
                  >
                    <span>Credit (PKR)</span>
                    {renderSortIcon('amount')}
                  </button>
                </th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="py-3 px-3 text-center">Actions</th>
              </tr>
            </thead>
            <tbody
              key={rowFilterTransitionKey}
              className="divide-y divide-slate-100 dark:divide-slate-800 ledger-rows-transition"
            >
              {filteredTransactions.length === 0 ? (
                <tr className="ledger-row-enter">
                  <td colSpan={10} className="py-12 text-center text-slate-500 dark:text-slate-400 space-y-2">
                    <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center mx-auto text-slate-500 dark:text-slate-400">
                      <FileText className="w-6 h-6" />
                    </div>
                    <div className="font-bold text-slate-700 dark:text-slate-200 text-sm">
                      No vouchers match the selected queue or filters
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                      {activeQueue === 'Pending'
                        ? 'All vouchers for this campus have been reviewed and approved.'
                        : 'Adjust your search query, campus filter, or date range to inspect other transactions.'}
                    </p>
                  </td>
                </tr>
              ) : (
                paginatedTransactions.map((tx) => {
                  const isSelected = selectedIds.includes(tx.id);
                  const isExpanded = expandedRowIds.includes(tx.id);
                  const campusObj = campusById.get(tx.campusId);
                  const badge = getVoucherTypeBadge(tx.voucherType);
                  const st = getNormalizedStatus(tx.status);
                  const rowAuth = st === 'Pending' ? evaluateTxAuth(tx) : undefined;

                  return (
                    <React.Fragment key={tx.id}>
                      <tr
                        onClick={() => handleToggleExpandRow(tx.id)}
                        data-testid="ledger-transaction-row"
                        className={`ledger-row-enter ledger-row-hover cursor-pointer ${
                          isSelected
                            ? 'bg-indigo-50/50 dark:bg-indigo-950/30'
                            : isExpanded
                            ? 'ledger-row-expanded'
                            : ''
                        }`}
                      >
                        <td className="py-3 px-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => handleToggleSelect(tx.id)}
                            className="p-1 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                          >
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                        </td>

                        <td className="py-3 px-3" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => setInspectVoucher(tx)}
                            className="ledger-cell-shift font-mono font-bold text-indigo-700 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 hover:underline cursor-pointer flex items-center gap-1"
                            title="Click to view full voucher detail with line items & print preview"
                          >
                            <span>{tx.voucherNo}</span>
                          </button>
                        </td>

                        <td className="py-3 px-3">
                          <span className={`px-2 py-0.5 rounded-md font-mono font-bold text-[10px] ${badge.bg} ${badge.text}`}>
                            {badge.label}
                          </span>
                        </td>

                        <td className="py-3 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap tabular-nums">
                          {tx.date}
                        </td>

                        <td className="py-3 px-3">
                          <span className="font-bold text-slate-800 dark:text-slate-200">
                            {campusObj?.code || tx.campusId}
                          </span>
                        </td>

                        <td className="py-3 px-3 max-w-xs text-slate-700 dark:text-slate-300 font-medium" title={tx.narration}>
                          <div className="truncate">{tx.narration || '—'}</div>
                          {rowAuth && !rowAuth.isAuthorized && (
                            <div className="text-[10px] font-semibold text-rose-700 dark:text-rose-400 truncate">
                              Blocked · Escalates to {rowAuth.escalationTarget || 'Senior Approver'}
                            </div>
                          )}
                          {rowAuth && rowAuth.isAuthorized && rowAuth.requiresDualApproval && (
                            <div className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 truncate">
                              Dual Sign-off Required (&gt; Rs. {(approvalMatrix?.dualApprovalThreshold || 50000).toLocaleString('en-PK')})
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                          {formatPKR(tx.totalDebit)}
                        </td>

                        <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                          {formatPKR(tx.totalCredit)}
                        </td>

                        <td className="py-3 px-3 text-center">
                          {st === 'Approved' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800/60">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                              Approved
                            </span>
                          ) : st === 'Rejected' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800/60">
                              <XCircle className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                              Rejected
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-800/60">
                              <Clock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                              Pending
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-center gap-1.5">
                            {/* Expand line items & approvals */}
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              data-testid="expand-row-btn"
                              onClick={() => handleToggleExpandRow(tx.id)}
                              className={`p-1 rounded-lg cursor-pointer transition-colors ${
                                isExpanded
                                  ? 'bg-indigo-600 text-white'
                                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                              title="Toggle line-item breakdown and approvals inline"
                            >
                              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </button>

                            {/* Row-level approve / escalate */}
                            {st !== 'Approved' && (
                              rowAuth && !rowAuth.isAuthorized ? (
                                <button
                                  type="button"
                                  data-testid={`escalate-btn-${tx.id}`}
                                  onClick={() =>
                                    dispatchOpenQuickNotesWithPrefill({
                                      campusId: tx.campusId || 'all',
                                      campusName: campusObj?.name,
                                      category: 'audit_followup',
                                      priority: 'high',
                                      voucherRef: tx.voucherNo,
                                      voucherId: tx.id,
                                      amount: Number(tx.totalDebit) || Number(tx.totalCredit) || undefined,
                                      text: `[Escalation -> ${rowAuth.escalationTarget || 'Controller'}] Voucher #${tx.voucherNo}: ${rowAuth.reason}`.slice(0, 590),
                                    })
                                  }
                                  className="px-2 py-1 rounded-md bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700/60 font-bold text-[10px] inline-flex items-center gap-1 cursor-pointer"
                                  title={rowAuth.reason}
                                >
                                  <ShieldAlert className="w-3 h-3" />
                                  <span>Escalate</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isReadOnlyUser}
                                  onClick={() => handleExecuteBulkAction('Approved', [tx])}
                                  className="px-2 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-45 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/60 font-bold text-[10px] cursor-pointer"
                                  title={rowAuth?.reason || 'Approve this voucher immediately'}
                                >
                                  Approve
                                </button>
                              )
                            )}

                            {/* Row-level reject */}
                            {st !== 'Rejected' && !isReadOnlyUser && (
                              <button
                                type="button"
                                onClick={() => handleExecuteBulkAction('Rejected', [tx])}
                                className="px-2 py-1 rounded-md bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700/60 font-bold text-[10px] cursor-pointer"
                                title="Reject this voucher"
                              >
                                Reject
                              </button>
                            )}

                            {/* Edit voucher trigger */}
                            {!isReadOnlyUser && (
                              <button
                                type="button"
                                onClick={() => setEditingVoucher(tx)}
                                className="p-1 rounded-lg text-slate-500 dark:text-slate-400 hover:text-violet-700 dark:hover:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/50 cursor-pointer"
                                title="Edit Voucher"
                                aria-label="Edit Voucher"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* View / Print modal trigger */}
                            <button
                              type="button"
                              onClick={() => setInspectVoucher(tx)}
                              className="p-1 rounded-lg text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 cursor-pointer"
                              title="Open read-only voucher detail & A4 print view"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Expanded Line Items & Approvals Row */}
                      {isExpanded && (
                        <tr className="bg-slate-50/90 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 ledger-detail-expand">
                          <td colSpan={10} className="p-3 sm:p-4">
                            <LedgerRowDetailPanel
                              transaction={tx as any}
                              campusLabel={campusObj ? `${campusObj.code} — ${campusObj.name}` : undefined}
                              formatAmount={formatPKR}
                              isReadOnly={isReadOnlyUser}
                              approvalAuth={rowAuth}
                              onApprove={
                                isReadOnlyUser
                                  ? undefined
                                  : () => handleExecuteBulkAction('Approved', [tx])
                              }
                              onReject={
                                isReadOnlyUser
                                  ? undefined
                                  : () => handleExecuteBulkAction('Rejected', [tx])
                              }
                              onInspect={() => setInspectVoucher(tx)}
                              onPrint={() => setInspectVoucher(tx)}
                              onAddNote={() =>
                                dispatchOpenQuickNotesWithPrefill(
                                  buildVoucherQuickNotePrefill(
                                    tx,
                                    campusObj ? `${campusObj.code} — ${campusObj.name}` : undefined
                                  )
                                )
                              }
                            />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {filteredTransactions.length > 0 && (
          <div
            data-testid="ledger-pagination-bar"
            className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300"
          >
            <div className="flex items-center gap-2 font-mono tabular-nums">
              <span>
                Showing{' '}
                <strong className="text-slate-900 dark:text-white">
                  {pageSize <= 0 ? 1 : (safeCurrentPage - 1) * pageSize + 1}
                </strong>
                –
                <strong className="text-slate-900 dark:text-white">
                  {pageSize <= 0
                    ? filteredTransactions.length
                    : Math.min(safeCurrentPage * pageSize, filteredTransactions.length)}
                </strong>{' '}
                of <strong className="text-slate-900 dark:text-white">{filteredTransactions.length}</strong>
              </span>
              <span className="text-slate-400">·</span>
              <label className="inline-flex items-center gap-1.5 font-sans">
                <span>Rows:</span>
                <select
                  aria-label="Rows per page"
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={0}>All</option>
                </select>
              </label>
            </div>

            {pageSize > 0 && totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeCurrentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                >
                  Prev
                </button>
                <span className="px-2 font-mono tabular-nums font-bold text-slate-800 dark:text-slate-100">
                  {safeCurrentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safeCurrentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Inline Rejection Reason Modal */}
      {rejectionPromptState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-voucher-modal-title"
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl shadow-2xl p-5 space-y-4">
            <div>
              <h3 id="reject-voucher-modal-title" className="text-sm font-black text-slate-900 dark:text-white">
                Reject {rejectionPromptState.targets.length} Selected Voucher(s)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Provide a clear audit reason so the preparer can correct and resubmit.
              </p>
            </div>
            <textarea
              rows={3}
              autoFocus
              value={rejectionPromptState.reason}
              onChange={(e) =>
                setRejectionPromptState((prev) =>
                  prev ? { ...prev, reason: e.target.value, error: undefined } : prev
                )
              }
              placeholder="e.g. Missing supporting supplier invoice or incorrect GL head..."
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-rose-500"
            />
            {rejectionPromptState.error && (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                {rejectionPromptState.error}
              </p>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectionPromptState(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const reason = rejectionPromptState.reason.trim();
                  if (!reason) {
                    setRejectionPromptState((prev) =>
                      prev ? { ...prev, error: 'A rejection reason is required.' } : prev
                    );
                    return;
                  }
                  const targets = rejectionPromptState.targets;
                  setRejectionPromptState(null);
                  handleExecuteBulkAction('Rejected', targets, reason);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Voucher Detail Modal */}
      <VoucherDetailModal
        voucher={inspectVoucher}
        campuses={campuses}
        isOpen={Boolean(inspectVoucher)}
        onClose={() => setInspectVoucher(null)}
        onEdit={!isReadOnlyUser ? (v) => setEditingVoucher(v) : undefined}
        onNavigateToLedger={() => {
          setInspectVoucher(null);
          onNavigate?.('alltransactions');
        }}
      />

      {/* Voucher Edit Modal */}
      <VoucherEditModal
        voucher={editingVoucher}
        isOpen={Boolean(editingVoucher)}
        onClose={() => setEditingVoucher(null)}
        onSaved={(vNo) => {
          setToastMessage({
            type: 'success',
            text: `Voucher #${vNo} updated successfully.`,
          });
          setTimeout(() => setToastMessage(null), 4000);
        }}
      />
    </div>
  );
};
