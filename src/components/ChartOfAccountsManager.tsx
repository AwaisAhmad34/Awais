import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Eye,
  FileText,
  Folder,
  FolderOpen,
  FolderTree,
  GitBranch,
  Layers,
  List,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  AccountHead,
  printOrDownloadElement,
  useAccounting,
} from '../core/aplusEngine';
import { formatAccountingNumber } from '../utils/accountingFormat';
import { getAuthorizedCampusesForUser } from '../utils/campusBinding';
import { resolveOrganizationBrand } from '../utils/organizationBrand';
import { resolveChartOfAccountsAccess } from '../utils/coaPermissions';
import {
  COA_MAIN_CATEGORIES,
  CoaAccountTreeNode,
  CoaTreeModeFilter,
  buildChartOfAccountsCsv,
  buildChartOfAccountsTree,
  collectAvailableSubGroups,
  collectExpandableTreeKeys,
  getDescendantAccountIds,
  getTreeStats,
  resolveAccountGroupCode,
  resolveAccountGroupName,
  resolveAccountMainCode,
  splitTextForHighlight,
  suggestNextHierarchyCode,
  wouldCreateParentCycle,
} from '../utils/coaHierarchy';
import { CoaBulkTemplateImportModal } from './CoaBulkTemplateImportModal';

export interface ChartOfAccountsManagerProps {
  LegacyChartOfAccounts?: React.ComponentType<any>;
  OfficialPdfView?: React.ComponentType<any>;
}

const CATEGORY_TEXT_STYLES: Record<string, string> = {
  Asset: 'text-sky-700',
  Equity: 'text-violet-700 dark:text-violet-300',
  Liability: 'text-amber-700 dark:text-amber-300',
  Revenue: 'text-emerald-700 dark:text-emerald-300',
  Expense: 'text-rose-700 dark:text-rose-300',
};

const CATEGORY_SURFACE_STYLES: Record<string, string> = {
  Asset: 'bg-sky-50 dark:bg-sky-950/50 text-sky-900 dark:text-sky-200 border-sky-200',
  Equity: 'bg-violet-50 dark:bg-violet-950/50 text-violet-900 dark:text-violet-200 border-violet-200 dark:border-violet-800',
  Liability: 'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800',
  Revenue: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800',
  Expense: 'bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200 border-rose-200 dark:border-rose-800',
};

const CATEGORY_BORDER_ACCENTS: Record<string, string> = {
  Asset: 'border-l-4 border-l-sky-600',
  Equity: 'border-l-4 border-l-violet-600',
  Liability: 'border-l-4 border-l-amber-600',
  Revenue: 'border-l-4 border-l-emerald-600',
  Expense: 'border-l-4 border-l-rose-600',
};

const HighlightText: React.FC<{ text: string; query: string }> = ({ text, query }) => {
  const segments = splitTextForHighlight(text, query);
  if (segments.length === 1 && !segments[0].match) {
    return <>{text}</>;
  }
  return (
    <>
      {segments.map((seg, i) =>
        seg.match ? (
          <mark
            key={i}
            className="bg-amber-200/80 text-slate-950 dark:text-white rounded-xs px-0.5 font-semibold"
          >
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={i}>{seg.text}</React.Fragment>
        )
      )}
    </>
  );
};

type ViewMode = 'tree' | 'table';

interface AccountFormState {
  mode: 'create' | 'edit';
  editingAccount: AccountHead | null;
  mainCode: string;
  groupCode: string;
  isCustomGroup: boolean;
  customGroupCode: string;
  customGroupName: string;
  parentAccountId: string;
  code: string;
  accountId: string;
  name: string;
  accountType: string;
  openingBalance: number;
  openingCampusId: string;
  description: string;
}

export const ChartOfAccountsManager: React.FC<ChartOfAccountsManagerProps> = ({
  OfficialPdfView,
}) => {
  const {
    accountHeads,
    addAccountHead,
    updateAccountHead,
    deleteAccountHead,
    transactions,
    orgSettings,
    currentUser,
    isSuperAdmin,
    canAccessAllCampuses,
    campuses,
    currentCampusId,
    getAccountBalance,
    getAccountOpeningBalance,
    getAccountTransactionStats,
    updateCampusOpeningBalance,
    importOfficialAccountsHeads,
    logActivity,
  } = useAccounting();

  const coaAccess = useMemo(
    () => resolveChartOfAccountsAccess(currentUser, isSuperAdmin),
    [currentUser, isSuperAdmin]
  );

  const authorizedCampuses = useMemo(
    () => getAuthorizedCampusesForUser({ campuses, currentUser, isSuperAdmin }),
    [campuses, currentUser, isSuperAdmin]
  );

  const canSwitchCampusValues =
    isSuperAdmin || Boolean(canAccessAllCampuses) || coaAccess.canSwitchCampusValues;

  const fallbackCampusId =
    currentUser?.campusId || authorizedCampuses[0]?.id || campuses[0]?.id || 'campus-khiali';

  const [scopeCampusId, setScopeCampusId] = useState<string>(
    canSwitchCampusValues ? currentCampusId : fallbackCampusId
  );

  useEffect(() => {
    setScopeCampusId(canSwitchCampusValues ? currentCampusId : fallbackCampusId);
  }, [canSwitchCampusValues, currentCampusId, fallbackCampusId]);

  const activeScopeCampus = useMemo(
    () =>
      authorizedCampuses.find((c) => c.id === scopeCampusId) ||
      campuses.find((c) => c.id === scopeCampusId),
    [authorizedCampuses, campuses, scopeCampusId]
  );

  const scopeLabel =
    scopeCampusId === 'all'
      ? 'All Campuses (Consolidated)'
      : activeScopeCampus?.name || 'Branch Campus';

  const brand = useMemo(
    () =>
      resolveOrganizationBrand({
        orgSettings,
        currentUser,
        campuses: authorizedCampuses,
        currentCampusId,
      }),
    [orgSettings, currentUser, authorizedCampuses, currentCampusId]
  );

  // Filters & view state
  const [viewMode, setViewMode] = useState<ViewMode>('tree');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [treeModeFilter, setTreeModeFilter] = useState<CoaTreeModeFilter>('all');
  const [sortOrder, setSortOrder] = useState<'code-asc' | 'code-desc' | 'name-asc' | 'bal-desc'>('code-asc');

  // Expanded tree nodes & search-session manual overrides (allows collapsing nodes even during active search)
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [collapsedParents, setCollapsedParents] = useState<Record<string, boolean>>({});
  const [searchNodeOverrides, setSearchNodeOverrides] = useState<Record<string, boolean>>({});

  // Interactive modals & notifications
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [formModal, setFormModal] = useState<AccountFormState | null>(null);
  const [detailsTarget, setDetailsTarget] = useState<AccountHead | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AccountHead | null>(null);
  const [showOfficialPdf, setShowOfficialPdf] = useState(false);
  const [showTemplateImportModal, setShowTemplateImportModal] = useState(false);

  const printableRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const isTreeAutoExpanded =
    searchQuery.trim().length > 0 || treeModeFilter !== 'all';

  // Reset per-search manual collapse overrides whenever query or structural filter changes
  useEffect(() => {
    setSearchNodeOverrides({});
  }, [searchQuery, treeModeFilter]);

  // Quick keyboard shortcut `/` to focus the Chart of Accounts search input
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const target = ev.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (formModal || detailsTarget || deleteTarget || showOfficialPdf || showTemplateImportModal) return;
      ev.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [formModal, detailsTarget, deleteTarget, showOfficialPdf, showTemplateImportModal]);

  const showNotice = (message: string, type: 'success' | 'error' = 'success', ms = 4200) => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, ms);
  };

  // Voucher usage stats per account
  const voucherUsageByKey = useMemo(() => {
    const map: Record<string, number> = {};
    for (const tx of transactions || []) {
      if (scopeCampusId !== 'all' && tx.campusId !== scopeCampusId) continue;
      for (const entry of tx.entries || []) {
        if (entry.accountId) map[entry.accountId] = (map[entry.accountId] || 0) + 1;
        if (entry.accountCode) map[entry.accountCode] = (map[entry.accountCode] || 0) + 1;
      }
    }
    return map;
  }, [transactions, scopeCampusId]);

  const resolveBalance = (head: AccountHead, cid = scopeCampusId): number => {
    if (getAccountBalance) return getAccountBalance(head, cid);
    if (cid === 'all') return Number(head.balance) || 0;
    return Number(head.campusBalances?.[cid] ?? head.balance ?? 0) || 0;
  };

  const resolveOpening = (head: AccountHead, cid = scopeCampusId): number => {
    if (getAccountOpeningBalance) return getAccountOpeningBalance(head, cid);
    if (cid === 'all') return Number(head.balance) || 0;
    return Number(head.campusBalances?.[cid] ?? head.balance ?? 0) || 0;
  };

  const resolveStats = (head: AccountHead, cid = scopeCampusId) => {
    if (getAccountTransactionStats) return getAccountTransactionStats(head, cid);
    const cnt = (voucherUsageByKey[head.id] || 0) + (voucherUsageByKey[head.code] || 0);
    return { debit: 0, credit: 0, net: 0, voucherCount: cnt };
  };

  const resolveVoucherCount = (head: AccountHead): number => {
    if (getAccountTransactionStats) return getAccountTransactionStats(head, scopeCampusId).voucherCount;
    return voucherUsageByKey[head.id] || voucherUsageByKey[head.code] || 0;
  };

  // All sub-groups including user-created custom groups
  const availableSubGroups = useMemo(
    () => collectAvailableSubGroups(accountHeads || []),
    [accountHeads]
  );

  // Category metrics strip (across all heads in active campus scope)
  const categorySummary = useMemo(() => {
    return COA_MAIN_CATEGORIES.map((def) => {
      const matching = (accountHeads || []).filter(
        (h) => resolveAccountMainCode(h) === def.mainCode
      );
      const total = matching.reduce((sum, h) => sum + resolveBalance(h), 0);
      return {
        def,
        count: matching.length,
        total,
      };
    });
  }, [accountHeads, scopeCampusId, transactions]);

  // Hierarchical tree structure
  const treeCategories = useMemo(
    () =>
      buildChartOfAccountsTree(accountHeads || [], {
        getBalance: (h) => resolveBalance(h),
        getVoucherCount: (h) => resolveVoucherCount(h),
        categoryFilter,
        groupFilter,
        searchQuery,
        treeModeFilter,
        includeDescendantsOfDirectMatch: true,
      }),
    [accountHeads, scopeCampusId, transactions, categoryFilter, groupFilter, searchQuery, treeModeFilter]
  );

  const treeStats = useMemo(() => getTreeStats(treeCategories), [treeCategories]);

  // Flat filtered & sorted accounts for Table view
  const filteredFlatAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = (accountHeads || []).filter((acc) => {
      if (categoryFilter !== 'ALL' && acc.category !== categoryFilter) return false;
      if (groupFilter !== 'ALL' && resolveAccountGroupCode(acc) !== groupFilter) return false;
      if (!q) return true;
      return (
        String(acc.code || '').toLowerCase().includes(q) ||
        String(acc.accountId || '').toLowerCase().includes(q) ||
        String(acc.name || '').toLowerCase().includes(q) ||
        String(acc.groupName || '').toLowerCase().includes(q) ||
        String(acc.groupCode || '').toLowerCase().includes(q) ||
        String(acc.accountType || '').toLowerCase().includes(q) ||
        String(acc.description || '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortOrder === 'code-asc') {
        return a.code.localeCompare(b.code, undefined, { numeric: true });
      }
      if (sortOrder === 'code-desc') {
        return b.code.localeCompare(a.code, undefined, { numeric: true });
      }
      if (sortOrder === 'name-asc') {
        return a.name.localeCompare(b.name);
      }
      return resolveBalance(b) - resolveBalance(a);
    });
  }, [accountHeads, categoryFilter, groupFilter, searchQuery, sortOrder, scopeCampusId, transactions]);

  const byId = useMemo(
    () => new Map((accountHeads || []).map((a) => [a.id, a])),
    [accountHeads]
  );

  const subTypeSuggestions = useMemo(() => {
    const set = new Set<string>();
    (accountHeads || []).forEach((h) => {
      if (h.accountType) set.add(h.accountType);
    });
    availableSubGroups.forEach((g) => {
      set.add(g.pdfAccountType);
      set.add(g.groupName);
    });
    return Array.from(set).sort();
  }, [accountHeads, availableSubGroups]);

  // Open Create Modal helper (supports optional preset category, group, or parent account)
  const openCreateModal = (preset?: {
    mainCode?: string;
    groupCode?: string;
    parentAccount?: AccountHead | null;
  }) => {
    if (!coaAccess.canCreate) {
      showNotice(
        'Access Denied: Chart of Accounts creation requires Super Admin or Organization Owner authorization.',
        'error'
      );
      return;
    }

    const parent = preset?.parentAccount || null;
    const mainCode = parent
      ? resolveAccountMainCode(parent)
      : preset?.mainCode || (categoryFilter !== 'ALL'
          ? COA_MAIN_CATEGORIES.find((c) => c.category === categoryFilter)?.mainCode || '100'
          : '100');

    const groupsInMain = availableSubGroups.filter((g) => g.mainCode === mainCode);
    const groupCode = parent
      ? resolveAccountGroupCode(parent)
      : preset?.groupCode ||
        (groupFilter !== 'ALL' && groupsInMain.some((g) => g.groupCode === groupFilter)
          ? groupFilter
          : groupsInMain[0]?.groupCode || `${mainCode}-1`);

    const groupObj = groupsInMain.find((g) => g.groupCode === groupCode);
    const suggestedCode = parent
      ? suggestNextHierarchyCode(accountHeads, parent.code, parent.id)
      : suggestNextHierarchyCode(accountHeads, groupCode);

    const defaultCampusId =
      scopeCampusId && scopeCampusId !== 'all'
        ? scopeCampusId
        : currentCampusId && currentCampusId !== 'all'
        ? currentCampusId
        : authorizedCampuses[0]?.id || '';

    setFormModal({
      mode: 'create',
      editingAccount: null,
      mainCode,
      groupCode,
      isCustomGroup: false,
      customGroupCode: `${mainCode}-`,
      customGroupName: '',
      parentAccountId: parent?.id || '',
      code: suggestedCode,
      accountId: suggestedCode,
      name: '',
      accountType: parent?.accountType || groupObj?.pdfAccountType || groupObj?.groupName || '',
      openingBalance: 0,
      openingCampusId: defaultCampusId,
      description: '',
    });
  };

  const openEditModal = (account: AccountHead) => {
    if (!coaAccess.canEdit) {
      showNotice(
        'Access Denied: You do not have permission to edit Chart of Accounts heads.',
        'error'
      );
      return;
    }
    const mainCode = resolveAccountMainCode(account);
    const groupCode = resolveAccountGroupCode(account);
    const hasStandardGroup = availableSubGroups.some((g) => g.groupCode === groupCode);

    const resolvedParent =
      (account.parentAccountId && byId.get(account.parentAccountId)) ||
      accountHeads.find(
        (a) => account.parentAccountCode && a.code === account.parentAccountCode
      );

    const defaultCampusId =
      scopeCampusId && scopeCampusId !== 'all'
        ? scopeCampusId
        : currentCampusId && currentCampusId !== 'all'
        ? currentCampusId
        : authorizedCampuses[0]?.id || '';

    const currentOpening =
      defaultCampusId && account.campusBalances && account.campusBalances[defaultCampusId] !== undefined
        ? account.campusBalances[defaultCampusId]
        : resolveOpening(account, defaultCampusId || 'all');

    setFormModal({
      mode: 'edit',
      editingAccount: account,
      mainCode,
      groupCode: hasStandardGroup ? groupCode : `${mainCode}-1`,
      isCustomGroup: !hasStandardGroup,
      customGroupCode: hasStandardGroup ? `${mainCode}-` : groupCode,
      customGroupName: resolveAccountGroupName(account),
      parentAccountId: resolvedParent?.id || '',
      code: account.code,
      accountId: account.accountId || account.code,
      name: account.name,
      accountType: account.accountType || resolveAccountGroupName(account),
      openingBalance: Number(currentOpening) || 0,
      openingCampusId: defaultCampusId,
      description: account.description || '',
    });
  };

  // External deep-link support (ExpressVoucherModal / ClientOwnerHub)
  const openCreateRef = useRef(openCreateModal);
  openCreateRef.current = openCreateModal;

  useEffect(() => {
    if (coaAccess.canCreate && (window as any).__APLUS_OPEN_CREATE_COA__) {
      (window as any).__APLUS_OPEN_CREATE_COA__ = false;
      openCreateRef.current();
    }
    const onExternalOpen = () => {
      if (coaAccess.canCreate) {
        (window as any).__APLUS_OPEN_CREATE_COA__ = false;
        openCreateRef.current();
      }
    };
    window.addEventListener('aplus-open-create-coa', onExternalOpen);
    return () => window.removeEventListener('aplus-open-create-coa', onExternalOpen);
  }, [coaAccess.canCreate]);

  // Form submission handler (persists in AccountingContext)
  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formModal) return;

    const cleanCode = formModal.code.trim();
    const cleanName = formModal.name.trim();
    const cleanShortId = formModal.accountId.trim() || cleanCode;

    if (!cleanCode || !cleanName) {
      showNotice('Ledger Code and Account Title are required.', 'error');
      return;
    }

    const mainDef =
      COA_MAIN_CATEGORIES.find((c) => c.mainCode === formModal.mainCode) ||
      COA_MAIN_CATEGORIES[4];

    const finalGroupCode = formModal.isCustomGroup
      ? formModal.customGroupCode.trim()
      : formModal.groupCode;

    if (!finalGroupCode) {
      showNotice('Group / Sub-Account code is required.', 'error');
      return;
    }

    const stdGroup = availableSubGroups.find((g) => g.groupCode === finalGroupCode);
    const finalGroupName = formModal.isCustomGroup
      ? formModal.customGroupName.trim() || 'Custom Group'
      : stdGroup?.groupName || formModal.accountType.trim() || mainDef.shortLabel;

    const parentObj = formModal.parentAccountId
      ? byId.get(formModal.parentAccountId) || null
      : null;

    if (formModal.mode === 'create') {
      if (!coaAccess.canCreate) {
        showNotice('Access Denied: Insufficient permissions to create account heads.', 'error');
        return;
      }
      const duplicate = accountHeads.some(
        (h) => h.code.trim().toLowerCase() === cleanCode.toLowerCase()
      );
      if (duplicate) {
        showNotice(`Account code "${cleanCode}" already exists in the Chart of Accounts.`, 'error');
        return;
      }

      addAccountHead({
        code: cleanCode,
        ledgerCode: cleanCode,
        accountId: cleanShortId,
        name: cleanName,
        category: mainDef.category,
        type: stdGroup?.defaultType || (mainDef.category === 'Revenue' ? 'Income' : mainDef.category),
        accountType: formModal.accountType.trim() || finalGroupName,
        mainCode: mainDef.mainCode,
        mainAccount: mainDef.label,
        groupCode: finalGroupCode,
        groupName: finalGroupName,
        parentAccountId: parentObj?.id,
        parentAccountCode: parentObj?.code,
        balance: Number(formModal.openingBalance) || 0,
        campusId: formModal.openingCampusId || undefined,
        description: formModal.description.trim() || undefined,
      });

      // Expand newly added node's parent hierarchy so user sees it immediately
      setCollapsedCategories((prev) => ({ ...prev, [mainDef.mainCode]: false }));
      setCollapsedGroups((prev) => ({ ...prev, [finalGroupCode]: false }));
      if (parentObj) {
        setCollapsedParents((prev) => ({ ...prev, [parentObj.id]: false }));
      }

      setFormModal(null);
      showNotice(
        parentObj
          ? `Child account "${cleanCode} · ${cleanName}" created under "${parentObj.code} · ${parentObj.name}".`
          : `Account head "${cleanCode} · ${cleanName}" created and saved.`
      );
      return;
    }

    // Edit existing account
    const target = formModal.editingAccount;
    if (!target || !coaAccess.canEdit) {
      showNotice('Access Denied: Insufficient permissions to update account heads.', 'error');
      return;
    }

    const canRenameCode = isSuperAdmin || Boolean(target.isCustom);
    const codeToSave = canRenameCode ? cleanCode : target.code;

    const duplicate = accountHeads.some(
      (h) => h.id !== target.id && h.code.trim().toLowerCase() === codeToSave.toLowerCase()
    );
    if (duplicate) {
      showNotice(`Account code "${codeToSave}" is already assigned to another head.`, 'error');
      return;
    }

    if (wouldCreateParentCycle(accountHeads, target.id, parentObj?.id)) {
      showNotice(
        'Invalid Parent Selection: An account cannot be assigned to itself or one of its child sub-accounts.',
        'error'
      );
      return;
    }

    updateAccountHead(target.id, {
      code: codeToSave,
      ledgerCode: codeToSave,
      accountId: cleanShortId,
      name: cleanName,
      category: mainDef.category,
      type: stdGroup?.defaultType || target.type,
      mainCode: mainDef.mainCode,
      mainAccount: mainDef.label,
      groupCode: finalGroupCode,
      groupName: finalGroupName,
      accountType: formModal.accountType.trim() || finalGroupName,
      parentAccountId: parentObj ? parentObj.id : undefined,
      parentAccountCode: parentObj ? parentObj.code : undefined,
      description: formModal.description.trim() || undefined,
      ...(formModal.openingCampusId
        ? {}
        : { balance: Number(formModal.openingBalance) || 0 }),
    });

    if (formModal.openingCampusId && updateCampusOpeningBalance) {
      updateCampusOpeningBalance(
        target.id,
        formModal.openingCampusId,
        Number(formModal.openingBalance) || 0
      );
    }

    setFormModal(null);
    showNotice(`Updated "${codeToSave} · ${cleanName}" successfully.`);
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const childCount = accountHeads.filter(
      (h) =>
        h.parentAccountId === deleteTarget.id ||
        (!h.parentAccountId && h.parentAccountCode === deleteTarget.code)
    ).length;

    if (childCount > 0) {
      showNotice(
        `Cannot delete "${deleteTarget.code} · ${deleteTarget.name}" while it has ${childCount} child sub-account(s). Reassign or remove child accounts first.`,
        'error',
        6000
      );
      setDeleteTarget(null);
      return;
    }

    const res = deleteAccountHead(deleteTarget.id);
    setDeleteTarget(null);
    if (res.success) {
      showNotice(res.message || 'Account head moved to Recovery Trash Bin.', 'success', 5500);
    } else {
      showNotice(res.message || 'Unable to delete account head.', 'error', 6000);
    }
  };

  const handleSyncOfficialHeads = () => {
    if (!coaAccess.canSyncOfficial) {
      showNotice(
        'Access Denied: Synchronizing institutional PDF heads requires Administrator or Organization Owner privileges.',
        'error'
      );
      return;
    }
    const res = importOfficialAccountsHeads();
    const added = res?.added ?? 0;
    const updated = res?.updated ?? 0;
    showNotice(
      `157 Official PDF Heads synchronized (${added} added, ${updated} verified).`
    );
  };

  const handleExportCsv = () => {
    const csv = buildChartOfAccountsCsv(filteredFlatAccounts, {
      orgName: brand.name,
      scopeLabel,
      getBalance: (h) => resolveBalance(h),
      getVoucherCount: (h) => resolveVoucherCount(h),
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Chart_Of_Accounts_${scopeCampusId}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showNotice(`Exported ${filteredFlatAccounts.length} account head(s) to CSV.`);
  };

  const handlePrintRegister = () => {
    if (!printableRef.current) return;
    printOrDownloadElement(printableRef.current, {
      title: `${brand.name} - Chart of Accounts (${scopeLabel})`,
      fallbackFileName: `Chart_Of_Accounts_${scopeCampusId}`,
      orientation: 'portrait',
    });
  };

  const handleCopyCode = (code: string) => {
    try {
      navigator.clipboard?.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 1800);
    } catch {}
  };

  const expandAll = () => {
    if (isTreeAutoExpanded) {
      setSearchNodeOverrides({});
      return;
    }
    setCollapsedCategories({});
    setCollapsedGroups({});
    setCollapsedParents({});
  };

  const expandGroupsOnly = () => {
    const { groupCodes, parentAccountIds } = collectExpandableTreeKeys(treeCategories);
    if (isTreeAutoExpanded) {
      const overrides: Record<string, boolean> = {};
      groupCodes.forEach((g) => {
        overrides[`grp:${g}`] = false;
      });
      parentAccountIds.forEach((id) => {
        overrides[`acc:${id}`] = false;
      });
      setSearchNodeOverrides(overrides);
      return;
    }
    setCollapsedCategories({});
    const grps: Record<string, boolean> = {};
    groupCodes.forEach((g) => {
      grps[g] = true;
    });
    const parents: Record<string, boolean> = {};
    parentAccountIds.forEach((id) => {
      parents[id] = true;
    });
    setCollapsedGroups(grps);
    setCollapsedParents(parents);
  };

  const collapseAll = () => {
    const { categoryCodes, groupCodes, parentAccountIds } = collectExpandableTreeKeys(treeCategories);
    if (isTreeAutoExpanded) {
      const overrides: Record<string, boolean> = {};
      categoryCodes.forEach((c) => {
        overrides[`cat:${c}`] = false;
      });
      groupCodes.forEach((g) => {
        overrides[`grp:${g}`] = false;
      });
      parentAccountIds.forEach((id) => {
        overrides[`acc:${id}`] = false;
      });
      setSearchNodeOverrides(overrides);
      return;
    }
    const cats: Record<string, boolean> = {};
    categoryCodes.forEach((c) => {
      cats[c] = true;
    });
    const grps: Record<string, boolean> = {};
    groupCodes.forEach((g) => {
      grps[g] = true;
    });
    setCollapsedCategories(cats);
    setCollapsedGroups(grps);
  };

  const isCategoryExpanded = (mainCode: string): boolean => {
    if (isTreeAutoExpanded) {
      const key = `cat:${mainCode}`;
      return key in searchNodeOverrides ? searchNodeOverrides[key] : true;
    }
    return !collapsedCategories[mainCode];
  };

  const toggleCategoryExpanded = (mainCode: string) => {
    if (isTreeAutoExpanded) {
      const key = `cat:${mainCode}`;
      setSearchNodeOverrides((prev) => ({
        ...prev,
        [key]: !(key in prev ? prev[key] : true),
      }));
      return;
    }
    setCollapsedCategories((prev) => ({ ...prev, [mainCode]: !prev[mainCode] }));
  };

  const isGroupExpanded = (groupCode: string): boolean => {
    if (isTreeAutoExpanded) {
      const key = `grp:${groupCode}`;
      return key in searchNodeOverrides ? searchNodeOverrides[key] : true;
    }
    return !collapsedGroups[groupCode];
  };

  const toggleGroupExpanded = (groupCode: string) => {
    if (isTreeAutoExpanded) {
      const key = `grp:${groupCode}`;
      setSearchNodeOverrides((prev) => ({
        ...prev,
        [key]: !(key in prev ? prev[key] : true),
      }));
      return;
    }
    setCollapsedGroups((prev) => ({ ...prev, [groupCode]: !prev[groupCode] }));
  };

  const isParentExpanded = (accountId: string): boolean => {
    if (isTreeAutoExpanded) {
      const key = `acc:${accountId}`;
      return key in searchNodeOverrides ? searchNodeOverrides[key] : true;
    }
    return !collapsedParents[accountId];
  };

  const toggleParentExpanded = (accountId: string) => {
    if (isTreeAutoExpanded) {
      const key = `acc:${accountId}`;
      setSearchNodeOverrides((prev) => ({
        ...prev,
        [key]: !(key in prev ? prev[key] : true),
      }));
      return;
    }
    setCollapsedParents((prev) => ({ ...prev, [accountId]: !prev[accountId] }));
  };

  // Recursive Tree Account Row Renderer with Pure-Tailwind Structural Tree Guide Lines
  const renderAccountTreeNode = (
    node: CoaAccountTreeNode,
    ancestorLastFlags: boolean[],
    isLastSibling: boolean
  ): React.ReactNode => {
    const {
      account,
      depth,
      ownBalance,
      rollupBalance,
      rollupVoucherCount,
      totalDescendantCount,
      isDirectMatch,
      children,
    } = node;
    const hasChildren = children.length > 0;
    const expanded = hasChildren ? isParentExpanded(account.id) : false;
    const canDeleteThis =
      coaAccess.canDelete || (coaAccess.canDeleteCustom && Boolean(account.isCustom));
    const trimmedSearch = searchQuery.trim();
    const isHighlightedMatch = trimmedSearch.length > 0 && isDirectMatch;

    return (
      <React.Fragment key={account.id}>
        <tr
          className={`border-b border-slate-100 transition-colors group ${
            isHighlightedMatch
              ? 'bg-amber-50 dark:bg-amber-950/45 hover:bg-amber-50/80 dark:hover:bg-amber-950/50'
              : hasChildren
              ? 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/90'
              : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/80'
          }`}
        >
          <td className="py-2 pl-6 pr-3">
            <div className="flex items-stretch min-w-0">
              {/* Group-level continuous vertical spine */}
              <span
                aria-hidden="true"
                className="w-5 shrink-0 relative self-stretch"
              >
                <span className="absolute left-2 top-0 bottom-0 w-px bg-slate-200 dark:bg-slate-700" />
              </span>

              {/* Ancestor depth pass-through guide rails */}
              {ancestorLastFlags.map((ancestorWasLast, idx) => (
                <span
                  key={idx}
                  aria-hidden="true"
                  className="w-6 shrink-0 relative self-stretch"
                >
                  {!ancestorWasLast && (
                    <span className="absolute left-2.5 top-0 bottom-0 w-px bg-slate-300" />
                  )}
                </span>
              ))}

              {/* Current depth elbow connector (├─ or └─) */}
              <span
                aria-hidden="true"
                className="w-6 shrink-0 relative self-stretch"
              >
                <span
                  className={`absolute left-2.5 top-0 w-px bg-slate-300 ${
                    isLastSibling ? 'h-1/2' : 'bottom-0'
                  }`}
                />
                <span className="absolute left-2.5 top-1/2 right-0 h-px bg-slate-300" />
              </span>

              {/* Expand / Collapse Chevron for Parent Control Accounts or Leaf Marker */}
              <div className="flex items-center gap-2 min-w-0 flex-1 py-0.5 pl-1">
                {hasChildren ? (
                  <button
                    type="button"
                    onClick={() => toggleParentExpanded(account.id)}
                    aria-expanded={expanded}
                    className="w-6 h-6 rounded-md flex items-center justify-center text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 border border-indigo-200/80 dark:border-indigo-800 transition-colors shrink-0 cursor-pointer"
                    title={expanded ? 'Collapse child sub-accounts' : 'Expand child sub-accounts'}
                  >
                    {expanded ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </button>
                ) : (
                  <span className="w-6 h-6 flex items-center justify-center shrink-0">
                    {depth > 0 ? (
                      <GitBranch className="w-3.5 h-3.5 text-slate-400" />
                    ) : (
                      <span className="w-2 h-2 rounded-xs border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 block" />
                    )}
                  </span>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setDetailsTarget(account)}
                      className={`text-left text-[13px] hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors cursor-pointer truncate ${
                        hasChildren
                          ? 'font-bold text-slate-900 dark:text-white'
                          : depth === 0
                          ? 'font-semibold text-slate-900 dark:text-white'
                          : 'font-medium text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      <HighlightText text={account.name} query={trimmedSearch} />
                    </button>

                    {hasChildren && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/70 dark:border-indigo-800 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums whitespace-nowrap">
                        {expanded ? (
                          <FolderOpen className="w-3 h-3" />
                        ) : (
                          <Folder className="w-3 h-3" />
                        )}
                        <span>
                          {totalDescendantCount} sub-account{totalDescendantCount === 1 ? '' : 's'}
                        </span>
                      </span>
                    )}

                    {depth > 0 && (
                      <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                        L{depth + 1}
                      </span>
                    )}

                    {account.isCustom && (
                      <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                        · Custom
                      </span>
                    )}
                  </div>

                  {account.description && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-md mt-0.5">
                      <HighlightText text={account.description} query={trimmedSearch} />
                    </p>
                  )}
                </div>
              </div>
            </div>
          </td>

          <td className="py-2.5 px-3 whitespace-nowrap">
            <div className="inline-flex items-center gap-1.5">
              <span className="font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-white">
                <HighlightText text={account.code} query={trimmedSearch} />
              </span>
              {account.accountId && account.accountId !== account.code && (
                <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                  / <HighlightText text={account.accountId} query={trimmedSearch} />
                </span>
              )}
              <button
                type="button"
                onClick={() => handleCopyCode(account.code)}
                className="p-1 text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-300 opacity-0 group-hover:opacity-100 transition-opacity print:hidden cursor-pointer"
                title="Copy ledger code"
              >
                {copiedCode === account.code ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </td>

          <td className="py-2.5 px-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
            <HighlightText
              text={account.accountType || resolveAccountGroupName(account)}
              query={trimmedSearch}
            />
          </td>

          <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono tabular-nums">
            <div className={`text-xs ${hasChildren ? 'font-bold text-slate-900 dark:text-white' : 'font-semibold text-slate-900 dark:text-white'}`}>
              {formatAccountingNumber(hasChildren ? rollupBalance : ownBalance)}
            </div>
            {hasChildren && (
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                Own: {formatAccountingNumber(ownBalance)} · Subtree Total
              </div>
            )}
          </td>

          <td className="py-2.5 px-3 text-center whitespace-nowrap font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 print:hidden">
            {rollupVoucherCount > 0 ? (
              <span className="font-semibold text-indigo-700 dark:text-indigo-300">{rollupVoucherCount}</span>
            ) : (
              <span className="text-slate-400">0</span>
            )}
          </td>

          <td className="py-2.5 px-3 text-right whitespace-nowrap print:hidden">
            <div className="inline-flex items-center justify-end gap-1">
              {coaAccess.canCreate && (
                <button
                  type="button"
                  onClick={() => openCreateModal({ parentAccount: account })}
                  className="px-2 py-1 rounded text-[11px] font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition-colors cursor-pointer whitespace-nowrap"
                  title={`Create child sub-account under ${account.code}`}
                >
                  + Child
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailsTarget(account)}
                className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                title={`Inspect ${account.code}`}
              >
                <Eye className="w-3.5 h-3.5" />
              </button>
              {coaAccess.canEdit && (
                <button
                  type="button"
                  onClick={() => openEditModal(account)}
                  className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition-colors cursor-pointer"
                  title={`Edit ${account.code}`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              )}
              {canDeleteThis && (
                <button
                  type="button"
                  onClick={() => setDeleteTarget(account)}
                  className="p-1.5 rounded text-slate-400 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
                  title={`Delete ${account.code}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </td>
        </tr>
        {hasChildren &&
          expanded &&
          children.map((child, childIdx) =>
            renderAccountTreeNode(
              child,
              [...ancestorLastFlags, isLastSibling],
              childIdx === children.length - 1
            )
          )}
      </React.Fragment>
    );
  };

  // Eligible parent accounts for modal selector (matching category, excluding self + descendants)
  const eligibleParentAccounts = useMemo(() => {
    if (!formModal) return [];
    const excluded = formModal.editingAccount
      ? getDescendantAccountIds(accountHeads, formModal.editingAccount.id)
      : new Set<string>();
    if (formModal.editingAccount) excluded.add(formModal.editingAccount.id);

    return (accountHeads || [])
      .filter(
        (acc) =>
          resolveAccountMainCode(acc) === formModal.mainCode && !excluded.has(acc.id)
      )
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  }, [accountHeads, formModal]);

  const officialPdfCount = accountHeads.length;
  const customAccountsCount = accountHeads.filter((a) => a.isCustom).length;
  const childLinkedCount = accountHeads.filter((a) => a.parentAccountId || a.parentAccountCode).length;

  return (
    <div className="space-y-5 text-slate-900 dark:text-white animate-fade-in">
      {/* Feedback Toast */}
      {toast && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-lg border text-xs font-medium ${
            toast.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
          }`}
        >
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Workspace Header Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>{brand.name}</span>
              <span aria-hidden="true">·</span>
              <span>General Ledger</span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-slate-700 dark:text-slate-200">{scopeLabel}</span>
            </div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight mt-1 flex items-center gap-2.5">
              <FolderTree className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>Chart of Accounts Manager</span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              {officialPdfCount} ledger accounts · {availableSubGroups.length} sub-groups ·{' '}
              {childLinkedCount} nested child account{childLinkedCount === 1 ? '' : 's'} ·{' '}
              {customAccountsCount} custom head{customAccountsCount === 1 ? '' : 's'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {coaAccess.canCreate ? (
              <button
                type="button"
                onClick={() => openCreateModal()}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Create Account Head</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 text-xs font-medium whitespace-nowrap">
                <Lock className="w-3.5 h-3.5" />
                <span>Read-Only ({coaAccess.roleLabel})</span>
              </span>
            )}

            {coaAccess.canCreate && (
              <button
                type="button"
                onClick={() => setShowTemplateImportModal(true)}
                className="px-3.5 py-2 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/50 hover:bg-indigo-100/80 text-indigo-800 dark:text-indigo-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="Bulk import standardized Chart of Accounts templates or custom CSV/JSON packs for any campus"
              >
                <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Bulk Campus Templates</span>
              </button>
            )}

            {coaAccess.canSyncOfficial && (
              <button
                type="button"
                onClick={handleSyncOfficialHeads}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="Synchronize all 157 institutional PDF account heads without overwriting balances or custom accounts"
              >
                <RefreshCw className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Sync PDF Heads (157)</span>
              </button>
            )}

            {OfficialPdfView && (
              <button
                type="button"
                onClick={() => setShowOfficialPdf(true)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <BookOpen className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                <span>Official PDF View</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={handlePrintRegister}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
              <span>Print</span>
            </button>

            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => window.__OPEN_SUPER_ADMIN_IMPORT__?.('coa')}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Import COA CSV/JSON</span>
              </button>
            )}
          </div>
        </div>

        {/* Read-Only Advisory Notice for Restricted Branch Roles */}
        {!(coaAccess.canCreate || coaAccess.canEdit) && (
          <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" />
              <span>
                Signed in as <strong>{currentUser?.name || 'Branch User'}</strong> ({coaAccess.roleLabel}). You can inspect hierarchy balances and export reports; account creation and structural edits require Organization Owner or Super Admin clearance.
              </span>
            </div>
          </div>
        )}

        {/* 5-Category Financial Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mt-5 pt-4 border-t border-slate-200 dark:border-slate-800">
          {categorySummary.map(({ def, count, total }) => {
            const active = categoryFilter === def.category;
            return (
              <button
                key={def.mainCode}
                type="button"
                onClick={() =>
                  setCategoryFilter((prev) => (prev === def.category ? 'ALL' : def.category))
                }
                className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700/80/80 text-slate-900 dark:text-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className={`font-semibold ${active ? 'text-white' : CATEGORY_TEXT_STYLES[def.category]}`}>
                    {def.mainCode} · {def.shortLabel}
                  </span>
                  <span className={`font-mono tabular-nums text-[11px] ${active ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'}`}>
                    {count}
                  </span>
                </div>
                <div className={`mt-1.5 text-sm font-bold font-mono tabular-nums ${active ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                  PKR {formatAccountingNumber(total)}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filter, Scope & View Control Toolbar */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && searchQuery) {
                    e.preventDefault();
                    setSearchQuery('');
                  }
                }}
                placeholder="Search tree by code, title, parent, or group (press /)"
                className="w-full pl-9 pr-16 py-2 text-xs bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg focus:bg-white dark:bg-slate-900 focus:border-slate-900 focus:outline-none"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    searchInputRef.current?.focus();
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700/70 cursor-pointer"
                  title="Clear search (Esc)"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-slate-400 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded pointer-events-none">
                  /
                </span>
              )}
            </div>

            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="px-3 py-2 text-xs font-medium bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg focus:bg-white dark:bg-slate-900 focus:outline-none cursor-pointer"
            >
              <option value="ALL">All Sub-Groups ({availableSubGroups.length})</option>
              {availableSubGroups
                .filter(
                  (g) => categoryFilter === 'ALL' || g.category === categoryFilter
                )
                .map((g) => (
                  <option key={g.groupCode} value={g.groupCode}>
                    {g.groupCode} — {g.groupName}
                  </option>
                ))}
            </select>

            {canSwitchCampusValues ? (
              <select
                value={scopeCampusId}
                onChange={(e) => setScopeCampusId(e.target.value)}
                className="px-3 py-2 text-xs font-medium bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg focus:bg-white dark:bg-slate-900 focus:outline-none cursor-pointer"
                title="Switch campus ledger balance scope"
              >
                <option value="all">All Campuses (Consolidated)</option>
                {authorizedCampuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg flex items-center gap-1.5 whitespace-nowrap">
                <Building2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>{scopeLabel}</span>
              </div>
            )}

            {(searchQuery || categoryFilter !== 'ALL' || groupFilter !== 'ALL' || treeModeFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setCategoryFilter('ALL');
                  setGroupFilter('ALL');
                  setTreeModeFilter('all');
                }}
                className="px-2.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer whitespace-nowrap"
              >
                Reset Filters
              </button>
            )}
          </div>

          {/* View Mode Switcher & Tree Depth Controls */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {viewMode === 'tree' ? (
              <div className="flex items-center gap-1 text-xs">
                <button
                  type="button"
                  onClick={expandAll}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer whitespace-nowrap"
                >
                  Expand All
                </button>
                <button
                  type="button"
                  onClick={expandGroupsOnly}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer whitespace-nowrap"
                  title="Show categories & sub-groups collapsed to summary level"
                >
                  Groups Only
                </button>
                <button
                  type="button"
                  onClick={collapseAll}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer whitespace-nowrap"
                >
                  Collapse All
                </button>
              </div>
            ) : (
              <select
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as any)}
                className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg cursor-pointer"
              >
                <option value="code-asc">Sort: Code (Ascending)</option>
                <option value="code-desc">Sort: Code (Descending)</option>
                <option value="name-asc">Sort: Name (A–Z)</option>
                <option value="bal-desc">Sort: Highest Balance</option>
              </select>
            )}

            <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setViewMode('tree')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'tree'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <FolderTree className="w-3.5 h-3.5" />
                <span>Hierarchy Tree</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'table'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Flat Register</span>
              </button>
            </div>
          </div>
        </div>

        {/* Structural Tree Mode Switcher & Search Match Summary */}
        {viewMode === 'tree' && (
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                Tree Focus:
              </span>
              {(
                [
                  { id: 'all', label: 'All Accounts' },
                  { id: 'nested_only', label: 'Parent / Child Trees' },
                  { id: 'custom_only', label: 'Custom Heads' },
                  { id: 'active_only', label: 'With Balance / Vouchers' },
                ] as const
              ).map((tab) => {
                const active = treeModeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTreeModeFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 flex items-center gap-2">
              {searchQuery.trim() ? (
                <span className="text-indigo-700 dark:text-indigo-300 font-semibold">
                  {treeStats.directMatchCount} match{treeStats.directMatchCount === 1 ? '' : 'es'} in {treeStats.totalNodes} visible tree node{treeStats.totalNodes === 1 ? '' : 's'}
                </span>
              ) : (
                <span>
                  {treeStats.parentNodeCount} parent control node{treeStats.parentNodeCount === 1 ? '' : 's'} · {treeStats.nestedChildCount} nested child node{treeStats.nestedChildCount === 1 ? '' : 's'}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Main Content Surface: Hierarchy Tree or Flat Ledger Register */}
      <div
        ref={printableRef}
        id="accounts-heads-printable-report"
        className="bg-white dark:bg-slate-900 print:bg-white print:text-black rounded-xl border border-slate-200 dark:border-slate-800 print:border-slate-300 overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-800/70">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-slate-900 dark:text-white">{brand.name}</span>
            <span aria-hidden="true">·</span>
            <span>
              {viewMode === 'tree'
                ? 'Hierarchical Chart of Accounts (Parent / Child Tree)'
                : 'Standard Ledger Accounts Directory'}
            </span>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Showing {viewMode === 'tree' ? treeStats.totalNodes : filteredFlatAccounts.length} of {accountHeads.length} accounts · Scope: {scopeLabel}
          </div>
        </div>

        {viewMode === 'tree' ? (
          treeCategories.length === 0 ? (
            <div className="py-16 px-6 text-center">
              <FolderOpen className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">No matching accounts found</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                Adjust your search query or hierarchy focus filter, or define a new ledger account head in the Chart of Accounts.
              </p>
              <div className="mt-4 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setCategoryFilter('ALL');
                    setGroupFilter('ALL');
                    setTreeModeFilter('all');
                  }}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
                >
                  Reset Filters
                </button>
                {coaAccess.canCreate && (
                  <button
                    type="button"
                    onClick={() => openCreateModal()}
                    className="px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                  >
                    Create Account Head
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="table-screen-scroll">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pl-5 pr-3">Account Hierarchy (Category › Sub-Group › Parent / Child)</th>
                    <th className="py-2.5 px-3 w-36">Ledger Code</th>
                    <th className="py-2.5 px-3 w-48">Type / Classification</th>
                    <th className="py-2.5 px-3 w-44 text-right">Balance (PKR)</th>
                    <th className="py-2.5 px-3 w-20 text-center print:hidden">Vouchers</th>
                    <th className="py-2.5 px-3 w-44 text-right print:hidden">
                      {coaAccess.canEdit || coaAccess.canCreate ? 'Actions' : 'Inspect'}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {treeCategories.map((catNode) => {
                    const isCatExpanded = isCategoryExpanded(catNode.def.mainCode);
                    return (
                      <React.Fragment key={catNode.def.mainCode}>
                        {/* Level 1: Category Row */}
                        <tr
                          className={`bg-slate-100/80 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800 ${
                            CATEGORY_BORDER_ACCENTS[catNode.def.category] || ''
                          }`}
                        >
                          <td className="py-2.5 pl-3 pr-3" colSpan={3}>
                            <div className="flex items-center justify-between gap-3">
                              <button
                                type="button"
                                onClick={() => toggleCategoryExpanded(catNode.def.mainCode)}
                                aria-expanded={isCatExpanded}
                                className="flex items-center gap-2 text-left cursor-pointer"
                              >
                                {isCatExpanded ? (
                                  <ChevronDown className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                                ) : (
                                  <ChevronRight className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                                )}
                                <span
                                  className={`text-xs font-bold ${
                                    CATEGORY_TEXT_STYLES[catNode.def.category]
                                  }`}
                                >
                                  {catNode.def.label}
                                </span>
                                <span className="text-xs text-slate-500 dark:text-slate-400 font-normal">
                                  · {catNode.groups.length} group{catNode.groups.length === 1 ? '' : 's'} · {catNode.accountCount} account{catNode.accountCount === 1 ? '' : 's'} · {catNode.def.normalSide} normal
                                </span>
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs font-bold text-slate-900 dark:text-white whitespace-nowrap">
                            {formatAccountingNumber(catNode.rollupBalance)}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono tabular-nums text-xs font-semibold text-slate-600 dark:text-slate-300 print:hidden">
                            {catNode.rollupVoucherCount}
                          </td>
                          <td className="py-2.5 px-3 text-right print:hidden">
                            {coaAccess.canCreate && (
                              <button
                                type="button"
                                onClick={() =>
                                  openCreateModal({ mainCode: catNode.def.mainCode })
                                }
                                className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white cursor-pointer whitespace-nowrap"
                              >
                                + Add {catNode.def.shortLabel}
                              </button>
                            )}
                          </td>
                        </tr>

                        {/* Level 2: Group / Sub-Account Rows */}
                        {isCatExpanded &&
                          catNode.groups.map((grpNode) => {
                            const isGrpExpanded = isGroupExpanded(grpNode.groupCode);
                            const trimmedSearch = searchQuery.trim();
                            return (
                              <React.Fragment key={grpNode.groupCode}>
                                <tr className="bg-slate-50 dark:bg-slate-800/75 border-b border-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700/80/60 transition-colors">
                                  <td className="py-2 pl-6 pr-3" colSpan={3}>
                                    <button
                                      type="button"
                                      onClick={() => toggleGroupExpanded(grpNode.groupCode)}
                                      aria-expanded={isGrpExpanded}
                                      className="flex items-center gap-2 text-left cursor-pointer"
                                    >
                                      {isGrpExpanded ? (
                                        <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                                      ) : (
                                        <ChevronRight className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                                      )}
                                      {isGrpExpanded ? (
                                        <FolderOpen className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                                      ) : (
                                        <Folder className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                      )}
                                      <span className="font-mono tabular-nums text-xs font-semibold text-slate-700 dark:text-slate-200">
                                        <HighlightText text={grpNode.groupCode} query={trimmedSearch} />
                                      </span>
                                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                        <HighlightText text={grpNode.groupName} query={trimmedSearch} />
                                      </span>
                                      <span className="text-[11px] text-slate-500 dark:text-slate-400 font-normal">
                                        · {grpNode.accountCount} account{grpNode.accountCount === 1 ? '' : 's'}
                                      </span>
                                    </button>
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums text-xs font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                                    {formatAccountingNumber(grpNode.rollupBalance)}
                                  </td>
                                  <td className="py-2 px-3 text-center font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 print:hidden">
                                    {grpNode.rollupVoucherCount}
                                  </td>
                                  <td className="py-2 px-3 text-right print:hidden">
                                    {coaAccess.canCreate && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openCreateModal({
                                            mainCode: catNode.def.mainCode,
                                            groupCode: grpNode.groupCode,
                                          })
                                        }
                                        className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300 hover:text-indigo-900 dark:hover:text-indigo-200 cursor-pointer whitespace-nowrap"
                                      >
                                        + New in Group
                                      </button>
                                    )}
                                  </td>
                                </tr>

                                {isGrpExpanded &&
                                  grpNode.accounts.map((node, nodeIdx) =>
                                    renderAccountTreeNode(
                                      node,
                                      [],
                                      nodeIdx === grpNode.accounts.length - 1
                                    )
                                  )}
                              </React.Fragment>
                            );
                          })}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          /* Flat Ledger Register Table View */
          <div className="table-screen-scroll">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3 w-12 text-center">#</th>
                  <th className="py-2.5 px-3 w-36">Ledger Code</th>
                  <th className="py-2.5 px-3">Account Title & Parent Path</th>
                  <th className="py-2.5 px-3 w-48">Group / Sub-Account</th>
                  <th className="py-2.5 px-3 w-28">Category</th>
                  <th className="py-2.5 px-3 w-36 text-right">Balance (PKR)</th>
                  <th className="py-2.5 px-3 w-20 text-center print:hidden">Vouchers</th>
                  <th className="py-2.5 px-3 w-36 text-right print:hidden">
                    {coaAccess.canEdit || coaAccess.canCreate ? 'Actions' : 'Inspect'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredFlatAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-14 text-center text-xs text-slate-500 dark:text-slate-400">
                      No accounts match the active filters.
                    </td>
                  </tr>
                ) : (
                  filteredFlatAccounts.map((acc, idx) => {
                    const parent =
                      (acc.parentAccountId && byId.get(acc.parentAccountId)) ||
                      accountHeads.find(
                        (a) => acc.parentAccountCode && a.code === acc.parentAccountCode
                      );
                    const bal = resolveBalance(acc);
                    const vCount = resolveVoucherCount(acc);
                    const canDeleteThis =
                      coaAccess.canDelete || (coaAccess.canDeleteCustom && Boolean(acc.isCustom));

                    return (
                      <tr key={acc.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums text-[11px] text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {acc.code}
                        </td>
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => setDetailsTarget(acc)}
                            className="text-xs font-semibold text-slate-900 dark:text-white hover:text-indigo-700 dark:hover:text-indigo-300 text-left cursor-pointer"
                          >
                            {acc.name}
                          </button>
                          {parent && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1">
                              <GitBranch className="w-3 h-3 text-slate-400" />
                              <span>
                                Child of {parent.code} · {parent.name}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600 dark:text-slate-300">
                          <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                            {resolveAccountGroupCode(acc)}
                          </span>{' '}
                          · {resolveAccountGroupName(acc)}
                        </td>
                        <td className="py-2.5 px-3 text-xs">
                          <span className={`font-semibold ${CATEGORY_TEXT_STYLES[acc.category] || 'text-slate-700 dark:text-slate-200'}`}>
                            {acc.category}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {formatAccountingNumber(bal)}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 print:hidden">
                          {vCount}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap print:hidden">
                          <div className="inline-flex items-center justify-end gap-1">
                            {coaAccess.canCreate && (
                              <button
                                type="button"
                                onClick={() => openCreateModal({ parentAccount: acc })}
                                className="px-2 py-1 rounded text-[11px] font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 cursor-pointer"
                                title="Create Child Account"
                              >
                                + Child
                              </button>
                            )}
                            {coaAccess.canEdit && (
                              <button
                                type="button"
                                onClick={() => openEditModal(acc)}
                                className="p-1.5 rounded text-slate-500 dark:text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 cursor-pointer"
                                title="Edit Account"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDeleteThis && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(acc)}
                                className="p-1.5 rounded text-slate-400 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 cursor-pointer"
                                title="Delete Account"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Account Modal (with Hierarchical Parent/Child Assignment) */}
      {formModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-2xl overflow-hidden">
            <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold">
                  {formModal.mode === 'create' ? 'Create Account Head' : 'Edit Account Head'}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Categorize under Assets, Equity, Liabilities, Income, or Expenses and assign Parent/Child grouping
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormModal(null)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Live Hierarchy Breadcrumb */}
            <div className="px-6 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5 flex-wrap text-xs text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-900 dark:text-white">
                {COA_MAIN_CATEGORIES.find((c) => c.mainCode === formModal.mainCode)?.label}
              </span>
              <span aria-hidden="true">›</span>
              <span className="font-mono text-slate-700 dark:text-slate-200">
                {formModal.isCustomGroup
                  ? `${formModal.customGroupCode || 'Custom'} ${formModal.customGroupName || ''}`
                  : `${formModal.groupCode} ${
                      availableSubGroups.find((g) => g.groupCode === formModal.groupCode)
                        ?.groupName || ''
                    }`}
              </span>
              {formModal.parentAccountId && byId.get(formModal.parentAccountId) && (
                <>
                  <span aria-hidden="true">›</span>
                  <span className="font-medium text-indigo-700 dark:text-indigo-300">
                    Parent: {byId.get(formModal.parentAccountId)?.code}{' '}
                    {byId.get(formModal.parentAccountId)?.name}
                  </span>
                </>
              )}
              <span aria-hidden="true">›</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">
                {formModal.code || 'Code'} · {formModal.name || 'Account Title'}
              </span>
            </div>

            <form onSubmit={handleFormSubmit} className="p-6 space-y-4 text-xs">
              {/* 1. Primary Accounting Category */}
              <div>
                <label className="block font-semibold text-slate-800 dark:text-slate-100 mb-2">
                  Primary Financial Category <span className="text-rose-600 dark:text-rose-400">*</span>
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {COA_MAIN_CATEGORIES.map((cat) => {
                    const selected = formModal.mainCode === cat.mainCode;
                    return (
                      <button
                        key={cat.mainCode}
                        type="button"
                        onClick={() => {
                          const groups = availableSubGroups.filter(
                            (g) => g.mainCode === cat.mainCode
                          );
                          const nextGroup = groups[0]?.groupCode || `${cat.mainCode}-1`;
                          const nextCode =
                            formModal.mode === 'create'
                              ? suggestNextHierarchyCode(accountHeads, nextGroup)
                              : formModal.code;
                          setFormModal((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  mainCode: cat.mainCode,
                                  groupCode: nextGroup,
                                  isCustomGroup: false,
                                  parentAccountId: '',
                                  code: nextCode,
                                  accountId:
                                    prev.mode === 'create' ? nextCode : prev.accountId,
                                  accountType:
                                    groups[0]?.pdfAccountType ||
                                    groups[0]?.groupName ||
                                    cat.shortLabel,
                                }
                              : prev
                          );
                        }}
                        className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                          selected
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="font-mono tabular-nums font-bold">{cat.mainCode}</div>
                        <div className="font-semibold truncate">{cat.shortLabel}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Level 2 Group / Sub-Account + Level 3 Parent Account (Parent/Child Nesting) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-800 dark:text-slate-100 mb-1">
                    Sub-Group / Section <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <select
                    value={formModal.isCustomGroup ? '__custom__' : (formModal.groupCode ?? '')}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__custom__') {
                        const cCode = `${formModal.mainCode}-X`;
                        const sug =
                          formModal.mode === 'create' ? `${cCode}-01` : formModal.code;
                        setFormModal((prev) =>
                          prev
                            ? {
                                ...prev,
                                isCustomGroup: true,
                                customGroupCode: `${prev.mainCode}-`,
                                customGroupName: '',
                                parentAccountId: '',
                                code: sug,
                                accountId:
                                  prev.mode === 'create' ? sug : prev.accountId,
                              }
                            : prev
                        );
                        return;
                      }
                      const gObj = availableSubGroups.find((g) => g.groupCode === val);
                      const sug =
                        formModal.mode === 'create'
                          ? suggestNextHierarchyCode(accountHeads, val)
                          : formModal.code;
                      setFormModal((prev) =>
                        prev
                          ? {
                              ...prev,
                              isCustomGroup: false,
                              groupCode: val,
                              parentAccountId: '',
                              code: sug,
                              accountId:
                                prev.mode === 'create' ? sug : prev.accountId,
                              accountType: gObj?.pdfAccountType || gObj?.groupName || prev.accountType,
                            }
                          : prev
                      );
                    }}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg font-medium focus:bg-white dark:bg-slate-900 cursor-pointer"
                  >
                    {availableSubGroups
                      .filter((g) => g.mainCode === formModal.mainCode)
                      .map((g) => (
                        <option key={g.groupCode} value={g.groupCode}>
                          {g.groupCode} — {g.groupName}
                        </option>
                      ))}
                    <option value="__custom__">+ Define Custom Sub-Group...</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-800 dark:text-slate-100 mb-1">
                    Parent Account (Optional Child Nesting)
                  </label>
                  <select
                    value={formModal.parentAccountId ?? ''}
                    onChange={(e) => {
                      const pId = e.target.value;
                      const parent = pId ? byId.get(pId) : null;
                      const sug =
                        formModal.mode === 'create'
                          ? parent
                            ? suggestNextHierarchyCode(accountHeads, parent.code, parent.id)
                            : suggestNextHierarchyCode(accountHeads, formModal.groupCode)
                          : formModal.code;
                      setFormModal((prev) =>
                        prev
                          ? {
                              ...prev,
                              parentAccountId: pId,
                              groupCode: parent
                                ? resolveAccountGroupCode(parent)
                                : prev.groupCode,
                              isCustomGroup: false,
                              code: sug,
                              accountId:
                                prev.mode === 'create' ? sug : prev.accountId,
                            }
                          : prev
                      );
                    }}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg font-medium focus:bg-white dark:bg-slate-900 cursor-pointer"
                  >
                    <option value="">None (Top-Level Under Sub-Group)</option>
                    {eligibleParentAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.code} — {acc.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {formModal.isCustomGroup && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-amber-900 dark:text-amber-200 mb-1">
                      Custom Group Code <span className="text-rose-600 dark:text-rose-400">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={formModal.customGroupCode ?? ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormModal((prev) =>
                          prev
                            ? {
                                ...prev,
                                customGroupCode: val,
                                code:
                                  prev.mode === 'create' && val.trim()
                                    ? `${val.trim()}-01`
                                    : prev.code,
                              }
                            : prev
                        );
                      }}
                      placeholder={`e.g. ${formModal.mainCode}-10`}
                      className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-amber-300 rounded font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-amber-900 dark:text-amber-200 mb-1">
                      Custom Group Name <span className="text-rose-600 dark:text-rose-400">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={formModal.customGroupName ?? ''}
                      onChange={(e) =>
                        setFormModal((prev) =>
                          prev ? { ...prev, customGroupName: e.target.value } : prev
                        )
                      }
                      placeholder="e.g. Digital Equipment"
                      className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-amber-300 rounded font-medium"
                    />
                  </div>
                </div>
              )}

              {/* 3. Ledger Code, Short ID & Title */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold text-slate-800 dark:text-slate-100 mb-1">
                    Ledger Code <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    readOnly={
                      formModal.mode === 'edit' &&
                      !isSuperAdmin &&
                      !formModal.editingAccount?.isCustom
                    }
                    value={formModal.code ?? ''}
                    onChange={(e) =>
                      setFormModal((prev) =>
                        prev ? { ...prev, code: e.target.value } : prev
                      )
                    }
                    className={`w-full px-3 py-2 border border-slate-200 dark:border-slate-800 rounded-lg font-mono font-bold ${
                      formModal.mode === 'edit' &&
                      !isSuperAdmin &&
                      !formModal.editingAccount?.isCustom
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                        : 'bg-slate-50 dark:bg-slate-800/70 focus:bg-white dark:bg-slate-900'
                    }`}
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-800 dark:text-slate-100 mb-1">
                    Short ID
                  </label>
                  <input
                    type="text"
                    value={formModal.accountId ?? ''}
                    onChange={(e) =>
                      setFormModal((prev) =>
                        prev ? { ...prev, accountId: e.target.value } : prev
                      )
                    }
                    placeholder="Optional"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg font-mono focus:bg-white dark:bg-slate-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-800 dark:text-slate-100 mb-1">
                    Account Title / Name <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formModal.name ?? ''}
                    onChange={(e) =>
                      setFormModal((prev) =>
                        prev ? { ...prev, name: e.target.value } : prev
                      )
                    }
                    placeholder="e.g. Science Lab Equipment"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg font-semibold focus:bg-white dark:bg-slate-900"
                  />
                </div>
              </div>

              {/* 4. Sub-Type, Opening Balance & Campus */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-800 dark:text-slate-100 mb-1">
                    Sub-Type / Classification
                  </label>
                  <input
                    type="text"
                    list="coa-mgr-subtype-list"
                    value={formModal.accountType ?? ''}
                    onChange={(e) =>
                      setFormModal((prev) =>
                        prev ? { ...prev, accountType: e.target.value } : prev
                      )
                    }
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg focus:bg-white dark:bg-slate-900"
                  />
                  <datalist id="coa-mgr-subtype-list">
                    {subTypeSuggestions.map((st) => (
                      <option key={st} value={st} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block font-semibold text-slate-800 dark:text-slate-100 mb-1">
                    Opening Balance (PKR)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={formModal.openingBalance || ''}
                    onChange={(e) =>
                      setFormModal((prev) =>
                        prev
                          ? { ...prev, openingBalance: Number(e.target.value) || 0 }
                          : prev
                      )
                    }
                    placeholder="0.00"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg font-mono tabular-nums focus:bg-white dark:bg-slate-900"
                  />
                </div>

                {authorizedCampuses.length > 0 && (
                  <div>
                    <label className="block font-semibold text-slate-800 dark:text-slate-100 mb-1">
                      Opening Balance Campus
                    </label>
                    <select
                      value={formModal.openingCampusId ?? ''}
                      onChange={(e) => {
                        const cid = e.target.value;
                        setFormModal((prev) => {
                          if (!prev) return prev;
                          const nextOpening =
                            prev.mode === 'edit' && prev.editingAccount
                              ? resolveOpening(prev.editingAccount, cid)
                              : prev.openingBalance;
                          return {
                            ...prev,
                            openingCampusId: cid,
                            openingBalance: Number(nextOpening) || 0,
                          };
                        });
                      }}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg font-medium focus:bg-white dark:bg-slate-900 cursor-pointer"
                    >
                      {authorizedCampuses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} — {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-800 dark:text-slate-100 mb-1">
                  Description / Usage Notes
                </label>
                <textarea
                  rows={2}
                  value={formModal.description ?? ''}
                  onChange={(e) =>
                    setFormModal((prev) =>
                      prev ? { ...prev, description: e.target.value } : prev
                    )
                  }
                  placeholder="Posting rules, audit remarks, or scope notes..."
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg focus:bg-white dark:bg-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setFormModal(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer"
                >
                  {formModal.mode === 'create' ? 'Save Account Head' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Account Details & Parent/Child + Campus Breakdown Modal */}
      {detailsTarget && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-xl overflow-hidden">
            <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold">{detailsTarget.name}</h2>
                <p className="text-xs font-mono text-slate-400 mt-0.5">
                  Code: {detailsTarget.code} · {detailsTarget.category} ·{' '}
                  {resolveAccountGroupName(detailsTarget)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailsTarget(null)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Opening ({scopeLabel})</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-1">
                    PKR {formatAccountingNumber(resolveOpening(detailsTarget))}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Net Activity</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-1">
                    PKR {formatAccountingNumber(resolveStats(detailsTarget).net)}
                  </div>
                </div>
                <div className={`p-3 rounded-lg border ${CATEGORY_SURFACE_STYLES[detailsTarget.category] || 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-800'}`}>
                  <div className="text-[11px] font-medium">Current Balance</div>
                  <div className="font-mono tabular-nums font-bold mt-1">
                    PKR {formatAccountingNumber(resolveBalance(detailsTarget))}
                  </div>
                </div>
              </div>

              {/* Parent & Children Summary */}
              {(() => {
                const parent =
                  (detailsTarget.parentAccountId && byId.get(detailsTarget.parentAccountId)) ||
                  accountHeads.find(
                    (a) =>
                      detailsTarget.parentAccountCode &&
                      a.code === detailsTarget.parentAccountCode
                  );
                const directChildren = accountHeads.filter(
                  (a) =>
                    a.parentAccountId === detailsTarget.id ||
                    (!a.parentAccountId && a.parentAccountCode === detailsTarget.code)
                );
                if (!parent && directChildren.length === 0) return null;
                return (
                  <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 space-y-2">
                    <div className="font-semibold text-slate-800 dark:text-slate-100">Hierarchical Links</div>
                    {parent && (
                      <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                        <span className="text-slate-500 dark:text-slate-400">Parent Account:</span>
                        <button
                          type="button"
                          onClick={() => setDetailsTarget(parent)}
                          className="font-mono font-semibold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer"
                        >
                          {parent.code} · {parent.name}
                        </button>
                      </div>
                    )}
                    {directChildren.length > 0 && (
                      <div>
                        <div className="text-slate-500 dark:text-slate-400 mb-1">
                          Child Sub-Accounts ({directChildren.length}):
                        </div>
                        <div className="space-y-1">
                          {directChildren.map((ch) => (
                            <div
                              key={ch.id}
                              className="flex items-center justify-between py-1 border-b border-slate-200/70 dark:border-slate-800 last:border-b-0"
                            >
                              <button
                                type="button"
                                onClick={() => setDetailsTarget(ch)}
                                className="font-medium text-slate-800 dark:text-slate-100 hover:text-indigo-700 dark:hover:text-indigo-300 cursor-pointer"
                              >
                                <span className="font-mono">{ch.code}</span> · {ch.name}
                              </button>
                              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                                PKR {formatAccountingNumber(resolveBalance(ch))}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Campus-Specific Distribution Table for Owners / Platform Admins */}
              {canSwitchCampusValues && authorizedCampuses.length > 0 && (
                <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 font-semibold text-slate-800 dark:text-slate-100">
                    Campus Ledger Breakdown
                  </div>
                  <div className="table-screen-scroll-compact">
                    <table className="w-full text-[11px] border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                          <th className="py-1.5 px-3 text-left font-medium">Campus</th>
                          <th className="py-1.5 px-3 text-right font-medium">Opening</th>
                          <th className="py-1.5 px-3 text-center font-medium">Vouchers</th>
                          <th className="py-1.5 px-3 text-right font-medium">Current</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                        {authorizedCampuses.map((c) => (
                          <tr key={c.id}>
                            <td className="py-1.5 px-3 font-sans text-slate-800 dark:text-slate-100">
                              {c.code} · {c.name}
                            </td>
                            <td className="py-1.5 px-3 text-right text-slate-600 dark:text-slate-300">
                              {formatAccountingNumber(resolveOpening(detailsTarget, c.id))}
                            </td>
                            <td className="py-1.5 px-3 text-center text-slate-600 dark:text-slate-300">
                              {resolveStats(detailsTarget, c.id).voucherCount}
                            </td>
                            <td className="py-1.5 px-3 text-right font-semibold text-slate-900 dark:text-white">
                              {formatAccountingNumber(resolveBalance(detailsTarget, c.id))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {detailsTarget.description && (
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">Notes & Particulars</div>
                  <p className="text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {detailsTarget.description}
                  </p>
                </div>
              )}

              <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  {coaAccess.canCreate && (
                    <button
                      type="button"
                      onClick={() => {
                        const parent = detailsTarget;
                        setDetailsTarget(null);
                        openCreateModal({ parentAccount: parent });
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 font-semibold cursor-pointer"
                    >
                      + Add Child Account
                    </button>
                  )}
                  {coaAccess.canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        const acc = detailsTarget;
                        setDetailsTarget(null);
                        openEditModal(acc);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 font-semibold cursor-pointer"
                    >
                      Edit Account
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setDetailsTarget(null)}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Safe Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="bg-rose-700 text-white px-5 py-3.5 flex items-center justify-between">
              <h3 className="text-sm font-bold">Delete Account Head</h3>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-700 dark:text-slate-200">
                Confirm moving <strong>{deleteTarget.code} · {deleteTarget.name}</strong> to the Chart of Accounts Recovery Trash Bin?
              </p>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer"
                >
                  Confirm Delete
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Official 4-Page PDF View Modal */}
      {showOfficialPdf && OfficialPdfView && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-6xl max-h-[95vh] overflow-y-auto relative">
            <div className="sticky top-0 z-30 bg-slate-900 text-white px-5 py-3 flex items-center justify-between border-b border-slate-700">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-emerald-400" />
                <span className="text-sm font-bold">
                  Official Chart of Accounts Document (PDF Format)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowOfficialPdf(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 sm:p-6 bg-slate-100/70 dark:bg-slate-800">
              <OfficialPdfView
                accountHeads={accountHeads}
                onClose={() => setShowOfficialPdf(false)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Standardized Campus COA Template Bulk Import Modal */}
      {showTemplateImportModal && (
        <CoaBulkTemplateImportModal
          isOpen={showTemplateImportModal}
          onClose={() => setShowTemplateImportModal(false)}
          campuses={authorizedCampuses.length > 0 ? authorizedCampuses : campuses}
          defaultCampusId={scopeCampusId !== 'all' ? scopeCampusId : fallbackCampusId}
          canSelectCampus={canSwitchCampusValues}
          accountHeads={accountHeads}
          addAccountHead={addAccountHead}
          updateCampusOpeningBalance={updateCampusOpeningBalance}
          logActivity={logActivity}
          onImportComplete={(summary) => {
            if (canSwitchCampusValues && summary.targetCampusId) {
              setScopeCampusId(summary.targetCampusId);
            }
            showNotice(
              `Imported ${summary.templateName}: ${summary.addedCount} new head(s) created, ${summary.initializedCount} campus ledger(s) initialized.`
            );
          }}
        />
      )}
    </div>
  );
};

export default ChartOfAccountsManager;
