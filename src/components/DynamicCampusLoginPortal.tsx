import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  Building2,
  Lock,
  User,
  ArrowRight,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  School,
  KeyRound,
  HelpCircle,
  X,
  Mail,
  Send,
  LifeBuoy,
} from 'lucide-react';
import { useAccounting } from '../core/aplusEngine';
import { getStoredSchoolClients } from '../services/platformSiteAdminService';
import { recordCampusLoginActivity } from '../services/campusLoginActivityService';
import {
  authenticateAccount,
  provisionInitialPlatformOwner,
  getVerifiedProfile,
  checkPlatformOwnerStatus,
  sendAccountPasswordRecovery,
  resetAllUsersAndOwner,
  mapFirebaseAuthErrorMessage,
} from '../services/secureAuthentication';

interface DynamicCampusLoginPortalProps {
  onSwitchToLegacy?: () => void;
}

export const DynamicCampusLoginPortal: React.FC<DynamicCampusLoginPortalProps> = () => {
  const { loginAsUser, campuses, orgSettings, users, addUser, updateUser, setCurrentCampusId } = useAccounting();

  // Form states
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isCapsLockOn, setIsCapsLockOn] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [clientsVersion, setClientsVersion] = useState(0);

  // Controlled Platform Owner Setup Modal
  const [isOwnerSetupOpen, setIsOwnerSetupOpen] = useState(false);
  const [isOwnerAlreadyRegistered, setIsOwnerAlreadyRegistered] = useState(false);
  const [ownerEmailMasked, setOwnerEmailMasked] = useState<string | null>(null);
  const [ownerEmail, setOwnerEmail] = useState('siteowner@platform.org');
  const [ownerName, setOwnerName] = useState('Platform Super Admin (Site Owner)');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [confirmOwnerPassword, setConfirmOwnerPassword] = useState('');
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [showOwnerPassword, setShowOwnerPassword] = useState(false);
  const [showConfirmOwnerPassword, setShowConfirmOwnerPassword] = useState(false);
  const [showOwnerSecret, setShowOwnerSecret] = useState(false);
  const [ownerSetupStatus, setOwnerSetupStatus] = useState<string | null>(null);
  const [isSettingUpOwner, setIsSettingUpOwner] = useState(false);

  // Administrator Support Modal
  const [isSupportModalOpen, setIsSupportModalOpen] = useState(false);

  // Password Recovery Modal
  const [isRecoveryModalOpen, setIsRecoveryModalOpen] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryStatus, setRecoveryStatus] = useState<string | null>(null);
  const [isSendingRecovery, setIsSendingRecovery] = useState(false);

  // Accessibility Refs
  const triggerButtonRef = useRef<HTMLButtonElement>(null);
  const ownerDialogRef = useRef<HTMLDivElement>(null);
  const ownerFirstInputRef = useRef<HTMLInputElement>(null);
  const recoveryFirstInputRef = useRef<HTMLInputElement>(null);

  // Listen for client updates
  useEffect(() => {
    const fn = () => setClientsVersion((v) => v + 1);
    window.addEventListener('aplus-clients-updated', fn);
    return () => window.removeEventListener('aplus-clients-updated', fn);
  }, []);

  // Check platform owner status from backend trusted endpoint on mount
  useEffect(() => {
    checkPlatformOwnerStatus()
      .then((status) => {
        setIsOwnerAlreadyRegistered(Boolean(status?.initialized));
        setOwnerEmailMasked(status?.ownerEmailMasked || null);
      })
      .catch((err) => {
        console.warn('Could not query platform owner status:', err);
      });
  }, []);

  // Owner setup dialog focus management, accessibility trap & Escape dismissal
  useEffect(() => {
    if (isOwnerSetupOpen) {
      const timer = setTimeout(() => {
        ownerFirstInputRef.current?.focus();
      }, 50);

      const handleDialogKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && !isSettingUpOwner) {
          setIsOwnerSetupOpen(false);
          triggerButtonRef.current?.focus();
        }
        if (e.key === 'Tab' && ownerDialogRef.current) {
          const focusable = ownerDialogRef.current.querySelectorAll<HTMLElement>(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
          );
          if (focusable.length > 0) {
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first.focus();
            }
          }
        }
      };

      document.addEventListener('keydown', handleDialogKeyDown);
      return () => {
        clearTimeout(timer);
        document.removeEventListener('keydown', handleDialogKeyDown);
      };
    }
  }, [isOwnerSetupOpen, isSettingUpOwner]);

  const storedClients = useMemo(() => {
    return getStoredSchoolClients();
  }, [clientsVersion]);

  const matchingClient = useMemo(() => {
    if (!username.trim()) return storedClients.find((c) => c.logoUrl);
    const prefix = username.trim().toLowerCase().split(/[@.]/)[0];
    return (
      storedClients.find(
        (c) => c.code.toLowerCase() === prefix || c.name.toLowerCase().includes(prefix)
      ) || storedClients.find((c) => c.logoUrl)
    );
  }, [username, storedClients]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    setIsCapsLockOn(e.getModifierState('CapsLock'));
  };

  // Task 7: Clear stale authentication errors on input change
  const handleUsernameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUsername(e.target.value);
    if (errorMessage) setErrorMessage(null);
    if (successNotice) setSuccessNotice(null);
  };

  const handlePasswordChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPassword(e.target.value);
    if (errorMessage) setErrorMessage(null);
    if (successNotice) setSuccessNotice(null);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessNotice(null);

    const cleanInput = username.trim();
    const cleanPass = password;

    if (!cleanInput) {
      setErrorMessage('Please enter your institutional email or username.');
      return;
    }
    if (!cleanPass) {
      setErrorMessage('Please enter your account password.');
      return;
    }

    setIsAuthenticating(true);

    try {
      // 1. Authenticate via Firebase Authentication and load verified server-side membership
      const profile = await authenticateAccount(cleanInput, cleanPass);

      setSuccessNotice('Authentication verified. Opening dashboard workspace...');

      // 2. Map verified cloud membership to local session
      const isSuper = profile.permissionLevel === 'level_1_platform_super_admin';

      let targetUser = users?.find(
        (u: any) =>
          u.id === profile.id ||
          (profile.email && u.email?.toLowerCase() === profile.email.toLowerCase()) ||
          (profile.username && u.username?.toLowerCase() === profile.username.toLowerCase())
      );

      const resolvedUserObj = {
        id: targetUser?.id || profile.id,
        uid: profile.uid,
        username: profile.username || targetUser?.username || profile.email?.split('@')[0] || 'user',
        name: profile.name || targetUser?.name || 'Campus Administrator',
        email: profile.email || targetUser?.email || `${profile.username}@institution.edu.pk`,
        role: profile.role || targetUser?.role || (isSuper ? 'level_1_platform_super_admin' : 'level_2_client_super_admin'),
        permissionLevel: profile.permissionLevel,
        isSuperAdmin: Boolean(isSuper || profile.isSuperAdmin),
        status: 'active',
        clientId: profile.clientId ?? targetUser?.clientId ?? null,
        campusId: profile.campusId ?? targetUser?.campusId ?? null,
        permittedCampusIds: profile.permittedCampusIds || targetUser?.permittedCampusIds || ['all'],
        delegatedSubCampusIds: profile.delegatedCampusIds || profile.delegatedSubCampusIds || targetUser?.delegatedSubCampusIds || [],
        allowedModules: profile.allowedModules || targetUser?.allowedModules || ['all'],
        designation: profile.designation || targetUser?.designation || profile.role,
        departmentalRole: profile.departmentalRole || targetUser?.departmentalRole,
        readOnly: Boolean(profile.readOnly || targetUser?.readOnly),
      };

      if (!targetUser && addUser) {
        targetUser = addUser(resolvedUserObj);
      } else if (targetUser && updateUser) {
        updateUser(targetUser.id, resolvedUserObj);
      }

      if (
        !isSuper &&
        resolvedUserObj.permissionLevel !== 'level_2_client_super_admin' &&
        resolvedUserObj.campusId &&
        resolvedUserObj.campusId !== 'all' &&
        setCurrentCampusId
      ) {
        setCurrentCampusId(resolvedUserObj.campusId);
      }

      const effectiveId = targetUser?.id || resolvedUserObj.id;
      if (loginAsUser) {
        (loginAsUser as any)(effectiveId, isSuper, { ...resolvedUserObj, id: effectiveId });
      }

      // 3. Record audit activity (non-blocking)
      try {
        const userCamp = campuses.find((c) => c.id === profile.campusId) || campuses[0];
        recordCampusLoginActivity({
          campusId: profile.campusId || userCamp?.id || 'campus-khiali',
          campusName: userCamp?.name || (isSuper ? 'Platform Central Command' : 'Main Campus'),
          campusCode: userCamp?.code || 'HQ',
          clientId: profile.clientId || (isSuper ? undefined : 'client-aplus'),
          clientName: matchingClient?.name || (isSuper ? 'Accord Ledger Site Owner' : 'Accord Ledger'),
          userName: profile.name || profile.username,
          userRole: profile.role || profile.permissionLevel,
          userEmail: profile.email || cleanInput,
          ipAddress: '127.0.0.1 (Firebase Auth Verified)',
          device: navigator.userAgent.slice(0, 45),
          status: 'success',
          method: 'portal_login',
          remarks: `Authenticated via Firebase Auth (${profile.permissionLevel})`,
        });
      } catch {}
    } catch (err: any) {
      const friendlyError =
        err?.message || mapFirebaseAuthErrorMessage(err) || 'Invalid email or password.';
      console.warn('Sign-in failure:', friendlyError);
      setErrorMessage(friendlyError);
      try {
        recordCampusLoginActivity({
          campusId: campuses[0]?.id || 'campus-khiali',
          campusName: campuses[0]?.name || 'Portal Gateway',
          campusCode: campuses[0]?.code || 'HQ',
          userName: cleanInput,
          userRole: 'Unverified Attempt',
          userEmail: cleanInput,
          ipAddress: '127.0.0.1',
          device: navigator.userAgent.slice(0, 45),
          status: 'failed',
          method: 'portal_login',
          remarks: friendlyError,
        });
      } catch {}
    } finally {
      setIsAuthenticating(false);
    }
  };

  // Task 1: Secure platform-owner initialization
  const handleOwnerSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOwnerSetupStatus(null);

    if (!ownerEmail || !ownerEmail.includes('@')) {
      setOwnerSetupStatus('Please provide a valid owner email.');
      return;
    }
    if (ownerPassword.length < 8) {
      setOwnerSetupStatus('Password must be at least 8 characters.');
      return;
    }
    if (ownerPassword !== confirmOwnerPassword) {
      setOwnerSetupStatus('Passwords do not match.');
      return;
    }

    setIsSettingUpOwner(true);
    try {
      const profile = await provisionInitialPlatformOwner(
        ownerEmail,
        ownerPassword,
        ownerName,
        bootstrapSecret || undefined
      );
      setSuccessNotice(`Platform Owner account initialized successfully for ${profile.email}!`);
      setIsOwnerAlreadyRegistered(true);
      setIsOwnerSetupOpen(false);
      triggerButtonRef.current?.focus();

      const normalizedOwnerEmail = ownerEmail.trim().toLowerCase();
      const ownerUserObj = {
        id: profile.id,
        uid: profile.uid,
        username: profile.username || normalizedOwnerEmail.split('@')[0] || 'admin',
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
      if (addUser) {
        addUser(ownerUserObj);
      }
      if (loginAsUser) {
        (loginAsUser as any)(ownerUserObj.id, true, ownerUserObj);
      }
    } catch (err: any) {
      setOwnerSetupStatus(err.message || 'Owner initialization failed.');
    } finally {
      setIsSettingUpOwner(false);
    }
  };

  // Task 9: Self-service verified password recovery
  const handlePasswordRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryStatus(null);
    if (!recoveryEmail || !recoveryEmail.includes('@')) {
      setRecoveryStatus('Please provide a valid email address.');
      return;
    }

    setIsSendingRecovery(true);
    try {
      const res = await sendAccountPasswordRecovery(recoveryEmail.trim());
      setRecoveryStatus(res);
      setTimeout(() => {
        setIsRecoveryModalOpen(false);
        setSuccessNotice('If that email is registered, recovery instructions have been dispatched.');
      }, 3000);
    } catch (err: any) {
      setRecoveryStatus(err?.message || 'Could not send recovery link. Contact institutional admin.');
    } finally {
      setIsSendingRecovery(false);
    }
  };

  const [isResettingScratch, setIsResettingScratch] = useState(false);
  const [isResetScratchConfirmOpen, setIsResetScratchConfirmOpen] = useState(false);

  const handleResetFromScratch = () => {
    setIsResetScratchConfirmOpen(true);
  };

  const confirmResetFromScratch = async () => {
    setIsResettingScratch(true);
    try {
      await resetAllUsersAndOwner();
      setIsResetScratchConfirmOpen(false);
      setIsOwnerAlreadyRegistered(false);
      setSuccessNotice('All users and site owner removed. You can now create your Platform Owner account from scratch.');
      setIsOwnerSetupOpen(true);
      setOwnerEmail('');
      setOwnerPassword('');
      setConfirmOwnerPassword('');
      setOwnerName('');
      setBootstrapSecret('');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not reset accounts.');
      setIsResetScratchConfirmOpen(false);
    } finally {
      setIsResettingScratch(false);
    }
  };

  return (
    <div className="min-h-screen aurora-page-bg text-slate-800 flex flex-col justify-between selection:bg-indigo-600 selection:text-white no-scrollbar">
      {/* Top Banner */}
      <header className="border-b border-[#E8ECF4] bg-white/90 backdrop-blur-md px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-3 min-w-0">
          {matchingClient?.logoUrl ? (
            <img
              src={matchingClient.logoUrl}
              alt={matchingClient.name}
              className="w-10 h-10 rounded-xl object-contain bg-white p-1 border border-[#E8ECF4] shadow-xs shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-xl aurora-sidebar-active flex items-center justify-center text-white shrink-0">
              <School className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-extrabold text-slate-900 tracking-tight truncate">
              Accord Ledger
            </h1>
            <p className="text-[11px] text-slate-500 truncate">
              {matchingClient?.name || orgSettings?.schoolName || 'Multi-Campus Accounting & Unified Double-Entry Imprest Ledger'}
            </p>
          </div>
        </div>

        <button
          ref={triggerButtonRef}
          type="button"
          onClick={() => {
            setIsOwnerSetupOpen(true);
            setOwnerSetupStatus(null);
          }}
          className="px-3.5 py-2 rounded-xl bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200/80 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          title="Accord Ledger — Platform Owner Setup"
        >
          <KeyRound className="w-3.5 h-3.5 text-violet-600" />
          <span>Platform Owner Setup</span>
        </button>
      </header>

      {/* Main Login Card */}
      <main className="flex-1 flex items-center justify-center px-4 py-8 no-scrollbar">
        <div className="w-full max-w-md space-y-6">
          <div className="bg-white border border-[#E8ECF4] rounded-2xl p-6 sm:p-8 shadow-[0_20px_50px_-15px_rgba(99,102,241,0.14)] relative overflow-hidden">
            <div className="absolute -top-16 -right-16 w-56 h-56 bg-[radial-gradient(circle,rgba(167,139,250,0.22)_0%,rgba(56,189,248,0.12)_45%,transparent_72%)] pointer-events-none" />

            {/* Clean status & title */}
            <div className="mb-6 space-y-1.5 relative">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200/80 text-[11px] font-semibold text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>Cloud Synchronization Active · Secure Session</span>
              </div>
              <h2 className="text-xl font-extrabold text-slate-900 tracking-tight pt-1">
                Accord Ledger Terminal Sign In
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Sign in with your verified Accord Ledger institutional account to access multi-campus vouchers, general ledgers, and financial reports.
              </p>
            </div>

            {/* Clean Slate Setup Mode Notice */}
            {!isOwnerAlreadyRegistered && (
              <div className="mb-4 p-3.5 rounded-xl bg-amber-50/90 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5 animate-in fade-in">
                <KeyRound className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold text-amber-950">Clean Slate Setup Mode</div>
                  <div className="text-[11px] text-amber-800 leading-relaxed">
                    All pre-existing users have been removed. Click{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setIsOwnerSetupOpen(true);
                        setOwnerSetupStatus(null);
                      }}
                      className="font-bold underline text-amber-950 hover:text-indigo-700 cursor-pointer"
                    >
                      Initialize Platform Owner
                    </button>{' '}
                    to create your Level 1 Platform Super Admin account from scratch.
                  </div>
                </div>
              </div>
            )}

            {/* Live Region for Authentication Errors */}
            {errorMessage && (
              <div
                id="login-error-alert"
                role="alert"
                aria-live="assertive"
                className="mb-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5 animate-in fade-in"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-bold text-rose-900">Sign-in Notice</div>
                  <div className="text-[11px] leading-relaxed text-rose-700">{errorMessage}</div>
                </div>
              </div>
            )}

            {/* Success Notice */}
            {successNotice && (
              <div
                role="status"
                aria-live="polite"
                className="mb-4 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2.5 animate-in fade-in"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div className="text-[11px] leading-relaxed font-medium">{successNotice}</div>
              </div>
            )}

            {/* Credential-Based Institutional Terminal Sign-In */}
            <form onSubmit={handleLoginSubmit} className="space-y-4 relative" noValidate={false}>
              <div>
                <label
                  htmlFor="login-username"
                  className="text-xs font-semibold text-slate-700 block mb-1.5"
                >
                  Institutional Email or Username
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 pointer-events-none" />
                  <input
                    id="login-username"
                    name="username"
                    type="text"
                    value={username}
                    onChange={handleUsernameChange}
                    placeholder="e.g. director@aplus.edu.pk or username"
                    className="w-full text-xs bg-[#F8FAFC] hover:bg-white focus:bg-white border border-[#E2E8F0] rounded-xl pl-10 pr-3 py-3 text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 transition-all font-medium"
                    autoComplete="username"
                    required
                    aria-required="true"
                    aria-invalid={Boolean(errorMessage)}
                    aria-describedby={errorMessage ? 'login-error-alert' : undefined}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="login-password"
                    className="text-xs font-semibold text-slate-700"
                  >
                    Password
                  </label>
                  {isCapsLockOn && (
                    <span className="text-[10px] text-amber-600 font-bold" role="status">
                      CAPS LOCK is ON
                    </span>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 pointer-events-none" />
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={handlePasswordChange}
                    onKeyDown={handleKeyDown}
                    placeholder="Enter account password..."
                    className="w-full text-xs font-mono bg-[#F8FAFC] hover:bg-white focus:bg-white border border-[#E2E8F0] rounded-xl pl-10 pr-12 py-3 text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 transition-all"
                    autoComplete="current-password"
                    required
                    aria-required="true"
                    aria-invalid={Boolean(errorMessage)}
                    aria-describedby={errorMessage ? 'login-error-alert' : undefined}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-1 top-1 bottom-1 w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Password Recovery Link */}
              <div className="flex items-center justify-between text-[11px] pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setRecoveryEmail(username.includes('@') ? username : '');
                    setRecoveryStatus(null);
                    setIsRecoveryModalOpen(true);
                  }}
                  className="text-indigo-600 hover:text-indigo-700 font-semibold hover:underline cursor-pointer py-1"
                >
                  Forgot password?
                </button>

                <button
                  type="button"
                  onClick={() => setIsSupportModalOpen(true)}
                  className="text-slate-500 hover:text-slate-700 font-medium hover:underline cursor-pointer py-1"
                >
                  Need administrator support?
                </button>
              </div>

              {/* Primary Submit Button */}
              <button
                type="submit"
                disabled={isAuthenticating}
                className="w-full min-h-[44px] py-3 px-4 rounded-xl aurora-sidebar-active disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-indigo-400"
              >
                <span>{isAuthenticating ? 'Authenticating account...' : 'Sign In to Workspace'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            {/* Tenant Security Notice */}
            <div className="mt-6 pt-4 border-t border-[#F1F5F9] space-y-2 text-slate-500 text-xs">
              <div className="text-center space-y-1">
                <div className="flex items-center justify-center gap-1.5 text-slate-700 text-[11px] font-bold">
                  <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Compulsory Registered Login — All Levels (1 to 5)</span>
                </div>
                <p className="text-[10px] text-slate-500 leading-relaxed">
                  Registered credentials are mandatory across all access levels. Accounts are provisioned centrally by authorized administrators.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Accessible Owner Setup Dialog */}
      {isOwnerSetupOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in"
          role="presentation"
        >
          <div
            ref={ownerDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="owner-setup-heading"
            aria-describedby="owner-setup-description"
            className="bg-white border border-[#E8ECF4] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-slate-800"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#E8ECF4]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-violet-100 text-violet-700 flex items-center justify-center">
                  <KeyRound className="w-4 h-4" />
                </div>
                <h3 id="owner-setup-heading" className="text-base font-extrabold text-slate-900">
                  Accord Ledger — Platform Owner Setup
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isSettingUpOwner) {
                    setIsOwnerSetupOpen(false);
                    triggerButtonRef.current?.focus();
                  }
                }}
                disabled={isSettingUpOwner}
                className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                aria-label="Close owner setup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p id="owner-setup-description" className="text-xs text-slate-500 leading-relaxed">
              {isOwnerAlreadyRegistered
                ? `An Accord Ledger Platform Owner is registered${ownerEmailMasked ? ` (${ownerEmailMasked})` : ''}. Sign in as the Platform Owner or provide the authorized bootstrap installation secret to update credentials.`
                : 'This privileged setup procedure bootstraps the Level 1 Accord Ledger Platform Super Admin account in Firebase Authentication.'}
            </p>

            {ownerSetupStatus && (
              <div
                role="alert"
                aria-live="assertive"
                className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium"
              >
                {ownerSetupStatus}
              </div>
            )}

            <form onSubmit={handleOwnerSetupSubmit} className="space-y-3 text-xs">
              <div>
                <label htmlFor="owner-email" className="font-semibold text-slate-700 block mb-1">
                  Owner Email
                </label>
                <input
                  ref={ownerFirstInputRef}
                  id="owner-email"
                  name="ownerEmail"
                  type="email"
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 py-2.5 text-slate-900 font-mono focus:outline-hidden focus:border-indigo-500 focus:bg-white"
                  autoComplete="email"
                  required
                />
              </div>

              <div>
                <label htmlFor="owner-name" className="font-semibold text-slate-700 block mb-1">
                  Owner Full Name
                </label>
                <input
                  id="owner-name"
                  name="ownerName"
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 py-2.5 text-slate-900 focus:outline-hidden focus:border-indigo-500 focus:bg-white"
                  autoComplete="name"
                  required
                />
              </div>

              <div>
                <label htmlFor="owner-secret" className="font-semibold text-slate-700 block mb-1">
                  Installation / Bootstrap Secret {isOwnerAlreadyRegistered && <span className="text-amber-600">(Required for existing setup)</span>}
                </label>
                <div className="relative">
                  <input
                    id="owner-secret"
                    name="bootstrapSecret"
                    type={showOwnerSecret ? 'text' : 'password'}
                    value={bootstrapSecret}
                    onChange={(e) => setBootstrapSecret(e.target.value)}
                    placeholder="Optional for fresh setup, or server installation key"
                    className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl pl-3 pr-11 py-2.5 text-slate-900 font-mono focus:outline-hidden focus:border-indigo-500 focus:bg-white"
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOwnerSecret(!showOwnerSecret)}
                    className="absolute right-1 top-0.5 bottom-0.5 w-10 h-10 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer rounded-lg"
                    aria-label={showOwnerSecret ? 'Hide bootstrap secret' : 'Show bootstrap secret'}
                  >
                    {showOwnerSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="owner-password" className="font-semibold text-slate-700 block mb-1">
                  Master Password (min 8 characters)
                </label>
                <div className="relative">
                  <input
                    id="owner-password"
                    name="ownerPassword"
                    type={showOwnerPassword ? 'text' : 'password'}
                    value={ownerPassword}
                    onChange={(e) => setOwnerPassword(e.target.value)}
                    className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl pl-3 pr-11 py-2.5 text-slate-900 font-mono focus:outline-hidden focus:border-indigo-500 focus:bg-white"
                    placeholder="At least 8 characters..."
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowOwnerPassword(!showOwnerPassword)}
                    className="absolute right-1 top-0.5 bottom-0.5 w-10 h-10 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer rounded-lg"
                    aria-label={showOwnerPassword ? 'Hide master password' : 'Show master password'}
                  >
                    {showOwnerPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="owner-confirm-password" className="font-semibold text-slate-700 block mb-1">
                  Confirm Master Password
                </label>
                <div className="relative">
                  <input
                    id="owner-confirm-password"
                    name="confirmOwnerPassword"
                    type={showConfirmOwnerPassword ? 'text' : 'password'}
                    value={confirmOwnerPassword}
                    onChange={(e) => setConfirmOwnerPassword(e.target.value)}
                    className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl pl-3 pr-11 py-2.5 text-slate-900 font-mono focus:outline-hidden focus:border-indigo-500 focus:bg-white"
                    placeholder="Repeat password..."
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmOwnerPassword(!showConfirmOwnerPassword)}
                    className="absolute right-1 top-0.5 bottom-0.5 w-10 h-10 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer rounded-lg"
                    aria-label={showConfirmOwnerPassword ? 'Hide confirm password' : 'Show confirm password'}
                  >
                    {showConfirmOwnerPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isSettingUpOwner}
                  onClick={() => {
                    setIsOwnerSetupOpen(false);
                    triggerButtonRef.current?.focus();
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-semibold cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSettingUpOwner}
                  className="min-h-[44px] px-5 py-2 rounded-xl aurora-sidebar-active text-white font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-indigo-400"
                >
                  <span>{isSettingUpOwner ? 'Provisioning...' : 'Initialize Owner Account'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              {!isOwnerAlreadyRegistered && (
                <div className="pt-3 border-t border-[#E8ECF4] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500 text-[11px]">Need to wipe local cache &amp; initialize fresh owner?</span>
                  <button
                    type="button"
                    disabled={isResettingScratch || isSettingUpOwner}
                    onClick={handleResetFromScratch}
                    className="text-rose-600 hover:text-rose-700 font-bold underline text-[11px] cursor-pointer disabled:opacity-50 transition-colors"
                  >
                    {isResettingScratch ? 'Resetting...' : 'Remove All & Create from Scratch'}
                  </button>
                </div>
              )}
            </form>

            {isResetScratchConfirmOpen && (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-3 animate-in fade-in">
                <div className="flex items-start gap-2.5 text-xs">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-bold text-rose-900">Confirm Complete Clean-Slate Reset</div>
                    <p className="text-[11px] text-rose-700 leading-relaxed">
                      This will wipe all cached users and reset the Platform Owner registration state so you can initialize a fresh owner account from scratch.
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isResettingScratch}
                    onClick={() => setIsResetScratchConfirmOpen(false)}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-[#E2E8F0] font-semibold text-[11px] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isResettingScratch}
                    onClick={confirmResetFromScratch}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                  >
                    {isResettingScratch ? 'Resetting...' : 'Yes, Remove All & Reset'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Administrator Support Modal */}
      {isSupportModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in"
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="support-dialog-heading"
            className="bg-white border border-[#E8ECF4] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-slate-800"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#E8ECF4]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <LifeBuoy className="w-4 h-4" />
                </div>
                <h3 id="support-dialog-heading" className="text-base font-extrabold text-slate-900">
                  Institutional Administrator Support
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsSupportModalOpen(false)}
                className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                aria-label="Close support dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              For campus staff credential assignments, password resets, or role upgrades, please contact your institution&apos;s centralized administration desk:
            </p>

            <div className="bg-[#F8FAFC] p-3.5 rounded-xl border border-[#E8ECF4] space-y-2 text-xs font-mono">
              <div>
                <span className="text-slate-500">Institution:</span>{' '}
                <span className="text-slate-900 font-bold">{orgSettings?.schoolName || 'Accord Ledger Central Command'}</span>
              </div>
              <div>
                <span className="text-slate-500">System Support Email:</span>{' '}
                <span className="text-indigo-600 font-bold">support@institution.edu.pk</span>
              </div>
              <div>
                <span className="text-slate-500">IT Helpdesk:</span>{' '}
                <span className="text-slate-700">+92 (42) 111-APLUS-1</span>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setIsSupportModalOpen(false)}
                className="min-h-[44px] px-5 py-2 rounded-xl aurora-sidebar-active text-white font-bold text-xs cursor-pointer"
              >
                Close Support
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Self-Service Password Recovery Modal */}
      {isRecoveryModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in"
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="recovery-dialog-heading"
            className="bg-white border border-[#E8ECF4] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-slate-800"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#E8ECF4]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <Mail className="w-4 h-4" />
                </div>
                <h3 id="recovery-dialog-heading" className="text-base font-extrabold text-slate-900">
                  Account Password Recovery
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsRecoveryModalOpen(false)}
                className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                aria-label="Close recovery dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              Enter your verified institutional email. A secure password reset link will be dispatched through Firebase Authentication.
            </p>

            {recoveryStatus && (
              <div
                role="alert"
                aria-live="assertive"
                className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs font-medium"
              >
                {recoveryStatus}
              </div>
            )}

            <form onSubmit={handlePasswordRecoverySubmit} className="space-y-3 text-xs">
              <div>
                <label htmlFor="recovery-email" className="font-semibold text-slate-700 block mb-1">
                  Institutional Email Address
                </label>
                <input
                  ref={recoveryFirstInputRef}
                  id="recovery-email"
                  name="recoveryEmail"
                  type="email"
                  value={recoveryEmail}
                  onChange={(e) => setRecoveryEmail(e.target.value)}
                  placeholder="e.g. director@aplus.edu.pk"
                  className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 py-2.5 text-slate-900 font-mono focus:outline-hidden focus:border-indigo-500 focus:bg-white"
                  autoComplete="email"
                  required
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsRecoveryModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSendingRecovery}
                  className="min-h-[44px] px-5 py-2 rounded-xl aurora-sidebar-active text-white font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isSendingRecovery ? 'Dispatching...' : 'Send Recovery Link'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="border-t border-[#E8ECF4] bg-white/80 py-3 text-center text-[11px] text-slate-500">
        Accord Ledger • Multi-Campus Financial Accounting &amp; Imprest Cashbook Platform • {new Date().getFullYear()}
      </footer>
    </div>
  );
};
