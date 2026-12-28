import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  Lock,
  User,
  ArrowRight,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  School,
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
  completeTotpSignIn,
  MfaRequiredError,
  sendAccountPasswordRecovery,
  mapFirebaseAuthErrorMessage,
} from '../services/secureAuthentication';
import { ThemeToggleButton } from '../context/ThemeContext';
import { resolveCanonicalCampusId } from '../utils/campusBinding';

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

  // Administrator Support Modal
  const [isSupportModalOpen, setIsSupportModalOpen] = useState(false);

  // Password Recovery Modal
  const [isRecoveryModalOpen, setIsRecoveryModalOpen] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryStatus, setRecoveryStatus] = useState<string | null>(null);
  const [isSendingRecovery, setIsSendingRecovery] = useState(false);

  // Optional 2FA (TOTP) Challenge State
  const [mfaError, setMfaError] = useState<MfaRequiredError | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [isVerifyingMfa, setIsVerifyingMfa] = useState(false);

  const recoveryFirstInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const fn = () => setClientsVersion((v) => v + 1);
    window.addEventListener('aplus-clients-updated', fn);
    return () => window.removeEventListener('aplus-clients-updated', fn);
  }, []);

  useEffect(() => {
    if (isRecoveryModalOpen) {
      const timer = setTimeout(() => {
        recoveryFirstInputRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isRecoveryModalOpen]);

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

  const finalizeVerifiedLogin = (profile: any, cleanInput: string) => {
    setSuccessNotice('Authentication verified. Opening dashboard workspace...');

    const isSuper = profile.permissionLevel === 'level_1_platform_super_admin';

    let targetUser = users?.find(
      (u: any) =>
        u.id === profile.id ||
        (profile.email && u.email?.toLowerCase() === profile.email.toLowerCase()) ||
        (profile.username && u.username?.toLowerCase() === profile.username.toLowerCase())
    );

    const rawBranchCid =
      profile.campusId && profile.campusId !== 'all'
        ? profile.campusId
        : targetUser?.campusId && targetUser.campusId !== 'all'
        ? targetUser.campusId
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
        ? resolveCanonicalCampusId(String(rawBranchCid), campuses || [])
        : profile.campusId ?? targetUser?.campusId ?? null;
    const resolvedPermitted =
      Array.isArray(profile.permittedCampusIds) && profile.permittedCampusIds.length > 0
        ? profile.permittedCampusIds
        : Array.isArray(targetUser?.permittedCampusIds) && targetUser.permittedCampusIds.length > 0
        ? targetUser.permittedCampusIds
        : !isSuper && !isLevel2Profile && resolvedBranchCid
        ? [resolvedBranchCid]
        : ['all'];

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
      campusId: resolvedBranchCid,
      campusName: profile.campusName || targetUser?.campusName || undefined,
      permittedCampusIds: resolvedPermitted,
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
      !isLevel2Profile &&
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
        ipAddress: 'Verified Session',
        device: navigator.userAgent.slice(0, 45),
        status: 'success',
        method: 'portal_login',
        remarks: `Authenticated (${profile.permissionLevel})`,
      });
    } catch {}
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
      const profile = await authenticateAccount(cleanInput, cleanPass);
      finalizeVerifiedLogin(profile, cleanInput);
    } catch (err: any) {
      if (err instanceof MfaRequiredError) {
        setMfaError(err);
        setMfaCode('');
        setErrorMessage(null);
        setIsAuthenticating(false);
        return;
      }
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

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaError) return;
    setErrorMessage(null);
    setIsVerifyingMfa(true);
    try {
      const profile = await completeTotpSignIn(mfaError.resolver, mfaCode, mfaError.identifier);
      setMfaError(null);
      setMfaCode('');
      finalizeVerifiedLogin(profile, mfaError.identifier);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Invalid verification code.');
    } finally {
      setIsVerifyingMfa(false);
    }
  };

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

  return (
    <div className="min-h-screen aurora-page-bg text-slate-800 dark:text-slate-100 flex flex-col justify-between selection:bg-indigo-600 selection:text-white no-scrollbar">
      {/* Top Banner */}
      <header className="border-b border-[#E8ECF4] dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-3 min-w-0">
          {matchingClient?.logoUrl ? (
            <>
              <img
                src={matchingClient.logoUrl}
                alt={matchingClient.name}
                className="w-10 h-10 rounded-xl object-contain bg-white dark:bg-slate-800 p-1 border border-[#E8ECF4] dark:border-slate-700 shadow-xs shrink-0"
              />
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
                  {matchingClient.name}
                </h1>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Powered by Accord Ledger
                </p>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="bg-white/95 rounded-xl px-2 py-1 border border-slate-200/70 dark:border-slate-700/80 shadow-2xs shrink-0 flex items-center">
                <img
                  src="/accord-logo.png"
                  alt="Accord Ledger"
                  className="h-8 sm:h-9 w-auto object-contain"
                />
              </div>
              <p className="hidden md:block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {orgSettings?.schoolName || 'Multi-Campus Accounting & Imprest Ledger'}
              </p>
            </div>
          )}
        </div>

        <ThemeToggleButton />
      </header>

      {/* Main Login Card */}
      <main className="flex-1 flex items-center justify-center px-4 py-8 no-scrollbar">
        <div className="w-full max-w-md space-y-6 aurora-modal-enter">
          <div className="aurora-card p-6 sm:p-8 relative overflow-hidden">
            <div className="absolute -top-16 -right-16 w-56 h-56 bg-[radial-gradient(circle,rgba(167,139,250,0.22)_0%,rgba(56,189,248,0.12)_45%,transparent_72%)] dark:bg-[radial-gradient(circle,rgba(139,92,246,0.24)_0%,rgba(56,189,248,0.1)_45%,transparent_72%)] pointer-events-none" />

            {/* Title */}
            <div className="mb-6 space-y-1.5 relative">
              <h2 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                Accord Ledger Terminal Sign In
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Sign in with your verified institutional account to access multi-campus vouchers, general ledgers, and financial reports.
              </p>
            </div>

            {/* Live Region for Authentication Errors */}
            {errorMessage && (
              <div
                id="login-error-alert"
                role="alert"
                aria-live="assertive"
                className="mb-4 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5 aurora-panel-enter"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-bold text-rose-900 dark:text-rose-100">Sign-in Notice</div>
                  <div className="text-[11px] leading-relaxed text-rose-700 dark:text-rose-300">{errorMessage}</div>
                </div>
              </div>
            )}

            {/* Success Notice */}
            {successNotice && (
              <div
                role="status"
                aria-live="polite"
                className="mb-4 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs flex items-start gap-2.5 aurora-panel-enter"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="text-[11px] leading-relaxed font-medium">{successNotice}</div>
              </div>
            )}

            {/* Optional 2FA (TOTP) Verification Step */}
            {mfaError ? (
              <form onSubmit={handleMfaSubmit} className="space-y-4 relative">
                <div className="p-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-900 dark:text-indigo-200">
                  Two-factor authentication is enabled on this account. Enter the 6-digit code from your authenticator app to finish signing in.
                </div>
                <div>
                  <label
                    htmlFor="login-mfa-code"
                    className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1.5"
                  >
                    6-Digit Authenticator Code
                  </label>
                  <input
                    id="login-mfa-code"
                    name="mfaCode"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full text-center text-lg tracking-[0.4em] font-mono bg-[#F8FAFC] dark:bg-slate-800/80 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-4 py-3 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                    required
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMfaError(null);
                      setMfaCode('');
                      setErrorMessage(null);
                    }}
                    className="min-h-[44px] px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={isVerifyingMfa || mfaCode.length !== 6}
                    className="flex-1 min-h-[44px] py-3 px-4 rounded-xl aurora-sidebar-active disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <span>{isVerifyingMfa ? 'Verifying code...' : 'Verify & Sign In'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </form>
            ) : (
            /* Credential-Based Institutional Terminal Sign-In */
            <form onSubmit={handleLoginSubmit} className="space-y-4 relative" noValidate={false}>
              <div>
                <label
                  htmlFor="login-username"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1.5"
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
                    className="w-full text-xs bg-[#F8FAFC] dark:bg-slate-800/80 hover:bg-white dark:hover:bg-slate-800 focus:bg-white dark:focus:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl pl-10 pr-3 py-3 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-hidden focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 transition-all font-medium"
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
                    className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Password
                  </label>
                  {isCapsLockOn && (
                    <span className="text-[10px] text-amber-600 dark:text-amber-400 font-bold" role="status">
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
                    className="w-full text-xs font-mono bg-[#F8FAFC] dark:bg-slate-800/80 hover:bg-white dark:hover:bg-slate-800 focus:bg-white dark:focus:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl pl-10 pr-12 py-3 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-hidden focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 transition-all"
                    autoComplete="current-password"
                    required
                    aria-required="true"
                    aria-invalid={Boolean(errorMessage)}
                    aria-describedby={errorMessage ? 'login-error-alert' : undefined}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-1 top-1 bottom-1 w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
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
                  className="text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 font-semibold hover:underline cursor-pointer py-1"
                >
                  Forgot password?
                </button>

                <button
                  type="button"
                  onClick={() => setIsSupportModalOpen(true)}
                  className="text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 font-medium hover:underline cursor-pointer py-1"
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
            )}

            {/* Tenant Security Notice */}
            <div className="mt-6 pt-4 border-t border-[#F1F5F9] dark:border-slate-800 space-y-2 text-slate-500 dark:text-slate-400 text-xs">
              <div className="text-center space-y-1">
                <div className="flex items-center justify-center gap-1.5 text-slate-700 dark:text-slate-300 text-[11px] font-bold">
                  <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Verified Institutional Access</span>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Registered credentials are provisioned centrally by authorized administrators.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Administrator Support Modal */}
      {isSupportModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 dark:bg-slate-950/75 backdrop-blur-sm"
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="support-dialog-heading"
            className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-slate-800 dark:text-slate-100 aurora-modal-enter"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#E8ECF4] dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <LifeBuoy className="w-4 h-4" />
                </div>
                <h3 id="support-dialog-heading" className="text-base font-extrabold text-slate-900 dark:text-white">
                  Institutional Administrator Support
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsSupportModalOpen(false)}
                className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                aria-label="Close support dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              For campus staff credential assignments, password resets, or role upgrades, please contact your institution&apos;s centralized administration desk:
            </p>

            <div className="bg-[#F8FAFC] dark:bg-slate-800/80 p-3.5 rounded-xl border border-[#E8ECF4] dark:border-slate-700 space-y-2 text-xs font-mono">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Institution:</span>{' '}
                <span className="text-slate-900 dark:text-white font-bold">{orgSettings?.schoolName || 'Accord Ledger Central Command'}</span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">System Support Email:</span>{' '}
                <span className="text-indigo-600 dark:text-indigo-400 font-bold">support@institution.edu.pk</span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">IT Helpdesk:</span>{' '}
                <span className="text-slate-700 dark:text-slate-200">+92 (42) 111-APLUS-1</span>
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
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 dark:bg-slate-950/75 backdrop-blur-sm"
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="recovery-dialog-heading"
            className="bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-slate-800 dark:text-slate-100 aurora-modal-enter"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#E8ECF4] dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <Mail className="w-4 h-4" />
                </div>
                <h3 id="recovery-dialog-heading" className="text-base font-extrabold text-slate-900 dark:text-white">
                  Account Password Recovery
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsRecoveryModalOpen(false)}
                className="w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                aria-label="Close recovery dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300">
              Enter your verified institutional email to receive password reset instructions.
            </p>

            {recoveryStatus && (
              <div
                role="alert"
                aria-live="assertive"
                className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 text-xs font-medium"
              >
                {recoveryStatus}
              </div>
            )}

            <form onSubmit={handlePasswordRecoverySubmit} className="space-y-3 text-xs">
              <div>
                <label htmlFor="recovery-email" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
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
                  className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2.5 text-slate-900 dark:text-slate-100 font-mono focus:outline-hidden focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800"
                  autoComplete="email"
                  required
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsRecoveryModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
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
      <footer className="border-t border-[#E8ECF4] dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 py-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
        Accord Ledger • Multi-Campus Financial Accounting &amp; Imprest Cashbook Platform • {new Date().getFullYear()}
      </footer>
    </div>
  );
};
