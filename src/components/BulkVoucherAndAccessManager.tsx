import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  CheckSquare,
  Square,
  CheckCircle2,
  XCircle,
  Clock,
  ShieldCheck,
  Sliders,
  Eye,
  Building2,
  FileCheck2,
  AlertTriangle,
  Sparkles,
  Search,
  ChevronDown,
  ChevronUp,
  Lock,
  UserCheck,
  Calendar,
  Filter,
  X,
  Trash2,
  TrendingUp,
  TrendingDown,
  Wallet,
  KeyRound,
  Printer,
  Edit3,
  Upload,
  Download,
  Play,
  StopCircle,
  Layers,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  RefreshCw,
} from 'lucide-react';
import { useAccounting } from '../core/aplusEngine';
import {
  saveVisibilityConfigToCloud,
  loadVisibilityConfigFromCloud,
  syncAllRemainingSubCampusData,
} from '../services/firebaseSync';
import { softDeleteRecord } from '../services/globalRecoveryService';
import { VoucherEditingModal } from './VoucherEditingModal';
import { matchesLedgerSearch } from '../utils/ledgerSearch';
import { ExpenseCategorySuggesterWidget } from './ExpenseCategorySuggesterWidget';
import { getVerifiedProfile } from '../services/secureAuthentication';
import { DynamicCampusAuthModal } from './DynamicCampusAuthModal';
import { CampusAccountHeadPermissionPanel } from './CampusAccountHeadPermissionPanel';
import { evaluateVoucherApprovalAuthorization } from '../services/approvalMatrixService';
import { FullTransactionLedgerPdfExport } from './FullTransactionLedgerPdfExport';
import { PermissionEngine } from './PermissionEngine';
import {
  isLevel1SuperAdminUser,
  isUserReadOnlyRole,
  isUserPermittedForModule,
  isCampusAccountantUser,
  CAMPUS_ACCOUNTANT_SIDEBAR_MODULES,
  VOUCHER_TYPE_MODULE_IDS,
  expandLegacyTransactionModule,
} from '../services/rolePresets';
import {
  resolveEffectiveCampusScope,
  doesRecordMatchCampus,
  resolveCanonicalCampusId,
} from '../utils/campusBinding';
import { kpiTiltHandlers } from '../utils/kpiCardTilt';
import {
  buildVouchersSampleCsv,
  DuplicatePolicy,
  triggerFileDownload,
} from '../utils/voucherPettyCashIo';
import {
  LedgerSortKey,
  LedgerSortState,
  nextLedgerSortState,
  sortLedgerTransactions,
} from '../utils/ledgerSort';
import {
  voucherBatchWriteQueue,
  VoucherBatchProgress,
  VoucherBatchSummary,
} from '../utils/voucherBatchQueue';
import { LedgerExportToolbarButton } from './LedgerExportToolbarButton';
import { resolveOrganizationBrand } from '../utils/organizationBrand';

export interface RolePermissionProfile {
  modules: string[];
  widgets: {
    showPettyCashChart: boolean;
    showBudgetVarianceWidget: boolean;
    showBulkApprovalQueue: boolean;
    showTopBarErpButton: boolean;
    showTopBarCashReconButton: boolean;
    showTopBarA4PrintButton: boolean;
    showTopBarAuditTrailButton: boolean;
  };
  permissions: {
    canBulkApproveReject: boolean;
    canDeleteVouchers: boolean;
    canEditApprovedVouchers: boolean;
    canApproveHighValue: boolean;
    canExportData: boolean;
  };
}

export interface VisibilityAccessConfig {
  previewRole: 'super_admin' | 'administration' | 'campus_head';
  profiles: {
    administration: RolePermissionProfile;
    campus_head: RolePermissionProfile;
  };
  campusOverrides: Record<string, RolePermissionProfile>;
}

export interface ModuleDefinition {
  id: string;
  label: string;
  category: 'Dynamic School ERP Suite' | 'Daily Operations' | 'Ledgers & Statements' | 'Administration & System';
  description: string;
}

export const ALL_SYSTEM_MODULES: ModuleDefinition[] = [
  // Dynamic School ERP Suite
  {
    id: 'erp_overview',
    label: '360° ERP Command Center',
    category: 'Dynamic School ERP Suite',
    description: 'Executive ERP overview, revenue vs expense telemetry & quick actions',
  },
  {
    id: 'erp_fees',
    label: 'Student Fee & Challan ERP',
    category: 'Dynamic School ERP Suite',
    description: 'Student fee challans, collections & 1-click CRV/BRV ledger auto-posting',
  },
  {
    id: 'erp_payroll',
    label: 'HR & Staff Payroll ERP',
    category: 'Dynamic School ERP Suite',
    description: 'Faculty & staff salary sheets & 1-click BPV/CPV ledger auto-posting',
  },
  {
    id: 'erp_procurement',
    label: 'Procurement & Purchase Orders',
    category: 'Dynamic School ERP Suite',
    description: 'Vendor POs, GRN verification & automated supplier BPV settlement',
  },
  {
    id: 'erp_inventory',
    label: 'Inventory & Campus Store',
    category: 'Dynamic School ERP Suite',
    description: 'Stock quantities, low-stock reorder alerts & petty cash restock',
  },
  {
    id: 'erp_budgeting',
    label: 'Campus Budgeting & Variance',
    category: 'Dynamic School ERP Suite',
    description: 'Departmental budget allocations vs actual General Ledger spend',
  },
  // Daily Operations
  {
    id: 'dashboard',
    label: 'Executive Dashboard',
    category: 'Daily Operations',
    description: 'Multi-campus cash flow snapshots, liquidity & analytics cards',
  },
  {
    id: 'pettycash',
    label: 'Petty Cash Management',
    category: 'Daily Operations',
    description: 'Imprest cash float, daily expense slips & Recharts category breakdown',
  },
  {
    id: 'voucher_bpv',
    label: 'BPV — Bank Payment Voucher',
    category: 'Daily Operations',
    description: 'Create Bank Payment Vouchers (BPV)',
  },
  {
    id: 'voucher_brv',
    label: 'BRV — Bank Receipt Voucher',
    category: 'Daily Operations',
    description: 'Create Bank Receipt Vouchers (BRV)',
  },
  {
    id: 'voucher_cpv',
    label: 'CPV — Cash Payment Voucher',
    category: 'Daily Operations',
    description: 'Create Cash Payment Vouchers (CPV)',
  },
  {
    id: 'voucher_crv',
    label: 'CRV — Cash Receipt Voucher',
    category: 'Daily Operations',
    description: 'Create Cash Receipt Vouchers (CRV)',
  },
  {
    id: 'voucher_jv',
    label: 'JV — Journal Voucher',
    category: 'Daily Operations',
    description: 'Create Balanced Journal Vouchers (JV)',
  },
  {
    id: 'alltransactions',
    label: 'Edit Transactions & Bulk Approval',
    category: 'Daily Operations',
    description: 'Ledger register, bulk pending voucher approve/reject & batch print',
  },
  // Ledgers & Statements
  {
    id: 'reports',
    label: 'Financial Reports & Trial Balance',
    category: 'Ledgers & Statements',
    description: 'Audited 8-column trial balance, account ledgers & income statement',
  },
  {
    id: 'accounts',
    label: 'Chart of Accounts (157 Heads)',
    category: 'Ledgers & Statements',
    description: '5-Main, 28-Group, 157-Account Head institutional COA structure',
  },
  {
    id: 'reconciliation',
    label: 'Bank Reconciliation',
    category: 'Ledgers & Statements',
    description: 'Match campus bank ledger entries against bank statements',
  },
  {
    id: 'cashreconciliation',
    label: 'Physical Cash Reconciliation',
    category: 'Ledgers & Statements',
    description: 'PKR physical currency denomination count vs Cash in Hand ledger',
  },
  {
    id: 'openingbalance',
    label: 'Opening Balances Setup',
    category: 'Ledgers & Statements',
    description: 'Campus fiscal year opening debit and credit balances',
  },
  {
    id: 'periods',
    label: 'Accounting Periods',
    category: 'Ledgers & Statements',
    description: 'Manage fiscal years, lock closed periods & year-end close',
  },
  {
    id: 'depreciation',
    label: 'Fixed Asset Depreciation',
    category: 'Ledgers & Statements',
    description: 'Fixed asset schedule, depreciation rates & net book values',
  },
  // Administration & System
  {
    id: 'campuses',
    label: 'Campus Branches & Users',
    category: 'Administration & System',
    description: 'Multi-campus branch setup, accountant roles & imprest limits',
  },
  {
    id: 'activity',
    label: 'Forensic Secure Audit Trail',
    category: 'Administration & System',
    description: 'Cryptographic audit log of voucher creations, edits & deletions',
  },
  {
    id: 'docs',
    label: '49-Section Manual & Procedures',
    category: 'Administration & System',
    description: 'Institutional finance SOPs, checklists & compliance manual',
  },
];

const VISIBILITY_STORAGE_KEY = 'aplus_superadmin_visibility_config_v1';

export const DEFAULT_VISIBILITY_CONFIG: VisibilityAccessConfig = {
  previewRole: 'super_admin',
  profiles: {
    administration: {
      modules: [
        'erp_overview',
        'erp_fees',
        'erp_payroll',
        'erp_procurement',
        'erp_inventory',
        'erp_budgeting',
        'dashboard',
        'pettycash',
        ...VOUCHER_TYPE_MODULE_IDS,
        'alltransactions',
        'reports',
        'accounts',
        'reconciliation',
        'cashreconciliation',
        'openingbalance',
        'periods',
        'depreciation',
        'activity',
        'docs',
      ],
      widgets: {
        showPettyCashChart: true,
        showBudgetVarianceWidget: true,
        showBulkApprovalQueue: true,
        showTopBarErpButton: true,
        showTopBarCashReconButton: true,
        showTopBarA4PrintButton: true,
        showTopBarAuditTrailButton: true,
      },
      permissions: {
        canBulkApproveReject: true,
        canDeleteVouchers: true,
        canEditApprovedVouchers: true,
        canApproveHighValue: true,
        canExportData: true,
      },
    },
    campus_head: {
      modules: [
        'erp_overview',
        'erp_fees',
        'erp_inventory',
        'dashboard',
        'pettycash',
        ...VOUCHER_TYPE_MODULE_IDS,
        'alltransactions',
        'reports',
        'cashreconciliation',
        'docs',
      ],
      widgets: {
        showPettyCashChart: true,
        showBudgetVarianceWidget: true,
        showBulkApprovalQueue: true,
        showTopBarErpButton: true,
        showTopBarCashReconButton: true,
        showTopBarA4PrintButton: true,
        showTopBarAuditTrailButton: true,
      },
      permissions: {
        canBulkApproveReject: true,
        canDeleteVouchers: true,
        canEditApprovedVouchers: true,
        canApproveHighValue: true,
        canExportData: true,
      },
    },
  },
  campusOverrides: {},
};

const listeners = new Set<(cfg: VisibilityAccessConfig) => void>();

export function getStoredVisibilityConfig(): VisibilityAccessConfig {
  try {
    const raw = localStorage.getItem(VISIBILITY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.profiles) {
        const expandProfile = (base: RolePermissionProfile, override?: Partial<RolePermissionProfile>): RolePermissionProfile => {
          const merged = { ...base, ...(override || {}) };
          return {
            ...merged,
            modules: Array.isArray(merged.modules)
              ? expandLegacyTransactionModule(merged.modules)
              : base.modules,
          };
        };
        const rawOverrides = parsed.campusOverrides || {};
        const normalizedOverrides: Record<string, RolePermissionProfile> = {};
        for (const [cid, prof] of Object.entries(rawOverrides)) {
          const p = prof as RolePermissionProfile;
          normalizedOverrides[cid] = {
            ...p,
            modules: Array.isArray(p?.modules) ? expandLegacyTransactionModule(p.modules) : [],
          };
        }
        return {
          ...DEFAULT_VISIBILITY_CONFIG,
          ...parsed,
          profiles: {
            administration: expandProfile(
              DEFAULT_VISIBILITY_CONFIG.profiles.administration,
              parsed.profiles?.administration
            ),
            campus_head: expandProfile(
              DEFAULT_VISIBILITY_CONFIG.profiles.campus_head,
              parsed.profiles?.campus_head
            ),
          },
          campusOverrides: normalizedOverrides,
        };
      }
    }
  } catch {}
  return DEFAULT_VISIBILITY_CONFIG;
}

export function updateStoredVisibilityConfig(next: VisibilityAccessConfig) {
  try {
    localStorage.setItem(VISIBILITY_STORAGE_KEY, JSON.stringify(next));
  } catch {}
  listeners.forEach((fn) => fn(next));
  saveVisibilityConfigToCloud(next);
}

export function subscribeVisibilityConfig(fn: (cfg: VisibilityAccessConfig) => void) {
  listeners.add(fn);
  fn(getStoredVisibilityConfig());
  return () => {
    listeners.delete(fn);
  };
}

export function resolveActiveProfileForUser(
  cfg: VisibilityAccessConfig,
  currentUser: any,
  currentCampusId?: string
): RolePermissionProfile | null {
  // If Super Admin is previewing a role, return that role's profile
  if (cfg.previewRole === 'administration') {
    return cfg.profiles.administration;
  }
  if (cfg.previewRole === 'campus_head') {
    if (currentCampusId && currentCampusId !== 'all' && cfg.campusOverrides[currentCampusId]) {
      return cfg.campusOverrides[currentCampusId];
    }
    return cfg.profiles.campus_head;
  }

  // Pure Level 1 Platform Super Admin with no preview active has unrestricted access
  if (isLevel1SuperAdminUser(currentUser)) {
    return null;
  }

  // If logged in as a non-Level-1 user, honor selective user modules & read-only restrictions
  if (currentUser) {
    const cid = currentUser.campusId || currentCampusId;
    const baseProfile =
      cid && cid !== 'all' && cfg.campusOverrides[cid]
        ? cfg.campusOverrides[cid]
        : (() => {
            const roleStr = String(currentUser.role || currentUser.designation || '').toLowerCase();
            if (
              currentUser.permissionLevel === 'level_2_client_super_admin' ||
              currentUser.permissionLevel === 'level_3_main_campus_admin' ||
              roleStr.includes('admin') ||
              roleStr.includes('controller') ||
              roleStr.includes('director')
            ) {
              return cfg.profiles.administration;
            }
            return cfg.profiles.campus_head;
          })();

    const hasExplicitSelectiveModules =
      Array.isArray(currentUser.allowedModules) &&
      currentUser.allowedModules.length > 0 &&
      !currentUser.allowedModules.includes('all');

    if (isCampusAccountantUser(currentUser)) {
      const accountantCeiling = new Set<string>([
        ...CAMPUS_ACCOUNTANT_SIDEBAR_MODULES,
        ...VOUCHER_TYPE_MODULE_IDS,
      ]);
      const expandedModules = hasExplicitSelectiveModules
        ? Array.from(new Set([...expandLegacyTransactionModule(currentUser.allowedModules), 'gl_single', 'gl_all']))
        : expandLegacyTransactionModule([...CAMPUS_ACCOUNTANT_SIDEBAR_MODULES]);
      const restrictedModules = expandedModules.filter((m: string) => accountantCeiling.has(m));
      return {
        ...baseProfile,
        modules:
          restrictedModules.length > 0
            ? restrictedModules
            : expandLegacyTransactionModule([...CAMPUS_ACCOUNTANT_SIDEBAR_MODULES]),
      };
    }

    const effectiveModules = hasExplicitSelectiveModules
      ? expandLegacyTransactionModule(currentUser.allowedModules)
      : expandLegacyTransactionModule(baseProfile.modules);

    if (isUserReadOnlyRole(currentUser)) {
      return {
        ...baseProfile,
        modules: effectiveModules,
        permissions: {
          canBulkApproveReject: false,
          canDeleteVouchers: false,
          canEditApprovedVouchers: false,
          canApproveHighValue: false,
          canExportData: true,
        },
      };
    }

    if (hasExplicitSelectiveModules) {
      return {
        ...baseProfile,
        modules: effectiveModules,
      };
    }

    return baseProfile;
  }

  return null;
}

// Install global visibility check hook used by aplusEngine.js sidebar
export function installGlobalVisibilityHook() {
  window.__APLUS_VISIBILITY_CHECK__ = (moduleId: string, user?: any) => {
    const cfg = getStoredVisibilityConfig();
    if (cfg.previewRole !== 'super_admin') {
      const previewProfile = resolveActiveProfileForUser(cfg, user);
      if (!previewProfile) return true;
      const expandedPreviewModules = expandLegacyTransactionModule(previewProfile.modules);
      if (moduleId === 'gl_single' || moduleId === 'gl_all') {
        return expandedPreviewModules.includes(moduleId) || expandedPreviewModules.includes('reports');
      }
      if (moduleId === 'transaction') {
        return (
          expandedPreviewModules.includes('transaction') ||
          VOUCHER_TYPE_MODULE_IDS.some((id) => expandedPreviewModules.includes(id))
        );
      }
      return expandedPreviewModules.includes(moduleId);
    }
    if (isLevel1SuperAdminUser(user)) return true;
    const profile = resolveActiveProfileForUser(cfg, user);
    return isUserPermittedForModule(moduleId, user, profile?.modules || null);
  };
}

function formatPKR(val: number): string {
  return `Rs. ${Math.round(val || 0).toLocaleString('en-PK')}`;
}

export const BulkVoucherAndAccessManager: React.FC<{
  onNavigate?: (tab: string) => void;
  mode?: 'ledger' | 'standalone';
  defaultStatusFilter?: 'Pending' | 'Approved' | 'Rejected' | 'ALL';
}> = ({ onNavigate, mode = 'ledger', defaultStatusFilter = 'Pending' }) => {
  const {
    transactions,
    campuses,
    currentCampusId,
    setCurrentCampusId,
    accountHeads,
    currentUser,
    isSuperAdmin,
    updateVoucherStatus,
    updateTransaction,
    deleteTransaction,
    addTransaction,
    addTransactionsBatch,
    updateCampusModules,
    logActivity,
    orgSettings,
  } = useAccounting();

  const campusScope = useMemo(
    () =>
      resolveEffectiveCampusScope({
        campuses,
        currentUser,
        isSuperAdmin: Boolean(isSuperAdmin),
        currentCampusId,
      }),
    [campuses, currentUser, isSuperAdmin, currentCampusId]
  );

  const [visibilityConfig, setVisibilityConfig] = useState<VisibilityAccessConfig>(() =>
    getStoredVisibilityConfig()
  );
  const [activePanel, setActivePanel] = useState<
    | 'bulk_approval'
    | 'batch_import_queue'
    | 'super_admin_visibility'
    | 'campus_account_head_access'
    | 'full_ledger_pdf'
    | 'expense_suggester'
    | 'campus_auth_sync'
    | 'permission_engine'
  >(mode === 'standalone' ? 'super_admin_visibility' : 'bulk_approval');

  // Bulk Voucher Selection & Filter State
  const [statusFilter, setStatusFilter] = useState<'Pending' | 'Approved' | 'Rejected' | 'ALL'>(defaultStatusFilter);
  const [voucherTypeFilter, setVoucherTypeFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [datePreset, setDatePreset] = useState<'ALL' | 'TODAY' | 'WEEK' | 'MONTH' | 'FY'>('ALL');
  const [sortState, setSortState] = useState<LedgerSortState>({ key: null, direction: 'desc' });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showUnassignedOnly, setShowUnassignedOnly] = useState<boolean>(false);
  const [allotTargetCampusId, setAllotTargetCampusId] = useState<string>('');
  const [isSyncingSubCampuses, setIsSyncingSubCampuses] = useState<boolean>(false);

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
  const [batchRemarks, setBatchRemarks] = useState<string>('');
  const [expandedVoucherIds, setExpandedVoucherIds] = useState<string[]>([]);
  const [toastBanner, setToastBanner] = useState<{
    type: 'approve' | 'reject' | 'info';
    text: string;
  } | null>(null);

  const toggleExpandRow = (voucherId: string) => {
    setExpandedVoucherIds((prev) =>
      prev.includes(voucherId)
        ? prev.filter((id) => id !== voucherId)
        : [...prev, voucherId]
    );
  };

  const handleToggleExpandAllFiltered = () => {
    const visibleIds = filteredVouchers.map((v) => v.id);
    const allExpanded =
      visibleIds.length > 0 &&
      visibleIds.every((id) => expandedVoucherIds.includes(id));
    if (allExpanded) {
      setExpandedVoucherIds((prev) =>
        prev.filter((id) => !visibleIds.includes(id))
      );
    } else {
      setExpandedVoucherIds((prev) =>
        Array.from(new Set([...prev, ...visibleIds]))
      );
    }
  };

  // Super Admin Visibility Editor Target State
  const [targetScope, setTargetScope] = useState<'administration' | 'campus_head' | string>('campus_head');

  // Dedicated Voucher Editor State
  const [editingVoucherId, setEditingVoucherId] = useState<string | null>(null);
  const [isVoucherEditorOpen, setIsVoucherEditorOpen] = useState(false);
  const [voucherToDeleteSingle, setVoucherToDeleteSingle] = useState<any | null>(null);
  const [isBulkDeleteConfirmOpen, setIsBulkDeleteConfirmOpen] = useState(false);

  // Batch Processing Queue State (Async Generator Chunked Importer)
  const [batchRawInput, setBatchRawInput] = useState<string>('');
  const [batchFileName, setBatchFileName] = useState<string>('');
  const [batchChunkSize, setBatchChunkSize] = useState<number>(40);
  const [batchDuplicatePolicy, setBatchDuplicatePolicy] = useState<DuplicatePolicy>('skip');
  const [batchTargetCampusId, setBatchTargetCampusId] = useState<string>(
    () =>
      campusScope.lockedCampusId ||
      (currentCampusId !== 'all' ? currentCampusId : '') ||
      campusScope.authorizedCampuses[0]?.id ||
      campuses[0]?.id ||
      'campus-khiali'
  );
  const [batchQueueRunning, setBatchQueueRunning] = useState<boolean>(false);
  const [batchQueueProgress, setBatchQueueProgress] = useState<VoucherBatchProgress | null>(null);
  const [batchQueueSummary, setBatchQueueSummary] = useState<VoucherBatchSummary | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);
  const batchFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (campusScope.lockedCampusId) {
      setBatchTargetCampusId(campusScope.lockedCampusId);
    } else if (
      currentCampusId !== 'all' &&
      campusScope.allowedCampusIds.has(currentCampusId)
    ) {
      setBatchTargetCampusId(currentCampusId);
    }
  }, [campusScope.lockedCampusId, campusScope.allowedCampusIds, currentCampusId]);

  useEffect(() => {
    return () => {
      batchAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    installGlobalVisibilityHook();
    const unsub = subscribeVisibilityConfig(setVisibilityConfig);
    loadVisibilityConfigFromCloud().then((cloudCfg) => {
      if (cloudCfg && cloudCfg.profiles) {
        updateStoredVisibilityConfig({
          ...DEFAULT_VISIBILITY_CONFIG,
          ...cloudCfg,
        });
      }
    });
    return unsub;
  }, []);

  const activeRoleProfile = useMemo(
    () => resolveActiveProfileForUser(visibilityConfig, currentUser, currentCampusId),
    [visibilityConfig, currentUser, currentCampusId]
  );

  const canPerformBulkActions =
    !activeRoleProfile || activeRoleProfile.permissions.canBulkApproveReject;
  const canApproveHighValue =
    !activeRoleProfile || activeRoleProfile.permissions.canApproveHighValue;

  // Normalize voucher status helper
  const getNormalizedStatus = (st?: string): 'Pending' | 'Approved' | 'Rejected' => {
    if (st === 'Approved' || st === 'Posted' || st === 'Paid') return 'Approved';
    if (st === 'Rejected' || st === 'Cancelled') return 'Rejected';
    return 'Pending';
  };

  const applyDatePreset = (preset: 'ALL' | 'TODAY' | 'WEEK' | 'MONTH' | 'FY') => {
    setDatePreset(preset);
    const now = new Date();
    const toIso = (d: Date) => d.toISOString().slice(0, 10);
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
      const firstOfMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
      setDateFrom(firstOfMonth);
      setDateTo(toIso(now));
    } else if (preset === 'FY') {
      setDateFrom('2026-07-01');
      setDateTo('2027-06-30');
    }
  };

  const handleResetAllFilters = () => {
    setStatusFilter('ALL');
    setVoucherTypeFilter('ALL');
    setCurrentCampusId('all');
    setShowUnassignedOnly(false);
    setSearchQuery('');
    setDateFrom('');
    setDateTo('');
    setDatePreset('ALL');
  };

  const unassignedVouchers = useMemo(() => {
    if (!campuses || campuses.length === 0) return [];
    return (transactions || []).filter((tx) => {
      const raw = String(tx.campusId || '').trim();
      if (!raw || raw.toLowerCase() === 'all') return true;
      const canon = resolveCanonicalCampusId(raw, campuses);
      return !canon || !campuses.some((c) => c.id === canon);
    });
  }, [transactions, campuses]);

  const unassignedIdSet = useMemo(
    () => new Set(unassignedVouchers.map((tx) => tx.id)),
    [unassignedVouchers]
  );

  const hasActiveFilters =
    statusFilter !== 'ALL' ||
    voucherTypeFilter !== 'ALL' ||
    currentCampusId !== 'all' ||
    showUnassignedOnly ||
    searchQuery.trim() !== '' ||
    dateFrom !== '' ||
    dateTo !== '';

  // Scoped transactions for Bulk Action Queue
  const filteredVouchers = useMemo(() => {
    const filtered = (transactions || []).filter((tx) => {
      if (showUnassignedOnly) {
        if (!unassignedIdSet.has(tx.id)) return false;
      } else if (
        currentCampusId !== 'all' &&
        !doesRecordMatchCampus(tx.campusId, currentCampusId, campuses)
      ) {
        return false;
      }
      const norm = getNormalizedStatus(tx.status);
      if (statusFilter !== 'ALL' && norm !== statusFilter) return false;
      if (voucherTypeFilter !== 'ALL' && tx.voucherType !== voucherTypeFilter) return false;

      // Date-range filter (YYYY-MM-DD comparison)
      const txDate = (tx.date || '').slice(0, 10);
      if (dateFrom && txDate && txDate < dateFrom) return false;
      if (dateTo && txDate && txDate > dateTo) return false;

      if (searchQuery.trim()) {
        const resolvedCid = resolveCanonicalCampusId(tx.campusId, campuses);
        const campusObj = campuses.find((c) => c.id === (resolvedCid || tx.campusId));
        if (!matchesLedgerSearch(tx, searchQuery, campusObj)) {
          return false;
        }
      }
      return true;
    });
    return sortState.key
      ? sortLedgerTransactions(filtered, sortState.key, sortState.direction)
      : filtered;
  }, [
    transactions,
    campuses,
    currentCampusId,
    showUnassignedOnly,
    unassignedIdSet,
    statusFilter,
    voucherTypeFilter,
    dateFrom,
    dateTo,
    searchQuery,
    sortState,
  ]);

  const filteredTotalDebit = useMemo(
    () => filteredVouchers.reduce((sum, tx) => sum + (Number(tx.totalDebit) || 0), 0),
    [filteredVouchers]
  );

  const filteredTotalCredit = useMemo(
    () => filteredVouchers.reduce((sum, tx) => sum + (Number(tx.totalCredit) || 0), 0),
    [filteredVouchers]
  );

  // Current Balance based on current search & filter results:
  // Calculates net inflow/outflow across filtered vouchers (Receipt Vouchers CRV/BRV minus Payment Vouchers CPV/BPV, plus any net debit-credit movement)
  const filteredCurrentBalance = useMemo(() => {
    let netMovement = 0;
    filteredVouchers.forEach((tx) => {
      const amt = Number(tx.totalDebit) || Number(tx.totalCredit) || 0;
      if (tx.voucherType === 'BRV' || tx.voucherType === 'CRV') {
        netMovement += amt;
      } else if (tx.voucherType === 'BPV' || tx.voucherType === 'CPV') {
        netMovement -= amt;
      } else {
        netMovement += (Number(tx.totalDebit) || 0) - (Number(tx.totalCredit) || 0);
      }
    });
    return netMovement;
  }, [filteredVouchers]);

  const filteredStatusCounts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    filteredVouchers.forEach((tx) => {
      const st = getNormalizedStatus(tx.status);
      if (st === 'Approved') approved++;
      else if (st === 'Rejected') rejected++;
      else pending++;
    });
    return { pending, approved, rejected };
  }, [filteredVouchers]);

  const handleBulkDeleteSelected = () => {
    if (selectedVouchers.length === 0) return;
    setIsBulkDeleteConfirmOpen(true);
  };

  const confirmBulkDeleteSelected = () => {
    if (selectedVouchers.length === 0) {
      setIsBulkDeleteConfirmOpen(false);
      return;
    }
    const targets = [...selectedVouchers];
    const count = targets.length;
    targets.forEach((v) => {
      const c = campuses.find((cmp) => cmp.id === v.campusId);
      softDeleteRecord({
        recordType: 'VOUCHER',
        originalPayload: v,
        campusId: v.campusId,
        campusName: c?.name || 'Campus Branch',
        campusCode: c?.code || 'CMP',
        identifier: v.voucherNo,
        title: `${v.voucherType} - ${v.narration || 'General Ledger Voucher'}`,
        date: v.date,
        deletedByUserId: currentUser?.id || 'usr-controller',
        deletedByUserName: currentUser?.name || 'Authorized Controller',
        deletedByUserRole: currentUser?.role || 'Accountant',
        deletionReason: 'Deleted via Voucher Audit Ledger (Moved to Global Recycle Bin)',
      });
      deleteTransaction(v.id);
      logActivity(
        'DELETE_VOUCHER',
        'Voucher',
        v.id,
        `Voucher #${v.voucherNo} deleted by ${currentUser?.name || 'Administrator'} and archived to Global Recycle Bin`,
        v.campusId,
        v.totalDebit
      );
    });
    setIsBulkDeleteConfirmOpen(false);
    setSelectedIds([]);
    showToast('reject', `Deleted ${count} voucher(s) and moved to Global Recycle Bin (recoverable).`);
  };

  const handleDeleteSingleVoucher = (v: any) => {
    setVoucherToDeleteSingle(v);
  };

  const confirmDeleteSingleVoucher = () => {
    const v = voucherToDeleteSingle;
    if (!v) return;
    setVoucherToDeleteSingle(null);

    const c = campuses.find((cmp) => cmp.id === v.campusId);
    softDeleteRecord({
      recordType: 'VOUCHER',
      originalPayload: v,
      campusId: v.campusId,
      campusName: c?.name || 'Campus Branch',
      campusCode: c?.code || 'CMP',
      identifier: v.voucherNo,
      title: `${v.voucherType} - ${v.narration || 'General Ledger Voucher'}`,
      date: v.date,
      deletedByUserId: currentUser?.id || 'usr-campus-admin',
      deletedByUserName: currentUser?.name || 'Campus Administrator',
      deletedByUserRole: currentUser?.role || 'Campus Admin',
      deletionReason: 'Deleted by Campus Administrator (Moved to Global Recycle Bin for safe recovery)',
    });

    deleteTransaction(v.id);
    setSelectedIds((prev) => prev.filter((id) => id !== v.id));
    logActivity(
      'DELETE_VOUCHER',
      'Voucher',
      v.id,
      `Voucher #${v.voucherNo} deleted by Campus Administrator ${currentUser?.name || ''} and archived to Global Recycle Bin`,
      v.campusId,
      v.totalDebit
    );
    showToast('reject', `Voucher #${v.voucherNo} deleted and moved to Global Recycle Bin (recoverable).`);
  };

  const pendingVouchersInCampus = useMemo(
    () =>
      (transactions || []).filter((tx) => {
        const matchesCampus = showUnassignedOnly
          ? unassignedIdSet.has(tx.id)
          : currentCampusId === 'all' ||
            doesRecordMatchCampus(tx.campusId, currentCampusId, campuses);
        return matchesCampus && getNormalizedStatus(tx.status) === 'Pending';
      }),
    [transactions, currentCampusId, campuses, showUnassignedOnly, unassignedIdSet]
  );

  const handleBulkAllotToCampus = () => {
    if (!campusScope.canSwitchCampuses) return;
    if (selectedIds.length === 0) {
      showToast('info', 'Select one or more vouchers to allot to a campus.');
      return;
    }
    const targetCampus = campuses.find((c) => c.id === allotTargetCampusId);
    if (!targetCampus) {
      showToast('info', 'Choose a target campus before allotting selected vouchers.');
      return;
    }
    if (typeof updateTransaction !== 'function') {
      showToast('reject', 'Voucher update action is unavailable right now.');
      return;
    }

    const targets = (transactions || []).filter((tx) => selectedIds.includes(tx.id));
    let updatedCount = 0;
    const lockedVoucherNos: string[] = [];
    const updatedNos: string[] = [];

    for (const v of targets) {
      try {
        updateTransaction(v.id, {
          campusId: targetCampus.id,
          ...(targetCampus.clientId ? { clientId: targetCampus.clientId } : {}),
        });
        updatedCount += 1;
        updatedNos.push(v.voucherNo);
      } catch {
        lockedVoucherNos.push(v.voucherNo);
      }
    }

    if (updatedCount > 0) {
      logActivity(
        'UPDATE',
        'Voucher',
        updatedNos.slice(0, 3).join(', ') + (updatedNos.length > 3 ? ` (+${updatedNos.length - 3} more)` : ''),
        `Allotted ${updatedCount} voucher(s) to campus ${targetCampus.name} (${targetCampus.code}) by ${currentUser?.name || 'Administrator'}`,
        targetCampus.id,
        targets.reduce((sum, v) => sum + (Number(v.totalDebit) || 0), 0),
        {
          bulkAction: 'ALLOT_CAMPUS',
          targetCampusId: targetCampus.id,
          targetCampusName: targetCampus.name,
          voucherCount: updatedCount,
          voucherNumbers: updatedNos,
        }
      );
      setSelectedIds([]);
      showToast(
        'approve',
        `Allotted ${updatedCount} voucher(s) to ${targetCampus.name} (${targetCampus.code}).` +
          (lockedVoucherNos.length > 0 ? ` Skipped ${lockedVoucherNos.length} locked entry(s).` : '')
      );
    } else if (lockedVoucherNos.length > 0) {
      showToast(
        'reject',
        `Could not allot ${lockedVoucherNos.length} voucher(s) because their accounting period is locked.`
      );
    }
  };

  const selectedVouchers = useMemo(
    () => (transactions || []).filter((tx) => selectedIds.includes(tx.id)),
    [transactions, selectedIds]
  );

  const selectedTotalDebit = useMemo(
    () => selectedVouchers.reduce((sum, tx) => sum + (Number(tx.totalDebit) || 0), 0),
    [selectedVouchers]
  );

  const selectedTotalCredit = useMemo(
    () => selectedVouchers.reduce((sum, tx) => sum + (Number(tx.totalCredit) || 0), 0),
    [selectedVouchers]
  );

  const showToast = (type: 'approve' | 'reject' | 'info', text: string) => {
    setToastBanner({ type, text });
    setTimeout(() => setToastBanner(null), 5000);
  };

  const handleSyncAllSubCampuses = async () => {
    setIsSyncingSubCampuses(true);
    try {
      const summary = await syncAllRemainingSubCampusData();
      const unassignedTotal = summary.unassignedVouchers + summary.unassignedPettyCash;
      showToast(
        unassignedTotal > 0 ? 'info' : 'approve',
        `Synced ${summary.orgsSynced} org${summary.orgsSynced === 1 ? '' : 's'}, ${
          summary.campusesSynced
        } campuses, ${summary.vouchersSynced} vouchers & ${
          summary.pettyCashSynced
        } petty cash slips (${summary.repairedCampusLinks} links repaired, ${
          summary.pushedBackToCloud
        } pushed to cloud${
          unassignedTotal > 0 ? `, ${unassignedTotal} unassigned remaining` : ''
        }).`
      );
    } catch (err: any) {
      showToast('reject', err?.message || 'Unable to sync remaining sub-campus data.');
    } finally {
      setIsSyncingSubCampuses(false);
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllFiltered = () => {
    const visibleIds = filteredVouchers.map((v) => v.id);
    const allSelected =
      visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleSelectAllPending = () => {
    setStatusFilter('Pending');
    setSelectedIds(pendingVouchersInCampus.map((v) => v.id));
  };

  // SIMULTANEOUS BULK APPROVE OR REJECT HANDLER
  const handleExecuteBulkStatusUpdate = (targetStatus: 'Approved' | 'Rejected' | 'Pending') => {
    if (selectedVouchers.length === 0) return;

    if (!canPerformBulkActions) {
      showToast(
        'reject',
        'Permission Restricted: Super Admin has disabled Bulk Approve/Reject for this role profile.'
      );
      return;
    }

    // Check Configurable Approval Matrix Thresholds based on role and hierarchy
    if (targetStatus === 'Approved') {
      const currentRole =
        visibilityConfig.previewRole === 'administration'
          ? 'School Client / Organization Owner'
          : visibilityConfig.previewRole === 'campus_head'
          ? 'Sub-Campus Principal / Campus Head'
          : isSuperAdmin
          ? 'Platform Creator / Super Admin'
          : currentUser?.role || 'Campus Senior Accountant';

      for (const v of selectedVouchers) {
        const amt = Number(v.totalDebit) || 0;
        const vType = ((v as any).type || (v as any).voucherType || v.voucherNo?.slice(0, 3) || 'CPV') as any;
        const evalResult = evaluateVoucherApprovalAuthorization({
          amount: amt,
          voucherType: vType,
          userRole: currentRole,
          isSuperAdmin: isSuperAdmin || visibilityConfig.previewRole === 'administration',
          voucherCreator: (v as any).createdBy,
          currentUserUsername: currentUser?.username,
        });

        if (!evalResult.isAuthorized) {
          showToast(
            'reject',
            `Approval Matrix Threshold Exceeded for voucher #${v.voucherNo}: ${evalResult.reason}`
          );
          return;
        }
      }
    }

    const officerName =
      visibilityConfig.previewRole === 'administration'
        ? 'Administration Controller'
        : visibilityConfig.previewRole === 'campus_head'
        ? 'Campus Head / Principal'
        : currentUser?.name || 'Super Administrator';

    const officerRole =
      visibilityConfig.previewRole === 'administration'
        ? 'Administration'
        : visibilityConfig.previewRole === 'campus_head'
        ? 'Campus Head'
        : isSuperAdmin
        ? 'Super Administrator'
        : 'Campus Accountant';

    const remarksText =
      batchRemarks.trim() ||
      (targetStatus === 'Approved'
        ? `Simultaneous Bulk Approval (${selectedVouchers.length} vouchers) by ${officerName}`
        : targetStatus === 'Rejected'
        ? `Simultaneous Bulk Rejection (${selectedVouchers.length} vouchers) by ${officerName} — Requires supporting documentation`
        : `Moved back to Pending ReviewQueue by ${officerName}`);

    const voucherNos: string[] = [];
    selectedVouchers.forEach((voucher) => {
      voucherNos.push(voucher.voucherNo);
      updateVoucherStatus(voucher.id, targetStatus, officerName, officerRole, remarksText);
    });

    logActivity(
      'STATUS_CHANGE',
      'Voucher',
      voucherNos.slice(0, 3).join(', ') + (voucherNos.length > 3 ? ` (+${voucherNos.length - 3} more)` : ''),
      `Simultaneous Bulk ${targetStatus}: ${selectedVouchers.length} vouchers (${voucherNos.join(', ')}) totaling ${formatPKR(selectedTotalDebit)}. Remarks: ${remarksText}`,
      currentCampusId === 'all' ? selectedVouchers[0]?.campusId || 'all' : currentCampusId,
      selectedTotalDebit,
      {
        bulkAction: targetStatus,
        voucherCount: selectedVouchers.length,
        voucherNumbers: voucherNos,
        performedBy: officerName,
        performedByRole: officerRole,
        remarks: remarksText,
      }
    );

    const count = selectedVouchers.length;
    const totalFormatted = formatPKR(selectedTotalDebit);
    setSelectedIds([]);
    setBatchRemarks('');

    if (targetStatus === 'Approved') {
      showToast(
        'approve',
        `Simultaneously Approved ${count} voucher(s) (${voucherNos.join(', ')}) totaling ${totalFormatted}!`
      );
    } else if (targetStatus === 'Rejected') {
      showToast(
        'reject',
        `Simultaneously Rejected ${count} voucher(s) (${voucherNos.join(', ')}) totaling ${totalFormatted}.`
      );
    } else {
      showToast(
        'info',
        `Moved ${count} voucher(s) (${voucherNos.join(', ')}) to Pending Queue for bulk verification.`
      );
    }
  };

  // Seed 4 realistic Pending Vouchers so administrators can test bulk approve/reject immediately
  const handleGenerateSamplePendingVouchers = () => {
    const targetCampus =
      currentCampusId === 'all' ? campuses[0]?.id || 'campus-khiali' : currentCampusId;
    const today = new Date().toISOString().slice(0, 10);

    const sampleConfigs = [
      {
        type: 'BPV' as const,
        narration: 'Pending Vendor Bill: Lab Microscopes & Chemistry Glassware Batch #14',
        drCode: '5049',
        drName: 'Science & Computer Lab Consumables',
        crCode: '1020',
        crName: 'Main Bank Account',
        amount: 34500,
      },
      {
        type: 'CPV' as const,
        narration: 'Pending Cash Voucher: Mid-Term Exam Answer Sheet Printing & Stationery',
        drCode: '5014',
        drName: 'Printing & Stationery',
        crCode: '1018',
        crName: 'Cash in Hand',
        amount: 18200,
      },
      {
        type: 'BRV' as const,
        narration: 'Pending Bank Receipt: Group Tuition & Admission Challan Batch Deposit',
        drCode: '1020',
        drName: 'Main Bank Account',
        crCode: '4001',
        crName: 'Tuition Fee Income',
        amount: 64000,
      },
      {
        type: 'JV' as const,
        narration: 'Pending Journal Adjustment: Campus Generator Fuel & Maintenance Allocation',
        drCode: '5043',
        drName: 'Building & Electrical Repairs',
        crCode: '1018',
        crName: 'Cash in Hand',
        amount: 12800,
      },
    ];

    const createdIds: string[] = [];
    sampleConfigs.forEach((cfg, idx) => {
      const vNo = `${cfg.type}-PND-${Date.now().toString().slice(-3)}-${idx + 1}`;
      const drHead = accountHeads.find((a) => a.accountId === cfg.drCode || a.code === cfg.drCode);
      const crHead = accountHeads.find((a) => a.accountId === cfg.crCode || a.code === cfg.crCode);

      const created = addTransaction({
        voucherNo: vNo,
        voucherType: cfg.type,
        campusId: targetCampus,
        date: today,
        narration: cfg.narration,
        status: 'Pending',
        preparedBy: 'Campus Accounts Officer',
        totalDebit: cfg.amount,
        totalCredit: cfg.amount,
        entries: [
          {
            id: `pnd-dr-${Date.now()}-${idx}`,
            accountId: drHead?.id || `acc-${cfg.drCode}`,
            accountCode: drHead?.code || cfg.drCode,
            accountName: drHead?.name || cfg.drName,
            description: cfg.narration,
            debit: cfg.amount,
            credit: 0,
          },
          {
            id: `pnd-cr-${Date.now()}-${idx}`,
            accountId: crHead?.id || `acc-${cfg.crCode}`,
            accountCode: crHead?.code || cfg.crCode,
            accountName: crHead?.name || cfg.crName,
            description: cfg.narration,
            debit: 0,
            credit: cfg.amount,
          },
        ],
      });
      if (created?.id) {
        createdIds.push(created.id);
        // Ensure status is explicitly Pending even if logged in as Super Admin
        updateVoucherStatus(
          created.id,
          'Pending',
          'Campus Accounts Officer',
          'Campus Accountant',
          'Submitted to Pending Queue for Administrator Bulk Review'
        );
      }
    });

    setStatusFilter('Pending');
    setSelectedIds(createdIds);
    showToast(
      'info',
      'Created & selected 4 Pending Vouchers (BPV, CPV, BRV, JV) ready for simultaneous Bulk Approve or Reject!'
    );
  };

  // Super Admin Visibility Matrix Helpers
  const currentEditingProfile: RolePermissionProfile = useMemo(() => {
    if (targetScope === 'administration') {
      return visibilityConfig.profiles.administration;
    }
    if (targetScope === 'campus_head') {
      return visibilityConfig.profiles.campus_head;
    }
    return (
      visibilityConfig.campusOverrides[targetScope] ||
      visibilityConfig.profiles.campus_head
    );
  }, [visibilityConfig, targetScope]);

  const updateTargetProfile = (updater: (prev: RolePermissionProfile) => RolePermissionProfile) => {
    const updatedProfile = updater(currentEditingProfile);
    let nextConfig: VisibilityAccessConfig;

    if (targetScope === 'administration') {
      nextConfig = {
        ...visibilityConfig,
        profiles: {
          ...visibilityConfig.profiles,
          administration: updatedProfile,
        },
      };
    } else if (targetScope === 'campus_head') {
      nextConfig = {
        ...visibilityConfig,
        profiles: {
          ...visibilityConfig.profiles,
          campus_head: updatedProfile,
        },
      };
      // Sync default campus_head modules to campuses without explicit overrides
      campuses.forEach((c) => {
        if (!visibilityConfig.campusOverrides[c.id]) {
          updateCampusModules?.(c.id, updatedProfile.modules);
        }
      });
    } else {
      nextConfig = {
        ...visibilityConfig,
        campusOverrides: {
          ...visibilityConfig.campusOverrides,
          [targetScope]: updatedProfile,
        },
      };
      updateCampusModules?.(targetScope, updatedProfile.modules);
    }

    updateStoredVisibilityConfig(nextConfig);
  };

  const handleToggleModuleForTarget = (moduleId: string) => {
    updateTargetProfile((prev) => {
      const exists = prev.modules.includes(moduleId);
      const nextModules = exists
        ? prev.modules.filter((m) => m !== moduleId)
        : [...prev.modules, moduleId];
      return { ...prev, modules: nextModules };
    });
  };

  const handleApplyPreset = (preset: 'all' | 'admin_standard' | 'campus_head_essential' | 'accounting_only') => {
    const allIds = ALL_SYSTEM_MODULES.map((m) => m.id);
    if (preset === 'all') {
      updateTargetProfile((prev) => ({
        ...prev,
        modules: allIds,
        widgets: {
          showPettyCashChart: true,
          showBudgetVarianceWidget: true,
          showBulkApprovalQueue: true,
          showTopBarErpButton: true,
          showTopBarCashReconButton: true,
          showTopBarA4PrintButton: true,
          showTopBarAuditTrailButton: true,
        },
        permissions: {
          canBulkApproveReject: true,
          canDeleteVouchers: true,
          canEditApprovedVouchers: true,
          canApproveHighValue: true,
          canExportData: true,
        },
      }));
      showToast('info', 'Applied Full Unrestricted Access Preset');
    } else if (preset === 'admin_standard') {
      updateTargetProfile(() => DEFAULT_VISIBILITY_CONFIG.profiles.administration);
      showToast('info', 'Applied Standard Administration Controller Preset');
    } else if (preset === 'campus_head_essential') {
      updateTargetProfile(() => DEFAULT_VISIBILITY_CONFIG.profiles.campus_head);
      showToast('info', 'Applied Campus Head / Principal Essentials Preset');
    } else if (preset === 'accounting_only') {
      updateTargetProfile((prev) => ({
        ...prev,
        modules: [
          'dashboard',
          'pettycash',
          ...VOUCHER_TYPE_MODULE_IDS,
          'alltransactions',
          'reports',
          'accounts',
          'reconciliation',
          'cashreconciliation',
        ],
        widgets: {
          ...prev.widgets,
          showTopBarErpButton: false,
        },
      }));
      showToast('info', 'Applied Core Voucher & Petty Cash Only Preset (ERP Hidden)');
    }
  };

  const handleSetPreviewRole = (role: 'super_admin' | 'administration' | 'campus_head') => {
    const next: VisibilityAccessConfig = {
      ...visibilityConfig,
      previewRole: role,
    };
    updateStoredVisibilityConfig(next);
    showToast(
      'info',
      role === 'super_admin'
        ? 'Restored Full Super Admin View'
        : `Active Live Preview: Viewing system as ${
            role === 'administration' ? 'Administration Controller' : 'Campus Head / Principal'
          }`
    );
  };

  const handleBatchFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBatchFileName(file.name);
    setBatchQueueSummary(null);
    setBatchQueueProgress(null);
    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = String(ev.target?.result || '');
      if (!content.trim()) {
        showToast('reject', 'Selected file is empty.');
        return;
      }
      setBatchRawInput(content);
      showToast('info', `Loaded "${file.name}" into the Batch Processing Queue. Configure chunk size and start.`);
    };
    reader.readAsText(file);
    if (batchFileInputRef.current) batchFileInputRef.current.value = '';
  };

  const handleStartBatchImportQueue = async () => {
    if (batchQueueRunning || !batchRawInput.trim()) return;
    if (isUserReadOnlyRole(currentUser)) {
      showToast('reject', 'Read-only account cannot run batch ledger imports.');
      return;
    }

    const controller = new AbortController();
    batchAbortRef.current = controller;
    setBatchQueueRunning(true);
    setBatchQueueSummary(null);
    setBatchQueueProgress(null);

    const allowedIds =
      campusScope.canSwitchCampuses && campusScope.allowedCampusIds.size > 0
        ? Array.from(campusScope.allowedCampusIds)
        : [batchTargetCampusId];

    try {
      const iterator = voucherBatchWriteQueue({
        rawInput: batchRawInput,
        parseOptions: {
          accountHeads,
          campuses,
          allowedCampusIds: allowedIds,
          defaultCampusId: batchTargetCampusId,
          existingVouchers: transactions,
          createdByName: currentUser?.name || currentUser?.username || 'Batch Queue',
          isSuperAdmin: Boolean(isSuperAdmin),
        },
        chunkSize: batchChunkSize,
        yieldDelayMs: 12,
        duplicatePolicy: batchDuplicatePolicy,
        signal: controller.signal,
        commitBatch:
          typeof addTransactionsBatch === 'function'
            ? (chunk, opts) => addTransactionsBatch(chunk, opts)
            : undefined,
        commitSingleFallback: (item) => addTransaction(item),
      });

      let finalSummary: VoucherBatchSummary | null = null;
      while (true) {
        const step = await iterator.next();
        if (step.done) {
          finalSummary = step.value;
          break;
        }
        setBatchQueueProgress(step.value);
      }

      if (finalSummary) {
        setBatchQueueSummary(finalSummary);
        logActivity(
          'VOUCHERS_BATCH_QUEUE_IMPORT',
          'Voucher',
          `queue-${Date.now()}`,
          `Async-generator batch queue ${finalSummary.status}: ${finalSummary.importedCount} imported, ${finalSummary.skippedCount} skipped, ${finalSummary.failedCount} failed across ${finalSummary.totalChunks} chunk(s).`,
          batchTargetCampusId
        );
        if (finalSummary.status === 'cancelled') {
          showToast(
            'info',
            `Batch queue paused/cancelled after ${finalSummary.importedCount} imported voucher(s).`
          );
        } else if (finalSummary.status === 'error') {
          showToast(
            'reject',
            finalSummary.errors[0] || 'Batch queue failed to parse input.'
          );
        } else {
          showToast(
            'approve',
            `Batch queue completed: ${finalSummary.importedCount} voucher(s) written in ${finalSummary.totalChunks} chunk(s).`
          );
        }
      }
    } catch (err: any) {
      showToast('reject', err?.message || 'Batch queue execution encountered an error.');
    } finally {
      batchAbortRef.current = null;
      setBatchQueueRunning(false);
    }
  };

  const handleCancelBatchQueue = () => {
    batchAbortRef.current?.abort();
  };

  if (!currentUser || !getVerifiedProfile()) {
    return (
      <section className="max-w-3xl mx-auto px-4 sm:px-6 my-8 print:hidden">
        <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 rounded-2xl p-6 text-center text-slate-700 dark:text-slate-200 shadow-xs">
          <Lock className="w-7 h-7 text-rose-500 mx-auto mb-2" />
          <h3 className="text-sm font-black text-slate-900 dark:text-white">Authentication Required</h3>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
            Sign in with a verified account to access Ledger Batch Governance &amp; Access Control.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 mb-6 print:hidden">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E8ECF4] dark:border-slate-800 shadow-xs overflow-hidden">
        {/* Top Command Header */}
        <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-b border-[#E8ECF4] dark:border-slate-800 px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-700 dark:text-emerald-300 shrink-0">
              <CheckSquare className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider">
                <span>Ledger Batch Governance</span>
                <span aria-hidden="true">·</span>
                <span>Super Admin Visibility & Role Access Control</span>
              </div>
              <h2 className="text-base sm:text-lg font-black tracking-tight text-slate-900 dark:text-white">
                Bulk Pending Voucher Approval &amp; Super Admin Role Visibility Matrix
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented Mode Switcher */}
            <div className="flex flex-wrap items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-[#E2E8F0] dark:border-slate-700 gap-0.5">
              <button
                type="button"
                onClick={() => setActivePanel('bulk_approval')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activePanel === 'bulk_approval'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <FileCheck2 className="w-3.5 h-3.5" />
                <span>Bulk Voucher Approval ({pendingVouchersInCampus.length} Pending)</span>
              </button>

              <button
                type="button"
                onClick={() => setActivePanel('batch_import_queue')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activePanel === 'batch_import_queue'
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="Chunked async-generator import queue for large CSV/JSON voucher volumes"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Batch Import Queue</span>
              </button>

              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => setActivePanel('super_admin_visibility')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                    activePanel === 'super_admin_visibility'
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Super Admin Visibility</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setActivePanel('full_ledger_pdf')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activePanel === 'full_ledger_pdf'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="Export formatted, print-ready full transaction ledger PDF with authorized signature lines"
              >
                <Printer
                  className={`w-3.5 h-3.5 ${
                    activePanel === 'full_ledger_pdf' ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                />
                <span>Export Full Ledger PDF</span>
              </button>

              <button
                type="button"
                onClick={() => setActivePanel('campus_account_head_access')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activePanel === 'campus_account_head_access'
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="Campus Permission Levels (Level 1-5 RBAC) & Campus Account Head Access Panel"
              >
                <ShieldCheck
                  className={`w-3.5 h-3.5 ${
                    activePanel === 'campus_account_head_access' ? 'text-white' : 'text-blue-600'
                  }`}
                />
                <span>Campus Account Head Access</span>
              </button>

              <button
                type="button"
                onClick={() => setActivePanel('expense_suggester')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activePanel === 'expense_suggester'
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Sparkles
                  className={`w-3.5 h-3.5 ${
                    activePanel === 'expense_suggester' ? 'text-white' : 'text-indigo-600 dark:text-indigo-400'
                  }`}
                />
                <span>AI Expense Suggester</span>
              </button>

              <button
                type="button"
                onClick={() => setActivePanel('campus_auth_sync')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activePanel === 'campus_auth_sync'
                    ? 'bg-amber-600 text-white shadow-2xs'
                    : 'text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <KeyRound
                  className={`w-3.5 h-3.5 ${
                    activePanel === 'campus_auth_sync' ? 'text-white' : 'text-amber-600'
                  }`}
                />
                <span>Campus DB Auth</span>
              </button>

              <button
                type="button"
                onClick={() => setActivePanel('permission_engine')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activePanel === 'permission_engine'
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="Centralized Permission Engine: Role Assignment & Matrix Enforcement"
              >
                <Sliders
                  className={`w-3.5 h-3.5 ${
                    activePanel === 'permission_engine' ? 'text-white' : 'text-indigo-600 dark:text-indigo-400'
                  }`}
                />
                <span>Permission Engine (RBAC)</span>
              </button>
            </div>

            {/* Super Admin Live Role Preview Selector */}
            {isSuperAdmin && (
              <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs">
                <Eye className="w-3.5 h-3.5 text-amber-600" />
                <span className="text-slate-600 dark:text-slate-300 font-medium hidden sm:inline">View As:</span>
                <select
                  value={visibilityConfig.previewRole}
                  onChange={(e) =>
                    handleSetPreviewRole(
                      e.target.value as 'super_admin' | 'administration' | 'campus_head'
                    )
                  }
                  className="bg-transparent text-amber-700 dark:text-amber-300 font-bold focus:outline-none cursor-pointer"
                  aria-label="Preview Role Visibility"
                >
                  <option value="super_admin" className="text-slate-900 dark:text-white">
                    Super Admin (All Modules)
                  </option>
                  <option value="administration" className="text-slate-900 dark:text-white">
                    Administration View
                  </option>
                  <option value="campus_head" className="text-slate-900 dark:text-white">
                    Campus Head View
                  </option>
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Active Role Preview Banner */}
        {visibilityConfig.previewRole !== 'super_admin' && (
          <div className="bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 dark:text-amber-200">
            <div className="flex items-center gap-2 font-semibold">
              <Eye className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Super Admin Preview Active: You are currently experiencing the interface with{' '}
                <strong className="uppercase">
                  {visibilityConfig.previewRole === 'administration'
                    ? 'Administration / Finance Controller'
                    : 'Campus Head / Principal'}
                </strong>{' '}
                visibility & permission rules ({activeRoleProfile?.modules.length} modules enabled).
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleSetPreviewRole('super_admin')}
              className="px-2.5 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-bold text-[11px] cursor-pointer"
            >
              Exit Preview & Restore Super Admin
            </button>
          </div>
        )}

        {/* Toast Feedback Banner */}
        {toastBanner && (
          <div
            className={`px-5 py-3 border-b flex items-center justify-between text-xs font-bold ${
              toastBanner.type === 'approve'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : toastBanner.type === 'reject'
                ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                : 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 text-blue-900 dark:text-blue-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {toastBanner.type === 'approve' && (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
              {toastBanner.type === 'reject' && (
                <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              )}
              {toastBanner.type === 'info' && (
                <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
              )}
              <span>{toastBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setToastBanner(null)}
              className="underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* PANEL 1: BULK PENDING VOUCHER APPROVAL & REJECTION INTERFACE */}
        {activePanel === 'bulk_approval' && (
          <div className="p-5 space-y-4">
            {/* Filter & Selection Toolbar: Search Bar, Date-Range Picker, Campus & Voucher Type */}
            <div className="bg-slate-50 dark:bg-slate-800/70 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3.5">
              {/* Row 1: Search Input + Campus Filter + Voucher Type Filter + Actions */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                {/* Multi-Field Search Bar */}
                <div className="md:col-span-5 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    data-testid="manager-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by narration, voucher #, account title, cheque #, or amount..."
                    aria-label="Search vouchers by narration, voucher number, account title, campus, or amount"
                    className="w-full pl-9 pr-8 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 transition-colors"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      title="Clear search query"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Campus Selector (Relevant Campus or Consolidated All Campuses) */}
                <div className="md:col-span-3 flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2">
                  <Building2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                  <select
                    value={currentCampusId}
                    onChange={(e) => setCurrentCampusId(e.target.value)}
                    className="w-full bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer"
                    aria-label="Filter by Relevant Campus or Consolidated All Campuses"
                  >
                    <option value="all">Consolidated — All Campuses ({campuses.length})</option>
                    {campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Voucher Type Selector */}
                <div className="md:col-span-2 flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2">
                  <Filter className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                  <select
                    value={voucherTypeFilter}
                    onChange={(e) => setVoucherTypeFilter(e.target.value)}
                    className="w-full bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer"
                    aria-label="Filter by Voucher Type"
                  >
                    <option value="ALL">All Types (5)</option>
                    <option value="BPV">BPV — Bank Payment</option>
                    <option value="BRV">BRV — Bank Receipt</option>
                    <option value="CPV">CPV — Cash Payment</option>
                    <option value="CRV">CRV — Cash Receipt</option>
                    <option value="JV">JV — Journal Voucher</option>
                  </select>
                </div>

                {/* Quick Create New Voucher Button */}
                <div className="md:col-span-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => onNavigate?.('transaction')}
                    className="w-full px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                    title="Create a new real voucher (BPV, BRV, CPV, CRV, JV) from scratch"
                  >
                    <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
                    <span>+ New Voucher</span>
                  </button>
                </div>
              </div>

              {/* Row 2: Date-Range Picker (From Date & To Date) + Quick Date Presets + Filtered Entry Count Badge */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>Date Range:</span>
                  </div>

                  <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 transition-colors focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20">
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">From</span>
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={(e) => {
                        setDateFrom(e.target.value);
                        setDatePreset('ALL');
                      }}
                      aria-label="Filter vouchers from start date"
                      className="text-xs font-mono font-bold text-slate-800 dark:text-slate-100 bg-transparent focus:outline-none cursor-pointer"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 transition-colors focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20">
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">To</span>
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(e) => {
                        setDateTo(e.target.value);
                        setDatePreset('ALL');
                      }}
                      aria-label="Filter vouchers to end date"
                      className="text-xs font-mono font-bold text-slate-800 dark:text-slate-100 bg-transparent focus:outline-none cursor-pointer"
                    />
                  </div>

                  {/* Quick Date Range Presets */}
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { id: 'ALL', label: 'All Dates' },
                        { id: 'TODAY', label: 'Today' },
                        { id: 'WEEK', label: 'Last 7 Days' },
                        { id: 'MONTH', label: 'This Month' },
                        { id: 'FY', label: 'FY 26-27' },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyDatePreset(p.id)}
                        className={`px-2 py-1 rounded-md text-[11px] font-bold transition-all duration-200 cursor-pointer ${
                          datePreset === p.id &&
                          (p.id !== 'ALL' || (!dateFrom && !dateTo))
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                    {(dateFrom || dateTo) && (
                      <button
                        type="button"
                        onClick={() => applyDatePreset('ALL')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-bold transition-colors cursor-pointer"
                        title="Clear custom date range"
                      >
                        <X className="w-3 h-3" />
                        <span>Clear</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Quick Filtered Count Badge & Voucher Type Filters */}
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    key={`mgr-filtered-count-${filteredVouchers.length}-${datePreset}-${dateFrom}-${dateTo}`}
                    data-testid="filtered-entries-badge"
                    className="ledger-badge-pop inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50/90 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 text-[11px] font-semibold text-indigo-900 dark:text-indigo-200 tabular-nums"
                  >
                    <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                      {filteredVouchers.length}
                    </span>
                    <span className="text-slate-700 dark:text-slate-200">
                      {filteredVouchers.length === 1 ? 'filtered entry' : 'filtered entries'}
                    </span>
                  </div>

                  {campusScope.canSwitchCampuses && unassignedVouchers.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowUnassignedOnly((prev) => !prev);
                        setStatusFilter('ALL');
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                        showUnassignedOnly
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-700 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                      }`}
                      title="Show vouchers missing a valid campus assignment so you can allot them"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span className="font-mono tabular-nums">{unassignedVouchers.length}</span>
                      <span>{showUnassignedOnly ? 'Showing Unassigned' : 'Unassigned Entries'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isSyncingSubCampuses}
                    onClick={() => void handleSyncAllSubCampuses()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 disabled:opacity-50 transition-colors cursor-pointer"
                    title="Pull, canonicalize, and push remaining entries across all authorized sub-campuses"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isSyncingSubCampuses ? 'animate-spin' : ''}`} />
                    <span>{isSyncingSubCampuses ? 'Syncing...' : 'Sync All Sub-Campuses'}</span>
                  </button>

                  <div className="flex flex-wrap items-center gap-1">
                    {(['ALL', 'BPV', 'BRV', 'CPV', 'CRV', 'JV'] as const).map((vt) => (
                      <button
                        key={vt}
                        type="button"
                        onClick={() => setVoucherTypeFilter(vt)}
                        className={`px-2 py-1 rounded-md text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                          voucherTypeFilter === vt
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-b border-[#E8ECF4] dark:border-slate-800'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {vt === 'ALL' ? 'All Types' : vt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Row 3: Status Queue Tabs + Filtered Summary + Select All Pending */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  {(['Pending', 'Approved', 'Rejected', 'ALL'] as const).map((st) => {
                    const isActive = statusFilter === st;
                    const count =
                      st === 'Pending'
                        ? pendingVouchersInCampus.length
                        : (transactions || []).filter((tx) => {
                            const matchesCampus = showUnassignedOnly
                              ? unassignedIdSet.has(tx.id)
                              : currentCampusId === 'all' ||
                                doesRecordMatchCampus(tx.campusId, currentCampusId, campuses);
                            return matchesCampus && (st === 'ALL' || getNormalizedStatus(tx.status) === st);
                          }).length;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStatusFilter(st)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-b border-[#E8ECF4] dark:border-slate-800 shadow-2xs'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span>{st === 'ALL' ? 'All Vouchers' : `${st} Queue`}</span>
                        <span className="font-mono text-[11px] opacity-80">({count})</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800">
                    Showing <strong>{filteredVouchers.length}</strong> voucher(s) · Dr:{' '}
                    <strong className="text-slate-900 dark:text-white">{formatPKR(filteredTotalDebit)}</strong> · Cr:{' '}
                    <strong className="text-slate-900 dark:text-white">{formatPKR(filteredTotalCredit)}</strong>
                  </div>

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleResetAllFilters}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                      title="Clear search, date range, campus, and voucher type filters"
                    >
                      <X className="w-3 h-3" />
                      <span>Clear Filters</span>
                    </button>
                  )}

                  {filteredVouchers.length > 0 && (
                    <button
                      type="button"
                      onClick={handleToggleExpandAllFiltered}
                      className="px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 text-indigo-900 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      title="Expand or collapse all visible rows to inspect detailed transaction line items inline"
                    >
                      {filteredVouchers.every((v) =>
                        expandedVoucherIds.includes(v.id)
                      ) ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" />
                          <span>Collapse All Rows</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" />
                          <span>Expand All Rows ({filteredVouchers.length})</span>
                        </>
                      )}
                    </button>
                  )}

                  <LedgerExportToolbarButton
                    compact
                    transactions={filteredVouchers}
                    selectedTransactions={selectedVouchers}
                    campuses={campuses}
                    organizationName={
                      resolveOrganizationBrand({
                        currentUser,
                        campus:
                          currentCampusId !== 'all'
                            ? campuses.find((c) => c.id === currentCampusId)
                            : campuses[0],
                        campuses,
                        currentCampusId,
                        orgSettings,
                      }).name
                    }
                    campusScopeLabel={
                      currentCampusId === 'all'
                        ? `Consolidated (${campuses.length})`
                        : campuses.find((c) => c.id === currentCampusId)?.code || currentCampusId
                    }
                    statusFilterLabel={statusFilter}
                    voucherTypeFilterLabel={voucherTypeFilter}
                    dateRangeLabel={
                      dateFrom || dateTo
                        ? `${dateFrom || 'Start'} to ${dateTo || 'Latest'}`
                        : datePreset === 'ALL'
                        ? 'All Dates'
                        : datePreset
                    }
                    searchQuery={searchQuery}
                    exportedBy={currentUser?.name || currentUser?.username || 'Campus Admin'}
                    reportTitle="Voucher Governance & Audit Register"
                    filePrefix="Voucher_Governance_List"
                    onExported={(format, res) => {
                      logActivity?.(
                        'BACKUP_EXPORT',
                        'Voucher',
                        res.filename,
                        `Exported ${res.rowCount} voucher(s) (${format.toUpperCase()}) from Voucher Governance List`,
                        currentCampusId === 'all' ? 'all' : currentCampusId,
                        res.totalDebit
                      );
                      showToast(
                        'info',
                        `Exported ${res.rowCount} voucher(s) to ${res.filename} for offline auditing.`
                      );
                    }}
                  />

                  <button
                    type="button"
                    onClick={() => setActivePanel('full_ledger_pdf')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs transition-all"
                    title="Export formatted, print-ready full transaction ledger PDF with institutional branding and authorized signature lines"
                  >
                    <Printer className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" />
                    <span>Export Full Ledger PDF</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActivePanel('expense_suggester')}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs transition-all"
                    title="Analyze transaction descriptions and predict expense heads using historical patterns"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-300" />
                    <span>Auto-Suggest Categories ({pendingVouchersInCampus.length})</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSelectAllPending}
                    className="px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 dark:text-amber-200 border border-amber-300 text-xs font-bold cursor-pointer"
                  >
                    Select All Pending ({pendingVouchersInCampus.length})
                  </button>
                </div>
              </div>
            </div>

            {/* ROW OF 4 SUMMARY CARDS ABOVE DATA TABLE (BASED ON CURRENT SEARCH FILTER RESULTS) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {/* Card 1: Total Vouchers */}
              <div {...kpiTiltHandlers} className="aurora-kpi-card campus-kpi-card aurora-kpi-indigo p-4 shadow-2xs flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Total Vouchers
                  </span>
                  <span className="kpi-icon-badge w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 flex items-center justify-center text-blue-600">
                    <FileCheck2 className="w-4 h-4" />
                  </span>
                </div>
                <div className="mt-2">
                  <div className="text-2xl font-black font-mono text-slate-900 dark:text-white">
                    {filteredVouchers.length}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <span className="text-amber-700 dark:text-amber-300">{filteredStatusCounts.pending} Pending</span>
                    <span>·</span>
                    <span className="text-emerald-700 dark:text-emerald-300">{filteredStatusCounts.approved} Approved</span>
                    <span>·</span>
                    <span className="text-rose-700 dark:text-rose-300">{filteredStatusCounts.rejected} Rejected</span>
                  </div>
                </div>
              </div>

              {/* Card 2: Total Debit */}
              <div {...kpiTiltHandlers} className="aurora-kpi-card campus-kpi-card aurora-kpi-emerald p-4 shadow-2xs flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Total Debit
                  </span>
                  <span className="kpi-icon-badge w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                    <TrendingUp className="w-4 h-4" />
                  </span>
                </div>
                <div className="mt-2">
                  <div className="text-xl sm:text-2xl font-black font-mono text-emerald-700 dark:text-emerald-300">
                    {formatPKR(filteredTotalDebit)}
                  </div>
                  <div className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Sum of Debit entries in current filter
                  </div>
                </div>
              </div>

              {/* Card 3: Total Credit */}
              <div {...kpiTiltHandlers} className="aurora-kpi-card campus-kpi-card aurora-kpi-violet p-4 shadow-2xs flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Total Credit
                  </span>
                  <span className="kpi-icon-badge w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                    <TrendingDown className="w-4 h-4" />
                  </span>
                </div>
                <div className="mt-2">
                  <div className="text-xl sm:text-2xl font-black font-mono text-indigo-700 dark:text-indigo-300">
                    {formatPKR(filteredTotalCredit)}
                  </div>
                  <div className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Sum of Credit entries in current filter
                  </div>
                </div>
              </div>

              {/* Card 4: Current Balance */}
              <div {...kpiTiltHandlers} className="aurora-kpi-card campus-kpi-card aurora-kpi-amber p-4 shadow-2xs flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Current Balance
                  </span>
                  <span className="kpi-icon-badge w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600">
                    <Wallet className="w-4 h-4" />
                  </span>
                </div>
                <div className="mt-2">
                  <div
                    className={`text-xl sm:text-2xl font-black font-mono ${
                      filteredCurrentBalance >= 0 ? 'text-slate-900 dark:text-white' : 'text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {formatPKR(filteredCurrentBalance)}
                  </div>
                  <div className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {Math.abs(filteredTotalDebit - filteredTotalCredit) < 0.01
                      ? 'Double-Entry Balanced (Dr = Cr)'
                      : `Variance: ${formatPKR(Math.abs(filteredTotalDebit - filteredTotalCredit))}`}
                  </div>
                </div>
              </div>
            </div>

            {/* Simultaneous Bulk Action Command Bar */}
            <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white p-4 rounded-xl border border-[#E8ECF4] dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 shadow-xs">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 font-mono tabular-nums font-black text-emerald-700 dark:text-emerald-300 text-sm">
                    {selectedVouchers.length}
                  </span>
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      {selectedVouchers.length === 1
                        ? '1 Voucher Selected for Batch Action'
                        : `${selectedVouchers.length} Vouchers Selected Simultaneously`}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                      Batch Debit: <strong className="text-emerald-700 dark:text-emerald-300">{formatPKR(selectedTotalDebit)}</strong> · Batch Credit:{' '}
                      <strong className="text-emerald-700 dark:text-emerald-300">{formatPKR(selectedTotalCredit)}</strong>
                    </div>
                  </div>
                </div>

                {selectedVouchers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="text-xs text-slate-400 hover:text-slate-900 dark:hover:text-white underline cursor-pointer"
                  >
                    Clear Selection
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 flex-1 max-w-2xl justify-end">
                <input
                  type="text"
                  value={batchRemarks}
                  onChange={(e) => setBatchRemarks(e.target.value)}
                  placeholder="Optional approval note or rejection reason for all selected vouchers..."
                  className="flex-1 min-w-[210px] px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                />

                <button
                  type="button"
                  disabled={selectedVouchers.length === 0}
                  onClick={() => handleExecuteBulkStatusUpdate('Approved')}
                  className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:pointer-events-none text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Approve Selected ({selectedVouchers.length})</span>
                </button>

                <button
                  type="button"
                  disabled={selectedVouchers.length === 0}
                  onClick={() => handleExecuteBulkStatusUpdate('Rejected')}
                  className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:pointer-events-none text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                >
                  <XCircle className="w-4 h-4" />
                  <span>Reject Selected ({selectedVouchers.length})</span>
                </button>

                <button
                  type="button"
                  disabled={selectedVouchers.length === 0}
                  onClick={() => handleExecuteBulkStatusUpdate('Pending')}
                  className="px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-600 disabled:opacity-40 disabled:pointer-events-none text-amber-700 dark:text-amber-300 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="Move selected vouchers to Pending status"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Set Pending</span>
                </button>

                {campusScope.canSwitchCampuses && (
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Target campus for allotment"
                      value={allotTargetCampusId}
                      onChange={(e) => setAllotTargetCampusId(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500 max-w-[190px]"
                    >
                      <option value="">Allot to campus...</option>
                      {campusScope.authorizedCampuses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={selectedVouchers.length === 0 || !allotTargetCampusId}
                      onClick={handleBulkAllotToCampus}
                      className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:pointer-events-none text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                      title="Allot selected vouchers to the chosen campus"
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      <span>Allot ({selectedVouchers.length})</span>
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={selectedVouchers.length === 0}
                  onClick={handleBulkDeleteSelected}
                  className="px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 border border-rose-200 dark:border-rose-800 disabled:opacity-40 disabled:pointer-events-none text-rose-700 dark:text-rose-300 hover:text-rose-800 dark:hover:text-rose-200 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="Permanently delete selected vouchers"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete ({selectedVouchers.length})</span>
                </button>
              </div>
            </div>

            {/* Multi-Select Ledger Voucher Table */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="table-screen-scroll">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-800 uppercase text-[11px] font-bold">
                    <tr>
                      <th className="py-3 px-3 w-10">
                        <button
                          type="button"
                          onClick={handleSelectAllFiltered}
                          className="flex items-center justify-center text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          title="Select / Deselect All Visible Vouchers"
                        >
                          {filteredVouchers.length > 0 &&
                          filteredVouchers.every((v) => selectedIds.includes(v.id)) ? (
                            <CheckSquare className="w-4 h-4 text-blue-600" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </th>
                      <th className="py-3 px-2 w-10 text-center" title="Expand Row Details">
                        <button
                          type="button"
                          onClick={handleToggleExpandAllFiltered}
                          className="inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white cursor-pointer"
                          title="Expand / Collapse All Rows"
                        >
                          {filteredVouchers.length > 0 &&
                          filteredVouchers.every((v) =>
                            expandedVoucherIds.includes(v.id)
                          ) ? (
                            <ChevronUp className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>
                      </th>
                      <th
                        className="py-3 px-3"
                        aria-sort={
                          sortState.key === 'date' || sortState.key === 'voucherNo'
                            ? sortState.direction === 'asc'
                              ? 'ascending'
                              : 'descending'
                            : 'none'
                        }
                      >
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleSort('date')}
                            data-testid="sort-header-date"
                            className={`group/sort inline-flex items-center gap-1 font-bold uppercase transition-colors cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 ${
                              sortState.key === 'date' ? 'text-indigo-700 dark:text-indigo-300' : ''
                            }`}
                            title="Sort by Date"
                          >
                            <span>Date</span>
                            {renderSortIcon('date')}
                          </button>
                          <span className="text-slate-300 dark:text-slate-600">&amp;</span>
                          <button
                            type="button"
                            onClick={() => handleToggleSort('voucherNo')}
                            data-testid="sort-header-voucherNo"
                            className={`group/sort inline-flex items-center gap-1 font-bold uppercase transition-colors cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 ${
                              sortState.key === 'voucherNo' ? 'text-indigo-700 dark:text-indigo-300' : ''
                            }`}
                            title="Sort by Voucher Number"
                          >
                            <span>Voucher #</span>
                            {renderSortIcon('voucherNo')}
                          </button>
                        </div>
                      </th>
                      <th className="py-3 px-3">Type</th>
                      <th className="py-3 px-3">Campus Branch</th>
                      <th className="py-3 px-3">Narration & Line Items</th>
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
                          data-testid="sort-header-amount"
                          className={`group/sort inline-flex items-center justify-end gap-1.5 w-full font-bold uppercase transition-colors cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 ${
                            sortState.key === 'amount' ? 'text-indigo-700 dark:text-indigo-300' : ''
                          }`}
                          title="Sort by Amount (Debit / Credit PKR)"
                        >
                          <span>Debit / Credit (PKR)</span>
                          {renderSortIcon('amount')}
                        </button>
                      </th>
                      <th className="py-3 px-3">Current Status</th>
                      <th className="py-3 px-4 text-right">Quick Decision</th>
                    </tr>
                  </thead>
                  <tbody
                    key={`${statusFilter}-${voucherTypeFilter}-${currentCampusId}-${datePreset}-${dateFrom}-${dateTo}-${sortState.key || 'none'}-${sortState.direction}`}
                    className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900 ledger-rows-transition"
                  >
                    {filteredVouchers.length === 0 ? (
                      <tr className="ledger-row-enter">
                        <td colSpan={9} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                          <div className="max-w-md mx-auto space-y-2">
                            <p className="font-bold text-slate-700 dark:text-slate-200">
                              No {statusFilter === 'ALL' ? '' : statusFilter.toLowerCase()} vouchers match the current filter.
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Click <strong>+ New Voucher</strong> above to record a BPV, BRV, CPV, CRV, or JV voucher, or switch the queue filter to <strong>All Vouchers</strong>.
                            </p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredVouchers.map((voucher) => {
                        const isSelected = selectedIds.includes(voucher.id);
                        const normStatus = getNormalizedStatus(voucher.status);
                        const campusObj = campuses.find((c) => c.id === voucher.campusId);
                        const isExpanded = expandedVoucherIds.includes(voucher.id);
                        const lineItems = voucher.entries || [];

                        return (
                          <React.Fragment key={voucher.id}>
                            <tr
                              onClick={() => toggleExpandRow(voucher.id)}
                              className={`ledger-row-enter ledger-row-hover cursor-pointer ${
                                isSelected
                                  ? 'bg-blue-50/80 dark:bg-blue-950/50'
                                  : isExpanded
                                  ? 'ledger-row-expanded'
                                  : ''
                              }`}
                            >
                              <td
                                className="py-3 px-3"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSelectOne(voucher.id);
                                }}
                              >
                                {isSelected ? (
                                  <CheckSquare className="w-4 h-4 text-blue-600" />
                                ) : (
                                  <Square className="w-4 h-4 text-slate-400" />
                                )}
                              </td>
                              <td
                                className="py-3 px-2 text-center"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleExpandRow(voucher.id);
                                }}
                              >
                                <button
                                  type="button"
                                  aria-expanded={isExpanded}
                                  aria-label={`Expand transaction line items for ${voucher.voucherNo}`}
                                  className={`w-6 h-6 rounded-md inline-flex items-center justify-center transition-colors cursor-pointer ${
                                    isExpanded
                                      ? 'bg-indigo-600 text-white shadow-2xs'
                                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                                  }`}
                                  title={
                                    isExpanded
                                      ? 'Collapse transaction line items'
                                      : 'Expand row to view detailed transaction line items'
                                  }
                                >
                                  {isExpanded ? (
                                    <ChevronUp className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </td>
                              <td className="py-3 px-3 font-mono">
                                <div className="ledger-cell-shift font-bold text-slate-900 dark:text-white">{voucher.voucherNo}</div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">{voucher.date}</div>
                              </td>
                              <td className="py-3 px-3 font-mono font-bold text-slate-800 dark:text-slate-100">
                                {voucher.voucherType}
                              </td>
                              <td className="py-3 px-3 text-slate-700 dark:text-slate-200 font-medium">
                                {campusObj?.name || voucher.campusId}
                              </td>
                              <td className="py-3 px-3 max-w-md">
                                <div className="font-semibold text-slate-900 dark:text-white truncate">
                                  {voucher.narration || 'Official Accounting Voucher'}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                                  <span>{lineItems.length} ledger line(s)</span>
                                  <span aria-hidden="true">·</span>
                                  <span>By {voucher.preparedBy || 'Accountant'}</span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleExpandRow(voucher.id);
                                    }}
                                    className="text-indigo-600 dark:text-indigo-400 hover:underline font-bold inline-flex items-center gap-0.5 cursor-pointer"
                                  >
                                    <span>
                                      {isExpanded
                                        ? 'Hide Line Items'
                                        : `View ${lineItems.length} Line Item(s)`}
                                    </span>
                                    {isExpanded ? (
                                      <ChevronUp className="w-3 h-3" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3" />
                                    )}
                                  </button>
                                </div>
                              </td>
                              <td className="py-3 px-3 text-right font-mono font-black text-slate-900 dark:text-white">
                                {formatPKR(voucher.totalDebit)}
                              </td>
                              <td className="py-3 px-3">
                                <span
                                  className={`font-bold ${
                                    normStatus === 'Approved'
                                      ? 'text-emerald-700 dark:text-emerald-300'
                                      : normStatus === 'Rejected'
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-amber-700 dark:text-amber-300'
                                  }`}
                                >
                                  {normStatus}
                                </span>
                                {voucher.rejectionReason && normStatus === 'Rejected' && (
                                  <span className="block text-[10px] text-rose-600 dark:text-rose-400 truncate max-w-[140px]">
                                    {voucher.rejectionReason}
                                  </span>
                                )}
                              </td>
                              <td
                                className="py-3 px-4 text-right"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingVoucherId(voucher.id);
                                      setIsVoucherEditorOpen(true);
                                    }}
                                    className="px-2.5 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-bold text-[11px] cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                                    title="Open full voucher editor with Previous/Next navigation"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>Edit</span>
                                  </button>
                                  {normStatus !== 'Approved' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        updateVoucherStatus(
                                          voucher.id,
                                          'Approved',
                                          currentUser?.name || 'Administrator',
                                          'Authorized Approver',
                                          batchRemarks || 'Approved from Ledger Queue'
                                        );
                                        showToast('approve', `Approved voucher ${voucher.voucherNo}`);
                                      }}
                                      className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer"
                                    >
                                      Approve
                                    </button>
                                  )}
                                  {normStatus !== 'Rejected' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        updateVoucherStatus(
                                          voucher.id,
                                          'Rejected',
                                          currentUser?.name || 'Administrator',
                                          'Authorized Approver',
                                          batchRemarks || 'Rejected during audit review'
                                        );
                                        showToast('reject', `Rejected voucher ${voucher.voucherNo}`);
                                      }}
                                      className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] cursor-pointer"
                                    >
                                      Reject
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteSingleVoucher(voucher)}
                                    className="px-2.5 py-1 rounded-md bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-bold text-[11px] cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                                    title="Delete voucher (preserves in Global Recycle Bin)"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>Delete</span>
                                  </button>
                                </div>
                              </td>
                            </tr>

                            {/* EXPANDED INLINE TRANSACTION LINE-ITEMS SUB-TABLE */}
                            {isExpanded && (
                              <tr className="bg-slate-50/95 dark:bg-slate-800/70 border-b border-slate-300 dark:border-slate-700 ledger-detail-expand">
                                <td colSpan={9} className="px-5 py-4">
                                  <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
                                    <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-b border-[#E8ECF4] dark:border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-mono font-black text-emerald-700 dark:text-emerald-300">
                                          {voucher.voucherNo}
                                        </span>
                                        <span className="text-slate-400">·</span>
                                        <span className="font-bold">
                                          Detailed Double-Entry Transaction Line Items ({lineItems.length})
                                        </span>
                                        {voucher.chequeNo && (
                                          <>
                                            <span className="text-slate-400">·</span>
                                            <span className="font-mono text-amber-700 dark:text-amber-300">
                                              Ref / Cheque #: {voucher.chequeNo}
                                            </span>
                                          </>
                                        )}
                                      </div>

                                      <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300 font-mono">
                                        <span>
                                          Prepared By:{' '}
                                          <strong className="text-slate-900 dark:text-white">
                                            {voucher.preparedBy || 'Campus Accountant'}
                                          </strong>
                                        </span>
                                        {voucher.approvedBy && (
                                          <span>
                                            Approved By:{' '}
                                            <strong className="text-emerald-600 dark:text-emerald-400">
                                              {voucher.approvedBy}
                                            </strong>
                                          </span>
                                        )}
                                      </div>
                                    </div>

                                    <div className="table-screen-scroll-compact">
                                      <table className="w-full text-left border-collapse text-xs">
                                        <thead>
                                          <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-800 text-[10px] font-black uppercase tracking-wider">
                                            <th className="py-2 px-3 w-12 text-center">Line #</th>
                                            <th className="py-2 px-3 w-28">Account Code</th>
                                            <th className="py-2 px-3">Account Head / Title</th>
                                            <th className="py-2 px-3">Line Narration / Particulars</th>
                                            <th className="py-2 px-3 w-28">Ref / Chq #</th>
                                            <th className="py-2 px-3 w-32 text-right">Debit (Dr PKR)</th>
                                            <th className="py-2 px-3 w-32 text-right">Credit (Cr PKR)</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                                          {lineItems.map((ent, idx) => {
                                            const dr = Number(ent.debit) || 0;
                                            const cr = Number(ent.credit) || 0;
                                            return (
                                              <tr
                                                key={ent.id || idx}
                                                className="hover:bg-slate-50 dark:hover:bg-slate-800/80"
                                              >
                                                <td className="py-2 px-3 text-center font-mono text-slate-500 dark:text-slate-400">
                                                  {idx + 1}
                                                </td>
                                                <td className="py-2 px-3 font-mono font-bold text-slate-900 dark:text-white">
                                                  {ent.accountCode}
                                                </td>
                                                <td className="py-2 px-3 font-semibold text-slate-900 dark:text-white">
                                                  {ent.accountName}
                                                </td>
                                                <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                                                  {ent.description || voucher.narration || '—'}
                                                </td>
                                                <td className="py-2 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                                                  {ent.refCheckNo || voucher.chequeNo || '—'}
                                                </td>
                                                <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-300">
                                                  {dr > 0 ? formatPKR(dr) : '—'}
                                                </td>
                                                <td className="py-2 px-3 text-right font-mono font-bold text-indigo-700 dark:text-indigo-300">
                                                  {cr > 0 ? formatPKR(cr) : '—'}
                                                </td>
                                              </tr>
                                            );
                                          })}
                                        </tbody>
                                        <tfoot>
                                          <tr className="bg-slate-100 dark:bg-slate-800 border-t border-slate-300 dark:border-slate-700 font-black text-slate-900 dark:text-white">
                                            <td
                                              colSpan={5}
                                              className="py-2 px-3 text-right uppercase text-[11px]"
                                            >
                                              Voucher Double-Entry Totals (Dr = Cr Balanced)
                                            </td>
                                            <td className="py-2 px-3 text-right font-mono text-emerald-800 dark:text-emerald-200">
                                              {formatPKR(voucher.totalDebit)}
                                            </td>
                                            <td className="py-2 px-3 text-right font-mono text-indigo-800 dark:text-indigo-200">
                                              {formatPKR(voucher.totalCredit)}
                                            </td>
                                          </tr>
                                        </tfoot>
                                      </table>
                                    </div>
                                  </div>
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
            </div>
          </div>
        )}

        {/* PANEL 1B: CHUNKED ASYNC GENERATOR BATCH IMPORT QUEUE */}
        {activePanel === 'batch_import_queue' && (
          <div className="p-5 space-y-5">
            <input
              ref={batchFileInputRef}
              type="file"
              accept=".csv,.json,text/csv,application/json"
              onChange={handleBatchFilePicked}
              className="hidden"
            />

            <div className="bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                    Async Generator Chunked Writer
                  </div>
                  <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white mt-0.5">
                    Large-Volume Voucher Batch Processing Queue
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    Streams CSV/JSON imports in bounded chunks with cooperative event-loop yields to prevent browser memory spikes on thousands of records.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={batchQueueRunning}
                    onClick={() =>
                      triggerFileDownload(
                        'Accord_Batch_Vouchers_Sample.csv',
                        buildVouchersSampleCsv(batchTargetCampusId)
                      )
                    }
                    className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                    <span>Sample CSV</span>
                  </button>

                  <button
                    type="button"
                    disabled={batchQueueRunning}
                    onClick={() => batchFileInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload .CSV / .JSON</span>
                  </button>
                </div>
              </div>

              {/* Queue Configuration Row */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl p-3.5 text-xs">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Target Campus Branch
                  </label>
                  <select
                    value={batchTargetCampusId}
                    disabled={!campusScope.canSwitchCampuses || batchQueueRunning}
                    onChange={(e) => setBatchTargetCampusId(e.target.value)}
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-lg px-2.5 py-2 font-bold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 disabled:opacity-75"
                  >
                    {campusScope.authorizedCampuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Write Chunk Size
                  </label>
                  <select
                    value={batchChunkSize}
                    disabled={batchQueueRunning}
                    onChange={(e) => setBatchChunkSize(Number(e.target.value) || 40)}
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-lg px-2.5 py-2 font-bold font-mono text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 disabled:opacity-75"
                  >
                    <option value={25}>25 vouchers / chunk (Low Memory)</option>
                    <option value={40}>40 vouchers / chunk (Recommended)</option>
                    <option value={75}>75 vouchers / chunk (Balanced)</option>
                    <option value={100}>100 vouchers / chunk (High Throughput)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Duplicate Voucher # Policy
                  </label>
                  <select
                    value={batchDuplicatePolicy}
                    disabled={batchQueueRunning}
                    onChange={(e) => setBatchDuplicatePolicy(e.target.value as DuplicatePolicy)}
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-lg px-2.5 py-2 font-bold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 disabled:opacity-75"
                  >
                    <option value="skip">Skip existing voucher # (Safe)</option>
                    <option value="auto_renumber">Auto-renumber with -IMP suffix</option>
                  </select>
                </div>
              </div>

              {/* Payload Textarea */}
              <div>
                <div className="flex items-center justify-between mb-1.5 text-xs">
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    {batchFileName ? `Queued File: ${batchFileName}` : 'Paste CSV Rows or JSON Array'}
                  </span>
                  <button
                    type="button"
                    disabled={batchQueueRunning}
                    onClick={() => {
                      setBatchRawInput(buildVouchersSampleCsv(batchTargetCampusId));
                      setBatchFileName('Sample_Batch.csv');
                      setBatchQueueSummary(null);
                      setBatchQueueProgress(null);
                    }}
                    className="text-indigo-700 dark:text-indigo-300 hover:underline font-bold cursor-pointer disabled:opacity-50"
                  >
                    Load Sample CSV
                  </button>
                </div>
                <textarea
                  rows={6}
                  disabled={batchQueueRunning}
                  value={batchRawInput}
                  onChange={(e) => {
                    setBatchRawInput(e.target.value);
                    setBatchQueueSummary(null);
                  }}
                  placeholder={`voucherNo,voucherType,campusId,date,debitAccountCode,creditAccountCode,amount,narration,chequeNo,status\nCPV-BATCH-001,CPV,${batchTargetCampusId},${new Date().toISOString().slice(0, 10)},500-3-01,100-4-01,4500,Office stationery,CASH-101,Approved`}
                  className="w-full p-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-xl font-mono text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 disabled:bg-slate-100 dark:bg-slate-800"
                />
              </div>

              {/* Start / Stop Queue Action Row */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  Every chunk validates campus isolation, double-entry balance (Dr = Cr), and yields to the event loop before writing the next batch.
                </div>
                <div className="flex items-center gap-2">
                  {batchRawInput.trim() && !batchQueueRunning && (
                    <button
                      type="button"
                      onClick={() => {
                        setBatchRawInput('');
                        setBatchFileName('');
                        setBatchQueueProgress(null);
                        setBatchQueueSummary(null);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                    >
                      Clear
                    </button>
                  )}

                  {batchQueueRunning ? (
                    <button
                      type="button"
                      onClick={handleCancelBatchQueue}
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <StopCircle className="w-4 h-4" />
                      <span>Cancel Queue</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!batchRawInput.trim()}
                      onClick={handleStartBatchImportQueue}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <Play className="w-4 h-4" />
                      <span>Start Batch Queue</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Live Progress & Telemetry Grid */}
            {(batchQueueProgress || batchQueueSummary) && (
              <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
                    Queue Execution Progress{' '}
                    {batchQueueProgress
                      ? `(Chunk ${batchQueueProgress.chunkIndex} of ${batchQueueProgress.totalChunks})`
                      : ''}
                  </div>
                  <div className="font-mono tabular-nums text-xs font-bold text-indigo-700 dark:text-indigo-300">
                    {batchQueueProgress?.percent ?? 100}% Complete
                  </div>
                </div>

                <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-[#E8ECF4] dark:border-slate-800 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      batchQueueProgress?.status === 'cancelled'
                        ? 'bg-amber-500'
                        : batchQueueProgress?.status === 'error'
                        ? 'bg-rose-600'
                        : 'bg-emerald-600'
                    }`}
                    style={{ width: `${batchQueueProgress?.percent ?? 100}%` }}
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800 rounded-xl p-3">
                    <div className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">Processed</div>
                    <div className="text-lg font-black font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                      {batchQueueSummary?.processedCount ?? batchQueueProgress?.processedCount ?? 0} /{' '}
                      {batchQueueSummary?.totalCount ?? batchQueueProgress?.totalCount ?? 0}
                    </div>
                  </div>
                  <div className="bg-emerald-50/60 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl p-3">
                    <div className="text-[11px] font-bold uppercase text-emerald-700 dark:text-emerald-300">Imported</div>
                    <div className="text-lg font-black font-mono tabular-nums text-emerald-800 dark:text-emerald-200 mt-0.5">
                      {batchQueueSummary?.importedCount ?? batchQueueProgress?.importedCount ?? 0}
                    </div>
                  </div>
                  <div className="bg-amber-50/60 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-xl p-3">
                    <div className="text-[11px] font-bold uppercase text-amber-700 dark:text-amber-300">Skipped</div>
                    <div className="text-lg font-black font-mono tabular-nums text-amber-800 dark:text-amber-300 mt-0.5">
                      {batchQueueSummary?.skippedCount ?? batchQueueProgress?.skippedCount ?? 0}
                    </div>
                  </div>
                  <div className="bg-rose-50/60 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl p-3">
                    <div className="text-[11px] font-bold uppercase text-rose-700 dark:text-rose-300">Errors</div>
                    <div className="text-lg font-black font-mono tabular-nums text-rose-800 dark:text-rose-200 mt-0.5">
                      {batchQueueSummary?.failedCount ?? batchQueueProgress?.failedCount ?? 0}
                    </div>
                  </div>
                </div>

                {batchQueueSummary && batchQueueSummary.chunkLogs.length > 0 && (
                  <div className="border border-[#E8ECF4] dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="bg-[#F8FAFC] dark:bg-slate-950 px-3.5 py-2 border-b border-[#E8ECF4] dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
                      Chunk Write Audit Log ({batchQueueSummary.totalChunks} chunks in{' '}
                      {batchQueueSummary.elapsedMs}ms)
                    </div>
                    <div className="max-h-44 overflow-y-auto divide-y divide-[#F1F5F9] dark:divide-slate-800 text-xs font-mono tabular-nums">
                      {batchQueueSummary.chunkLogs.map((log) => (
                        <div
                          key={log.chunkIndex}
                          className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-slate-700 dark:text-slate-200"
                        >
                          <span className="font-bold text-slate-900 dark:text-white">
                            Chunk #{log.chunkIndex}/{log.totalChunks}
                          </span>
                          <span>
                            Imported: <strong className="text-emerald-700 dark:text-emerald-300">{log.imported}</strong> ·
                            Skipped: <strong className="text-amber-700 dark:text-amber-300">{log.skipped}</strong> ·
                            Failed: <strong className="text-rose-700 dark:text-rose-300">{log.failed}</strong>
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">{log.durationMs}ms</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {batchQueueSummary && batchQueueSummary.errors.length > 0 && (
                  <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl p-3 text-xs text-rose-800 dark:text-rose-200 space-y-1 max-h-32 overflow-y-auto">
                    {batchQueueSummary.errors.slice(0, 8).map((err, i) => (
                      <div key={i}>• {err}</div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* PANEL 2: SUPER ADMIN ROLE & CAMPUS HEAD VISIBILITY CONTROLLER */}
        {activePanel === 'super_admin_visibility' && isSuperAdmin && (
          <div className="p-5 space-y-6">
            {/* Target Role / Campus Selector & Quick Presets */}
            <div className="bg-slate-50 dark:bg-slate-800/70 p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-blue-600" />
                  <span className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-wide">
                    Configure What To Show To:
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTargetScope('administration')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      targetScope === 'administration'
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    Administration / Finance Controller
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetScope('campus_head')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      targetScope === 'campus_head'
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    Campus Head / Principal (Default)
                  </button>

                  <select
                    value={
                      targetScope !== 'administration' && targetScope !== 'campus_head'
                        ? targetScope
                        : ''
                    }
                    onChange={(e) => {
                      if (e.target.value) setTargetScope(e.target.value);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                    aria-label="Configure Specific Campus Branch Override"
                  >
                    <option value="">Or Specific Campus Branch Override...</option>
                    {campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        Campus Override: {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 1-Click Visibility Presets */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mr-1">Quick Presets:</span>
                <button
                  type="button"
                  onClick={() => handleApplyPreset('all')}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  Show Everything (20/20)
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyPreset('admin_standard')}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-bold cursor-pointer"
                >
                  Admin Standard
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyPreset('campus_head_essential')}
                  className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  Campus Head Essentials
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyPreset('accounting_only')}
                  className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-[11px] font-bold cursor-pointer transition-colors"
                >
                  Vouchers & Petty Cash Only
                </button>
              </div>
            </div>

            {/* Section A: Dashboard Widgets & Top Bar Visibility + Operational Permissions */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Widgets & Top Bar Shortcuts */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                      Dashboard Widgets & Top Bar Shortcuts Visibility
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Control which analytics widgets and top bar tools are shown to{' '}
                      <strong>
                        {targetScope === 'administration'
                          ? 'Administration'
                          : targetScope === 'campus_head'
                          ? 'Campus Heads'
                          : campuses.find((c) => c.id === targetScope)?.name}
                      </strong>
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  {[
                    {
                      key: 'showPettyCashChart' as const,
                      label: 'Recharts Monthly Petty Cash Category Breakdown Chart',
                    },
                    {
                      key: 'showBudgetVarianceWidget' as const,
                      label: 'Departmental Budget Variance Dashboard Widget',
                    },
                    {
                      key: 'showBulkApprovalQueue' as const,
                      label: 'Bulk Pending Voucher Approval & Rejection Queue',
                    },
                    {
                      key: 'showTopBarErpButton' as const,
                      label: 'Top Bar: 360° Modern ERP Suite Shortcut',
                    },
                    {
                      key: 'showTopBarCashReconButton' as const,
                      label: 'Top Bar: Physical Cash Reconciliation Shortcut',
                    },
                    {
                      key: 'showTopBarA4PrintButton' as const,
                      label: 'Top Bar: A4 Voucher Print Studio Shortcut',
                    },
                    {
                      key: 'showTopBarAuditTrailButton' as const,
                      label: 'Top Bar: Forensic Secure Audit Trail Shortcut',
                    },
                  ].map((item) => {
                    const enabled = currentEditingProfile.widgets[item.key];
                    return (
                      <label
                        key={item.key}
                        className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
                      >
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100">{item.label}</span>
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={() =>
                            updateTargetProfile((prev) => ({
                              ...prev,
                              widgets: {
                                ...prev.widgets,
                                [item.key]: !prev.widgets[item.key],
                              },
                            }))
                          }
                          className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Operational Authority & Ledger Action Permissions */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                      Ledger Operational Authority & Approval Limits
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Control what actions{' '}
                      <strong>
                        {targetScope === 'administration'
                          ? 'Administration'
                          : targetScope === 'campus_head'
                          ? 'Campus Heads'
                          : campuses.find((c) => c.id === targetScope)?.name}
                      </strong>{' '}
                      can execute inside the General Ledger
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  {[
                    {
                      key: 'canBulkApproveReject' as const,
                      label: 'Allow Simultaneous Bulk Approve / Reject Pending Vouchers',
                    },
                    {
                      key: 'canApproveHighValue' as const,
                      label: 'Allow Approving High-Value Vouchers (> Rs. 50,000)',
                    },
                    {
                      key: 'canEditApprovedVouchers' as const,
                      label: 'Allow Editing Previously Approved / Posted Vouchers',
                    },
                    {
                      key: 'canDeleteVouchers' as const,
                      label: 'Allow Deleting Vouchers from General Ledger',
                    },
                    {
                      key: 'canExportData' as const,
                      label: 'Allow Exporting CSV Reports & JSON Ledger Backups',
                    },
                  ].map((perm) => {
                    const enabled = currentEditingProfile.permissions[perm.key];
                    return (
                      <label
                        key={perm.key}
                        className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
                      >
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100">{perm.label}</span>
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={() =>
                            updateTargetProfile((prev) => ({
                              ...prev,
                              permissions: {
                                ...prev.permissions,
                                [perm.key]: !prev.permissions[perm.key],
                              },
                            }))
                          }
                          className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                        />
                      </label>
                    );
                  })}
                </div>

                <div className="pt-2 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <span>Test these exact rules immediately in the live app:</span>
                  <button
                    type="button"
                    onClick={() =>
                      handleSetPreviewRole(
                        targetScope === 'administration' ? 'administration' : 'campus_head'
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs cursor-pointer"
                  >
                    Preview as {targetScope === 'administration' ? 'Administration' : 'Campus Head'}
                  </button>
                </div>
              </div>
            </div>

            {/* Section B: Complete 20-Module Sidebar & ERP Visibility Matrix */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    Sidebar & ERP Module Visibility Matrix ({currentEditingProfile.modules.length} of{' '}
                    {ALL_SYSTEM_MODULES.length} Modules Shown)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Uncheck any module below to hide it completely from the sidebar and navigation for the selected role or campus head
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {(
                  [
                    'Dynamic School ERP Suite',
                    'Daily Operations',
                    'Ledgers & Statements',
                    'Administration & System',
                  ] as const
                ).map((catName) => {
                  const groupModules = ALL_SYSTEM_MODULES.filter((m) => m.category === catName);
                  return (
                    <div
                      key={catName}
                      className="bg-slate-50/70 dark:bg-slate-800/70 rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2"
                    >
                      <div className="text-[11px] font-black text-slate-800 dark:text-slate-100 uppercase tracking-wider pb-1.5 border-b border-slate-200 dark:border-slate-800">
                        {catName}
                      </div>
                      <div className="space-y-1.5">
                        {groupModules.map((mod) => {
                          const isShown = currentEditingProfile.modules.includes(mod.id);
                          return (
                            <label
                              key={mod.id}
                              className={`flex items-start gap-2.5 p-2 rounded-lg border transition-colors cursor-pointer ${
                                isShown
                                  ? 'bg-white dark:bg-slate-900 border-blue-200 text-slate-900 dark:text-white shadow-2xs'
                                  : 'bg-slate-100/70 dark:bg-slate-800 border-slate-200 dark:border-slate-800 text-slate-400'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isShown}
                                onChange={() => handleToggleModuleForTarget(mod.id)}
                                className="mt-0.5 w-4 h-4 accent-blue-600 rounded cursor-pointer"
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-bold leading-snug">{mod.label}</div>
                                <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                                  {mod.description}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* PANEL 3: AUTOMATIC EXPENSE CATEGORY SUGGESTER */}
        {activePanel === 'expense_suggester' && (
          <div className="p-4">
            <ExpenseCategorySuggesterWidget
              embedded
              onApplyCategory={() => {
                setActivePanel('bulk_approval');
              }}
            />
          </div>
        )}

        {/* PANEL 4: DYNAMIC CAMPUS CREDENTIALS & DB AUTH MODAL */}
        {activePanel === 'campus_auth_sync' && (
          <DynamicCampusAuthModal
            isOpen={true}
            onClose={() => setActivePanel('bulk_approval')}
          />
        )}

        {/* PANEL 5: CAMPUS ACCOUNT HEAD PERMISSION ACCESS PANEL (LEVEL 1-5 RBAC) */}
        {activePanel === 'campus_account_head_access' && (
          <div className="p-4">
            <CampusAccountHeadPermissionPanel
              embedded
              onClose={() => setActivePanel('bulk_approval')}
            />
          </div>
        )}

        {/* PANEL 6: FULL TRANSACTION LEDGER FORMATTED PRINT-READY PDF EXPORT */}
        {activePanel === 'full_ledger_pdf' && (
          <div className="p-4">
            <FullTransactionLedgerPdfExport
              embedded
              onClose={() => setActivePanel('bulk_approval')}
            />
          </div>
        )}

        {/* PANEL 7: CENTRALIZED PERMISSION ENGINE */}
        {activePanel === 'permission_engine' && (
          <div className="p-4">
            <PermissionEngine
              embedded
              onClose={() => setActivePanel('bulk_approval')}
            />
          </div>
        )}
      </div>

      {/* DEDICATED VOUCHER EDITING MODAL (PREVIOUS/NEXT NAVIGATION & RECENT REGISTER) */}
      {isVoucherEditorOpen && (
        <VoucherEditingModal
          isOpen={isVoucherEditorOpen}
          initialVoucherId={editingVoucherId || undefined}
          filteredVoucherList={filteredVouchers}
          onClose={() => {
            setIsVoucherEditorOpen(false);
            setEditingVoucherId(null);
          }}
        />
      )}

      {/* IN-APP SINGLE VOUCHER DELETE CONFIRMATION MODAL */}
      {voucherToDeleteSingle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/35 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 text-slate-900 dark:text-white">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">Delete Ledger Voucher</h4>
                  <p className="text-xs text-rose-700 dark:text-rose-300 font-bold mt-0.5 font-mono">
                    #{voucherToDeleteSingle.voucherNo} ({voucherToDeleteSingle.voucherType} — PKR{' '}
                    {(Number(voucherToDeleteSingle.totalDebit) || 0).toLocaleString()})
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    This voucher will be removed from the active ledger and safely archived to the Global Recycle Bin for recovery if needed.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVoucherToDeleteSingle(null)}
                aria-label="Close modal"
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E8ECF4] dark:border-slate-800">
              <button
                type="button"
                onClick={() => setVoucherToDeleteSingle(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteSingleVoucher}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Confirm &amp; Delete Voucher</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* IN-APP BULK VOUCHER DELETE CONFIRMATION MODAL */}
      {isBulkDeleteConfirmOpen && selectedVouchers.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/35 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 text-slate-900 dark:text-white">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">Delete {selectedVouchers.length} Selected Voucher(s)</h4>
                  <p className="text-xs text-rose-700 dark:text-rose-300 font-bold mt-0.5 font-mono">
                    Batch Debit Total: {formatPKR(selectedTotalDebit)}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    All {selectedVouchers.length} selected voucher entries will be removed from the active ledger and safely archived to the Global Recycle Bin for recovery.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsBulkDeleteConfirmOpen(false)}
                aria-label="Close modal"
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E8ECF4] dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsBulkDeleteConfirmOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmBulkDeleteSelected}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Confirm &amp; Delete ({selectedVouchers.length})</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
