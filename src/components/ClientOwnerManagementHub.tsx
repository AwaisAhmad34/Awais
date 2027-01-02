import React, { useState, useMemo } from 'react';
import {
  Building2,
  FolderTree,
  Users,
  CreditCard,
  FileText,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Plus,
  RefreshCw,
  Search,
  KeyRound,
  Download,
  Printer,
  ChevronRight,
  TrendingUp,
  DollarSign,
  PieChart,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  Copy,
  Check,
  X,
  ExternalLink,
  Layers,
  ArrowRight,
  Sparkles,
  Edit3,
  Trash2,
  Sliders,
} from 'lucide-react';
import { useAccounting, Campus, Transaction, PettyCashTransaction } from '../core/aplusEngine';
import {
  SchoolClientOrganization,
  getStoredSchoolClients,
  saveStoredSchoolClients,
  syncSchoolClientsToCloud,
  DEFAULT_CLIENT_MODULES,
} from '../services/platformSiteAdminService';
import { softDeleteRecord } from '../services/globalRecoveryService';
import {
  SubscriptionInvoice,
  getStoredSubscriptionInvoices,
  getClientBillingSummary,
} from '../services/billingAndSubscriptionService';
import {
  REPORT_CATEGORIES_REGISTRY,
  getReportsForClient,
  getReportsForCampus,
  setCampusReportPermissions,
  getStoredCampusReportMatrices,
} from '../services/reportPermissionMatrixService';
import {
  filterCampusesForUser,
  filterTransactionsForUser,
  filterPettyCashForUser,
  validateCampusCreationLimit,
} from '../services/multiTenantDataService';
import { kpiTiltHandlers } from '../utils/kpiCardTilt';
import { CampusMonthlyBudgetExpenditureChart } from './CampusMonthlyBudgetExpenditureChart';
import { CampusFiscalExpenditureLineChart } from './CampusFiscalExpenditureLineChart';
import { DeploymentReadinessHub } from './DeploymentReadinessHub';
import {
  provisionGlobalUserAccount,
  deleteGlobalUserFromCloud,
  subscribeToGlobalUsersFromCloud,
  setGlobalUserStatusInCloud,
  normalizeAndDeduplicateGlobalUsers,
  type GlobalUserRecord,
} from '../services/globalUserSyncService';
import {
  SYSTEM_SELECTIVE_MODULE_LIST,
  getDefaultModulesForRole,
  isUserReadOnlyRole,
} from '../services/rolePresets';
import {
  createDynamicCampusCredential,
  saveCampusCredentialToCloud,
  deleteCampusCredentialFromCloud,
  getLocalStoredCampusCredentials,
} from '../services/campusAuthSync';
import {
  deleteCampusFromCloud,
  triggerInstantCloudSyncAndLoad,
} from '../services/firebaseSync';
import { getVerifiedProfile, logoutAccount } from '../services/secureAuthentication';
import { ThemeToggleButton } from '../context/ThemeContext';
import { pushBrowserPath, normalizePathname } from '../utils/appRoutes';

interface ClientOwnerManagementHubProps {
  onSwitchToCampusOperationalView: (campusId: string) => void;
}

export const ClientOwnerManagementHub: React.FC<ClientOwnerManagementHubProps> = ({
  onSwitchToCampusOperationalView,
}) => {
  const {
    currentUser,
    campuses,
    addCampus,
    updateCampus,
    deleteCampus,
    users,
    addUser,
    updateUser,
    deleteUser,
    resetUserPassword,
    transactions,
    pettyCashTransactions,
    logActivity,
  } = useAccounting();

  // Active Hub Tab: Overview | Sub-Campuses & Logins | Report Permissions Matrix | Subscription & Billing | Consolidated Reports
  const CLIENT_TAB_TO_PATH: Record<string, string> = {
    overview: '/organization-hub',
    sub_campuses: '/organization-hub/campuses-users',
    report_permissions: '/organization-hub/report-permissions',
    billing: '/organization-hub/billing',
    consolidated_reports: '/organization-hub/consolidated-reports',
  };

  const resolveClientTabFromUrl = (): 'overview' | 'sub_campuses' | 'report_permissions' | 'billing' | 'consolidated_reports' => {
    if (typeof window === 'undefined') return 'overview';
    const path = normalizePathname(window.location.pathname);
    for (const [tabKey, routePath] of Object.entries(CLIENT_TAB_TO_PATH)) {
      if (path === routePath) return tabKey as any;
    }
    return 'overview';
  };

  const [activeTab, setActiveTab] = useState<
    'overview' | 'sub_campuses' | 'report_permissions' | 'billing' | 'consolidated_reports'
  >(() => resolveClientTabFromUrl());

  React.useEffect(() => {
    const targetPath = CLIENT_TAB_TO_PATH[activeTab] || '/organization-hub';
    pushBrowserPath(targetPath);
  }, [activeTab]);

  React.useEffect(() => {
    const onPopState = () => {
      const next = resolveClientTabFromUrl();
      setActiveTab(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const [clientRefreshKey, setClientRefreshKey] = useState(0);
  const [showDeploymentModal, setShowDeploymentModal] = useState(false);
  const [cloudOrgUsers, setCloudOrgUsers] = useState<GlobalUserRecord[] | null>(null);
  const [isStaffUserModalOpen, setIsStaffUserModalOpen] = useState(false);
  const [editingStaffUser, setEditingStaffUser] = useState<any | null>(null);
  const [staffNameInput, setStaffNameInput] = useState('');
  const [staffUsernameInput, setStaffUsernameInput] = useState('');
  const [staffEmailInput, setStaffEmailInput] = useState('');
  const [staffPasswordInput, setStaffPasswordInput] = useState('');
  const [staffLevelInput, setStaffLevelInput] = useState<'level_3_main_campus_admin' | 'level_4_sub_campus_admin' | 'level_5_departmental_staff'>('level_5_departmental_staff');
  const [staffRoleInput, setStaffRoleInput] = useState('Accountant');
  const [staffCampusIdInput, setStaffCampusIdInput] = useState('');
  const [staffAllowedModules, setStaffAllowedModules] = useState<string[]>(() =>
    getDefaultModulesForRole('level_5_departmental_staff', 'Accountant')
  );
  const [staffReadOnly, setStaffReadOnly] = useState(false);
  const [staffStatusInput, setStaffStatusInput] = useState<'active' | 'suspended'>('active');
  const [isSavingStaffUser, setIsSavingStaffUser] = useState(false);

  React.useEffect(() => {
    const handleClientsUpdated = () => {
      setClientRefreshKey((prev) => prev + 1);
    };
    window.addEventListener('aplus-clients-updated', handleClientsUpdated);
    return () => window.removeEventListener('aplus-clients-updated', handleClientsUpdated);
  }, []);

  // Client resolution from currentUser
  const userClientId = currentUser?.clientId || 'client-aplus';

  React.useEffect(() => {
    const unsub = subscribeToGlobalUsersFromCloud(
      (list) => {
        setCloudOrgUsers(list);
      },
      { clientId: userClientId, isPlatformSuperAdmin: false }
    );
    return unsub;
  }, [userClientId]);

  // Client metadata (reads live from Platform Admin configuration if present)
  const clientInfo: SchoolClientOrganization = useMemo(() => {
    const liveClient = getStoredSchoolClients().find((c) => c.id === userClientId);
    if (liveClient) return liveClient;

    if (userClientId === 'client-apex') {
      return {
        id: 'client-apex',
        name: 'Apex School System',
        code: 'APEX',
        tier: 'Professional',
        status: 'active',
        contactPerson: 'Principal M. Siddique (Apex Main)',
        contactEmail: 'admin@apex.edu.pk',
        contactPhone: '+92 321 7773344',
        mainCampusId: 'campus-apex-main',
        maxCampuses: 6,
        maxUsers: 20,
        billingRenewalDate: '2027-08-31',
        enabledModules: ['dashboard', 'campuses', 'transaction', 'alltransactions', 'pettycash', 'reports'],
        createdAt: '2026-02-15T00:00:00.000Z',
        updatedAt: new Date().toISOString(),
      };
    }
    return {
      id: 'client-aplus',
      name: 'Aplus School System',
      code: 'APLUS',
      tier: 'Professional',
      status: 'active',
      contactPerson: 'Director Finance & Operations',
      contactEmail: 'admin@aplus.edu.pk',
      contactPhone: '+92 300 5551122',
      mainCampusId: 'campus-aplus-main',
      maxCampuses: 8,
      maxUsers: 30,
      billingRenewalDate: '2027-10-31',
      enabledModules: ['dashboard', 'campuses', 'transaction', 'alltransactions', 'pettycash', 'reports'],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: new Date().toISOString(),
    };
  }, [userClientId, clientRefreshKey]);

  // Strictly filter client's own campuses (Never leak other client's campuses!)
  const myCampuses = useMemo(() => {
    return filterCampusesForUser(campuses, currentUser);
  }, [campuses, currentUser]);

  const mainCampus = useMemo(() => {
    return myCampuses.find((c) => c.isMainCampus || !c.parentCampusId) || myCampuses[0];
  }, [myCampuses]);

  const subCampuses = useMemo(() => {
    return myCampuses.filter((c) => c.id !== mainCampus?.id);
  }, [myCampuses, mainCampus]);

  // Billing statistics & invoices for this client
  const billingSummary = useMemo(() => {
    return getClientBillingSummary(clientInfo.id, campuses);
  }, [clientInfo.id, campuses]);

  // Toast feedback
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const [isSyncingOrg, setIsSyncingOrg] = useState(false);
  const autoSyncAttemptedRef = React.useRef(false);

  const handleForceOrgSync = async (silentOnEmpty = false) => {
    if (isSyncingOrg) return;
    setIsSyncingOrg(true);
    try {
      const summary = await triggerInstantCloudSyncAndLoad({ forceRefresh: true });
      setClientRefreshKey((prev) => prev + 1);
      if (summary?.hadPermissionError) {
        const scopeText =
          summary.campusScopeLabel ||
          `${summary.campusesSynced} ${summary.campusesSynced === 1 ? 'campus' : 'campuses'}`;
        showToast(
          'error',
          summary.errorMessage ||
            `Partial sync (${scopeText} · ${summary.vouchersSynced} vouchers). Check access rules.`
        );
      } else if (summary && !silentOnEmpty) {
        const scopeText =
          summary.campusScopeLabel ||
          `${summary.campusesSynced} ${summary.campusesSynced === 1 ? 'campus' : 'campuses'}`;
        showToast(
          'success',
          `Synced ${scopeText} · ${summary.vouchersSynced} vouchers · ${summary.pettyCashSynced} petty cash entries.`
        );
      } else if (!silentOnEmpty) {
        showToast('success', 'Organization campuses and ledger entries refreshed from cloud.');
      }
    } catch (err: any) {
      if (!silentOnEmpty) {
        showToast('error', `Sync failed: ${err?.message || 'Unable to refresh cloud records.'}`);
      }
    } finally {
      setIsSyncingOrg(false);
    }
  };

  React.useEffect(() => {
    if (
      !autoSyncAttemptedRef.current &&
      myCampuses.length === 0 &&
      typeof navigator !== 'undefined' &&
      navigator.onLine
    ) {
      autoSyncAttemptedRef.current = true;
      void handleForceOrgSync(true);
    }
  }, [myCampuses.length]);

  // --------------------------------------------------------------------------
  // CREATE SUB-CAMPUS & LOGIN MODAL STATE
  // --------------------------------------------------------------------------
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newBranchCode, setNewBranchCode] = useState('');
  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchCity, setNewBranchCity] = useState('');
  const [newBranchAccountant, setNewBranchAccountant] = useState('');
  const [newBranchFloat, setNewBranchFloat] = useState(35000);
  const [newBranchPassword, setNewBranchPassword] = useState('');
  const [newBranchModules, setNewBranchModules] = useState<string[]>([
    'dashboard',
    'transaction',
    'alltransactions',
    'pettycash',
    'reports',
  ]);

  // Edit Organization Client Profile / Brand Modal State
  const [isEditOrgModalOpen, setIsEditOrgModalOpen] = useState(false);
  const [orgNameInput, setOrgNameInput] = useState('');
  const [orgCodeInput, setOrgCodeInput] = useState('');
  const [orgLogoInput, setOrgLogoInput] = useState('');
  const [orgContactInput, setOrgContactInput] = useState('');
  const [orgEmailInput, setOrgEmailInput] = useState('');
  const [orgPhoneInput, setOrgPhoneInput] = useState('');

  const handleOpenEditOrgModal = () => {
    setOrgNameInput(clientInfo.name || '');
    setOrgCodeInput(clientInfo.code || '');
    setOrgLogoInput(clientInfo.logoUrl || '');
    setOrgContactInput(clientInfo.contactPerson || '');
    setOrgEmailInput(clientInfo.contactEmail || '');
    setOrgPhoneInput(clientInfo.contactPhone || '');
    setIsEditOrgModalOpen(true);
  };

  const handleSaveOrganizationProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = orgNameInput.trim();
    const cleanCode = orgCodeInput.trim().toUpperCase();

    if (!cleanName || !cleanCode) {
      showToast('error', 'Organization Name and Code are required.');
      return;
    }

    const allClients = getStoredSchoolClients();
    const existingIndex = allClients.findIndex((c) => c.id === clientInfo.id);

    const updatedOrg: SchoolClientOrganization = {
      ...clientInfo,
      name: cleanName,
      code: cleanCode,
      logoUrl: orgLogoInput.trim() || undefined,
      contactPerson: orgContactInput.trim() || clientInfo.contactPerson,
      contactEmail: orgEmailInput.trim() || clientInfo.contactEmail,
      contactPhone: orgPhoneInput.trim() || clientInfo.contactPhone,
      updatedAt: new Date().toISOString(),
    };

    if (existingIndex >= 0) {
      allClients[existingIndex] = updatedOrg;
    } else {
      allClients.push(updatedOrg);
    }

    saveStoredSchoolClients(allClients);
    syncSchoolClientsToCloud(allClients).catch(() => {});

    try {
      const rawSettings = localStorage.getItem('ams_org_settings_v5');
      if (rawSettings) {
        const parsed = JSON.parse(rawSettings);
        const trimmedLogo = orgLogoInput.trim();
        localStorage.setItem(
          'ams_org_settings_v5',
          JSON.stringify({
            ...parsed,
            schoolName: cleanName,
            ...(trimmedLogo
              ? {
                  schoolLogo: trimmedLogo,
                  logoType: trimmedLogo.startsWith('data:') ? 'upload' : 'url',
                  ...(trimmedLogo.startsWith('data:')
                    ? { logoBase64: trimmedLogo }
                    : { logoCustomUrl: trimmedLogo }),
                }
              : {}),
          })
        );
      }
    } catch {}

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('aplus-clients-updated'));
    }

    setClientRefreshKey((prev) => prev + 1);
    setIsEditOrgModalOpen(false);
    showToast('success', `Organization client profile updated to "${cleanName}" (${cleanCode}).`);

    logActivity(
      'SYSTEM_SETTINGS',
      'Organization',
      cleanCode,
      `Updated Level 2 Organization Client Name to '${cleanName}' (${cleanCode})`,
      clientInfo.id
    );
  };

  // Register Primary Main Campus Modal State
  const [isRegisterMainModalOpen, setIsRegisterMainModalOpen] = useState(false);
  const [mainCampusNameInput, setMainCampusNameInput] = useState('');
  const [mainCampusCodeInput, setMainCampusCodeInput] = useState('');
  const [mainCampusCityInput, setMainCampusCityInput] = useState('');
  const [mainCampusAccountantInput, setMainCampusAccountantInput] = useState('');
  const [mainCampusFloatInput, setMainCampusFloatInput] = useState('50000');

  const handleOpenRegisterMainCampusModal = () => {
    setMainCampusNameInput(`${clientInfo.name} Main Campus`);
    setMainCampusCodeInput(`${clientInfo.code}-MAIN`);
    setMainCampusCityInput('Head Office');
    setMainCampusAccountantInput(currentUser?.name || 'Head Campus Administrator');
    setMainCampusFloatInput('50000');
    setIsRegisterMainModalOpen(true);
  };

  const handleRegisterMainCampusSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = mainCampusCodeInput.trim().toUpperCase();
    const cleanName = mainCampusNameInput.trim();

    if (!cleanCode || !cleanName) {
      showToast('error', 'Main campus code and name are required.');
      return;
    }

    if (myCampuses.some((c) => c.code.toUpperCase() === cleanCode)) {
      showToast('error', `Campus code '${cleanCode}' is already registered in your organization.`);
      return;
    }

    const newMainId = `campus-${clientInfo.code.toLowerCase()}-${cleanCode.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    const newMainCampusObj: Campus = {
      id: newMainId,
      code: cleanCode,
      name: cleanName,
      city: mainCampusCityInput.trim() || 'Head Office',
      accountantName: mainCampusAccountantInput.trim() || 'Head Campus Administrator',
      pettyCashFloat: Number(mainCampusFloatInput) || 50000,
      currentPettyCash: Number(mainCampusFloatInput) || 50000,
      status: 'active',
      isMainCampus: true,
      parentCampusId: null,
      clientId: clientInfo.id,
      loginEnabled: true,
      allowedModules: DEFAULT_CLIENT_MODULES,
    };

    addCampus(newMainCampusObj);
    window.__APLUS_CLOUD_SYNC__?.syncCampus?.(newMainCampusObj);
    const mainCred = createDynamicCampusCredential(newMainCampusObj);
    saveCampusCredentialToCloud(mainCred).catch(() => {});

    // Provision main campus administrator login globally in Firestore + login_directory
    const mainUsername = mainCred.username;
    const mainEmail = `${mainUsername}@${clientInfo.code.toLowerCase()}.edu.pk`;
    try {
      const provisioned = await provisionGlobalUserAccount({
        id: `user-${newMainId}`,
        username: mainUsername,
        name: newMainCampusObj.accountantName || cleanName,
        email: mainEmail,
        password: mainCred.password,
        role: 'level_3_main_campus_admin',
        permissionLevel: 'level_3_main_campus_admin',
        isSuperAdmin: false,
        clientId: clientInfo.id,
        campusId: newMainId,
        campusName: cleanName,
        permittedCampusIds: ['all'],
        delegatedSubCampusIds: [],
        allowedModules: DEFAULT_CLIENT_MODULES,
        status: 'active',
        designation: `Main Campus Administrator (${cleanCode})`,
      });
      if (provisioned.authProvisioned || provisioned.uid) {
        addUser?.({
          ...provisioned.userRecord,
          password: mainCred.password,
        });
      } else if (provisioned.warning) {
        showToast('error', `Main Campus saved, login provisioning notice: ${provisioned.warning}`);
      }
    } catch (err: any) {
      showToast('error', err?.message || 'Main Campus saved, but global login provisioning returned an error.');
    }

    // Link this newly registered main campus to client organization
    const allClients = getStoredSchoolClients();
    const existingIndex = allClients.findIndex((c) => c.id === clientInfo.id);
    const updatedClient: SchoolClientOrganization = {
      ...clientInfo,
      mainCampusId: newMainId,
      updatedAt: new Date().toISOString(),
    };

    if (existingIndex >= 0) {
      allClients[existingIndex] = updatedClient;
    } else {
      allClients.push(updatedClient);
    }
    saveStoredSchoolClients(allClients);
    syncSchoolClientsToCloud(allClients).catch(() => {});

    setClientRefreshKey((prev) => prev + 1);
    setIsRegisterMainModalOpen(false);
    showToast('success', `Primary Main Campus '${cleanName}' (${cleanCode}) registered successfully!`);

    logActivity(
      'CAMPUS_UPDATE',
      'Campus',
      cleanCode,
      `Registered primary Main Campus '${cleanName}' (${cleanCode}) for organization ${clientInfo.name}.`,
      newMainId
    );
  };

  // Password Reset / Account Management Modal State
  const [editingCampus, setEditingCampus] = useState<Campus | null>(null);
  const [resetPasswordInput, setResetPasswordInput] = useState('');
  const [isResetting, setIsResetting] = useState(false);

  // Edit Branch Details Modal State
  const [branchToEdit, setBranchToEdit] = useState<Campus | null>(null);
  const [editBranchName, setEditBranchName] = useState('');
  const [editBranchCode, setEditBranchCode] = useState('');
  const [editBranchCity, setEditBranchCity] = useState('');
  const [editBranchAccountant, setEditBranchAccountant] = useState('');
  const [editBranchFloat, setEditBranchFloat] = useState<number>(35000);
  const [editBranchStatus, setEditBranchStatus] = useState<'active' | 'inactive'>('active');

  // Delete Branch Confirmation State
  const [branchToDelete, setBranchToDelete] = useState<Campus | null>(null);

  // Invoice Inspection / Printable Modal State
  const [inspectInvoice, setInspectInvoice] = useState<SubscriptionInvoice | null>(null);

  // Sub-Campus Report Permission Target
  const [selectedSubCampusForReports, setSelectedSubCampusForReports] = useState<string>(
    subCampuses[0]?.id || myCampuses[0]?.id || ''
  );

  // Available reports granted by Platform Super Admin to this client
  const clientAllowedReports = useMemo(() => {
    return getReportsForClient(clientInfo.id);
  }, [clientInfo.id]);

  // Sub-campus report matrices
  const [campusMatrices, setCampusMatrices] = useState(getStoredCampusReportMatrices());

  const handleToggleSubCampusReport = (reportId: string) => {
    if (!selectedSubCampusForReports) return;
    const currentEnabled = campusMatrices[selectedSubCampusForReports]?.enabledReportIds || clientAllowedReports.map((r) => r.id);
    const set = new Set(currentEnabled);
    if (set.has(reportId)) {
      set.delete(reportId);
    } else {
      set.add(reportId);
    }
    const targetCampus = myCampuses.find((c) => c.id === selectedSubCampusForReports);
    const updatedIds = Array.from(set);
    const res = setCampusReportPermissions(
      selectedSubCampusForReports,
      targetCampus?.name || 'Branch',
      clientInfo.id,
      updatedIds,
      undefined,
      currentUser?.name || 'Main Campus Administrator'
    );
    setCampusMatrices(getStoredCampusReportMatrices());
    showToast('success', res.message);
  };

  // Handle Sub-Campus Creation (Enforcing Subscription Limits & Main Campus Hierarchy)
  const handleCreateSubCampus = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!mainCampus) {
      showToast('error', "Please register your organization's Primary Main Campus before creating subordinate sub-campuses.");
      setIsCreateModalOpen(false);
      handleOpenRegisterMainCampusModal();
      return;
    }

    // Validate Subscription Campus Limit
    const limitCheck = validateCampusCreationLimit({
      user: currentUser,
      client: clientInfo,
      currentCampuses: myCampuses,
    });

    if (!limitCheck.allowed) {
      showToast('error', limitCheck.message);
      return;
    }

    const cleanCode = newBranchCode.trim().toUpperCase();
    if (!cleanCode || !newBranchName.trim()) {
      showToast('error', 'Branch code and name are required.');
      return;
    }

    if (myCampuses.some((c) => c.code.toUpperCase() === cleanCode)) {
      showToast('error', `Campus code '${cleanCode}' is already registered in your organization.`);
      return;
    }

    if (newBranchPassword.trim() && newBranchPassword.trim().length < 6) {
      showToast('error', 'Sub-campus password must be at least 6 characters.');
      return;
    }

    const newId = `campus-${clientInfo.code.toLowerCase()}-${cleanCode.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    const newCampusObj: Campus = {
      id: newId,
      code: cleanCode,
      name: newBranchName.trim(),
      city: newBranchCity.trim() || 'Punjab',
      accountantName: newBranchAccountant.trim() || 'Branch Accountant',
      pettyCashFloat: Number(newBranchFloat) || 35000,
      currentPettyCash: Number(newBranchFloat) || 35000,
      status: 'active',
      isMainCampus: false,
      parentCampusId: mainCampus.id,
      clientId: clientInfo.id,
      loginEnabled: true,
      allowedModules: newBranchModules,
    };

    addCampus(newCampusObj);
    window.__APLUS_CLOUD_SYNC__?.syncCampus?.(newCampusObj);

    // Create sub-campus administrator login & sync globally to Firestore + Firebase Auth
    const autoUsername = `${clientInfo.code.toLowerCase()}.${cleanCode.toLowerCase()}`;
    const autoPassword = newBranchPassword.trim() || `${cleanCode}@2026`;
    const autoEmail = `${autoUsername}@${clientInfo.code.toLowerCase()}.edu.pk`;
    const branchUserId = `user-${newId}`;

    saveCampusCredentialToCloud(
      createDynamicCampusCredential(newCampusObj, { username: autoUsername }, autoPassword)
    ).catch(() => {});

    let provisionedUid: string | null = null;
    let provisioningWarning: string | undefined;
    let authProvisioned = false;
    try {
      const provisioned = await provisionGlobalUserAccount({
        id: branchUserId,
        username: autoUsername,
        name: newBranchAccountant.trim() || `${newBranchName.trim()} Accountant`,
        email: autoEmail,
        password: autoPassword,
        role: 'level_3_sub_campus_admin',
        permissionLevel: 'level_4_sub_campus_admin',
        isSuperAdmin: false,
        clientId: clientInfo.id,
        campusId: newId,
        campusName: newCampusObj.name,
        permittedCampusIds: [newId],
        delegatedSubCampusIds: [newId],
        allowedModules: newBranchModules,
        status: 'active',
        designation: `Sub-Campus Administrator (${cleanCode})`,
      });
      provisionedUid = provisioned.uid;
      authProvisioned = Boolean(provisioned.authProvisioned);
      if (!provisioned.authProvisioned) {
        provisioningWarning =
          provisioned.warning || 'Sub-campus profile created, but Firebase Authentication provisioning returned a notice.';
      }
    } catch (err: any) {
      provisioningWarning = err?.message || 'Global Firebase Auth provisioning failed.';
    }

    if (addUser && (authProvisioned || provisionedUid)) {
      addUser({
        id: branchUserId,
        uid: provisionedUid,
        username: autoUsername,
        name: newBranchAccountant.trim() || `${newBranchName.trim()} Accountant`,
        email: autoEmail,
        role: 'level_3_sub_campus_admin',
        permissionLevel: 'level_4_sub_campus_admin',
        status: 'active',
        clientId: clientInfo.id,
        campusId: newId,
        permittedCampusIds: [newId],
        delegatedSubCampusIds: [newId],
        allowedModules: newBranchModules,
        designation: `Sub-Campus Administrator (${cleanCode})`,
      });
    }

    logActivity(
      'CAMPUS_UPDATE',
      'Campus',
      cleanCode,
      `Created authorized sub-campus '${newBranchName}' (${cleanCode}) under ${clientInfo.name}.`,
      newId
    );

    if (provisioningWarning) {
      showToast('error', `Sub-campus '${newBranchName}' created, notice: ${provisioningWarning}`);
    } else {
      showToast('success', `Sub-campus '${newBranchName}' and global login account (${autoUsername}) created & synced!`);
    }
    setIsCreateModalOpen(false);
    setNewBranchCode('');
    setNewBranchName('');
    setNewBranchCity('');
    setNewBranchAccountant('');
    setNewBranchPassword('');
  };

  // Toggle Campus Activation Status
  const handleToggleCampusStatus = (campus: Campus) => {
    const nextStatus = campus.status === 'active' ? 'inactive' : 'active';
    updateCampus(campus.id, { status: nextStatus, loginEnabled: nextStatus === 'active' });
    logActivity(
      'STATUS_CHANGE',
      'Campus',
      campus.code,
      `Campus ${campus.name} status updated to ${nextStatus}.`,
      campus.id
    );
    showToast('success', `Campus ${campus.name} is now ${nextStatus}.`);
  };

  // Reset Sub-Campus Password & Sync Globally
  const handlePerformPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCampus || !resetPasswordInput.trim()) return;

    const newPassword = resetPasswordInput.trim();
    if (newPassword.length < 6) {
      showToast('error', 'Password must be at least 6 characters.');
      return;
    }

    setIsResetting(true);
    const targetUser = users.find((u) => u.campusId === editingCampus.id);
    if (targetUser && resetUserPassword) {
      resetUserPassword(targetUser.id, newPassword);
    }

    const existingCred = getLocalStoredCampusCredentials().find(
      (c) => c.campusId === editingCampus.id || c.id === editingCampus.id
    );
    const updatedCred = createDynamicCampusCredential(editingCampus, existingCred, newPassword);
    await saveCampusCredentialToCloud(updatedCred).catch(() => {});

    let resetWarning: string | undefined;
    if (targetUser) {
      try {
        const provisioned = await provisionGlobalUserAccount({
          id: targetUser.id,
          uid: (targetUser as any).uid || null,
          username: targetUser.username || updatedCred.username,
          previousUsername: targetUser.username,
          name: targetUser.name || editingCampus.accountantName || editingCampus.name,
          email: targetUser.email || `${updatedCred.username}@${clientInfo.code.toLowerCase()}.edu.pk`,
          previousEmail: targetUser.email,
          authEmail: (targetUser as any).authEmail,
          password: newPassword,
          role: targetUser.role || 'level_3_sub_campus_admin',
          permissionLevel: (targetUser as any).permissionLevel || 'level_4_sub_campus_admin',
          isSuperAdmin: false,
          clientId: (targetUser as any).clientId || clientInfo.id,
          campusId: editingCampus.id,
          campusName: editingCampus.name,
          permittedCampusIds: (targetUser as any).permittedCampusIds || [editingCampus.id],
          delegatedSubCampusIds: (targetUser as any).delegatedSubCampusIds || [],
          allowedModules: (targetUser as any).allowedModules || DEFAULT_CLIENT_MODULES,
          status: (targetUser as any).status === 'suspended' ? 'suspended' : 'active',
          designation: (targetUser as any).designation,
        });
        if (provisioned.userRecord) {
          updateUser?.(targetUser.id, provisioned.userRecord);
        }
        if (!provisioned.authProvisioned) {
          resetWarning =
            provisioned.warning ||
            'Password reset could not update Firebase Authentication from client session. Use Forgot Password on the login page if sign-in rejects the new password.';
        }
      } catch (err: any) {
        resetWarning = err?.message || 'Could not update Firebase Authentication password.';
      }
    }

    logActivity(
      'CAMPUS_UPDATE',
      'Security',
      editingCampus.code,
      `Password reset & synced globally for sub-campus ${editingCampus.name} (${editingCampus.code}).`,
      editingCampus.id
    );

    setIsResetting(false);
    if (resetWarning) {
      showToast('error', resetWarning);
    } else {
      showToast('success', `Password for ${editingCampus.name} reset & synced globally across devices!`);
    }
    setEditingCampus(null);
    setResetPasswordInput('');
  };

  // Open Edit Branch Modal
  const handleOpenEditBranch = (campus: Campus) => {
    setBranchToEdit(campus);
    setEditBranchName(campus.name || '');
    setEditBranchCode(campus.code || '');
    setEditBranchCity(campus.city || 'Punjab');
    setEditBranchAccountant(campus.accountantName || '');
    setEditBranchFloat(campus.pettyCashFloat || 35000);
    setEditBranchStatus((campus.status as any) || 'active');
  };

  // Save Edit Branch
  const handleSaveEditBranch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchToEdit) return;
    if (!editBranchName.trim() || !editBranchCode.trim()) {
      showToast('error', 'Branch name and unique code are required.');
      return;
    }

    const cleanCode = editBranchCode.trim().toUpperCase();
    if (campuses.some((c) => c.id !== branchToEdit.id && c.code.toUpperCase() === cleanCode)) {
      showToast('error', `Campus code '${cleanCode}' is already registered to another branch.`);
      return;
    }

    const updates: Partial<Campus> = {
      name: editBranchName.trim(),
      code: cleanCode,
      city: editBranchCity.trim() || 'Punjab',
      accountantName: editBranchAccountant.trim() || 'Branch Accountant',
      pettyCashFloat: Number(editBranchFloat) || 35000,
      status: editBranchStatus,
    };

    updateCampus(branchToEdit.id, updates);

    try {
      const raw = localStorage.getItem('aplus_campuses');
      if (raw) {
        const list = JSON.parse(raw);
        const updatedList = list.map((c: any) => (c.id === branchToEdit.id ? { ...c, ...updates } : c));
        localStorage.setItem('aplus_campuses', JSON.stringify(updatedList));
      }
    } catch {}

    logActivity(
      'CAMPUS_UPDATE',
      'Branch',
      cleanCode,
      `Updated details for branch ${updates.name} (${cleanCode}).`,
      branchToEdit.id
    );

    showToast('success', `Branch '${updates.name}' updated successfully!`);
    setBranchToEdit(null);
  };

  // Open Delete Branch Confirmation
  const handleOpenDeleteBranch = (campus: Campus) => {
    setBranchToDelete(campus);
  };

  // Confirm Delete Branch
  const handleConfirmDeleteBranch = async () => {
    if (!branchToDelete) return;
    const campusId = branchToDelete.id;
    const campusName = branchToDelete.name;
    const campusCode = branchToDelete.code;

    // Gracefully decouple any child sub-campuses reporting to this campus
    const childCampuses = campuses.filter((c: any) => c.parentCampusId === campusId);
    childCampuses.forEach((child) => {
      updateCampus(child.id, {
        parentCampusId: null,
        isMainCampus: true,
      } as any);
    });

    // Soft delete to Global Recovery / Recycle Bin
    try {
      softDeleteRecord({
        recordType: 'CAMPUS',
        originalPayload: branchToDelete,
        organizationId: clientInfo.id,
        organizationName: clientInfo.name,
        campusId: campusId,
        campusName: campusName,
        campusCode: campusCode,
        identifier: campusCode,
        title: `Campus: ${campusName} (${campusCode})`,
        deletedByUserId: currentUser?.id || 'client-admin',
        deletedByUserName: currentUser?.name || 'Client Super Admin',
        deletedByUserRole: 'Client Super Admin',
        deletionReason: 'Branch deletion by client organization owner',
      });
    } catch (err) {
      console.warn('Recycle bin record creation deferred:', err);
    }

    // Call engine deleteCampus and remove cloud campus + credential + branch user
    if (deleteCampus) {
      deleteCampus(campusId);
    }
    deleteCampusFromCloud(campusId).catch(() => {});
    deleteCampusCredentialFromCloud(campusId).catch(() => {});

    const linkedUsers = (users || []).filter(
      (u: any) => u.campusId === campusId && u.id !== currentUser?.id
    );
    for (const lu of linkedUsers) {
      if (deleteUser) {
        deleteUser(lu.id);
      }
      deleteGlobalUserFromCloud({
        id: lu.id,
        uid: lu.uid,
        username: lu.username,
        clientId: lu.clientId || clientInfo.id,
      }).catch(() => {});
    }

    // Update localStorage
    try {
      const raw = localStorage.getItem('aplus_campuses');
      if (raw) {
        const list = JSON.parse(raw);
        const filtered = list.filter((c: any) => c.id !== campusId);
        localStorage.setItem('aplus_campuses', JSON.stringify(filtered));
      }
    } catch {}

    logActivity(
      'CAMPUS_DELETE',
      'Branch',
      campusCode,
      `Deleted campus branch ${campusName} (${campusCode}). Detached ${childCampuses.length} child branches and removed ${linkedUsers.length} branch login(s). Preserved in Global Recycle Bin.`,
      campusId
    );

    showToast('success', `Branch '${campusName}' deleted from cloud & moved to Global Recycle Bin.`);
    setBranchToDelete(null);
  };

  // Organization-scoped staff list (exclusively own clientId or own campuses, never Level 1 owner)
  const myOrgStaffUsers = useMemo(() => {
    const myCampusIdSet = new Set(myCampuses.map((c) => c.id));
    const source = cloudOrgUsers !== null
      ? cloudOrgUsers
      : normalizeAndDeduplicateGlobalUsers(users || [], currentUser);
    return source.filter((u) => {
      if (u.isSuperAdmin || u.permissionLevel === 'level_1_platform_super_admin') return false;
      if (u.clientId && u.clientId === clientInfo.id) return true;
      if (u.campusId && myCampusIdSet.has(u.campusId)) return true;
      return false;
    });
  }, [cloudOrgUsers, users, currentUser, clientInfo.id, myCampuses]);

  const applyStaffRolePreset = (
    lvl: 'level_3_main_campus_admin' | 'level_4_sub_campus_admin' | 'level_5_departmental_staff',
    roleVal: string
  ) => {
    const mods = getDefaultModulesForRole(lvl, roleVal);
    setStaffAllowedModules(mods.includes('all') ? SYSTEM_SELECTIVE_MODULE_LIST.map((m) => m.id) : mods);
    setStaffReadOnly(isUserReadOnlyRole({ role: roleVal, permissionLevel: lvl }));
  };

  const handleOpenStaffUserModal = (userToEdit?: any) => {
    if (userToEdit) {
      const lvlRaw = String(userToEdit.permissionLevel || '');
      const lvl: 'level_3_main_campus_admin' | 'level_4_sub_campus_admin' | 'level_5_departmental_staff' =
        lvlRaw === 'level_3_main_campus_admin'
          ? 'level_3_main_campus_admin'
          : lvlRaw === 'level_4_sub_campus_admin' || lvlRaw === 'level_3_sub_campus_admin'
          ? 'level_4_sub_campus_admin'
          : 'level_5_departmental_staff';
      const roleVal =
        userToEdit.role && !String(userToEdit.role).startsWith('level_')
          ? userToEdit.role
          : userToEdit.designation || 'Accountant';
      const existingMods: string[] =
        Array.isArray(userToEdit.allowedModules) && userToEdit.allowedModules.length > 0
          ? userToEdit.allowedModules
          : getDefaultModulesForRole(lvl, roleVal);
      setEditingStaffUser(userToEdit);
      setStaffNameInput(userToEdit.name || '');
      setStaffUsernameInput(userToEdit.username || '');
      setStaffEmailInput(userToEdit.email || '');
      setStaffPasswordInput('');
      setStaffLevelInput(lvl);
      setStaffRoleInput(roleVal);
      setStaffCampusIdInput(userToEdit.campusId || myCampuses[0]?.id || '');
      setStaffAllowedModules(
        existingMods.includes('all') ? SYSTEM_SELECTIVE_MODULE_LIST.map((m) => m.id) : existingMods
      );
      setStaffReadOnly(Boolean(userToEdit.readOnly || isUserReadOnlyRole(userToEdit)));
      setStaffStatusInput(String(userToEdit.status || 'active') === 'suspended' ? 'suspended' : 'active');
    } else {
      const defLvl = 'level_5_departmental_staff';
      const defRole = 'Accountant';
      setEditingStaffUser(null);
      setStaffNameInput('');
      setStaffUsernameInput('');
      setStaffEmailInput('');
      setStaffPasswordInput('');
      setStaffLevelInput(defLvl);
      setStaffRoleInput(defRole);
      setStaffCampusIdInput(myCampuses[0]?.id || '');
      applyStaffRolePreset(defLvl, defRole);
      setStaffStatusInput('active');
    }
    setIsStaffUserModalOpen(true);
  };

  const handleSaveStaffUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUsername = staffUsernameInput.trim().toLowerCase().replace(/\s+/g, '');
    const cleanName = staffNameInput.trim();
    const cleanEmail = (
      staffEmailInput.trim() || `${cleanUsername}@${clientInfo.code.toLowerCase()}.edu.pk`
    ).toLowerCase();
    const cleanPassword = staffPasswordInput.trim();

    if (!cleanName || !cleanUsername) {
      showToast('error', 'Staff full name and login username are required.');
      return;
    }
    if (myOrgStaffUsers.some((u) => u.id !== editingStaffUser?.id && u.username?.toLowerCase() === cleanUsername)) {
      showToast('error', `Username '@${cleanUsername}' is already assigned to another user.`);
      return;
    }
    if (myOrgStaffUsers.some((u) => u.id !== editingStaffUser?.id && u.email?.toLowerCase() === cleanEmail)) {
      showToast('error', `Email '${cleanEmail}' is already assigned to another user.`);
      return;
    }
    if (!editingStaffUser && (!cleanPassword || cleanPassword.length < 6)) {
      showToast('error', 'Password must be at least 6 characters for Firebase Authentication.');
      return;
    }
    if (cleanPassword && cleanPassword.length < 6) {
      showToast('error', 'Password must be at least 6 characters.');
      return;
    }
    if (staffAllowedModules.length === 0) {
      showToast('error', 'Select at least one allowed module for this user.');
      return;
    }

    const assignedCampus = myCampuses.find((c) => c.id === staffCampusIdInput) || myCampuses[0];
    if (!assignedCampus) {
      showToast('error', 'Register at least one campus before creating campus staff credentials.');
      return;
    }

    setIsSavingStaffUser(true);
    try {
      const effectiveReadOnly = Boolean(
        staffReadOnly || isUserReadOnlyRole({ role: staffRoleInput, permissionLevel: staffLevelInput })
      );
      const effectiveMods =
        staffAllowedModules.length >= SYSTEM_SELECTIVE_MODULE_LIST.length && !effectiveReadOnly
          ? ['all']
          : Array.from(new Set(staffAllowedModules));

      const provisioned = await provisionGlobalUserAccount({
        id: editingStaffUser?.id,
        uid: editingStaffUser?.uid || null,
        username: cleanUsername,
        previousUsername: editingStaffUser?.username,
        name: cleanName,
        email: cleanEmail,
        previousEmail: editingStaffUser?.email,
        authEmail: editingStaffUser?.authEmail,
        password: cleanPassword || undefined,
        role: staffRoleInput,
        permissionLevel: staffLevelInput,
        isSuperAdmin: false,
        clientId: clientInfo.id,
        campusId: assignedCampus.id,
        campusName: assignedCampus.name,
        permittedCampusIds:
          staffLevelInput === 'level_3_main_campus_admin'
            ? myCampuses.map((c) => c.id)
            : [assignedCampus.id],
        delegatedSubCampusIds:
          staffLevelInput === 'level_3_main_campus_admin'
            ? myCampuses.filter((c) => c.id !== assignedCampus.id).map((c) => c.id)
            : [],
        allowedModules: effectiveMods,
        status: staffStatusInput,
        designation: staffRoleInput,
        departmentalRole: staffRoleInput.toLowerCase().replace(/\s+/g, '_'),
        readOnly: effectiveReadOnly,
      });

      if (cleanPassword && !provisioned.authProvisioned) {
        showToast(
          'error',
          provisioned.warning ||
            `Could not update credentials for '@${cleanUsername}' in Firebase Authentication. Verify email & password (>= 6 characters).`
        );
        return;
      }

      if (editingStaffUser) {
        updateUser?.(editingStaffUser.id, {
          ...provisioned.userRecord,
          ...(cleanPassword ? { password: cleanPassword } : {}),
        });
        showToast(
          'success',
          `Updated '@${cleanUsername}' (${staffRoleInput} • ${effectiveMods.includes('all') ? 'All Modules' : `${effectiveMods.length} Modules`})!`
        );
      } else {
        addUser?.({ ...provisioned.userRecord, password: cleanPassword });
        showToast(
          'success',
          `Registered '@${cleanUsername}' (${cleanEmail}) with ${staffRoleInput} role across Firebase Auth & Firestore!`
        );
      }
      setIsStaffUserModalOpen(false);
      setEditingStaffUser(null);
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to register user credentials.');
    } finally {
      setIsSavingStaffUser(false);
    }
  };

  // Filtered transactions for consolidated reports
  const clientTransactions = useMemo(() => {
    return filterTransactionsForUser(transactions, currentUser, campuses);
  }, [transactions, currentUser, campuses]);

  const clientPettyCash = useMemo(() => {
    return filterPettyCashForUser(pettyCashTransactions, currentUser, campuses);
  }, [pettyCashTransactions, currentUser, campuses]);

  // STRICT AUTH GUARD: No panel may be accessed without an authenticated verified session
  const verifiedProfile = getVerifiedProfile();
  const isAuthorizedClientOwner = Boolean(
    currentUser &&
      verifiedProfile &&
      (currentUser.role === 'level_1_platform_super_admin' ||
        currentUser.role === 'level_2_client_super_admin' ||
        currentUser.role === 'level_3_main_campus_admin' ||
        currentUser.role === 'admin' ||
        currentUser.role === 'superadmin')
  );

  if (!isAuthorizedClientOwner) {
    return (
      <div className="min-h-screen aurora-page-bg text-slate-800 dark:text-slate-100 flex items-center justify-center p-6">
        <div className="aurora-card border-rose-200 dark:border-rose-800/60 rounded-3xl p-8 max-w-md w-full text-center shadow-[0_20px_50px_-15px_rgba(79,70,229,0.12)]">
          <div className="w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-700/60 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-black text-slate-900 dark:text-white mb-2">Authentication Required</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-6">
            Client Organization Management is locked. Please sign in with an authorized Organization Owner or Main Campus Administrator account.
          </p>
          <button
            type="button"
            onClick={() => {
              logoutAccount().catch(() => {});
            }}
            className="px-5 py-2.5 aurora-sidebar-active hover:brightness-105 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
          >
            Return to Sign In
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen aurora-page-bg text-slate-800 dark:text-slate-100 flex flex-col no-scrollbar">
      <header className="border-b border-[#E8ECF4] dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-6 py-4 flex flex-wrap items-center justify-between gap-4 sticky top-0 z-30 shadow-[0_2px_12px_-6px_rgba(79,70,229,0.1)]">
        <div className="flex items-center gap-3.5">
          {clientInfo.logoUrl ? (
            <img
              src={clientInfo.logoUrl}
              alt={clientInfo.name}
              className="w-12 h-12 rounded-2xl object-contain bg-white dark:bg-slate-800 p-1 border border-indigo-200 dark:border-slate-700 shadow-lg shadow-indigo-600/25 shrink-0"
            />
          ) : (
            <img
              src="/accord-icon.png"
              alt="Accord Ledger"
              className="w-12 h-12 rounded-2xl object-contain shrink-0"
            />
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight uppercase">
                {clientInfo.name}
              </h1>
              <button
                type="button"
                onClick={handleOpenEditOrgModal}
                className="px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:text-slate-900 dark:hover:text-white font-bold text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                title="Build or Edit Organization Client Name & Profile"
              >
                <Edit3 className="w-3 h-3" />
                <span>Build / Edit Name</span>
              </button>
              <span className="px-2.5 py-0.5 rounded-md text-[10px] font-black bg-purple-50 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300 border border-purple-200 dark:border-purple-800/60 uppercase">
                Level 2 Client Super Admin
              </span>
              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-[#E2E8F0] dark:border-slate-700 font-mono text-[10px] font-bold">
                Code: {clientInfo.code}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Organization Owner Hub • Displaying exclusively your own <strong>{myCampuses.length}</strong> subordinate campuses (1 Main + {subCampuses.length} Sub-Campuses)
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          <ThemeToggleButton />

          <button
            type="button"
            disabled={isSyncingOrg}
            data-testid="org-hub-sync-btn"
            onClick={() => void handleForceOrgSync(false)}
            className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
            title="Force-refresh your organization's campuses, vouchers, and petty cash from cloud"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncingOrg ? 'animate-spin' : ''}`} />
            <span>{isSyncingOrg ? 'Syncing...' : 'Sync Campuses'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowDeploymentModal(true)}
            className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-300 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
            title="Inspect institutional system diagnostics"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>System Health</span>
          </button>

          {(mainCampus || myCampuses.length > 0) && (
            <button
              type="button"
              onClick={() => {
                const targetCampusId = mainCampus?.id || myCampuses[0]?.id;
                if (!targetCampusId) return;
                (window as any).__APLUS_OPEN_CREATE_COA__ = true;
                onSwitchToCampusOperationalView(targetCampusId);
                setTimeout(() => {
                  window.dispatchEvent(
                    new CustomEvent('aplus-navigate-tab', { detail: { tab: 'accounts' } })
                  );
                  window.dispatchEvent(new CustomEvent('aplus-open-create-coa'));
                }, 60);
              }}
              className="px-3 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-700/60 text-indigo-700 dark:text-indigo-300 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
              title="Open Chart of Accounts and create a new ledger head"
            >
              <FolderTree className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Chart of Accounts</span>
            </button>
          )}

          {!mainCampus ? (
            <button
              type="button"
              onClick={handleOpenRegisterMainCampusModal}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-bold text-xs flex items-center gap-2 transition-all cursor-pointer shadow-md "
              title="Register Primary Main Campus for this organization"
            >
              <Plus className="w-4 h-4" />
              <span>Register Main Campus</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <span className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-950/50 border border-purple-200 dark:border-purple-800/60 text-purple-700 dark:text-purple-300 text-[11px] font-bold">
                <Building2 className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                <span>HQ: {mainCampus.name} ({mainCampus.code})</span>
              </span>
              <button
                type="button"
                onClick={() => onSwitchToCampusOperationalView(mainCampus.id)}
                className="px-4 py-2 rounded-xl aurora-sidebar-active hover:brightness-105 text-white font-bold text-xs flex items-center gap-2 transition-all cursor-pointer shadow-md"
                title="Open Operational Ledger and Voucher Entry for your Main Campus"
              >
                <span>Open Main Campus Ledger</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Subordinate Campuses Quick Jump Bar (Strictly Only Own Subordinates) */}
      <div className="bg-[#F8FAFC] dark:bg-slate-900/70 border-b border-[#E8ECF4] dark:border-slate-800 px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-bold text-slate-600 dark:text-slate-300 text-[11px] uppercase tracking-wider">
            Your Subordinate Branches ({myCampuses.length}):
          </span>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 hidden md:inline">
            Exclusively subordinate to <strong className="text-slate-900 dark:text-slate-100">{clientInfo.name}</strong>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {myCampuses.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onSwitchToCampusOperationalView(c.id)}
              className={`px-2.5 py-1 rounded-lg font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs ${
                c.isMainCampus
                  ? 'aurora-sidebar-active hover:brightness-105 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-[#E2E8F0] dark:border-slate-700 hover:border-indigo-300'
              }`}
              title={`Switch to ${c.name} (${c.code}) branch operational ledger`}
            >
              <span>{c.code}</span>
              <span className={`text-[10px] font-normal ${c.isMainCampus ? "text-white/80" : "text-slate-500 dark:text-slate-400"}`}>
                ({c.isMainCampus ? 'Main' : c.city || 'Branch'})
              </span>
              <ExternalLink className="w-3 h-3 opacity-70" />
            </button>
          ))}
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <nav className="bg-white dark:bg-slate-900 border-b border-[#E8ECF4] dark:border-slate-800 px-6 py-2.5 flex flex-wrap items-center gap-2 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`px-3.5 py-1.5 rounded-xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'overview'
              ? 'aurora-sidebar-active text-white font-semibold'
              : 'text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-violet-50/80 dark:hover:bg-slate-800'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Organization Overview</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('sub_campuses')}
          className={`px-3.5 py-1.5 rounded-xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'sub_campuses'
              ? 'aurora-sidebar-active text-white font-semibold'
              : 'text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-violet-50/80 dark:hover:bg-slate-800'
          }`}
        >
          <FolderTree className="w-3.5 h-3.5" />
          <span>Campus & User Management</span>
          <span className={`px-1.5 py-0.2 rounded-md text-[10px] ${activeTab === 'sub_campuses' ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
            {myCampuses.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('report_permissions')}
          className={`px-3.5 py-1.5 rounded-xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'report_permissions'
              ? 'aurora-sidebar-active text-white font-semibold'
              : 'text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-violet-50/80 dark:hover:bg-slate-800'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Report Access Matrix</span>
          <span className={`px-1.5 py-0.2 rounded-md text-[10px] ${activeTab === 'report_permissions' ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
            {clientAllowedReports.length} Available
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('billing')}
          className={`px-3.5 py-1.5 rounded-xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'billing'
              ? 'aurora-sidebar-active text-white font-semibold'
              : 'text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-violet-50/80 dark:hover:bg-slate-800'
          }`}
        >
          <CreditCard className={`w-3.5 h-3.5 ${activeTab === 'billing' ? 'text-white' : 'text-purple-700 dark:text-purple-400'}`} />
          <span>Subscription & Billing</span>
          {billingSummary.outstandingBalance > 0 && (
            <span className="px-1.5 py-0.2 rounded-md bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
              Due: PKR {billingSummary.outstandingBalance.toLocaleString()}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('consolidated_reports')}
          className={`px-3.5 py-1.5 rounded-xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'consolidated_reports'
              ? 'aurora-sidebar-active text-white font-semibold'
              : 'text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-violet-50 dark:hover:bg-violet-950/60/80 dark:hover:bg-slate-800'
          }`}
        >
          <PieChart className="w-3.5 h-3.5" />
          <span>Consolidated Financial Reports</span>
        </button>
      </nav>

      {/* Toast Feedback */}
      {toast && (
        <div
          className={`mx-6 mt-4 p-3 rounded-2xl text-xs font-bold flex items-center justify-between shadow-lg animate-in fade-in ${
            toast.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            )}
            <span>{toast.message}</span>
          </div>
          <button type="button" onClick={() => setToast(null)} className="p-1 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Workspace Body */}
      <main className="flex-1 p-6 max-w-7xl w-full mx-auto space-y-6">
        {/* TAB 1: Organization Overview */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {!mainCampus && (
              <div className="aurora-card bg-gradient-to-r from-violet-50/90 via-indigo-50/70 to-sky-50/60 dark:from-slate-900 dark:via-slate-900 dark:to-violet-950/40 border-violet-200 dark:border-violet-800 rounded-2xl p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 animate-in fade-in">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-purple-50 dark:bg-purple-950/50 text-purple-700 border border-purple-200 uppercase tracking-wider">
                      Setup Required
                    </span>
                    <h3 className="text-base font-black text-slate-900 dark:text-white">Register Organization Main Campus</h3>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
                    Your organization <strong className="text-slate-900 dark:text-white">{clientInfo.name}</strong> ({clientInfo.code}) does not have a designated Main Campus headquarters yet. Registering your Main Campus sets up your primary root accounting ledger and enables branch sub-campuses to be created subordinate to it.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleOpenRegisterMainCampusModal}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-xs font-bold shrink-0 flex items-center gap-2 transition-all shadow-md cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Register Main Campus Now</span>
                </button>
              </div>
            )}

            {/* Deployment Readiness & Diagnostics Banner */}
            <DeploymentReadinessHub
              onNavigateToCampusOperations={mainCampus ? () => onSwitchToCampusOperationalView(mainCampus.id) : undefined}
            />

            {/* Metric KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div {...kpiTiltHandlers} className="aurora-kpi-card campus-kpi-card aurora-kpi-violet p-5">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-2 font-medium">
                  <span>Registered Campuses</span>
                  <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 kpi-icon-badge" />
                </div>
                <div className="text-2xl font-black text-slate-900 dark:text-white">
                  {myCampuses.length}{' '}
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-normal">/ {clientInfo.maxCampuses} max</span>
                </div>
                <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span>{billingSummary.activeCampuses} active branches</span>
                </div>
              </div>

              <div {...kpiTiltHandlers} className="aurora-kpi-card campus-kpi-card aurora-kpi-amber p-5">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-2 font-medium">
                  <span>Subscription Plan</span>
                  <Sparkles className="w-4 h-4 text-purple-600 kpi-icon-badge" />
                </div>
                <div className="text-2xl font-black text-slate-900 dark:text-white">{clientInfo.tier}</div>
                <div className="mt-2 text-[11px] text-purple-600 font-medium">
                  Renewal: {clientInfo.billingRenewalDate}
                </div>
              </div>

              <div {...kpiTiltHandlers} className="aurora-kpi-card campus-kpi-card aurora-kpi-emerald p-5">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-2 font-medium">
                  <span>Latest Monthly Invoice</span>
                  <CreditCard className="w-4 h-4 text-emerald-600 dark:text-emerald-400 kpi-icon-badge" />
                </div>
                <div className="text-2xl font-black text-slate-900 dark:text-white">
                  PKR {(billingSummary.latestInvoice?.grandTotal || 0).toLocaleString()}
                </div>
                <div className="mt-2 text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">
                  Paid: PKR {(billingSummary.latestInvoice?.amountPaid || 0).toLocaleString()}
                </div>
              </div>

              <div {...kpiTiltHandlers} className="aurora-kpi-card campus-kpi-card aurora-kpi-rose p-5">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs mb-2 font-medium">
                  <span>Outstanding Balance</span>
                  <DollarSign className="w-4 h-4 text-amber-600 kpi-icon-badge" />
                </div>
                <div className="text-2xl font-black text-amber-700 dark:text-amber-300">
                  PKR {billingSummary.outstandingBalance.toLocaleString()}
                </div>
                <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {billingSummary.outstandingBalance === 0 ? 'All invoices settled' : 'Due on 25th of month'}
                </div>
              </div>
            </div>

            {/* Comparative Fiscal Year Line Chart: Monthly Expenditure & Budget Utilization Trends */}
            <CampusFiscalExpenditureLineChart
              campuses={myCampuses}
              transactions={transactions}
              onCampusSelect={(campusId) => {
                onSwitchToCampusOperationalView(campusId);
              }}
            />

            {/* Comparative Bar Chart: Monthly Expenditures vs Budget Limits */}
            <CampusMonthlyBudgetExpenditureChart
              campuses={myCampuses}
              transactions={transactions}
              onCampusSelect={(campusId) => {
                onSwitchToCampusOperationalView(campusId);
              }}
            />

            {/* Organization & Campus Multi-Tier Hierarchy Tree */}
            <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-950/50 border border-purple-200 flex items-center justify-center text-purple-700">
                    <FolderTree className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                      <span>Organization & Campus Hierarchy Structure</span>
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Multi-tier governance: Organization Client &rarr; Main Campus Headquarters &rarr; Subordinate Branch Campuses
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {!mainCampus && (
                    <button
                      type="button"
                      onClick={handleOpenRegisterMainCampusModal}
                      className="px-3.5 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Register Main Campus</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (!mainCampus) {
                        showToast('error', 'Please register your Primary Main Campus before creating sub-campuses.');
                        handleOpenRegisterMainCampusModal();
                      } else {
                        setIsCreateModalOpen(true);
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-xl aurora-sidebar-active hover:brightness-105 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Register Sub-Campus</span>
                  </button>
                </div>
              </div>

              {/* Hierarchy Tree Visualizer */}
              <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 space-y-3 font-sans">
                {/* Level 1: Organization Client Root */}
                <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 flex flex-wrap items-center justify-between gap-3 shadow-xs">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-indigo-600/20 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center shrink-0">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-black text-slate-900 dark:text-white">{clientInfo.name}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                          {clientInfo.code}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 dark:bg-purple-950/50 text-purple-800 dark:text-purple-200 border border-purple-700/60 uppercase">
                          Organization Client Root
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Tier: <span className="text-slate-800 dark:text-slate-100 font-semibold uppercase">{clientInfo.tier}</span> • Contact: <span className="text-slate-800 dark:text-slate-100">{clientInfo.contactPerson || 'Super Admin'}</span> • Capacity: <span className="text-emerald-600 dark:text-emerald-400 font-bold">{myCampuses.length}</span> / {clientInfo.maxCampuses} Campuses
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenEditOrgModal}
                    className="px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold transition-colors cursor-pointer"
                  >
                    Edit Organization
                  </button>
                </div>

                {/* Level 2: Main Campus (HQ) */}
                <div className="pl-6 md:pl-10 relative">
                  <div className="absolute left-2.5 md:left-4 top-0 bottom-4 w-0.5 bg-indigo-50 dark:bg-indigo-950/50" />
                  <div className="absolute left-2.5 md:left-4 top-6 w-4 border-t-2 border-indigo-200 dark:border-indigo-800" />

                  {mainCampus ? (
                    <div className="p-3.5 rounded-xl bg-purple-50 dark:bg-purple-950/50 border border-purple-700/60 flex flex-wrap items-center justify-between gap-3 shadow-xs">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-purple-50 dark:bg-purple-950/50 text-purple-700 border border-purple-200 flex items-center justify-center shrink-0">
                          <Sparkles className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-black text-purple-100">{mainCampus.name}</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-purple-100 text-purple-800 dark:text-purple-200 border border-purple-700">
                              {mainCampus.code}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 uppercase">
                              ★ Primary Main Campus (HQ)
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Location: <span className="text-slate-800 dark:text-slate-100">{mainCampus.city || 'Head Office'}</span> • Safe Float: <span className="text-emerald-600 dark:text-emerald-400 font-mono font-bold">PKR {(mainCampus.pettyCashFloat || 0).toLocaleString()}</span> • Head Admin: <span className="text-slate-800 dark:text-slate-100">{mainCampus.accountantName || 'Admin'}</span>
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSwitchToCampusOperationalView(mainCampus.id)}
                          className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                        >
                          <span>Open Main Ledger</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/60 dark:border-amber-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 text-amber-800 dark:text-amber-300 text-xs">
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>No Primary Main Campus designated yet for this organization.</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleOpenRegisterMainCampusModal}
                        className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-slate-950 dark:text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Register Main Campus</span>
                      </button>
                    </div>
                  )}

                  {/* Level 3: Subordinate Sub-Campuses */}
                  <div className="pl-6 md:pl-10 mt-3 space-y-2 relative">
                    <div className="absolute left-2.5 md:left-4 top-0 bottom-4 w-0.5 bg-slate-100 dark:bg-slate-800" />
                    
                    {subCampuses.length === 0 ? (
                      <div className="text-xs text-slate-500 dark:text-slate-400 py-1 pl-2 italic">
                        No subordinate sub-campuses registered under this Main Campus yet.
                      </div>
                    ) : (
                      subCampuses.map((sub) => (
                        <div key={sub.id} className="relative">
                          <div className="absolute -left-3.5 md:-left-6 top-5 w-3.5 md:w-6 border-t-2 border-[#E8ECF4] dark:border-slate-800" />
                          <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800 hover:border-[#E2E8F0] dark:hover:border-slate-700 flex flex-wrap items-center justify-between gap-2.5 transition-all">
                            <div className="flex items-center gap-2.5">
                              <span className="w-2 h-2 rounded-full bg-emerald-400" />
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-slate-900 dark:text-white text-xs">{sub.name}</span>
                                  <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 font-bold bg-slate-100 dark:bg-slate-800 px-1.5 py-0.2 rounded">
                                    {sub.code}
                                  </span>
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                    &bull; {sub.city || 'Branch'}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  Accountant: <span className="text-slate-600 dark:text-slate-300">{sub.accountantName || 'Branch Accountant'}</span> • Float: <span className="text-emerald-600 dark:text-emerald-400 font-mono">PKR {(sub.pettyCashFloat || 0).toLocaleString()}</span>
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onSwitchToCampusOperationalView(sub.id)}
                                className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                              >
                                <span>View Ledger</span>
                                <ExternalLink className="w-3 h-3 opacity-70" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Branches Table */}
            <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                    <span>{clientInfo.name} Subordinate Campuses</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                      Showing Strictly Own Subordinates ({myCampuses.length})
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Exclusively subordinate branches and accounting nodes operating under {clientInfo.name}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(true)}
                  className="px-3 py-1.5 rounded-xl aurora-sidebar-active hover:brightness-105 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                >
                  <Plus className="w-4 h-4" />
                  <span>Register Sub-Campus</span>
                </button>
              </div>

              <div className="rounded-xl border border-[#E8ECF4] dark:border-slate-800 table-screen-scroll">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] dark:bg-slate-950 text-slate-600 dark:text-slate-300 uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="p-3">Branch Name & Code</th>
                      <th className="p-3">Branch Type</th>
                      <th className="p-3">City</th>
                      <th className="p-3">Assigned Accountant</th>
                      <th className="p-3">Petty Cash Float</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9] dark:divide-slate-800 font-medium">
                    {myCampuses.map((campus) => (
                      <tr key={campus.id} className="hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                        <td className="p-3">
                          <div className="font-bold text-slate-900 dark:text-white">{campus.name}</div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{campus.code}</div>
                        </td>
                        <td className="p-3">
                          {campus.isMainCampus || !campus.parentCampusId ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 dark:bg-purple-950/50 text-purple-800 dark:text-purple-200 border border-purple-700/60">
                              Main Campus
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-200 border border-indigo-300">
                              Sub-Branch
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-slate-600 dark:text-slate-300">{campus.city || 'Punjab'}</td>
                        <td className="p-3 text-slate-600 dark:text-slate-300">{campus.accountantName || 'Designated Accountant'}</td>
                        <td className="p-3 font-mono font-bold text-slate-800 dark:text-slate-100">
                          PKR {(campus.pettyCashFloat || 0).toLocaleString()}
                        </td>
                        <td className="p-3">
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${
                              campus.status === 'active' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full ${
                                campus.status === 'active' ? 'bg-emerald-400' : 'bg-rose-400'
                              }`}
                            />
                            <span>{campus.status === 'active' ? 'Active' : 'Inactive'}</span>
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => handleOpenEditBranch(campus)}
                              className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-[10px] flex items-center gap-1 transition-colors cursor-pointer"
                              title={`Edit branch ${campus.name}`}
                            >
                              <Edit3 className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenDeleteBranch(campus)}
                              className="px-2 py-1 rounded bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 text-rose-700 dark:text-rose-300 font-bold text-[10px] border border-rose-200 dark:border-rose-800 flex items-center gap-1 transition-colors cursor-pointer"
                              title={`Delete branch ${campus.name}`}
                            >
                              <Trash2 className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                              <span>Delete</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onSwitchToCampusOperationalView(campus.id)}
                              className="px-2.5 py-1 rounded-lg bg-indigo-600/80 hover:bg-indigo-600 text-white font-bold text-[11px] transition-colors cursor-pointer"
                            >
                              Enter Ledger
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: Sub-Campus & Login Management */}
        {activeTab === 'sub_campuses' && (
          <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E8ECF4] dark:border-slate-800">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                  <FolderTree className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>{clientInfo.name} Subordinate Campuses & Staff Logins</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                    Strict Subordinate Isolation
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Manage subordinate branches reporting exclusively to {clientInfo.name}, configure branch login credentials, and assign permission scopes.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsCreateModalOpen(true)}
                className="px-4 py-2 rounded-xl aurora-sidebar-active hover:brightness-105 text-white font-bold text-xs flex items-center gap-2 transition-all cursor-pointer shadow-md"
              >
                <Plus className="w-4 h-4" />
                <span>Create New Sub-Campus</span>
              </button>
            </div>

            <div className="rounded-xl border border-[#E8ECF4] dark:border-slate-800 table-screen-scroll">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] dark:bg-slate-950 text-slate-600 dark:text-slate-300 uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="p-3">Campus Branch</th>
                    <th className="p-3">Login Username</th>
                    <th className="p-3">City</th>
                    <th className="p-3">Modules Permitted</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Security & Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] dark:divide-slate-800 font-medium">
                  {myCampuses.map((campus) => {
                    const assignedUser = users.find((u) => u.campusId === campus.id);
                    return (
                      <tr key={campus.id} className="hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                        <td className="p-3">
                          <div className="font-bold text-slate-900 dark:text-white">{campus.name}</div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Code: {campus.code}</div>
                        </td>
                        <td className="p-3">
                          <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800">
                            {assignedUser?.username || `${clientInfo.code.toLowerCase()}.${campus.code.toLowerCase()}`}
                          </span>
                        </td>
                        <td className="p-3 text-slate-600 dark:text-slate-300">{campus.city || 'Punjab'}</td>
                        <td className="p-3">
                          <span className="text-[11px] text-slate-600 dark:text-slate-300">
                            {(campus.allowedModules || ['dashboard', 'transaction', 'pettycash']).length} modules active
                          </span>
                        </td>
                        <td className="p-3">
                          <button
                            type="button"
                            onClick={() => handleToggleCampusStatus(campus)}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition-colors ${
                              campus.status === 'active'
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                            }`}
                            title="Click to toggle activation status"
                          >
                            {campus.status === 'active' ? 'Active (Click to Deactivate)' : 'Inactive (Click to Activate)'}
                          </button>
                        </td>
                        <td className="p-3 text-right">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => handleOpenEditBranch(campus)}
                              className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-[10px] flex items-center gap-1 cursor-pointer transition-colors"
                              title={`Edit branch ${campus.name}`}
                            >
                              <Edit3 className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenDeleteBranch(campus)}
                              className="px-2 py-1 rounded bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 text-rose-700 dark:text-rose-300 font-bold text-[10px] border border-rose-200 dark:border-rose-800 flex items-center gap-1 cursor-pointer transition-colors"
                              title={`Delete branch ${campus.name}`}
                            >
                              <Trash2 className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                              <span>Delete</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCampus(campus);
                                setResetPasswordInput('');
                              }}
                              className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                              title="Reset login password"
                            >
                              <KeyRound className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                              <span>Reset Pass</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onSwitchToCampusOperationalView(campus.id)}
                              className="px-2.5 py-1 rounded-lg aurora-sidebar-active hover:brightness-105 text-white text-[11px] font-bold cursor-pointer transition-colors"
                            >
                              Audit Branch
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Organization Staff & Selective Role Users Section */}
            <div className="pt-5 border-t border-[#E8ECF4] dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Organization Staff &amp; Selective Role Credentials ({myOrgStaffUsers.length})</span>
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Register Accountants, Cashiers, Fee/HR Officers, Sub-Campus Admins, or Read-Only Auditors with strict selective module access.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenStaffUserModal()}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-md"
                >
                  <Plus className="w-4 h-4" />
                  <span>Register Selective Role User</span>
                </button>
              </div>

              <div className="rounded-xl border border-[#E8ECF4] dark:border-slate-800 table-screen-scroll">
                <table className="w-full text-left text-xs min-w-[680px]">
                  <thead className="bg-[#F8FAFC] dark:bg-slate-950 text-slate-600 dark:text-slate-300 uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="p-3">Staff Member &amp; Username</th>
                      <th className="p-3">Selective Role</th>
                      <th className="p-3">Assigned Branch</th>
                      <th className="p-3">Permitted Modules</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9] dark:divide-slate-800">
                    {myOrgStaffUsers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-4 text-center text-slate-500 dark:text-slate-400">
                          No staff accounts registered yet. Click &ldquo;Register Selective Role User&rdquo; to create credentials.
                        </td>
                      </tr>
                    ) : (
                      myOrgStaffUsers.map((staff) => {
                        const camp = myCampuses.find((c) => c.id === staff.campusId);
                        const modCount = Array.isArray(staff.allowedModules)
                          ? staff.allowedModules.includes('all')
                            ? 'All Modules'
                            : `${staff.allowedModules.length} Modules`
                          : 'Default Modules';
                        const isReadOnly = Boolean(staff.readOnly || isUserReadOnlyRole(staff));
                        return (
                          <tr key={staff.id} className="hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                            <td className="p-3">
                              <div className="font-bold text-slate-900 dark:text-white">{staff.name}</div>
                              <div className="text-[11px] font-mono text-indigo-700 dark:text-indigo-300">
                                @{staff.username} · {staff.email}
                              </div>
                            </td>
                            <td className="p-3">
                              <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-bold text-[11px]">
                                {staff.role}
                              </span>
                              {isReadOnly && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[10px] font-bold">
                                  Read-Only
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-slate-600 dark:text-slate-300">
                              {camp ? `${camp.name} (${camp.code})` : staff.campusName || 'All Client Branches'}
                            </td>
                            <td className="p-3 font-mono text-slate-600 dark:text-slate-300">{modCount}</td>
                            <td className="p-3 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                {staff.id !== currentUser?.id && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const nextSt = staff.status === 'suspended' ? 'active' : 'suspended';
                                      await setGlobalUserStatusInCloud(staff, nextSt);
                                      updateUser?.(staff.id, { status: nextSt });
                                      showToast('success', `User @${staff.username} is now ${nextSt}.`);
                                    }}
                                    className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-[10px] cursor-pointer"
                                  >
                                    {staff.status === 'suspended' ? 'Enable' : 'Suspend'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleOpenStaffUserModal(staff)}
                                  className="px-2.5 py-1 rounded aurora-sidebar-active hover:brightness-105 text-white font-bold text-[10px] cursor-pointer"
                                >
                                  Edit Role / Pass
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: Report Access & Permission Matrix */}
        {activeTab === 'report_permissions' && (
          <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E8ECF4] dark:border-slate-800">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                  <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Sub-Campus Report Visibility & Permission Matrix</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Configure which permitted financial statements and ledger reports are accessible to each sub-campus.
                </p>
              </div>

              {/* Sub-campus selector */}
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 dark:text-slate-400 font-bold">Select Sub-Campus:</span>
                <select
                  value={selectedSubCampusForReports}
                  onChange={(e) => setSelectedSubCampusForReports(e.target.value)}
                  className="text-xs bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-1.5 text-slate-900 dark:text-white font-bold focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  {myCampuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Matrix Table */}
            <div className="rounded-xl border border-[#E8ECF4] dark:border-slate-800 table-screen-scroll">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] dark:bg-slate-950 text-slate-600 dark:text-slate-300 uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="p-3">Report Category</th>
                    <th className="p-3">Domain</th>
                    <th className="p-3">Platform Authority</th>
                    <th className="p-3">Sub-Campus Status</th>
                    <th className="p-3 text-right">Toggle Visibility</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] dark:divide-slate-800 font-medium">
                  {REPORT_CATEGORIES_REGISTRY.map((rep) => {
                    const isPlatformAllowed = clientAllowedReports.some((r) => r.id === rep.id);
                    const campusReports = campusMatrices[selectedSubCampusForReports]?.enabledReportIds || clientAllowedReports.map((r) => r.id);
                    const isCampusEnabled = isPlatformAllowed && campusReports.includes(rep.id);

                    return (
                      <tr key={rep.id} className="hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                        <td className="p-3">
                          <div className="font-bold text-slate-900 dark:text-white">{rep.name}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{rep.description}</div>
                        </td>
                        <td className="p-3 text-slate-600 dark:text-slate-300">{rep.category}</td>
                        <td className="p-3">
                          {isPlatformAllowed ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Permitted by Platform Owner</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-400">
                              <Lock className="w-3.5 h-3.5" />
                              <span>Restricted by Platform Owner</span>
                            </span>
                          )}
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                              isCampusEnabled
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {isCampusEnabled ? 'Visible in Campus Reports' : 'Hidden from Campus'}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <button
                            type="button"
                            disabled={!isPlatformAllowed}
                            onClick={() => handleToggleSubCampusReport(rep.id)}
                            className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                              !isPlatformAllowed
                                ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                                : isCampusEnabled
                                ? 'bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 text-rose-800 dark:text-rose-200'
                                : 'bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 text-emerald-800 dark:text-emerald-200'
                            }`}
                          >
                            {isCampusEnabled ? 'Revoke' : 'Grant'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: Subscription & Billing */}
        {activeTab === 'billing' && (
          <div className="space-y-6">
            {/* Billing Overview Card */}
            <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E8ECF4] dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-purple-600" />
                    <span>{clientInfo.name} — Subscription & Billing Profile</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Review your monthly subscription plan, campus quotas, outstanding balances, and invoice history.
                  </p>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-purple-50 dark:bg-purple-950/50 text-purple-700 border border-purple-200">
                  Plan: {clientInfo.tier} Network
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
                <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-bold uppercase">Included Campuses</div>
                  <div className="text-xl font-black text-slate-900 dark:text-white mt-1">
                    2 <span className="text-xs text-slate-500 dark:text-slate-400 font-normal">base campuses</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Extra: PKR 1,500/campus</div>
                </div>

                <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-bold uppercase">Total Campuses Registered</div>
                  <div className="text-xl font-black text-slate-900 dark:text-white mt-1">
                    {myCampuses.length}{' '}
                    <span className="text-xs text-indigo-600 dark:text-indigo-400 font-bold">
                      ({Math.max(0, myCampuses.length - 2)} additional)
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Cap: {clientInfo.maxCampuses} allowed</div>
                </div>

                <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-bold uppercase">Latest Billed Amount</div>
                  <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
                    PKR {(billingSummary.latestInvoice?.grandTotal || 0).toLocaleString()}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Period: {billingSummary.latestInvoice?.billingMonth} {billingSummary.latestInvoice?.billingYear}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-bold uppercase">Outstanding Balance</div>
                  <div className="text-xl font-black text-amber-700 dark:text-amber-300 mt-1">
                    PKR {billingSummary.outstandingBalance.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-amber-600 font-medium mt-1">
                    Due: {billingSummary.latestInvoice?.dueDate || '25th of month'}
                  </div>
                </div>
              </div>
            </div>

            {/* Invoices History Table */}
            <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-4">
              <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
                Monthly Subscription Invoice History
              </h4>

              <div className="rounded-xl border border-[#E8ECF4] dark:border-slate-800 table-screen-scroll">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] dark:bg-slate-950 text-slate-600 dark:text-slate-300 uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="p-3">Invoice #</th>
                      <th className="p-3">Billing Period</th>
                      <th className="p-3">Campuses Billed</th>
                      <th className="p-3">Grand Total</th>
                      <th className="p-3">Paid Amount</th>
                      <th className="p-3">Remaining Balance</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 text-right">View & Print</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9] dark:divide-slate-800 font-medium">
                    {billingSummary.invoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                        <td className="p-3 font-mono font-bold text-indigo-700 dark:text-indigo-300">{inv.invoiceNo}</td>
                        <td className="p-3 text-slate-800 dark:text-slate-100">
                          {inv.billingMonth} {inv.billingYear}
                        </td>
                        <td className="p-3 text-slate-600 dark:text-slate-300">
                          {inv.totalRegisteredCampuses} branches ({inv.includedCampuses} incl. + {inv.additionalCampusesCount} addl.)
                        </td>
                        <td className="p-3 font-mono font-bold text-slate-900 dark:text-white">
                          PKR {inv.grandTotal.toLocaleString()}
                        </td>
                        <td className="p-3 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          PKR {inv.amountPaid.toLocaleString()}
                        </td>
                        <td className="p-3 font-mono font-bold text-amber-700 dark:text-amber-300">
                          PKR {inv.remainingBalance.toLocaleString()}
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              inv.status === 'Paid'
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                : inv.status === 'Partially Paid'
                                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                                : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                            }`}
                          >
                            {inv.status}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <button
                            type="button"
                            onClick={() => setInspectInvoice(inv)}
                            className="px-2.5 py-1 rounded-lg aurora-sidebar-active hover:brightness-105 text-white font-bold text-[11px] flex items-center gap-1 ml-auto cursor-pointer"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Invoice Slip</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: Consolidated Financial Reports */}
        {activeTab === 'consolidated_reports' && (
          <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-5">
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                <PieChart className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>{clientInfo.name} — Consolidated Financial Summary</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Consolidated ledger postings across your authorized branches exclusively.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800">
                <div className="text-xs text-slate-500 dark:text-slate-400 font-bold">Total Vouchers Logged</div>
                <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">{clientTransactions.length}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Across all authorized sub-campuses</div>
              </div>

              <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800">
                <div className="text-xs text-slate-500 dark:text-slate-400 font-bold">Total Ledger Debit Volume</div>
                <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
                  PKR {clientTransactions.reduce((sum, tx) => sum + (tx.totalDebit || 0), 0).toLocaleString()}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Mathematical double-entry verified</div>
              </div>

              <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800">
                <div className="text-xs text-slate-500 dark:text-slate-400 font-bold">Active Imprest Safe Cash</div>
                <div className="text-2xl font-black text-purple-600 mt-1">
                  PKR {myCampuses.reduce((sum, c) => sum + (c.currentPettyCash || 0), 0).toLocaleString()}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Combined petty cash floats</div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* CREATE SUB-CAMPUS MODAL */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/35 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E8ECF4] dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">Create New Sub-Campus Branch</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Client: {clientInfo.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Parent Organization & Main Campus indicator */}
            <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/50 border border-purple-200 text-xs text-purple-800 dark:text-purple-200 flex items-center justify-between">
              <div>
                <span className="font-bold block text-slate-900 dark:text-white">Hierarchical Subordination</span>
                <span className="text-[11px] text-slate-600 dark:text-slate-300">
                  Client: <strong className="text-purple-700">{clientInfo.name}</strong> &rarr; Main HQ: <strong className="text-purple-700">{mainCampus?.name} ({mainCampus?.code})</strong>
                </span>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 dark:text-purple-200 border border-purple-700 uppercase">
                Sub-Campus Node
              </span>
            </div>

            <form onSubmit={handleCreateSubCampus} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Unique Branch Code
                  </label>
                  <input
                    type="text"
                    value={newBranchCode}
                    onChange={(e) => setNewBranchCode(e.target.value.toUpperCase())}
                    placeholder="e.g. C4 or KHIALI2"
                    className="w-full text-xs font-mono font-bold bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                    required
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Campus Name
                  </label>
                  <input
                    type="text"
                    value={newBranchName}
                    onChange={(e) => setNewBranchName(e.target.value)}
                    placeholder="e.g. Aplus Campus 4"
                    className="w-full text-xs bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    City Location
                  </label>
                  <input
                    type="text"
                    value={newBranchCity}
                    onChange={(e) => setNewBranchCity(e.target.value)}
                    placeholder="e.g. Gujranwala"
                    className="w-full text-xs bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Accountant Full Name
                  </label>
                  <input
                    type="text"
                    value={newBranchAccountant}
                    onChange={(e) => setNewBranchAccountant(e.target.value)}
                    placeholder="e.g. M. Tariq"
                    className="w-full text-xs bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Petty Cash Float (PKR)
                  </label>
                  <input
                    type="number"
                    value={newBranchFloat}
                    onChange={(e) => setNewBranchFloat(Number(e.target.value))}
                    className="w-full text-xs font-mono bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Initial Login Password
                  </label>
                  <input
                    type="text"
                    value={newBranchPassword}
                    onChange={(e) => setNewBranchPassword(e.target.value)}
                    placeholder="Auto-generated if blank"
                    className="w-full text-xs font-mono bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl aurora-sidebar-active hover:brightness-105 text-white text-xs font-bold shadow-md cursor-pointer"
                >
                  Create Sub-Campus & Credentials
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* REGISTER PRIMARY MAIN CAMPUS MODAL */}
      {isRegisterMainModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/35 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-purple-700/80 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E8ECF4] dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-600/20 text-purple-700 border border-purple-200 flex items-center justify-center">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">Register Organization Main Campus</h4>
                  <p className="text-[11px] text-purple-700">Client: {clientInfo.name} ({clientInfo.code})</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsRegisterMainModalOpen(false)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/50 border border-purple-200 text-xs text-purple-800 dark:text-purple-200">
              🏛️ <strong>Headquarters Ledger Root:</strong> This Main Campus serves as your institution's primary headquarters. All subsequent sub-campuses will report directly under this Main Campus.
            </div>

            <form onSubmit={handleRegisterMainCampusSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Main Campus Code <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={mainCampusCodeInput}
                    onChange={(e) => setMainCampusCodeInput(e.target.value.toUpperCase())}
                    placeholder="e.g. MAIN or HO"
                    className="w-full text-xs font-mono font-bold uppercase bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                    required
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Main Campus Name <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={mainCampusNameInput}
                    onChange={(e) => setMainCampusNameInput(e.target.value)}
                    placeholder="e.g. Apex Main Campus"
                    className="w-full text-xs bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    City Location
                  </label>
                  <input
                    type="text"
                    value={mainCampusCityInput}
                    onChange={(e) => setMainCampusCityInput(e.target.value)}
                    placeholder="e.g. Lahore / Gujranwala"
                    className="w-full text-xs bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Head Campus Admin / Accountant
                  </label>
                  <input
                    type="text"
                    value={mainCampusAccountantInput}
                    onChange={(e) => setMainCampusAccountantInput(e.target.value)}
                    placeholder="e.g. Principal / Lead Accountant"
                    className="w-full text-xs bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Imprest Safe Cash Float (PKR)
                </label>
                <input
                  type="number"
                  value={mainCampusFloatInput}
                  onChange={(e) => setMainCampusFloatInput(e.target.value)}
                  placeholder="50000"
                  className="w-full text-xs font-mono bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsRegisterMainModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-xs font-bold shadow-md cursor-pointer flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Confirm & Register Main Campus</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PASSWORD RESET MODAL */}
      {editingCampus && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/35 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E8ECF4] dark:border-slate-800">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Reset Login Password for {editingCampus.name}
              </h4>
              <button
                type="button"
                onClick={() => setEditingCampus(null)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePerformPasswordReset} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  New Password
                </label>
                <input
                  type="password"
                  value={resetPasswordInput}
                  onChange={(e) => setResetPasswordInput(e.target.value)}
                  placeholder="Enter new password (min 5 chars)..."
                  className="w-full text-xs font-mono bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingCampus(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isResetting}
                  className="px-5 py-2 rounded-xl aurora-sidebar-active hover:brightness-105 text-white text-xs font-bold cursor-pointer"
                >
                  Update Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* INVOICE DETAIL & PRINT SLIP MODAL */}
      {inspectInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/35 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white rounded-3xl max-w-2xl w-full p-8 shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <span className="text-[11px] font-mono font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">
                  Official Subscription Invoice
                </span>
                <h3 className="text-xl font-black text-slate-900 dark:text-white">{inspectInvoice.invoiceNo}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Client: {inspectInvoice.clientName} ({inspectInvoice.clientCode})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectInvoice(null)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Billing Period</span>
                <span className="font-bold">{inspectInvoice.billingMonth} {inspectInvoice.billingYear}</span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Due Date</span>
                <span className="font-bold text-amber-700 dark:text-amber-300">{inspectInvoice.dueDate}</span>
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-xl table-screen-scroll-compact text-xs">
              <table className="w-full text-left">
                <thead className="bg-slate-100 dark:bg-slate-800 font-bold uppercase text-[10px] text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="p-3">Description</th>
                    <th className="p-3 text-right">Qty</th>
                    <th className="p-3 text-right">Unit Price</th>
                    <th className="p-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {inspectInvoice.lineItems.map((item) => (
                    <tr key={item.id}>
                      <td className="p-3 font-medium">{item.description}</td>
                      <td className="p-3 text-right font-mono">{item.quantity}</td>
                      <td className="p-3 text-right font-mono">PKR {item.unitPrice.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono font-bold">PKR {item.total.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/70 p-4 rounded-xl space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Subtotal:</span>
                <span className="font-mono">PKR {inspectInvoice.subtotal.toLocaleString()}</span>
              </div>
              {inspectInvoice.discountAmount > 0 && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-bold">
                  <span>Discount:</span>
                  <span className="font-mono">- PKR {inspectInvoice.discountAmount.toLocaleString()}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-black text-slate-900 dark:text-white pt-2 border-t border-slate-200 dark:border-slate-800">
                <span>Grand Total:</span>
                <span className="font-mono">PKR {inspectInvoice.grandTotal.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-emerald-700 dark:text-emerald-300 font-bold">
                <span>Amount Paid:</span>
                <span className="font-mono">PKR {inspectInvoice.amountPaid.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-amber-700 dark:text-amber-300 font-bold">
                <span>Remaining Balance:</span>
                <span className="font-mono">PKR {inspectInvoice.remainingBalance.toLocaleString()}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 rounded-xl aurora-btn-primary text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Print Invoice</span>
              </button>
              <button
                type="button"
                onClick={() => setInspectInvoice(null)}
                className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT BRANCH DETAILS MODAL */}
      {branchToEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/35 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E8ECF4] dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Edit3 className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Edit Branch: {branchToEdit.name}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setBranchToEdit(null)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditBranch} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Branch Name
                  </label>
                  <input
                    type="text"
                    value={editBranchName}
                    onChange={(e) => setEditBranchName(e.target.value)}
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Unique Branch Code
                  </label>
                  <input
                    type="text"
                    value={editBranchCode}
                    onChange={(e) => setEditBranchCode(e.target.value.toUpperCase())}
                    className="w-full font-mono uppercase bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    City / Location
                  </label>
                  <input
                    type="text"
                    value={editBranchCity}
                    onChange={(e) => setEditBranchCity(e.target.value)}
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Assigned Accountant
                  </label>
                  <input
                    type="text"
                    value={editBranchAccountant}
                    onChange={(e) => setEditBranchAccountant(e.target.value)}
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Petty Cash Float (PKR)
                  </label>
                  <input
                    type="number"
                    value={editBranchFloat}
                    onChange={(e) => setEditBranchFloat(Number(e.target.value))}
                    className="w-full font-mono bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Branch Status
                  </label>
                  <select
                    value={editBranchStatus}
                    onChange={(e) => setEditBranchStatus(e.target.value as any)}
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white outline-none focus:border-indigo-500 cursor-pointer"
                  >
                    <option value="active">Active (Operational)</option>
                    <option value="inactive">Inactive (Suspended)</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E8ECF4] dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setBranchToEdit(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl aurora-sidebar-active hover:brightness-105 text-white font-bold cursor-pointer"
                >
                  Save Branch Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE BRANCH CONFIRMATION MODAL */}
      {branchToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/35 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/30 flex items-center justify-center shrink-0">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Delete Campus Branch
                  </h4>
                  <p className="text-xs text-rose-700 dark:text-rose-300 font-bold mt-0.5">
                    {branchToDelete.name} ({branchToDelete.code})
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Are you sure you want to delete this campus branch from your organization?
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBranchToDelete(null)}
                aria-label="Close modal"
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800 text-xs space-y-2">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span>Imprest Cash Float:</span>
                <strong className="text-emerald-600 dark:text-emerald-400 font-mono">
                  PKR {(branchToDelete.pettyCashFloat || 0).toLocaleString()}
                </strong>
              </div>
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span>Location:</span>
                <strong className="text-slate-900 dark:text-white">{branchToDelete.city || 'Punjab'}</strong>
              </div>
              <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-900 text-indigo-700 dark:text-indigo-300 text-[10px]">
                🛡️ <strong>Safety Guarantee:</strong> This record will be safely moved to the <strong>Global Recycle Bin</strong> for recovery if needed.
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E8ECF4] dark:border-slate-800">
              <button
                type="button"
                onClick={() => setBranchToDelete(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteBranch}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Confirm & Delete Branch</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BUILD & CUSTOMIZE ORGANIZATION CLIENT NAME MODAL */}
      {isEditOrgModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/35 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-indigo-300 text-slate-900 dark:text-white rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-5 animate-in zoom-in-95">
            <div className="flex items-start justify-between pb-3 border-b border-[#E8ECF4] dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-purple-600 flex items-center justify-center text-white shadow-md">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    Build & Customize Organization Name
                  </h3>
                  <p className="text-xs text-indigo-700 dark:text-indigo-300">
                    Level 2 Client Super Admin & Institution Branding
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsEditOrgModalOpen(false)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveOrganizationProfile} className="space-y-4 text-xs">
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Organization Client Name <span className="text-rose-600 dark:text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={orgNameInput}
                  onChange={(e) => setOrgNameInput(e.target.value)}
                  placeholder="e.g. Aplus School System / Apex Grammar Academy"
                  className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-indigo-300 rounded-xl px-3.5 py-2.5 text-slate-900 dark:text-white font-bold text-sm focus:outline-none focus:border-purple-400 focus:ring-1 focus:ring-purple-400"
                  required
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  This Organization Client Name appears prominently at the very top of your portal, top bars, and vouchers.
                </p>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Organization Custom Logo (URL or Image Upload)
                </label>
                <div className="flex items-center gap-3">
                  <div className="w-14 h-14 rounded-2xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 flex items-center justify-center overflow-hidden shrink-0">
                    {orgLogoInput ? (
                      <img src={orgLogoInput} alt="Preview" className="w-full h-full object-contain p-1 bg-white dark:bg-slate-900" />
                    ) : (
                      <Building2 className="w-6 h-6 text-slate-500 dark:text-slate-400" />
                    )}
                  </div>
                  <div className="flex-1 space-y-1.5">
                    <input
                      type="text"
                      value={orgLogoInput}
                      onChange={(e) => setOrgLogoInput(e.target.value)}
                      placeholder="https://example.com/logo.png or upload image below"
                      className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-1.5 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-indigo-500"
                    />
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 border border-indigo-700 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold cursor-pointer">
                        <span>Upload Logo File</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              const reader = new FileReader();
                              reader.onload = () => {
                                if (typeof reader.result === 'string') {
                                  setOrgLogoInput(reader.result);
                                }
                              };
                              reader.readAsDataURL(file);
                            }
                          }}
                        />
                      </label>
                      {orgLogoInput && (
                        <button
                          type="button"
                          onClick={() => setOrgLogoInput('')}
                          className="text-[11px] text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 underline cursor-pointer"
                        >
                          Remove Logo
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  This custom logo will replace the generic site icons across your portal header, top bars, and subordinate dashboards.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Organization Code <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={orgCodeInput}
                    onChange={(e) => setOrgCodeInput(e.target.value.toUpperCase())}
                    placeholder="e.g. APLUS"
                    className="w-full font-mono uppercase bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Contact Person
                  </label>
                  <input
                    type="text"
                    value={orgContactInput}
                    onChange={(e) => setOrgContactInput(e.target.value)}
                    placeholder="e.g. Managing Director"
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Contact Phone
                  </label>
                  <input
                    type="text"
                    value={orgPhoneInput}
                    onChange={(e) => setOrgPhoneInput(e.target.value)}
                    placeholder="+92 300 1234567"
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    Official Email
                  </label>
                  <input
                    type="email"
                    value={orgEmailInput}
                    onChange={(e) => setOrgEmailInput(e.target.value)}
                    placeholder="admin@school.edu.pk"
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-[11px] text-indigo-800 dark:text-indigo-200">
                🛡️ <strong>Subordinate Campus Isolation:</strong> Updating your organization client name strictly maintains data boundaries. Only your own subordinate branches report under this identity.
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E8ECF4] dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsEditOrgModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white text-xs font-bold transition-all shadow-md cursor-pointer"
                >
                  Save & Apply Organization Name
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Selective Role Staff Registration / Edit Modal */}
      {isStaffUserModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/35 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-3xl shadow-2xl max-w-2xl w-full p-6 text-slate-900 dark:text-white max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E8ECF4] dark:border-slate-800">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  {editingStaffUser ? 'Edit Staff Selective Role & Credentials' : 'Register Selective Role User Credentials'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Credentials are registered in Firebase Authentication &amp; Cloud Firestore with strict selective access.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsStaffUserModalOpen(false)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveStaffUser} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 dark:text-slate-300 font-bold mb-1">Full Name *</label>
                  <input
                    type="text"
                    value={staffNameInput}
                    onChange={(e) => setStaffNameInput(e.target.value)}
                    placeholder="e.g. Bilal Ahmed"
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                    required
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-300 font-bold mb-1">Login Username *</label>
                  <input
                    type="text"
                    value={staffUsernameInput}
                    onChange={(e) => setStaffUsernameInput(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                    placeholder="e.g. bilal.cashier"
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-300 font-bold mb-1">Email Address</label>
                  <input
                    type="email"
                    value={staffEmailInput}
                    onChange={(e) => setStaffEmailInput(e.target.value)}
                    placeholder={`Auto: ${staffUsernameInput || 'user'}@${clientInfo.code.toLowerCase()}.edu.pk`}
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-300 font-bold mb-1">
                    Password {editingStaffUser ? '(Blank = unchanged)' : '(Min 6 chars) *'}
                  </label>
                  <input
                    type="text"
                    value={staffPasswordInput}
                    onChange={(e) => setStaffPasswordInput(e.target.value)}
                    placeholder={editingStaffUser ? 'Leave blank to keep existing' : 'Min 6 characters'}
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white font-mono"
                    required={!editingStaffUser}
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-300 font-bold mb-1">Authority Tier</label>
                  <select
                    value={staffLevelInput}
                    onChange={(e) => {
                      const nextLvl = e.target.value as any;
                      setStaffLevelInput(nextLvl);
                      const nextRole = nextLvl === 'level_3_main_campus_admin' || nextLvl === 'level_4_sub_campus_admin' ? 'Principal' : staffRoleInput;
                      setStaffRoleInput(nextRole);
                      applyStaffRolePreset(nextLvl, nextRole);
                    }}
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white font-bold"
                  >
                    <option value="level_5_departmental_staff">Level 5 — Departmental Staff</option>
                    <option value="level_4_sub_campus_admin">Level 4 — Sub-Campus Admin</option>
                    <option value="level_3_main_campus_admin">Level 3 — Main Campus Admin</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-300 font-bold mb-1">Selective Role</label>
                  <select
                    value={staffRoleInput}
                    onChange={(e) => {
                      const nextRole = e.target.value;
                      setStaffRoleInput(nextRole);
                      applyStaffRolePreset(staffLevelInput, nextRole);
                    }}
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="Accountant">Campus Accountant</option>
                    <option value="Cashier">Petty Cashier</option>
                    <option value="Fee Manager">Fee Manager</option>
                    <option value="HR Manager">HR Manager</option>
                    <option value="Principal">Campus Principal</option>
                    <option value="Auditor">Internal Auditor (Read-Only)</option>
                    <option value="Viewer">Read-Only Viewer</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-slate-600 dark:text-slate-300 font-bold mb-1">Assigned Campus Branch</label>
                  <select
                    value={staffCampusIdInput}
                    onChange={(e) => setStaffCampusIdInput(e.target.value)}
                    className="w-full bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  >
                    {myCampuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 border border-indigo-200 dark:border-indigo-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-indigo-700 dark:text-indigo-300">
                    Permitted Modules ({staffAllowedModules.length} / {SYSTEM_SELECTIVE_MODULE_LIST.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => applyStaffRolePreset(staffLevelInput, staffRoleInput)}
                    className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] text-slate-800 dark:text-slate-100 font-bold cursor-pointer"
                  >
                    Reset to Role Default
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                  {SYSTEM_SELECTIVE_MODULE_LIST.map((mod) => {
                    const checked = staffAllowedModules.includes(mod.id);
                    return (
                      <label
                        key={mod.id}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer ${
                          checked
                            ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-700 text-slate-900 dark:text-white'
                            : 'bg-white dark:bg-slate-900 border-[#E8ECF4] dark:border-slate-800 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setStaffAllowedModules((prev) =>
                              prev.includes(mod.id)
                                ? prev.filter((id) => id !== mod.id)
                                : [...prev, mod.id]
                            )
                          }
                          className="accent-indigo-500"
                        />
                        <span className="truncate">{mod.label}</span>
                      </label>
                    );
                  })}
                </div>
                <label className="flex items-center justify-between pt-1 cursor-pointer">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Read-Only Mode (Blocks Posting/Edits/Deletions)</span>
                  <input
                    type="checkbox"
                    checked={staffReadOnly}
                    onChange={(e) => setStaffReadOnly(e.target.checked)}
                    className="accent-amber-500"
                  />
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E8ECF4] dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsStaffUserModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingStaffUser}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold cursor-pointer"
                >
                  {isSavingStaffUser
                    ? 'Registering...'
                    : editingStaffUser
                    ? 'Save & Sync Changes'
                    : 'Register Credentials'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Deployment Readiness Modal */}
      {showDeploymentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/35 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="max-w-4xl w-full max-h-[92vh] overflow-y-auto">
            <DeploymentReadinessHub
              onClose={() => setShowDeploymentModal(false)}
              onNavigateToCampusOperations={
                mainCampus
                  ? () => {
                      setShowDeploymentModal(false);
                      onSwitchToCampusOperationalView(mainCampus.id);
                    }
                  : undefined
              }
            />
          </div>
        </div>
      )}
    </div>
  );
};
