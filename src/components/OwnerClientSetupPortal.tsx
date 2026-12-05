import React, { useState, useEffect } from 'react';
import {
  KeyRound,
  Building2,
  Eye,
  EyeOff,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  School,
  Sparkles,
} from 'lucide-react';
import { useAccounting } from '../core/aplusEngine';
import {
  provisionInitialPlatformOwner,
  checkPlatformOwnerStatus,
  resetAllUsersAndOwner,
  getVerifiedProfile,
} from '../services/secureAuthentication';
import {
  getStoredSchoolClients,
  saveStoredSchoolClients,
  syncSchoolClientsToCloud,
  DEFAULT_CLIENT_MODULES,
  SchoolClientOrganization,
} from '../services/platformSiteAdminService';
import { provisionGlobalUserAccount } from '../services/globalUserSyncService';
import { ThemeToggleButton } from '../context/ThemeContext';
import { pushBrowserPath } from '../utils/appRoutes';

interface OwnerClientSetupPortalProps {
  onExitToLogin?: () => void;
}

export const OwnerClientSetupPortal: React.FC<OwnerClientSetupPortalProps> = ({
  onExitToLogin,
}) => {
  const { addUser, loginAsUser, addCampus } = useAccounting();

  const [setupMode, setSetupMode] = useState<'platform_owner' | 'client_owner'>('platform_owner');

  // Platform Owner Setup State
  const [isOwnerAlreadyRegistered, setIsOwnerAlreadyRegistered] = useState(false);
  const [ownerEmailMasked, setOwnerEmailMasked] = useState<string | null>(null);
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [confirmOwnerPassword, setConfirmOwnerPassword] = useState('');
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [showOwnerPassword, setShowOwnerPassword] = useState(false);
  const [showConfirmOwnerPassword, setShowConfirmOwnerPassword] = useState(false);
  const [showOwnerSecret, setShowOwnerSecret] = useState(false);
  const [isSettingUpOwner, setIsSettingUpOwner] = useState(false);
  const [isResettingScratch, setIsResettingScratch] = useState(false);
  const [isResetScratchConfirmOpen, setIsResetScratchConfirmOpen] = useState(false);

  // Client Owner Setup State
  const [clientName, setClientName] = useState('');
  const [clientCode, setClientCode] = useState('');
  const [clientTier, setClientTier] = useState<'Starter' | 'Professional' | 'Enterprise'>('Enterprise');
  const [clientOwnerName, setClientOwnerName] = useState('');
  const [clientOwnerEmail, setClientOwnerEmail] = useState('');
  const [clientOwnerPassword, setClientOwnerPassword] = useState('');
  const [mainCampusName, setMainCampusName] = useState('');
  const [mainCampusCode, setMainCampusCode] = useState('');
  const [mainCampusCity, setMainCampusCity] = useState('');
  const [showClientPassword, setShowClientPassword] = useState(false);
  const [isSavingClient, setIsSavingClient] = useState(false);

  // Status feedback
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null);

  useEffect(() => {
    checkPlatformOwnerStatus()
      .then((status) => {
        setIsOwnerAlreadyRegistered(Boolean(status?.initialized));
        setOwnerEmailMasked(status?.ownerEmailMasked || null);
      })
      .catch(() => {});
  }, []);

  const handleBackToLogin = () => {
    pushBrowserPath('/login');
    if (onExitToLogin) {
      onExitToLogin();
    } else {
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const handlePlatformOwnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusError(null);
    setStatusSuccess(null);

    if (!ownerEmail || !ownerEmail.includes('@')) {
      setStatusError('Please provide a valid owner email address.');
      return;
    }
    if (ownerPassword.length < 8) {
      setStatusError('Master password must be at least 8 characters.');
      return;
    }
    if (ownerPassword !== confirmOwnerPassword) {
      setStatusError('Master password and confirmation do not match.');
      return;
    }

    setIsSettingUpOwner(true);
    try {
      const profile = await provisionInitialPlatformOwner(
        ownerEmail.trim(),
        ownerPassword,
        ownerName.trim() || 'Platform Super Admin (Site Owner)',
        bootstrapSecret || undefined
      );
      setIsOwnerAlreadyRegistered(true);
      setStatusSuccess(`Platform Owner account initialized for ${profile.email}. Entering workspace...`);

      const normalizedOwnerEmail = ownerEmail.trim().toLowerCase();
      const ownerUserObj = {
        id: profile.id,
        uid: profile.uid,
        username: profile.username || normalizedOwnerEmail.split('@')[0] || 'owner',
        name: profile.name || ownerName || 'Platform Super Admin (Site Owner)',
        email: profile.email || normalizedOwnerEmail,
        role: profile.role || 'level_1_platform_super_admin',
        permissionLevel: 'level_1_platform_super_admin',
        isSuperAdmin: true,
        status: 'active',
        clientId: null,
        campusId: null,
        permittedCampusIds: ['all'],
        delegatedSubCampusIds: [],
        allowedModules: ['all'],
      };
      if (addUser) addUser(ownerUserObj);
      if (loginAsUser) {
        pushBrowserPath('/platform-admin');
        (loginAsUser as any)(ownerUserObj.id, true, ownerUserObj);
      }
    } catch (err: any) {
      setStatusError(err?.message || 'Platform Owner setup failed.');
    } finally {
      setIsSettingUpOwner(false);
    }
  };

  const confirmResetFromScratch = async () => {
    setIsResettingScratch(true);
    setStatusError(null);
    try {
      await resetAllUsersAndOwner();
      setIsResetScratchConfirmOpen(false);
      setIsOwnerAlreadyRegistered(false);
      setStatusSuccess('Previous local and owner registration cleared. Ready for clean initialization.');
      setOwnerEmail('');
      setOwnerPassword('');
      setConfirmOwnerPassword('');
      setOwnerName('');
      setBootstrapSecret('');
    } catch (err: any) {
      setStatusError(err?.message || 'Could not reset owner accounts.');
      setIsResetScratchConfirmOpen(false);
    } finally {
      setIsResettingScratch(false);
    }
  };

  const handleClientOwnerSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusError(null);
    setStatusSuccess(null);

    const verified = getVerifiedProfile();
    const cleanOrgName = clientName.trim();
    const cleanOrgCode = clientCode.trim().toUpperCase();
    const cleanOwnerEmail = clientOwnerEmail.trim().toLowerCase();
    const cleanOwnerName = clientOwnerName.trim();
    const cleanCampusName = mainCampusName.trim() || `${cleanOrgName} — Main Campus`;
    const cleanCampusCode = (mainCampusCode.trim() || `${cleanOrgCode}-HQ`).toUpperCase();

    if (!cleanOrgName || !cleanOrgCode) {
      setStatusError('Organization Name and Organization Code are required.');
      return;
    }
    if (!cleanOwnerEmail || !cleanOwnerEmail.includes('@')) {
      setStatusError('Please provide a valid Client Owner email address.');
      return;
    }
    if (clientOwnerPassword.length < 8) {
      setStatusError('Client Owner password must be at least 8 characters.');
      return;
    }

    const existingClients = getStoredSchoolClients();
    if (existingClients.some((c) => c.code.toUpperCase() === cleanOrgCode)) {
      setStatusError(`Client code "${cleanOrgCode}" is already registered.`);
      return;
    }

    setIsSavingClient(true);
    try {
      const clientId = `client-${cleanOrgCode.toLowerCase().replace(/[^a-z0-9]/g, '')}-${Date.now().toString(36)}`;
      const mainCampusId = `campus-${cleanOrgCode.toLowerCase().replace(/[^a-z0-9]/g, '')}-main-${Date.now().toString(36)}`;

      const newClient: SchoolClientOrganization = {
        id: clientId,
        name: cleanOrgName,
        code: cleanOrgCode,
        tier: clientTier,
        status: 'active',
        contactPerson: cleanOwnerName || `${cleanOrgName} Director`,
        contactEmail: cleanOwnerEmail,
        contactPhone: '',
        mainCampusId,
        maxCampuses: clientTier === 'Enterprise' ? 25 : clientTier === 'Professional' ? 10 : 5,
        maxUsers: clientTier === 'Enterprise' ? 100 : clientTier === 'Professional' ? 40 : 15,
        billingRenewalDate: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
        enabledModules: DEFAULT_CLIENT_MODULES,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const nextClients = [...existingClients, newClient];
      saveStoredSchoolClients(nextClients);
      await syncSchoolClientsToCloud(nextClients).catch(() => {});

      if (addCampus) {
        addCampus({
          id: mainCampusId,
          code: cleanCampusCode,
          name: cleanCampusName,
          city: mainCampusCity.trim() || 'Head Office',
          address: '',
          phone: '',
          email: cleanOwnerEmail,
          accountantName: cleanOwnerName || 'Organization Owner',
          pettyCashFloat: 50000,
          currentPettyCash: 50000,
          clientId,
          isMainCampus: true,
        } as any);
      }

      const username = cleanOwnerEmail.split('@')[0] || `${cleanOrgCode.toLowerCase()}_owner`;
      const provRes = await provisionGlobalUserAccount({
        id: `user-owner-${Date.now()}`,
        username,
        name: cleanOwnerName || `${cleanOrgName} Owner`,
        email: cleanOwnerEmail,
        password: clientOwnerPassword,
        role: 'level_2_client_super_admin',
        permissionLevel: 'level_2_client_super_admin',
        isSuperAdmin: false,
        clientId,
        campusId: mainCampusId,
        campusName: cleanCampusName,
        permittedCampusIds: ['all'],
        allowedModules: DEFAULT_CLIENT_MODULES,
        status: 'active',
      });

      if (addUser) {
        addUser({
          id: provRes?.userRecord?.id || `user-owner-${Date.now()}`,
          username,
          name: cleanOwnerName || `${cleanOrgName} Owner`,
          email: cleanOwnerEmail,
          role: 'level_2_client_super_admin',
          permissionLevel: 'level_2_client_super_admin',
          clientId,
          campusId: mainCampusId,
          permittedCampusIds: ['all'],
          allowedModules: DEFAULT_CLIENT_MODULES,
          status: 'active',
        });
      }

      window.dispatchEvent(new Event('aplus-clients-updated'));
      setStatusSuccess(
        `Client Organization "${cleanOrgName}" (${cleanOrgCode}) and Owner account (${cleanOwnerEmail}) initialized${
          verified ? '.' : '. You can now sign in with the new owner credentials.'
        }`
      );
      setClientName('');
      setClientCode('');
      setClientOwnerName('');
      setClientOwnerEmail('');
      setClientOwnerPassword('');
      setMainCampusName('');
      setMainCampusCode('');
      setMainCampusCity('');
    } catch (err: any) {
      setStatusError(err?.message || 'Could not initialize client owner account.');
    } finally {
      setIsSavingClient(false);
    }
  };

  return (
    <div className="min-h-screen aurora-page-bg text-slate-800 dark:text-slate-100 flex flex-col justify-between selection:bg-indigo-600 selection:text-white no-scrollbar">
      {/* Private Setup Header */}
      <header className="border-b border-[#E8ECF4] dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl aurora-sidebar-active flex items-center justify-center text-white shrink-0">
            <School className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
              Accord Ledger — Owner &amp; Client Setup
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Private Administrative Provisioning Console
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <ThemeToggleButton />
          <button
            type="button"
            onClick={handleBackToLogin}
            className="px-3.5 py-2 rounded-xl bg-[#F8FAFC] dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-[#E2E8F0] dark:border-slate-700 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Sign In Portal</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-xl aurora-modal-enter">
          <div className="aurora-card p-6 sm:p-8 space-y-6">
            {/* Mode Switcher Tabs */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E8ECF4] dark:border-slate-800">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
                  {setupMode === 'platform_owner'
                    ? 'Accord Ledger — Platform Owner Setup'
                    : 'Organization & Client Owner Onboarding'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {setupMode === 'platform_owner'
                    ? 'Initialize or update Level 1 Platform Super Admin credentials.'
                    : 'Provision a new client organization, main campus branch, and Level 2 owner account.'}
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSetupMode('platform_owner');
                    setStatusError(null);
                    setStatusSuccess(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                    setupMode === 'platform_owner'
                      ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Platform Owner</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSetupMode('client_owner');
                    setStatusError(null);
                    setStatusSuccess(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                    setupMode === 'client_owner'
                      ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5" />
                  <span>Client Setup</span>
                </button>
              </div>
            </div>

            {statusError && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <span>{statusError}</span>
              </div>
            )}

            {statusSuccess && (
              <div
                role="status"
                className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>{statusSuccess}</span>
              </div>
            )}

            {setupMode === 'platform_owner' ? (
              <form onSubmit={handlePlatformOwnerSubmit} className="space-y-3.5 text-xs">
                <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/70 text-indigo-900 dark:text-indigo-200 flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <span>
                    {isOwnerAlreadyRegistered
                      ? `An Accord Ledger Platform Owner is registered${ownerEmailMasked ? ` (${ownerEmailMasked})` : ''}. Provide the authorized installation bootstrap key to update owner credentials.`
                      : 'Fresh installation detected. Configure your Level 1 Platform Super Admin account below.'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="owner-setup-email" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Owner Email
                    </label>
                    <input
                      id="owner-setup-email"
                      type="email"
                      value={ownerEmail}
                      onChange={(e) => setOwnerEmail(e.target.value)}
                      placeholder="owner@organization.org"
                      className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2.5 text-slate-900 dark:text-slate-100 font-mono focus:outline-hidden focus:border-indigo-500"
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="owner-setup-name" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Owner Full Name
                    </label>
                    <input
                      id="owner-setup-name"
                      type="text"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Platform Super Admin"
                      className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2.5 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="owner-setup-secret" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Installation / Bootstrap Secret {isOwnerAlreadyRegistered && <span className="text-amber-600 dark:text-amber-400">(Required)</span>}
                  </label>
                  <div className="relative">
                    <input
                      id="owner-setup-secret"
                      type={showOwnerSecret ? 'text' : 'password'}
                      value={bootstrapSecret}
                      onChange={(e) => setBootstrapSecret(e.target.value)}
                      placeholder="Optional on fresh install, or server bootstrap secret"
                      className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl pl-3 pr-11 py-2.5 text-slate-900 dark:text-slate-100 font-mono focus:outline-hidden focus:border-indigo-500"
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOwnerSecret(!showOwnerSecret)}
                      className="absolute right-1 top-0.5 bottom-0.5 w-10 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      aria-label={showOwnerSecret ? 'Hide bootstrap secret' : 'Show bootstrap secret'}
                    >
                      {showOwnerSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="owner-setup-pass" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Master Password (min 8 chars)
                    </label>
                    <div className="relative">
                      <input
                        id="owner-setup-pass"
                        type={showOwnerPassword ? 'text' : 'password'}
                        value={ownerPassword}
                        onChange={(e) => setOwnerPassword(e.target.value)}
                        placeholder="At least 8 characters"
                        className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl pl-3 pr-11 py-2.5 text-slate-900 dark:text-slate-100 font-mono focus:outline-hidden focus:border-indigo-500"
                        autoComplete="new-password"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowOwnerPassword(!showOwnerPassword)}
                        className="absolute right-1 top-0.5 bottom-0.5 w-10 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        aria-label={showOwnerPassword ? 'Hide master password' : 'Show master password'}
                      >
                        {showOwnerPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="owner-setup-confirm" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Confirm Master Password
                    </label>
                    <div className="relative">
                      <input
                        id="owner-setup-confirm"
                        type={showConfirmOwnerPassword ? 'text' : 'password'}
                        value={confirmOwnerPassword}
                        onChange={(e) => setConfirmOwnerPassword(e.target.value)}
                        placeholder="Repeat password"
                        className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl pl-3 pr-11 py-2.5 text-slate-900 dark:text-slate-100 font-mono focus:outline-hidden focus:border-indigo-500"
                        autoComplete="new-password"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmOwnerPassword(!showConfirmOwnerPassword)}
                        className="absolute right-1 top-0.5 bottom-0.5 w-10 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        aria-label={showConfirmOwnerPassword ? 'Hide confirm password' : 'Show confirm password'}
                      >
                        {showConfirmOwnerPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                  {!isOwnerAlreadyRegistered ? (
                    <button
                      type="button"
                      disabled={isResettingScratch || isSettingUpOwner}
                      onClick={() => setIsResetScratchConfirmOpen(true)}
                      className="text-rose-600 dark:text-rose-400 hover:underline font-semibold text-[11px] cursor-pointer"
                    >
                      Reset Cached Owner State
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">Protected setup endpoint</span>
                  )}

                  <button
                    type="submit"
                    disabled={isSettingUpOwner}
                    className="min-h-[42px] px-5 py-2 rounded-xl aurora-sidebar-active text-white font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <span>{isSettingUpOwner ? 'Provisioning...' : 'Initialize Owner Account'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>

                {isResetScratchConfirmOpen && (
                  <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 space-y-3">
                    <div className="text-xs font-bold text-rose-900 dark:text-rose-200">
                      Confirm Clean-Slate Owner Reset
                    </div>
                    <p className="text-[11px] text-rose-700 dark:text-rose-300">
                      This clears cached users and allows creating a fresh Platform Owner account.
                    </p>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setIsResetScratchConfirmOpen(false)}
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isResettingScratch}
                        onClick={confirmResetFromScratch}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                      >
                        {isResettingScratch ? 'Resetting...' : 'Yes, Reset'}
                      </button>
                    </div>
                  </div>
                )}
              </form>
            ) : (
              <form onSubmit={handleClientOwnerSetupSubmit} className="space-y-3.5 text-xs">
                <div className="p-3 rounded-xl bg-violet-50/70 dark:bg-violet-950/40 border border-violet-200/80 dark:border-violet-800/70 text-violet-900 dark:text-violet-200 flex items-start gap-2.5">
                  <Sparkles className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0 mt-0.5" />
                  <span>
                    Creates a tenant-isolated School Client Organization, initializes its Main Campus ledger, and provisions the Level 2 Client Owner login.
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="setup-client-name" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Organization / School System Name
                    </label>
                    <input
                      id="setup-client-name"
                      type="text"
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      placeholder="e.g. Beacon Light Schools"
                      className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2.5 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500"
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-client-code" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Org Code
                    </label>
                    <input
                      id="setup-client-code"
                      type="text"
                      value={clientCode}
                      onChange={(e) => setClientCode(e.target.value.toUpperCase())}
                      placeholder="BLS"
                      className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2.5 text-slate-900 dark:text-slate-100 font-mono uppercase focus:outline-hidden focus:border-indigo-500"
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="setup-campus-name" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Main Campus Name
                    </label>
                    <input
                      id="setup-campus-name"
                      type="text"
                      value={mainCampusName}
                      onChange={(e) => setMainCampusName(e.target.value)}
                      placeholder="Main Campus HQ"
                      className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2.5 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-campus-code" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Main Campus Code
                    </label>
                    <input
                      id="setup-campus-code"
                      type="text"
                      value={mainCampusCode}
                      onChange={(e) => setMainCampusCode(e.target.value.toUpperCase())}
                      placeholder="HQ-01"
                      className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2.5 text-slate-900 dark:text-slate-100 font-mono uppercase focus:outline-hidden focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-client-tier" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Subscription Tier
                    </label>
                    <select
                      id="setup-client-tier"
                      value={clientTier}
                      onChange={(e) => setClientTier(e.target.value as any)}
                      className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2.5 text-slate-900 dark:text-slate-100 font-semibold focus:outline-hidden focus:border-indigo-500"
                    >
                      <option value="Starter">Starter</option>
                      <option value="Professional">Professional</option>
                      <option value="Enterprise">Enterprise</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="setup-client-owner-name" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Client Owner Name
                    </label>
                    <input
                      id="setup-client-owner-name"
                      type="text"
                      value={clientOwnerName}
                      onChange={(e) => setClientOwnerName(e.target.value)}
                      placeholder="Director Finance"
                      className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2.5 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-campus-city" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Headquarters City
                    </label>
                    <input
                      id="setup-campus-city"
                      type="text"
                      value={mainCampusCity}
                      onChange={(e) => setMainCampusCity(e.target.value)}
                      placeholder="Lahore"
                      className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2.5 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="setup-client-owner-email" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Client Owner Login Email
                    </label>
                    <input
                      id="setup-client-owner-email"
                      type="email"
                      value={clientOwnerEmail}
                      onChange={(e) => setClientOwnerEmail(e.target.value)}
                      placeholder="director@organization.edu.pk"
                      className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2.5 text-slate-900 dark:text-slate-100 font-mono focus:outline-hidden focus:border-indigo-500"
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-client-owner-pass" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      Client Owner Password (min 8 chars)
                    </label>
                    <div className="relative">
                      <input
                        id="setup-client-owner-pass"
                        type={showClientPassword ? 'text' : 'password'}
                        value={clientOwnerPassword}
                        onChange={(e) => setClientOwnerPassword(e.target.value)}
                        placeholder="At least 8 characters"
                        className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl pl-3 pr-11 py-2.5 text-slate-900 dark:text-slate-100 font-mono focus:outline-hidden focus:border-indigo-500"
                        autoComplete="new-password"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowClientPassword(!showClientPassword)}
                        className="absolute right-1 top-0.5 bottom-0.5 w-10 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        aria-label="Toggle client password visibility"
                      >
                        {showClientPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={isSavingClient}
                    className="min-h-[42px] px-5 py-2 rounded-xl aurora-sidebar-active text-white font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <span>{isSavingClient ? 'Creating Organization...' : 'Create Client & Owner Account'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </main>

      <footer className="border-t border-[#E8ECF4] dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 px-6 py-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
        Accord Ledger — Multi-Campus Accounting &amp; Unified Double-Entry System
      </footer>
    </div>
  );
};
