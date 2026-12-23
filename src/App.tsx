/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo, useRef } from 'react';
import {
  AccountingProvider,
  MainApp,
  useAccounting,
} from './core/aplusEngine';
import { AplusSystemManual } from './components/AplusSystemManual';
import { AplusTopBar } from './components/AplusTopBar';
import { SecureAuditTrail } from './components/SecureAuditTrail';
import { PrintableVoucherA4Layout } from './components/PrintableVoucherA4Layout';
import { PhysicalCashReconciliation } from './components/PhysicalCashReconciliation';
import { BudgetVarianceWidget } from './components/BudgetVarianceWidget';
import { PettyCashCategoryAnalytics } from './components/PettyCashCategoryAnalytics';
import { ModernErpSuite } from './components/ModernErpSuite';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import {
  BulkVoucherAndAccessManager,
  installGlobalVisibilityHook,
} from './components/BulkVoucherAndAccessManager';
import { BulkVoucherApprovalHub } from './components/BulkVoucherApprovalHub';
import { FinancialHealthAndSuggestions } from './components/FinancialHealthAndSuggestions';
import { DailyCashSummary } from './components/DailyCashSummary';
import { MultiFormatReportsHub } from './components/MultiFormatReportsHub';
import {
  DynamicReportSignatureBlock,
  ReportSignatureConfigPanel,
} from './components/ReportSignatureManager';
import { DashboardNotificationCenter } from './components/DashboardNotificationCenter';
import { DynamicCampusLoginPortal } from './components/DynamicCampusLoginPortal';
import { OwnerClientSetupPortal } from './components/OwnerClientSetupPortal';
import { PermissionEngine } from './components/PermissionEngine';
import { PlatformSiteAdminHub } from './components/PlatformSiteAdminHub';
import { ClientOwnerManagementHub } from './components/ClientOwnerManagementHub';
import { CampusMonthlyBudgetExpenditureChart } from './components/CampusMonthlyBudgetExpenditureChart';
import { CampusFiscalExpenditureLineChart } from './components/CampusFiscalExpenditureLineChart';
import { ChartOfAccountsManager } from './components/ChartOfAccountsManager';
import { FiscalDateRangePicker } from './components/FiscalDateRangePicker';
import { LedgerExportToolbarButton } from './components/LedgerExportToolbarButton';
import {
  exportLedgerAuditCsv,
  exportLedgerLineItemsCsv,
  exportLedgerAuditXlsx,
  exportPettyCashAuditCsv,
  exportPettyCashAuditXlsx,
} from './utils/ledgerAuditExport';
import {
  isDateWithinRange,
  normalizeDateBounds,
} from './utils/fiscalPeriodDateRange';
import {
  initFirebaseCloudSync,
} from './services/firebaseSync';
import { purgeAllProductionData, getStoredSchoolClients, fetchSchoolClientsFromCloud, SchoolClientOrganization } from './services/platformSiteAdminService';
import {
  initAuthListener,
  resetAllUsersAndOwner,
  getVerifiedProfile,
  getAuthResolutionState,
  logoutAccount,
} from './services/secureAuthentication';
import {
  provisionGlobalUserAccount,
  setGlobalUserStatusInCloud,
} from './services/globalUserSyncService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TenantAuthProvider } from './context/TenantAuthContext';
import { ThemeProvider, ThemeToggleButton } from './context/ThemeContext';
import { FloatingQuickActionMenu } from './components/FloatingQuickActionMenu';
import { FloatingAccountantNotesWidget } from './components/FloatingAccountantNotesWidget';
import {
  installWindowRouteBridge,
  isOwnerSetupLocation,
  pushBrowserPath,
} from './utils/appRoutes';

import { filterCampusesForUser } from './services/multiTenantDataService';
import { resolveCanonicalCampusId } from './utils/campusBinding';
import { kpiTiltHandlers } from './utils/kpiCardTilt';
import { FiscalPeriodClosingHub } from './components/FiscalPeriodClosingHub';
import { BankReconciliationHub } from './components/BankReconciliationHub';
import { isTransactionDateLockedByPolicy } from './utils/fiscalPeriodClosing';

// ----------------------------------------------------------------------------
// DEFENSIVE DATA SANITIZATION: Clean duplicate user records from localStorage
// ----------------------------------------------------------------------------
function purgeDuplicateUsersFromStorage() {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const userKeys = ['ams_users_v5_clean', 'aplus_users', 'users'];
    for (const key of userKeys) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const seenIds = new Set<string>();
        const seenUsernames = new Set<string>();
        const clean: any[] = [];
        for (const u of parsed) {
          if (!u) continue;
          if (
            u.id === 'user-admin' &&
            String(u.username || '').toLowerCase() === 'admin' &&
            String(u.email || '').toLowerCase() === 'admin@aschoolsystem.edu.pk'
          ) {
            continue;
          }
          const uid = u.id ? String(u.id).trim() : '';
          const uname = u.username ? String(u.username).toLowerCase().trim() : '';
          if (uid && seenIds.has(uid)) continue;
          if (uname && seenUsernames.has(uname)) continue;
          if (uid) seenIds.add(uid);
          if (uname) seenUsernames.add(uname);
          clean.push(u);
        }
        if (clean.length !== parsed.length) {
          localStorage.setItem(key, JSON.stringify(clean));
        }
      }
    }
  } catch {}
}

// ----------------------------------------------------------------------------
// PRODUCTION RECOVERY BOOTSTRAP: Ensure Master Accounts Exist on Fresh Vercel Deployments
// ----------------------------------------------------------------------------
function ensureCleanSlateBootstrap() {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const cleanSlateKey = 'ams_clean_slate_v3_applied';
    if (!localStorage.getItem(cleanSlateKey)) {
      localStorage.removeItem('ams_users_v5_clean');
      localStorage.removeItem('aplus_users');
      localStorage.removeItem('users');
      localStorage.removeItem('ams_current_user_v5_clean');
      localStorage.removeItem('aplus_current_user');
      localStorage.removeItem('aplus_owner_registered_local');
      localStorage.removeItem('aplus_owner_email_local');
      localStorage.removeItem('ams_production_seeded_v5');
      localStorage.setItem('ams_users_v5_clean', JSON.stringify([]));
      localStorage.setItem(cleanSlateKey, 'true');
    }
  } catch {}
}

// Clean-slate setup: ensure all legacy cached users and owner sessions are wiped
ensureCleanSlateBootstrap();

// Always require explicit login on browser refresh/boot (no automatic session restore)
if (typeof window !== 'undefined' && window.localStorage) {
  try {
    localStorage.removeItem('ams_current_user_v5_clean');
    localStorage.removeItem('ams_impersonation_admin_v1');
    localStorage.removeItem('aplus_current_user');
  } catch {}
}

// One-time cleanup utility available on window.__PURGE_PRODUCTION_DATA__ for emergency resets
(window as any).__PURGE_PRODUCTION_DATA__ = purgeAllProductionData;
(window as any).__RESET_ALL_USERS_AND_OWNER__ = resetAllUsersAndOwner;
purgeDuplicateUsersFromStorage();
installGlobalVisibilityHook();
installWindowRouteBridge();
(window as any).__APLUS_CUSTOM_DOCS__ = AplusSystemManual;
window.__APLUS_AUDIT_TRAIL__ = SecureAuditTrail as any;
window.__APLUS_VOUCHER_PRINT_LAYOUT__ = PrintableVoucherA4Layout;
window.__APLUS_CASH_RECONCILIATION__ = PhysicalCashReconciliation;
window.__APLUS_BUDGET_VARIANCE_WIDGET__ = BudgetVarianceWidget;
window.__APLUS_PETTY_CASH_CHART__ = PettyCashCategoryAnalytics;
window.__APLUS_MODERN_ERP__ = ModernErpSuite;
// Dedicated Bulk Voucher Approval Hub for Campus Admins & Site Admins
window.__APLUS_BULK_VOUCHER_HUB__ = BulkVoucherApprovalHub;
window.__APLUS_SUGGESTIONS_HUB__ = undefined;
window.__APLUS_DAILY_CASH_SUMMARY__ = DailyCashSummary;
window.__APLUS_SITE_ADMIN_HUB__ = PlatformSiteAdminHub;
window.__APLUS_MULTI_FORMAT_REPORTS__ = MultiFormatReportsHub;
window.__APLUS_REPORT_SIGNATURES_BLOCK__ = DynamicReportSignatureBlock;
(window as any).__APLUS_REPORT_SIGNATURES_MANAGER__ = ReportSignatureConfigPanel;
window.__APLUS_PERMISSION_ENGINE__ = PermissionEngine;
window.__APLUS_TOP_BAR__ = AplusTopBar;
window.__APLUS_COA_MANAGER__ = ChartOfAccountsManager;
window.__APLUS_DASHBOARD_NOTIFICATIONS__ = DashboardNotificationCenter;
window.__APLUS_FISCAL_DATE_PICKER__ = FiscalDateRangePicker;
window.__APLUS_FISCAL_DATE_UTILS__ = {
  isDateWithinRange,
  normalizeDateBounds,
};
(window as any).__APLUS_CAMPUS_BUDGET_COMPARISON_CHART__ = CampusMonthlyBudgetExpenditureChart;
window.__APLUS_CAMPUS_FISCAL_LINE_CHART__ = CampusFiscalExpenditureLineChart;
window.__APLUS_LEDGER_EXPORT_CONTROL__ = LedgerExportToolbarButton;
window.__APLUS_LEDGER_EXPORT_UTILS__ = {
  exportLedgerAuditCsv,
  exportLedgerLineItemsCsv,
  exportLedgerAuditXlsx,
  exportPettyCashAuditCsv,
  exportPettyCashAuditXlsx,
};
window.__APLUS_KPI_TILT__ = kpiTiltHandlers;
window.__APLUS_FISCAL_PERIODS__ = FiscalPeriodClosingHub;
window.__APLUS_BANK_RECONCILIATION__ = BankReconciliationHub;
window.__APLUS_IS_DATE_LOCKED__ = (date?: string | null, campusId?: string | null) =>
  isTransactionDateLockedByPolicy({ date, campusId });

function InnerApp() {
  const {
    currentUser,
    isSuperAdmin,
    setCurrentCampusId,
    currentCampusId,
    campuses,
    loginAsUser,
    logout,
    users,
    addUser,
    updateUser,
  } = useAccounting();
  const [adminViewMode, setAdminViewMode] = useState<'platform_control_panel' | 'campus_operations'>('platform_control_panel');
  const [clientViewMode, setClientViewMode] = useState<'client_hub' | 'campus_operations'>('client_hub');
  const [clientsVersion, setClientsVersion] = useState(0);
  const [isOwnerSetupRoute, setIsOwnerSetupRoute] = useState<boolean>(() => isOwnerSetupLocation());
  const [isSessionVerified, setIsSessionVerified] = useState<boolean>(() => Boolean(getVerifiedProfile()));
  const [isAuthResolving, setIsAuthResolving] = useState<boolean>(() => !getAuthResolutionState().resolved);

  useEffect(() => {
    const syncRoute = () => setIsOwnerSetupRoute(isOwnerSetupLocation());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  useEffect(() => {
    if (!isSessionVerified || !currentUser) return;
    initFirebaseCloudSync();
    fetchSchoolClientsFromCloud().catch(() => {});
  }, [isSessionVerified, currentUser]);

  const hadAuthenticatedUserRef = useRef(false);
  useEffect(() => {
    if (currentUser) {
      hadAuthenticatedUserRef.current = true;
      return;
    }
    if (!currentUser && isSessionVerified) {
      if (hadAuthenticatedUserRef.current) {
        hadAuthenticatedUserRef.current = false;
        setIsSessionVerified(false);
        logoutAccount().catch(() => {});
      } else if (!getVerifiedProfile()) {
        setIsSessionVerified(false);
      }
    }
  }, [currentUser, isSessionVerified]);

  // Side navigation bar expanded / minimized state variable in main layout
  const [isSidebarMinimized, setIsSidebarMinimized] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('aplus_sidebar_minimized') === 'true';
    }
    return false;
  });

  const toggleSidebarMinimized = () => {
    const next = !isSidebarMinimized;
    setIsSidebarMinimized(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem('aplus_sidebar_minimized', String(next));
      window.dispatchEvent(new CustomEvent('aplus-sidebar-toggle', { detail: { minimized: next } }));
    }
  };

  useEffect(() => {
    if (typeof document !== 'undefined') {
      if (isSidebarMinimized) {
        document.body.classList.add('sidebar-minimized');
      } else {
        document.body.classList.remove('sidebar-minimized');
      }
    }
  }, [isSidebarMinimized]);

  useEffect(() => {
    const handleToggleEvent = (e: any) => {
      if (e.detail?.minimized !== undefined) {
        setIsSidebarMinimized(Boolean(e.detail.minimized));
      }
    };
    window.addEventListener('aplus-sidebar-toggle', handleToggleEvent);
    return () => window.removeEventListener('aplus-sidebar-toggle', handleToggleEvent);
  }, []);

  const authBridgeRef = useRef({ currentUser, campuses, loginAsUser, logout, users, addUser, updateUser, setCurrentCampusId });
  authBridgeRef.current = { currentUser, campuses, loginAsUser, logout, users, addUser, updateUser, setCurrentCampusId };

  useEffect(() => {
    const handleVerified = () => {
      setIsSessionVerified(Boolean(getVerifiedProfile()));
      setIsAuthResolving(false);
    };
    const handleLoggedOut = () => {
      setIsSessionVerified(false);
      setIsAuthResolving(false);
      setAdminViewMode('platform_control_panel');
      setClientViewMode('client_hub');
    };
    window.addEventListener('aplus-verified-login', handleVerified);
    window.addEventListener('aplus-logout', handleLoggedOut);

    const unsubscribeAuthState = initAuthListener(
      (profile) => {
        const bridge = authBridgeRef.current;
        if (!profile || !bridge.loginAsUser) {
          setIsSessionVerified(false);
          setIsAuthResolving(false);
          setAdminViewMode('platform_control_panel');
          setClientViewMode('client_hub');
          if (bridge.currentUser && bridge.logout) {
            bridge.logout();
          }
          return;
        }

        const isSuper = profile.permissionLevel === 'level_1_platform_super_admin';
        let target = bridge.users?.find(
          (u: any) =>
            u.id === profile.id ||
            (profile.email && u.email?.toLowerCase() === profile.email.toLowerCase()) ||
            (profile.username && u.username?.toLowerCase() === profile.username.toLowerCase())
        );

        const rawBranchCid =
          profile.campusId && profile.campusId !== 'all'
            ? profile.campusId
            : target?.campusId && target.campusId !== 'all'
            ? target.campusId
            : Array.isArray(profile.permittedCampusIds)
            ? profile.permittedCampusIds.find((x: any) => x && x !== 'all')
            : null;
        const isLevel2Profile =
          profile.permissionLevel === 'level_2_client_super_admin' ||
          (profile.permissionLevel as string) === 'level_2_client_admin' ||
          profile.role === 'level_2_client_super_admin' ||
          (profile.role as string) === 'level_2_client_admin';
        const resolvedBranchCid =
          !isSuper && !isLevel2Profile && rawBranchCid
            ? resolveCanonicalCampusId(String(rawBranchCid), bridge.campuses || [])
            : profile.campusId ?? target?.campusId ?? null;
        const resolvedPermitted =
          Array.isArray(profile.permittedCampusIds) && profile.permittedCampusIds.length > 0
            ? profile.permittedCampusIds
            : Array.isArray(target?.permittedCampusIds) && target.permittedCampusIds.length > 0
            ? target.permittedCampusIds
            : !isSuper && !isLevel2Profile && resolvedBranchCid
            ? [resolvedBranchCid]
            : ['all'];

        const resolvedUserObj = {
          id: target?.id || profile.id,
          uid: profile.uid,
          username: profile.username || target?.username || profile.email?.split('@')[0] || 'user',
          name: profile.name || target?.name || 'Campus Administrator',
          email: profile.email || target?.email || `${profile.username}@institution.edu.pk`,
          role: profile.role || target?.role || (isSuper ? 'level_1_platform_super_admin' : 'level_2_client_super_admin'),
          permissionLevel: profile.permissionLevel,
          isSuperAdmin: Boolean(isSuper || profile.isSuperAdmin),
          status: 'active',
          clientId: profile.clientId ?? target?.clientId ?? null,
          campusId: resolvedBranchCid,
          campusName: profile.campusName || target?.campusName || undefined,
          permittedCampusIds: resolvedPermitted,
          delegatedSubCampusIds: profile.delegatedCampusIds || profile.delegatedSubCampusIds || target?.delegatedSubCampusIds || [],
          allowedModules: profile.allowedModules || target?.allowedModules || ['all'],
          designation: profile.designation || target?.designation || profile.role,
          departmentalRole: profile.departmentalRole || target?.departmentalRole,
          readOnly: Boolean(profile.readOnly || target?.readOnly),
        };

        if (!target && bridge.addUser) {
          target = bridge.addUser(resolvedUserObj);
        } else if (target && bridge.updateUser) {
          bridge.updateUser(target.id, resolvedUserObj);
        }

        if (
          !isSuper &&
          !isLevel2Profile &&
          resolvedUserObj.campusId &&
          resolvedUserObj.campusId !== 'all' &&
          bridge.setCurrentCampusId
        ) {
          bridge.setCurrentCampusId(resolvedUserObj.campusId);
        }

        fetchSchoolClientsFromCloud().catch(() => {});
        const effectiveId = target?.id || resolvedUserObj.id;
        if (
          bridge.currentUser?.id !== effectiveId ||
          bridge.currentUser?.permissionLevel !== resolvedUserObj.permissionLevel ||
          (!bridge.currentUser?.campusName && resolvedUserObj.campusName) ||
          (resolvedUserObj.campusId && bridge.currentUser?.campusId !== resolvedUserObj.campusId)
        ) {
          (bridge.loginAsUser as any)(effectiveId, isSuper, { ...resolvedUserObj, id: effectiveId });
        }
        setIsSessionVerified(true);
        setIsAuthResolving(false);
      },
      (authState) => {
        setIsAuthResolving(!authState.resolved);
      }
    );

    return () => {
      unsubscribeAuthState?.();
      window.removeEventListener('aplus-verified-login', handleVerified);
      window.removeEventListener('aplus-logout', handleLoggedOut);
    };
  }, []);

  useEffect(() => {
    const handleUpdated = () => setClientsVersion((v) => v + 1);
    window.addEventListener('aplus-clients-updated', handleUpdated);
    return () => window.removeEventListener('aplus-clients-updated', handleUpdated);
  }, []);

  // Re-canonicalize locked branch campusId once Firestore finishes hydrating campuses on a fresh browser
  useEffect(() => {
    if (!currentUser || isSuperAdmin || !Array.isArray(campuses) || campuses.length === 0) return;
    if (
      currentUser.permissionLevel === 'level_1_platform_super_admin' ||
      currentUser.permissionLevel === 'level_2_client_super_admin' ||
      (currentUser.permissionLevel as string) === 'level_2_client_admin' ||
      currentUser.role === 'level_2_client_super_admin' ||
      (currentUser.role as string) === 'level_2_client_admin'
    ) {
      return;
    }
    const rawCid =
      currentUser.campusId && currentUser.campusId !== 'all'
        ? currentUser.campusId
        : Array.isArray((currentUser as any).permittedCampusIds)
        ? (currentUser as any).permittedCampusIds.find((x: any) => x && x !== 'all')
        : null;
    if (!rawCid) return;
    const canonCid = resolveCanonicalCampusId(String(rawCid), campuses);
    if (canonCid && setCurrentCampusId && canonCid !== currentCampusId) {
      setCurrentCampusId(canonCid);
    }
  }, [campuses, currentUser?.id, currentUser?.campusId, currentUser?.permissionLevel, currentCampusId, isSuperAdmin, setCurrentCampusId]);

  // Strict Login Lockout check
  const activeVerified = getVerifiedProfile();
  const hasVerifiedSession = Boolean(currentUser && (isSessionVerified || activeVerified));

  // Hierarchy Level 1: Platform Super Admin (Site Owner) - Strictly verified Level 1 registered account ONLY
  const isPlatformSiteAdmin = Boolean(
    hasVerifiedSession &&
    currentUser &&
    !currentUser.clientId &&
    (currentUser.role === 'level_1_platform_super_admin' ||
     currentUser.permissionLevel === 'level_1_platform_super_admin' ||
     (currentUser.role === 'admin' && !currentUser.campusId && isSuperAdmin))
  );

  // Hierarchy Level 2: Main Campus Administrator (Client Owner)
  const isClientOwnerMainAdmin = Boolean(
    hasVerifiedSession &&
    currentUser &&
    (currentUser.role === 'level_2_client_super_admin' ||
     (currentUser.role as string) === 'level_2_client_admin' ||
     currentUser.permissionLevel === 'level_2_client_super_admin' ||
     (currentUser.permissionLevel as string) === 'level_2_client_admin' ||
     Boolean(currentUser.clientId && (currentUser.role?.includes('client_super_admin') || currentUser.role?.includes('client_admin'))))
  );

  const userClientId = currentUser?.clientId || (isClientOwnerMainAdmin ? 'client-aplus' : null);

  // Subordinate Campuses strictly belonging to this Level 2 Client (Hook called unconditionally)
  const mySubordinateCampuses = useMemo(() => {
    if (!currentUser) return [];
    return filterCampusesForUser(campuses, currentUser);
  }, [campuses, currentUser]);

  // Client Organization details (reads from stored clients or fallbacks, hook called unconditionally)
  const clientOrg = useMemo((): (SchoolClientOrganization | { id: string; name: string; code: string; logoUrl?: string }) | null => {
    if (!userClientId) return null;
    const stored = getStoredSchoolClients().find((c) => c.id === userClientId);
    if (stored) return stored;
    if (userClientId === 'client-apex') {
      return { id: 'client-apex', name: 'Apex School System', code: 'APEX', logoUrl: undefined };
    }
    return { id: 'client-aplus', name: 'Aplus School System', code: 'APLUS', logoUrl: undefined };
  }, [userClientId, clientsVersion]);

  // Dedicated private URL for Owner & Client Setup (not linked or shown on public pages)
  if (isOwnerSetupRoute) {
    return (
      <OwnerClientSetupPortal
        onExitToLogin={() => {
          setIsOwnerSetupRoute(false);
        }}
      />
    );
  }

  if (isAuthResolving && !hasVerifiedSession) {
    return (
      <div className="min-h-screen aurora-page-bg text-slate-800 dark:text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-6 text-center space-y-3 shadow-[0_20px_50px_-15px_rgba(99,102,241,0.12)]">
          <div className="w-8 h-8 mx-auto rounded-full border-2 border-indigo-600 border-t-transparent animate-spin" />
          <div className="text-sm font-bold text-slate-900 dark:text-white">Verifying Session &amp; Campus Permissions</div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Resolving institutional user profile and campus access mappings...
          </p>
        </div>
      </div>
    );
  }

  // Strict Login Lockout: No panel can be accessed unless BOTH currentUser AND a verified session exist
  if (!hasVerifiedSession) {
    return <DynamicCampusLoginPortal />;
  }

  // Dedicated Platform-Level Control Panel (Level 1)
  if (isPlatformSiteAdmin && adminViewMode === 'platform_control_panel') {
    return (
      <div className="h-screen overflow-hidden flex flex-col aurora-page-bg text-slate-800 dark:text-slate-100 p-2 sm:p-3 no-scrollbar">
        {/* Platform Creator Workspace Bar */}
        <div className="w-full max-w-7xl mx-auto mb-2 shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl shadow-2xs">
          <div className="flex items-center gap-2.5">
            <img
              src="/accord-icon.png"
              alt="Accord Ledger"
              className="w-7 h-7 rounded-lg object-contain shrink-0"
            />
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Accord Ledger Workspace · Signed in as <strong className="text-slate-900 dark:text-white font-bold">{currentUser.name || currentUser.username}</strong> (Site Owner)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggleButton />
            <button
              type="button"
              onClick={() => {
                setAdminViewMode('campus_operations');
                pushBrowserPath('/dashboard');
              }}
              className="px-3.5 py-1.5 rounded-xl aurora-sidebar-active text-white font-semibold text-xs flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
              title="Inspect live Campus Operational Ledgers, Cash Books & Vouchers"
            >
              <span>Campus Operational Ledger View &rarr;</span>
            </button>
          </div>
        </div>

        <PlatformSiteAdminHub
          isStandalonePlatformView
          onSwitchToCampusView={() => {
            setAdminViewMode('campus_operations');
            pushBrowserPath('/dashboard');
          }}
        />
        <FloatingAccountantNotesWidget />
      </div>
    );
  }

  // Dedicated Client Owner Management Panel (Level 2)
  if (isClientOwnerMainAdmin && clientViewMode === 'client_hub') {
    return (
      <>
        <ClientOwnerManagementHub
          onSwitchToCampusOperationalView={(campusId) => {
            if (campusId && setCurrentCampusId) {
              setCurrentCampusId(campusId);
            }
            setClientViewMode('campus_operations');
            pushBrowserPath('/dashboard');
          }}
        />
        <FloatingAccountantNotesWidget />
      </>
    );
  }

  // Campus Operational View (Level 2 when inspecting branch, or Level 3/4 sub-campus users)
  return (
    <div className="aurora-page-bg h-screen h-[100dvh] overflow-hidden flex flex-col text-slate-800 dark:text-slate-100 print:h-auto print:overflow-visible print:block">
      {isPlatformSiteAdmin && (
        <div className="shrink-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-[#E8ECF4] dark:border-slate-800 px-4 py-1.5 text-xs flex items-center justify-between text-slate-600 dark:text-slate-300 print:hidden">
          <div className="flex items-center gap-2 font-medium">
            <span className="font-bold text-indigo-700 dark:text-indigo-400">Accord Ledger Admin:</span>
            <span>Auditing Campus Operations</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setAdminViewMode('platform_control_panel');
              pushBrowserPath('/platform-admin');
            }}
            className="px-3 py-1 rounded-lg aurora-sidebar-active text-white font-semibold text-[11px] transition-all cursor-pointer whitespace-nowrap"
          >
            &larr; Return to Platform Site Admin Control Panel
          </button>
        </div>
      )}

      {isClientOwnerMainAdmin && clientViewMode === 'campus_operations' && (
        <div className="shrink-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-[#E8ECF4] dark:border-slate-800 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-3 text-slate-700 dark:text-slate-200 print:hidden">
          {/* Organization Client Name Top Display */}
          <div className="flex items-center gap-3">
            {clientOrg?.logoUrl ? (
              <img
                src={clientOrg.logoUrl}
                alt={clientOrg.name}
                className="w-9 h-9 rounded-xl object-contain bg-white dark:bg-slate-800 p-1 border border-[#E8ECF4] dark:border-slate-700 shadow-2xs shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl aurora-sidebar-active flex items-center justify-center text-white text-base shrink-0">
                🏢
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-slate-900 dark:text-white text-sm sm:text-base tracking-tight uppercase">
                  {clientOrg?.name || 'School Organization'}
                </span>
                <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 border border-violet-200/80 dark:border-violet-800 uppercase">
                  Level 2 Organization Owner
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Main Campus Admin · Managing strictly your own subordinate campuses ({mySubordinateCampuses.length} registered)
              </p>
            </div>
          </div>

          {/* Subordinate Campus Switcher, Consolidated Report & Hub Navigation */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E8ECF4] dark:border-slate-700 rounded-xl px-3 py-1.5">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide whitespace-nowrap">
                Campus Scope:
              </span>
              <select
                value={currentCampusId || mySubordinateCampuses[0]?.id || 'all'}
                onChange={(e) => {
                  if (setCurrentCampusId && e.target.value) {
                    setCurrentCampusId(e.target.value);
                  }
                }}
                className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-xs rounded-lg px-2.5 py-1 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:outline-hidden cursor-pointer"
                title="Switch across your own campuses or Consolidated All Own Campuses view"
              >
                <option value="all">
                  Consolidated — All Own Campuses ({mySubordinateCampuses.length})
                </option>
                {mySubordinateCampuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} - {c.name} {c.isMainCampus ? '(Main Campus)' : '(Subordinate Branch)'}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => {
                if (setCurrentCampusId) {
                  setCurrentCampusId('all');
                }
                window.dispatchEvent(
                  new CustomEvent('aplus-navigate-tab', { detail: { tab: 'reports' } })
                );
              }}
              className={`px-3.5 py-1.5 rounded-xl font-semibold text-xs flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                currentCampusId === 'all'
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm ring-2 ring-emerald-500/25'
                  : 'bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
              }`}
              title="Open Consolidated Financial Reports across all your own campuses"
            >
              <span>Consolidated Reports</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setClientViewMode('client_hub');
                pushBrowserPath('/organization-hub');
              }}
              className="px-3.5 py-1.5 rounded-xl aurora-sidebar-active text-white font-semibold text-xs flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
              title="Return to Level 2 Organization Management Hub"
            >
              <span>&larr; Return to Organization Management Hub</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Layout Clickable Toggle Button for Side Navigation Bar (shown when expanded) */}
      {!isSidebarMinimized && (
        <div className="fixed bottom-4 left-4 z-50 print:hidden">
          <button
            type="button"
            onClick={toggleSidebarMinimized}
            className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-400 border border-[#E8ECF4] dark:border-slate-700 shadow-[0_8px_24px_-8px_rgba(15,23,42,0.14)] flex items-center gap-2 text-xs font-semibold transition-all cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            title="Minimize side navigation bar"
            aria-label="Minimize side navigation bar"
          >
            <PanelLeftClose className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
            <span>Minimize Sidebar</span>
          </button>
        </div>
      )}

      {/* Floating Quick Action Speed-Dial Menu when sidebar is minimized */}
      <FloatingQuickActionMenu
        isSidebarMinimized={isSidebarMinimized}
        onToggleSidebar={toggleSidebarMinimized}
        onOpenSmartSearch={() => {
          window.dispatchEvent(new CustomEvent('aplus-open-smart-command'));
        }}
      />

      {/* Floating Quick Notes Widget for voucher reminders & reconciliation notes */}
      <FloatingAccountantNotesWidget />

      <div className="flex-1 min-h-0 overflow-hidden flex print:block print:overflow-visible">
        <MainApp />
      </div>
    </div>
  );
}

export default function App() {
  useEffect(() => {
    initFirebaseCloudSync();
    installGlobalVisibilityHook();
    window.__APLUS_CUSTOM_DOCS__ = AplusSystemManual;
    window.__APLUS_AUDIT_TRAIL__ = SecureAuditTrail as any;
    window.__APLUS_VOUCHER_PRINT_LAYOUT__ = PrintableVoucherA4Layout;
    window.__APLUS_CASH_RECONCILIATION__ = PhysicalCashReconciliation;
    window.__APLUS_BUDGET_VARIANCE_WIDGET__ = BudgetVarianceWidget;
    window.__APLUS_PETTY_CASH_CHART__ = PettyCashCategoryAnalytics;
    // Dedicated Bulk Voucher Approval Hub for Campus Admins & Site Admins
    window.__APLUS_BULK_VOUCHER_HUB__ = BulkVoucherApprovalHub;
    window.__APLUS_SUGGESTIONS_HUB__ = undefined;
    window.__APLUS_DAILY_CASH_SUMMARY__ = DailyCashSummary;
    window.__APLUS_SITE_ADMIN_HUB__ = PlatformSiteAdminHub;
    window.__APLUS_MULTI_FORMAT_REPORTS__ = MultiFormatReportsHub;
    window.__APLUS_REPORT_SIGNATURES_BLOCK__ = DynamicReportSignatureBlock;
    (window as any).__APLUS_REPORT_SIGNATURES_MANAGER__ = ReportSignatureConfigPanel;
    window.__APLUS_PERMISSION_ENGINE__ = PermissionEngine;
    window.__APLUS_TOP_BAR__ = AplusTopBar;
    window.__APLUS_COA_MANAGER__ = ChartOfAccountsManager;
    window.__APLUS_DASHBOARD_NOTIFICATIONS__ = DashboardNotificationCenter;
    window.__APLUS_FISCAL_DATE_PICKER__ = FiscalDateRangePicker;
    window.__APLUS_FISCAL_DATE_UTILS__ = {
      isDateWithinRange,
      normalizeDateBounds,
    };
    (window as any).__APLUS_CAMPUS_BUDGET_COMPARISON_CHART__ = CampusMonthlyBudgetExpenditureChart;
    window.__APLUS_CAMPUS_FISCAL_LINE_CHART__ = CampusFiscalExpenditureLineChart;
    window.__APLUS_KPI_TILT__ = kpiTiltHandlers;
    window.__APLUS_FISCAL_PERIODS__ = FiscalPeriodClosingHub;
    window.__APLUS_BANK_RECONCILIATION__ = BankReconciliationHub;
    window.__APLUS_IS_DATE_LOCKED__ = (date?: string | null, campusId?: string | null) =>
      isTransactionDateLockedByPolicy({ date, campusId });
    (window as any).__APLUS_LOGOUT__ = () => {
      logoutAccount().catch(() => {});
    };
    (window as any).__APLUS_PROVISION_CLOUD_USER__ = async (evt: { action: 'upsert' | 'status'; user: any }) => {
      try {
        const u = evt?.user;
        if (!u) return { authProvisioned: false, warning: 'Missing user payload.' };
        if (evt.action === 'status') {
          await setGlobalUserStatusInCloud(
            {
              id: u.id,
              uid: u.uid || null,
              username: u.username,
              email: u.email,
              clientId: u.clientId || null,
            },
            u.status === 'suspended' ? 'suspended' : 'active'
          );
          return { authProvisioned: true };
        }
        const res = await provisionGlobalUserAccount({
          id: u.id,
          uid: u.uid || null,
          username: u.username,
          previousUsername: u.previousUsername,
          name: u.name,
          email: u.email,
          previousEmail: u.previousEmail,
          authEmail: u.authEmail,
          password: u.password,
          role: u.role,
          permissionLevel: u.permissionLevel,
          isSuperAdmin:
            u.role === 'super_admin' ||
            u.role === 'level_1_platform_super_admin' ||
            u.permissionLevel === 'level_1_platform_super_admin' ||
            Boolean(u.isSuperAdmin),
          clientId: u.clientId ?? null,
          campusId: u.campusId === 'all' ? null : (u.campusId ?? null),
          campusName: u.campusName,
          permittedCampusIds:
            Array.isArray(u.permittedCampusIds) && u.permittedCampusIds.length > 0
              ? u.permittedCampusIds
              : u.campusId && u.campusId !== 'all'
              ? [u.campusId]
              : ['all'],
          delegatedSubCampusIds: u.delegatedSubCampusIds || [],
          allowedModules: u.allowedModules,
          status: u.status || 'active',
          designation: u.designation,
          departmentalRole: u.departmentalRole,
          readOnly: u.readOnly,
        });
        if (u.password && !res.authProvisioned && res.warning) {
          console.warn('Cloud user credential provisioning notice:', res.warning);
        }
        return res;
      } catch (err: any) {
        console.warn('Cloud user provisioning bridge notice:', err);
        return { authProvisioned: false, warning: err?.message || 'Cloud user provisioning failed.' };
      }
    };
  }, []);

  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AccountingProvider>
          <TenantAuthProvider>
            <ErrorBoundary>
              <InnerApp />
            </ErrorBoundary>
          </TenantAuthProvider>
        </AccountingProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
