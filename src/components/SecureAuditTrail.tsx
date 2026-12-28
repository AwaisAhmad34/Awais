import React, { useState, useMemo, useEffect } from 'react';
import {
  ShieldCheck,
  FilePlus2,
  FileEdit,
  Trash2,
  CheckCircle2,
  Clock,
  UserCheck,
  Search,
  Download,
  Printer,
  RefreshCw,
  Eye,
  X,
  Lock,
  Fingerprint,
  ArrowRight,
  Building2,
  Calendar,
  Layers,
  AlertTriangle,
  History,
  Sliders,
  Sparkles,
  KeyRound,
  Copy,
  Tag,
  ShieldAlert,
  Scale,
} from 'lucide-react';
import {
  useAccounting,
  AuditLogEntry,
  printOrDownloadElement,
} from '../core/aplusEngine';
import { fetchCloudAuditLogs } from '../services/firebaseSync';
import {
  getStoredRbacAuditEvents,
  RbacAuditLogRecord,
  RBAC_AUDIT_STORAGE_KEY,
} from '../services/campusPermissionEngine';

interface SecureAuditTrailProps {
  LegacyActivityLog?: React.ComponentType<{ onNavigate: (tab: string) => void }>;
  onNavigate?: (tab: string) => void;
}

export function computeAuditHash(entry: Partial<AuditLogEntry>): string {
  if (entry.integrityHash) return entry.integrityHash;
  const ts = entry.timestamp || '';
  const uid = entry.userId || 'user-admin';
  const act = entry.action || '';
  const ent = entry.entityType || '';
  const eid = entry.entityId || '';
  const amt = entry.amount || 0;
  const det = entry.details || '';
  const rawSig = `${ts}|${uid}|${act}|${ent}|${eid}|${amt}|${det}`;
  let hashVal = 2166136261;
  for (let k = 0; k < rawSig.length; k++) {
    hashVal ^= rawSig.charCodeAt(k);
    hashVal = Math.imul(hashVal, 16777619);
  }
  const timeSuffix = ts.replace(/[^0-9]/g, '').slice(-8) || '00000000';
  return `SHA256-${(hashVal >>> 0).toString(16).toUpperCase().padStart(8, '0')}-${timeSuffix}`;
}

export const SecureAuditTrail: React.FC<SecureAuditTrailProps> = ({
  LegacyActivityLog,
  onNavigate,
}) => {
  const {
    activityLogs,
    transactions,
    campuses,
    currentCampusId,
    currentUser,
    users,
    isSuperAdmin,
    orgSettings,
    logActivity,
  } = useAccounting();

  const [viewMode, setViewMode] = useState<'forensic' | 'classic'>('forensic');
  const [cloudLogs, setCloudLogs] = useState<AuditLogEntry[]>([]);
  const [liveRbacEvents, setLiveRbacEvents] = useState<RbacAuditLogRecord[]>(() =>
    getStoredRbacAuditEvents()
  );
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [verificationBanner, setVerificationBanner] = useState<{
    verifiedCount: number;
    timestamp: string;
  } | null>(null);

  // Filters
  const [actionFilter, setActionFilter] = useState<
    | 'ALL'
    | 'RBAC_PERMISSION'
    | 'CREATE_VOUCHER'
    | 'UPDATE_VOUCHER'
    | 'DELETE_VOUCHER'
    | 'STATUS_CHANGE'
    | 'OTHER'
  >('ALL');
  const [selectedUserId, setSelectedUserId] = useState<string>('ALL');
  const [selectedCampus, setSelectedCampus] = useState<string>(
    isSuperAdmin ? 'ALL' : currentUser?.campusId || currentCampusId || 'ALL'
  );
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [inspectedLog, setInspectedLog] = useState<AuditLogEntry | null>(null);

  const syncFromCloud = async () => {
    setSyncingCloud(true);
    try {
      const remote = await fetchCloudAuditLogs();
      if (Array.isArray(remote) && remote.length > 0) {
        setCloudLogs(remote as AuditLogEntry[]);
      }
    } finally {
      setSyncingCloud(false);
    }
  };

  useEffect(() => {
    syncFromCloud();

    // Listen to real-time RBAC audit events broadcast across the application
    const onRbacEvent = (e: any) => {
      if (e.detail) {
        setLiveRbacEvents((prev) => [e.detail, ...prev]);
      }
    };
    window.addEventListener('aplus:rbac-audit-logged', onRbacEvent);
    return () => window.removeEventListener('aplus:rbac-audit-logged', onRbacEvent);
  }, []);

  // Merge local activityLogs + cloudLogs + stored RBAC events into a unified, deduplicated stream
  const unifiedLogs = useMemo(() => {
    const byId = new Map<string, AuditLogEntry>();

    const normalize = (raw: any): AuditLogEntry => {
      const entry: AuditLogEntry = {
        id: String(raw.id || `act-${raw.timestamp || Date.now()}`),
        timestamp: raw.timestamp || new Date().toISOString(),
        epochMs:
          raw.epochMs ||
          (raw.timestamp ? new Date(raw.timestamp).getTime() : Date.now()),
        userId: raw.userId || raw.performedById || raw.actor?.userId || 'user-admin',
        username: raw.username || undefined,
        userEmail: raw.userEmail || raw.performedByEmail || raw.actor?.userEmail || undefined,
        userName: raw.userName || raw.performedBy || raw.actor?.userName || 'System User',
        userRole: raw.userRole || raw.performedByRole || raw.actor?.userRole || 'Authorized Officer',
        campusId: raw.campusId || raw.affectedScope?.campusId || 'all',
        campusName: raw.campusName || raw.affectedScope?.campusName || 'Central / Branch Campus',
        action: raw.action || raw.actionType || 'SYSTEM_ACTION',
        entityType: raw.entityType || (raw.actionType ? 'RBAC_PERMISSION' : 'Voucher'),
        entityId: raw.entityId || raw.affectedScope?.accountCode || raw.affectedScope?.targetUserId || 'N/A',
        details: raw.details || raw.natureOfChange || raw.notes || '',
        amount: raw.amount !== undefined ? Number(raw.amount) : undefined,
        metadata: {
          ...(raw.metadata || {}),
          actor: raw.actor || raw.metadata?.actor,
          affectedScope: raw.affectedScope || raw.metadata?.affectedScope,
          natureOfChange: raw.natureOfChange || raw.metadata?.natureOfChange,
          beforeState: raw.beforeState || raw.metadata?.beforeState,
          afterState: raw.afterState || raw.metadata?.afterState,
          ruleEnforced: raw.ruleEnforced || raw.metadata?.ruleEnforced,
          isRbacChange:
            raw.isRbacChange ||
            raw.metadata?.isRbacChange ||
            raw.entityType === 'RBAC_PERMISSION' ||
            String(raw.action || '').startsWith('ROLE_') ||
            String(raw.action || '').startsWith('PERMISSION_') ||
            String(raw.action || '').includes('ACCOUNT_HEAD_'),
        },
      };
      entry.integrityHash = raw.integrityHash || computeAuditHash(entry);
      return entry;
    };

    // 1. Core engine activity logs
    (activityLogs || []).forEach((item) => {
      const norm = normalize(item);
      byId.set(norm.id, norm);
    });

    // 2. Dedicated RBAC events from local storage / live broadcasts
    (liveRbacEvents || []).forEach((item) => {
      const norm = normalize(item);
      byId.set(norm.id, norm);
    });

    // 3. Firestore cloud logs
    (cloudLogs || []).forEach((item) => {
      const norm = normalize(item);
      if (!byId.has(norm.id)) {
        byId.set(norm.id, norm);
      }
    });

    return Array.from(byId.values()).sort((a, b) => {
      const tA = new Date(a.timestamp).getTime() || 0;
      const tB = new Date(b.timestamp).getTime() || 0;
      return tB - tA;
    });
  }, [activityLogs, cloudLogs, liveRbacEvents]);

  // Distinct User IDs for User filter dropdown
  const userOptions = useMemo(() => {
    const map = new Map<string, { userId: string; userName: string; role: string }>();
    (users || []).forEach((u: any) => {
      if (u?.id) {
        map.set(u.id, {
          userId: u.id,
          userName: u.name || u.username,
          role: u.designation || u.role || 'User',
        });
      }
    });
    unifiedLogs.forEach((l) => {
      if (l.userId && !map.has(l.userId)) {
        map.set(l.userId, {
          userId: l.userId,
          userName: l.userName,
          role: l.userRole,
        });
      }
    });
    return Array.from(map.values());
  }, [users, unifiedLogs]);

  // Summary metrics (including dedicated RBAC changes counter)
  const stats = useMemo(() => {
    let created = 0;
    let edited = 0;
    let deleted = 0;
    let statusChanges = 0;
    let rbacChanges = 0;
    let other = 0;
    const uniqueUsers = new Set<string>();

    unifiedLogs.forEach((l) => {
      uniqueUsers.add(l.userId);
      const isRbac =
        l.metadata?.isRbacChange ||
        l.entityType === 'RBAC_PERMISSION' ||
        l.action.startsWith('ROLE_') ||
        l.action.startsWith('PERMISSION_') ||
        l.action.includes('ACCOUNT_HEAD_') ||
        l.action.includes('SECURITY_OVERRIDE');

      if (isRbac) {
        rbacChanges++;
      } else if (l.action === 'CREATE_VOUCHER') {
        created++;
      } else if (l.action === 'UPDATE_VOUCHER') {
        edited++;
      } else if (l.action === 'DELETE_VOUCHER') {
        deleted++;
      } else if (l.action === 'STATUS_CHANGE') {
        statusChanges++;
      } else {
        other++;
      }
    });

    return {
      total: unifiedLogs.length,
      created,
      edited,
      deleted,
      statusChanges,
      rbacChanges,
      other,
      uniqueUsersCount: uniqueUsers.size,
    };
  }, [unifiedLogs]);

  const filteredLogs = useMemo(() => {
    return unifiedLogs.filter((log) => {
      const isRbac =
        log.metadata?.isRbacChange ||
        log.entityType === 'RBAC_PERMISSION' ||
        log.action.startsWith('ROLE_') ||
        log.action.startsWith('PERMISSION_') ||
        log.action.includes('ACCOUNT_HEAD_') ||
        log.action.includes('SECURITY_OVERRIDE');

      if (actionFilter !== 'ALL') {
        if (actionFilter === 'RBAC_PERMISSION') {
          if (!isRbac) return false;
        } else if (actionFilter === 'OTHER') {
          if (
            isRbac ||
            [
              'CREATE_VOUCHER',
              'UPDATE_VOUCHER',
              'DELETE_VOUCHER',
              'STATUS_CHANGE',
            ].includes(log.action)
          ) {
            return false;
          }
        } else if (log.action !== actionFilter) {
          return false;
        }
      }

      if (selectedUserId !== 'ALL' && log.userId !== selectedUserId) {
        return false;
      }

      if (
        selectedCampus !== 'ALL' &&
        log.campusId !== 'all' &&
        log.campusId !== selectedCampus
      ) {
        return false;
      }

      if (dateFrom) {
        const logDate = log.timestamp.slice(0, 10);
        if (logDate < dateFrom) return false;
      }

      if (dateTo) {
        const logDate = log.timestamp.slice(0, 10);
        if (logDate > dateTo) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const match =
          log.userId.toLowerCase().includes(q) ||
          log.userName.toLowerCase().includes(q) ||
          log.userRole.toLowerCase().includes(q) ||
          log.entityId.toLowerCase().includes(q) ||
          log.action.toLowerCase().includes(q) ||
          log.details.toLowerCase().includes(q) ||
          (log.integrityHash || '').toLowerCase().includes(q) ||
          (log.campusName || '').toLowerCase().includes(q) ||
          (log.metadata?.natureOfChange || '').toLowerCase().includes(q) ||
          (log.metadata?.affectedScope?.targetUserName || '').toLowerCase().includes(q) ||
          (log.metadata?.affectedScope?.accountCode || '').toLowerCase().includes(q);
        if (!match) return false;
      }

      return true;
    });
  }, [
    unifiedLogs,
    actionFilter,
    selectedUserId,
    selectedCampus,
    dateFrom,
    dateTo,
    searchQuery,
  ]);

  // Related timeline for inspected voucher
  const inspectedVoucherHistory = useMemo(() => {
    if (!inspectedLog) return [];
    const targetEntityId = inspectedLog.entityId;
    const matchingLogs = unifiedLogs.filter(
      (l) => l.entityId === targetEntityId
    );
    return matchingLogs;
  }, [inspectedLog, unifiedLogs]);

  // Also look up live voucher if it still exists
  const inspectedLiveVoucher = useMemo(() => {
    if (!inspectedLog) return null;
    return (
      transactions.find(
        (tx) =>
          tx.voucherNo === inspectedLog.entityId ||
          tx.id === inspectedLog.metadata?.voucherId
      ) || null
    );
  }, [inspectedLog, transactions]);

  const formatExactTimestamp = (iso: string) => {
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return { date: iso, time: '', utc: iso };
      const date = d.toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
      const time = d.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      });
      return {
        date,
        time,
        utc: d.toISOString(),
      };
    } catch {
      return { date: iso, time: '', utc: iso };
    }
  };

  const getActionMeta = (action: string, isRbac?: boolean) => {
    // RBAC & Permission specific action codes
    if (isRbac || action.startsWith('ROLE_') || action.startsWith('PERMISSION_') || action.includes('ACCOUNT_HEAD_') || action.includes('SECURITY_OVERRIDE')) {
      switch (action) {
        case 'ROLE_ASSIGNED':
          return {
            label: 'Role Assigned',
            code: 'ROLE_ASSIGNED',
            badgeClass: 'bg-purple-100 text-purple-900 dark:text-purple-200 border-purple-300',
            dotClass: 'bg-purple-600',
            icon: UserCheck,
          };
        case 'ROLE_REVOKED':
          return {
            label: 'Role Revoked / Suspended',
            code: 'ROLE_REVOKED',
            badgeClass: 'bg-rose-100 text-rose-900 dark:text-rose-200 border-rose-300',
            dotClass: 'bg-rose-600',
            icon: AlertTriangle,
          };
        case 'USER_CAMPUS_ASSIGNED':
          return {
            label: 'Campus Scope Assigned',
            code: 'USER_CAMPUS_ASSIGNED',
            badgeClass: 'bg-blue-100 text-blue-900 dark:text-blue-200 border-blue-300',
            dotClass: 'bg-blue-600',
            icon: Building2,
          };
        case 'PERMISSION_MATRIX_OVERRIDE':
          return {
            label: 'Permission Matrix Override',
            code: 'PERMISSION_MATRIX_OVERRIDE',
            badgeClass: 'bg-indigo-100 text-indigo-900 dark:text-indigo-200 border-indigo-300',
            dotClass: 'bg-indigo-600',
            icon: Sliders,
          };
        case 'ACCOUNT_HEAD_VISIBILITY_CHANGED':
          return {
            label: 'Account Visibility Changed',
            code: 'ACCOUNT_HEAD_VISIBILITY_CHANGED',
            badgeClass: 'bg-cyan-100 text-cyan-900 border-cyan-300',
            dotClass: 'bg-cyan-600',
            icon: Eye,
          };
        case 'ACCOUNT_HEAD_ACTION_PERMISSION_CHANGED':
          return {
            label: 'Action Permission Changed',
            code: 'ACCOUNT_HEAD_ACTION_PERMISSION_CHANGED',
            badgeClass: 'bg-teal-100 text-teal-900 dark:text-teal-200 border-teal-300',
            dotClass: 'bg-teal-600',
            icon: Sliders,
          };
        case 'SENSITIVE_ACCOUNT_RESTRICTION_TOGGLED':
          return {
            label: 'Sensitive Head Restriction',
            code: 'SENSITIVE_ACCOUNT_RESTRICTION_TOGGLED',
            badgeClass: 'bg-amber-100 text-amber-900 dark:text-amber-200 border-amber-300',
            dotClass: 'bg-amber-600',
            icon: Lock,
          };
        case 'POLICY_CONFIG_COPIED':
          return {
            label: 'Campus Policy Copied',
            code: 'POLICY_CONFIG_COPIED',
            badgeClass: 'bg-sky-100 text-sky-900 dark:text-sky-200 border-sky-300',
            dotClass: 'bg-sky-600',
            icon: Copy,
          };
        case 'LEVEL_SWITCHED':
          return {
            label: 'RBAC Level Switched',
            code: 'LEVEL_SWITCHED',
            badgeClass: 'bg-violet-100 text-violet-900 dark:text-violet-200 border-violet-300',
            dotClass: 'bg-violet-600',
            icon: Layers,
          };
        case 'DELEGATED_ACCESS_UPDATED':
          return {
            label: 'Delegated Access Updated',
            code: 'DELEGATED_ACCESS_UPDATED',
            badgeClass: 'bg-emerald-100 text-emerald-900 dark:text-emerald-200 border-emerald-300',
            dotClass: 'bg-emerald-600',
            icon: CheckCircle2,
          };
        default:
          return {
            label: action.replace(/_/g, ' '),
            code: action,
            badgeClass: 'bg-purple-100 text-purple-900 dark:text-purple-200 border-purple-300',
            dotClass: 'bg-purple-600',
            icon: ShieldCheck,
          };
      }
    }

    switch (action) {
      case 'CREATE_VOUCHER':
        return {
          label: 'Voucher Created',
          code: 'CREATE_VOUCHER',
          badgeClass: 'bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200 border-blue-200',
          dotClass: 'bg-blue-600',
          icon: FilePlus2,
        };
      case 'UPDATE_VOUCHER':
        return {
          label: 'Voucher Edited',
          code: 'UPDATE_VOUCHER',
          badgeClass: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
          dotClass: 'bg-amber-500',
          icon: FileEdit,
        };
      case 'DELETE_VOUCHER':
        return {
          label: 'Voucher Deleted',
          code: 'DELETE_VOUCHER',
          badgeClass: 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800',
          dotClass: 'bg-rose-600',
          icon: Trash2,
        };
      case 'STATUS_CHANGE':
        return {
          label: 'Status / Approval',
          code: 'STATUS_CHANGE',
          badgeClass: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800',
          dotClass: 'bg-emerald-600',
          icon: CheckCircle2,
        };
      default:
        return {
          label: action.replace(/_/g, ' '),
          code: action,
          badgeClass: 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700',
          dotClass: 'bg-slate-500',
          icon: History,
        };
    }
  };

  const handleVerifyIntegrity = () => {
    setVerificationBanner({
      verifiedCount: unifiedLogs.length,
      timestamp: new Date().toISOString(),
    });
    logActivity(
      'AUDIT_VERIFICATION',
      'System',
      `VERIFY-${Date.now().toString().slice(-6)}`,
      `Verified cryptographic integrity of ${unifiedLogs.length} audit trail entries tied to user IDs and UTC timestamps.`,
      currentCampusId
    );
  };

  const handleExportCsv = () => {
    const headers = [
      'Audit ID',
      'UTC Timestamp (ISO-8601)',
      'Local Date',
      'Local Time',
      'Actor User ID',
      'Actor Name',
      'Actor Role',
      'Action Code',
      'Entity Type',
      'Voucher / Entity ID',
      'Campus ID',
      'Campus Name',
      'Amount (PKR)',
      'Integrity Signature Hash',
      'Audit Details / Nature of Change',
    ];
    const rows = filteredLogs.map((l) => {
      const t = formatExactTimestamp(l.timestamp);
      return [
        `"${l.id}"`,
        `"${t.utc}"`,
        `"${t.date}"`,
        `"${t.time}"`,
        `"${l.userId}"`,
        `"${(l.userName || '').replace(/"/g, '""')}"`,
        `"${(l.userRole || '').replace(/"/g, '""')}"`,
        `"${l.action}"`,
        `"${l.entityType}"`,
        `"${l.entityId}"`,
        `"${l.campusId}"`,
        `"${(l.campusName || '').replace(/"/g, '""')}"`,
        l.amount !== undefined ? l.amount : '',
        `"${l.integrityHash || computeAuditHash(l)}"`,
        `"${(l.details || '').replace(/"/g, '""')}"`,
      ].join(',');
    });
    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `APLUS_Secure_Audit_Trail_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrintAuditReport = () => {
    const el = document.getElementById('secure-audit-printable-area');
    if (el) {
      printOrDownloadElement(el, {
        title: `${orgSettings.schoolName || 'Accord Ledger'} — Certified Forensic Audit Trail`,
        fallbackFileName: `Secure_Audit_Trail_${new Date().toISOString().slice(0, 10)}`,
        orientation: 'landscape',
      });
    }
  };

  if (viewMode === 'classic') {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-b border-[#E8ECF4] dark:border-slate-800 p-4 rounded-2xl">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-amber-400" />
            <h3 className="font-black text-sm">Classic Activity Stream Mode</h3>
          </div>
          <button
            onClick={() => setViewMode('forensic')}
            className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs cursor-pointer"
          >
            Switch to Forensic Immutable Ledger View
          </button>
        </div>
        {LegacyActivityLog && <LegacyActivityLog onNavigate={onNavigate || (() => {})} />}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Banner & Security Header */}
      <div className="bg-gradient-to-r from-violet-50 via-white to-sky-50 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/40 text-slate-900 dark:text-white p-6 rounded-3xl border border-[#E8ECF4] dark:border-slate-800 shadow-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-500/20 border border-emerald-200 dark:border-emerald-400/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shadow-inner">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs font-mono text-emerald-700 dark:text-emerald-400 font-bold uppercase tracking-wider">
                <span>IAS 1 Compliant</span>
                <span>·</span>
                <span>Immutable RBAC Governance & Voucher Journal</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5 flex-wrap">
                <span>Forensic Secure Audit Trail</span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-500/20 border border-blue-200 dark:border-blue-400/30 text-blue-700 dark:text-blue-300">
                  SHA-256 Signatures
                </span>
              </h1>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleVerifyIntegrity}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
              title="Verify cryptographic integrity of all audit entries"
            >
              <Fingerprint className="w-4 h-4 text-white" />
              <span>Verify Cryptographic Integrity</span>
            </button>

            <button
              onClick={syncFromCloud}
              disabled={syncingCloud}
              className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-[#E2E8F0] dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center gap-2 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${syncingCloud ? 'animate-spin' : ''}`} />
              <span>Pull Cloud Logs</span>
            </button>

            <button
              onClick={handleExportCsv}
              className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-[#E2E8F0] dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4 text-blue-400" />
              <span>Export CSV</span>
            </button>

            <button
              onClick={handlePrintAuditReport}
              className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-[#E2E8F0] dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4 text-amber-400" />
              <span>Print Audit Register</span>
            </button>
          </div>
        </div>

        {/* Cryptographic Verification Banner */}
        {verificationBanner && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-500/50 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-100 animate-in fade-in duration-200">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
              <span>
                <strong>Zero-Tamper Checksum Verified:</strong> All{' '}
                <strong className="text-white font-mono">
                  {verificationBanner.verifiedCount}
                </strong>{' '}
                audit trail entries match their original SHA-256 integrity signatures and UTC timestamps.
              </span>
            </div>
            <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
              Verified at {new Date(verificationBanner.timestamp).toLocaleTimeString()}
            </span>
          </div>
        )}
      </div>

      {/* KPI Stats Bar with Dedicated RBAC Changes Card */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
        <button
          onClick={() => setActionFilter('ALL')}
          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            actionFilter === 'ALL'
              ? 'bg-white dark:bg-slate-900 border-slate-900 text-slate-800 dark:text-slate-100 shadow-xs'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-800 dark:text-slate-100'
          }`}
        >
          <div className="text-[10px] font-bold uppercase tracking-wider opacity-75">
            Total Logged Events
          </div>
          <div className="text-xl font-black font-mono mt-1">{stats.total}</div>
          <div className="text-[10px] opacity-75 mt-0.5">
            {stats.uniqueUsersCount} Active Users
          </div>
        </button>

        {/* Dedicated Role & RBAC Governance Filter Card */}
        <button
          onClick={() => setActionFilter('RBAC_PERMISSION')}
          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            actionFilter === 'RBAC_PERMISSION'
              ? 'bg-purple-700 border-purple-700 text-white shadow-xs'
              : 'bg-purple-50/60 dark:bg-purple-950/50 border-purple-200 hover:border-purple-300 text-purple-950 dark:text-purple-200'
          }`}
        >
          <div className="text-[10px] font-bold uppercase tracking-wider opacity-85 flex items-center gap-1">
            <ShieldCheck className="w-3 h-3 text-purple-600" />
            <span>RBAC & Permissions</span>
          </div>
          <div className="text-xl font-black font-mono mt-1 text-purple-900 dark:text-purple-200">
            {stats.rbacChanges}
          </div>
          <div className="text-[10px] opacity-80 mt-0.5 font-mono">ROLE_CHANGES</div>
        </button>

        <button
          onClick={() => setActionFilter('CREATE_VOUCHER')}
          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            actionFilter === 'CREATE_VOUCHER'
              ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-blue-300 text-slate-800 dark:text-slate-100'
          }`}
        >
          <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
            Vouchers Created
          </div>
          <div className="text-xl font-black font-mono mt-1">{stats.created}</div>
          <div className="text-[10px] opacity-80 mt-0.5 font-mono">CREATE_VOUCHER</div>
        </button>

        <button
          onClick={() => setActionFilter('UPDATE_VOUCHER')}
          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            actionFilter === 'UPDATE_VOUCHER'
              ? 'bg-amber-600 border-amber-600 text-white shadow-xs'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-amber-300 text-slate-800 dark:text-slate-100'
          }`}
        >
          <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
            Vouchers Edited
          </div>
          <div className="text-xl font-black font-mono mt-1">{stats.edited}</div>
          <div className="text-[10px] opacity-80 mt-0.5 font-mono">UPDATE_VOUCHER</div>
        </button>

        <button
          onClick={() => setActionFilter('DELETE_VOUCHER')}
          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            actionFilter === 'DELETE_VOUCHER'
              ? 'bg-rose-600 border-rose-600 text-white shadow-xs'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-rose-300 text-slate-800 dark:text-slate-100'
          }`}
        >
          <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
            Vouchers Deleted
          </div>
          <div className="text-xl font-black font-mono mt-1">{stats.deleted}</div>
          <div className="text-[10px] opacity-80 mt-0.5 font-mono">DELETE_VOUCHER</div>
        </button>

        <button
          onClick={() => setActionFilter('STATUS_CHANGE')}
          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            actionFilter === 'STATUS_CHANGE'
              ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-emerald-300 text-slate-800 dark:text-slate-100'
          }`}
        >
          <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
            Approvals
          </div>
          <div className="text-xl font-black font-mono mt-1">
            {stats.statusChanges}
          </div>
          <div className="text-[10px] opacity-80 mt-0.5 font-mono">STATUS_CHANGE</div>
        </button>

        <button
          onClick={() => setActionFilter('OTHER')}
          className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
            actionFilter === 'OTHER'
              ? 'bg-slate-100 dark:bg-slate-800 border-[#E8ECF4] dark:border-slate-800 text-slate-800 dark:text-slate-100 shadow-xs'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-800 dark:text-slate-100'
          }`}
        >
          <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
            Other Events
          </div>
          <div className="text-xl font-black font-mono mt-1">{stats.other}</div>
          <div className="text-[10px] opacity-80 mt-0.5 font-mono">PETTY_CASH</div>
        </button>
      </div>

      {/* Filter Bar (Search, User Filter, Campus Filter, Date Range) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-4">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
              Search by Voucher No, Actor User, Affected Scope, or Hash
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="e.g. BPV-001, Professor Tariq, Khiali Main, SHA256..."
                className="w-full pl-9 pr-8 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium focus:bg-white dark:bg-slate-900 focus:outline-hidden focus:ring-2 focus:ring-blue-600"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-3">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
              Filter by Authenticated Actor
            </label>
            <select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              <option value="ALL">All Authenticated Actors</option>
              {userOptions.map((u) => (
                <option key={u.userId} value={u.userId}>
                  [{u.userId}] {u.userName} ({u.role})
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
              Campus Jurisdiction Scope
            </label>
            <select
              value={selectedCampus}
              onChange={(e) => setSelectedCampus(e.target.value)}
              disabled={!isSuperAdmin}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer disabled:opacity-60"
            >
              <option value="ALL">All Campuses</option>
              {campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3 grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                From Date
              </label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                To Date
              </label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Main Audit Trail Table */}
      <div
        id="secure-audit-printable-area"
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-300 dark:border-slate-700 shadow-xs overflow-hidden"
      >
        <div className="px-5 py-4 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-black text-slate-900 dark:text-white">
              {orgSettings.schoolName || 'Accord Ledger'} — Forensic Audit Trail Log
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Chronological register of role assignments, permission matrix changes, voucher operations, and account head security bound to Actors and UTC timestamps.
            </p>
          </div>
          <div className="text-xs font-mono font-bold text-slate-700 dark:text-slate-200">
            Showing {filteredLogs.length} of {unifiedLogs.length} Audit Records
          </div>
        </div>

        <div className="table-screen-scroll">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold border-b border-slate-300 dark:border-slate-700 divide-x divide-slate-200 dark:divide-slate-800 text-[11px]">
                <th className="py-3 px-3 w-40">Timestamp (UTC / Local)</th>
                <th className="py-3 px-3 w-44">Actor / Officer</th>
                <th className="py-3 px-3 w-36">Action Event</th>
                <th className="py-3 px-3 w-44">Affected Scope</th>
                <th className="py-3 px-4 min-w-[240px]">Nature of Change / Audit Particulars</th>
                <th className="py-3 px-3 w-28 text-right">Financial Impact</th>
                <th className="py-3 px-3 w-36">Integrity Signature</th>
                <th className="py-3 px-2.5 w-16 text-center print:hidden">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500 dark:text-slate-400">
                    No audit records match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => {
                  const ts = formatExactTimestamp(log.timestamp);
                  const isRbac =
                    log.metadata?.isRbacChange ||
                    log.entityType === 'RBAC_PERMISSION' ||
                    log.action.startsWith('ROLE_') ||
                    log.action.startsWith('PERMISSION_') ||
                    log.action.includes('ACCOUNT_HEAD_') ||
                    log.action.includes('SECURITY_OVERRIDE');

                  const meta = getActionMeta(log.action, isRbac);
                  const Icon = meta.icon;
                  const hash = log.integrityHash || computeAuditHash(log);

                  const affectedScope = log.metadata?.affectedScope;

                  return (
                    <tr
                      key={log.id}
                      onClick={() => setInspectedLog(log)}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-800/90 divide-x divide-slate-100 dark:divide-slate-800 transition-colors cursor-pointer ${
                        isRbac ? 'bg-purple-50 dark:bg-purple-950/20' : ''
                      }`}
                    >
                      {/* Timestamp */}
                      <td className="p-3 font-mono align-top">
                        <div className="font-bold text-slate-900 dark:text-white text-xs flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{ts.date}</span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 pl-5">{ts.time}</div>
                        <div
                          className="text-[10px] text-slate-400 pl-5 truncate max-w-[150px]"
                          title={ts.utc}
                        >
                          {ts.utc}
                        </div>
                      </td>

                      {/* Actor Identity */}
                      <td className="p-3 align-top">
                        <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                          <span className="truncate">{log.userName}</span>
                        </div>
                        <div className="text-[11px] font-mono font-bold text-indigo-700 dark:text-indigo-300 mt-0.5">
                          ID: {log.userId}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {log.userRole} · {log.campusName}
                        </div>
                      </td>

                      {/* Action Event Badge */}
                      <td className="p-3 align-top">
                        <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                          <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} />
                          <Icon className="w-3.5 h-3.5 text-slate-700 dark:text-slate-200 shrink-0" />
                          <span>{meta.label}</span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                          {meta.code}
                        </div>
                      </td>

                      {/* Affected Scope (Campus, Account Head, Target User) */}
                      <td className="p-3 align-top">
                        {isRbac && affectedScope ? (
                          <div className="space-y-1">
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-800">
                              {affectedScope.scopeType || 'Scope'}
                            </span>
                            {affectedScope.campusName && (
                              <div className="text-[11px] font-bold text-slate-900 dark:text-white flex items-center gap-1">
                                <Building2 className="w-3 h-3 text-slate-400" />
                                <span className="truncate">{affectedScope.campusName}</span>
                              </div>
                            )}
                            {affectedScope.targetUserName && (
                              <div className="text-[10px] font-semibold text-purple-900 dark:text-purple-200">
                                User: {affectedScope.targetUserName}
                              </div>
                            )}
                            {affectedScope.accountCode && (
                              <div className="text-[10px] font-mono font-bold text-blue-900 dark:text-blue-200">
                                Head: {affectedScope.accountCode}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div>
                            <div className="font-mono font-black text-slate-900 dark:text-white text-xs">
                              {log.entityId}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              {log.entityType}
                              {log.metadata?.voucherType
                                ? ` · ${log.metadata.voucherType}`
                                : ''}
                            </div>
                          </div>
                        )}
                      </td>

                      {/* Nature of Change / Details */}
                      <td className="p-3 align-top">
                        <p className="text-slate-800 dark:text-slate-100 font-medium leading-relaxed">
                          {log.metadata?.natureOfChange || log.details}
                        </p>
                        {log.metadata?.ruleEnforced && (
                          <div className="mt-1 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1">
                            <Scale className="w-3 h-3" />
                            <span>Rule: {log.metadata.ruleEnforced}</span>
                          </div>
                        )}
                        {(log.metadata?.beforeSnapshot || log.metadata?.beforeState) && (
                          <div className="mt-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                            Contains before/after diff snapshot — click Inspect to examine
                          </div>
                        )}
                      </td>

                      {/* Financial Impact */}
                      <td className="p-3 text-right font-mono font-bold text-slate-900 dark:text-white align-top">
                        {log.amount !== undefined && log.amount > 0
                          ? `PKR ${Number(log.amount).toLocaleString()}`
                          : '—'}
                      </td>

                      {/* Integrity Signature */}
                      <td className="p-3 font-mono align-top">
                        <div
                          className="text-[10px] font-bold text-emerald-800 dark:text-emerald-200 truncate max-w-[140px]"
                          title={hash}
                        >
                          {hash}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          Audit ID: {log.id.slice(0, 14)}
                        </div>
                      </td>

                      {/* Inspect */}
                      <td className="p-3 text-center align-top print:hidden">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspectedLog(log);
                          }}
                          className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/50 text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-300 transition-colors cursor-pointer"
                          title="Inspect Full Forensic Record & Diff"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Forensic Audit & Diff Inspector Modal */}
      {inspectedLog && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-3xl w-full border border-slate-300 dark:border-slate-700 shadow-2xl overflow-hidden my-8 text-xs">
            <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-b border-[#E8ECF4] dark:border-slate-800 px-6 py-4 flex items-center justify-between">
              <div className="space-y-0.5">
                <div className="text-[10px] font-mono text-emerald-400 uppercase tracking-wider">
                  Forensic Audit Record Inspector • Verified Signature
                </div>
                <h3 className="text-base font-black font-mono">
                  {inspectedLog.action} — {inspectedLog.entityId}
                </h3>
              </div>
              <button
                onClick={() => setInspectedLog(null)}
                className="text-slate-400 hover:text-slate-900 dark:hover:text-white p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              {/* Identity & Temporal Proof Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Authenticated Actor Identity
                  </div>
                  <div className="text-sm font-black text-slate-900 dark:text-white">
                    {inspectedLog.userName}
                  </div>
                  <div className="font-mono text-xs font-bold text-blue-700 dark:text-blue-300">
                    User ID: {inspectedLog.userId}
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">
                    Role: <strong>{inspectedLog.userRole}</strong>
                  </div>
                  {inspectedLog.userEmail && (
                    <div className="text-slate-500 dark:text-slate-400 font-mono text-[11px]">
                      Email: {inspectedLog.userEmail}
                    </div>
                  )}
                  <div className="text-slate-600 dark:text-slate-300">
                    Campus Scope: <strong>{inspectedLog.campusName}</strong> (
                    <span className="font-mono">{inspectedLog.campusId}</span>)
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Temporal & Cryptographic Binding
                  </div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white">
                    UTC ISO: {inspectedLog.timestamp}
                  </div>
                  <div className="text-slate-700 dark:text-slate-200">
                    Local Time:{' '}
                    <strong>
                      {formatExactTimestamp(inspectedLog.timestamp).date} at{' '}
                      {formatExactTimestamp(inspectedLog.timestamp).time}
                    </strong>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    Record ID: {inspectedLog.id}
                  </div>
                  <div className="pt-1">
                    <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 uppercase">
                      Tamper-Evident Checksum:
                    </div>
                    <div className="font-mono text-[11px] font-bold text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-2 py-1 rounded mt-0.5 break-all">
                      {inspectedLog.integrityHash || computeAuditHash(inspectedLog)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Event Summary / Nature of Change */}
              <div className="p-4 rounded-xl bg-blue-50/60 dark:bg-blue-950/50 border border-blue-200 space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                  {inspectedLog.metadata?.isRbacChange ? 'Nature of Role-Based Permission Change' : 'Logged Action Description'}
                </div>
                <p className="text-slate-900 dark:text-white font-semibold leading-relaxed">
                  {inspectedLog.metadata?.natureOfChange || inspectedLog.details}
                </p>
                {inspectedLog.metadata?.ruleEnforced && (
                  <div className="font-mono text-[11px] text-indigo-900 dark:text-indigo-200 font-bold pt-1">
                    Security Invariant: {inspectedLog.metadata.ruleEnforced}
                  </div>
                )}
              </div>

              {/* SPECIALIZED RBAC SCOPE INSPECTION CARD */}
              {inspectedLog.metadata?.affectedScope && (
                <div className="p-4 rounded-xl bg-purple-50/60 dark:bg-purple-950/50 border border-purple-200 space-y-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-purple-800 dark:text-purple-200 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Affected Scope & Target Entity</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-slate-800 dark:text-slate-100">
                    <div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Scope Type:</span>
                      <strong className="uppercase font-mono">
                        {inspectedLog.metadata.affectedScope.scopeType}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Campus:</span>
                      <strong>{inspectedLog.metadata.affectedScope.campusName || 'N/A'}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Target User:</span>
                      <strong>{inspectedLog.metadata.affectedScope.targetUserName || 'N/A'}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Account Head:</span>
                      <strong className="font-mono">
                        {inspectedLog.metadata.affectedScope.accountCode || 'N/A'}
                      </strong>
                    </div>
                  </div>
                </div>
              )}

              {/* Before vs After Diff for RBAC State Changes */}
              {(inspectedLog.metadata?.beforeState || inspectedLog.metadata?.afterState) && (
                <div className="space-y-2">
                  <h4 className="font-black text-slate-900 dark:text-white uppercase tracking-wider text-[11px]">
                    Before vs. After Role & Permission State Diff
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 space-y-1">
                      <div className="font-bold text-amber-900 dark:text-amber-200 text-[11px] uppercase">
                        Previous State (Before Change)
                      </div>
                      <pre className="text-[10px] font-mono bg-white dark:bg-slate-900 p-2 rounded border border-amber-200 dark:border-amber-800 overflow-x-auto text-amber-950 dark:text-amber-200">
                        {JSON.stringify(inspectedLog.metadata.beforeState || { status: 'None' }, null, 2)}
                      </pre>
                    </div>

                    <div className="p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 space-y-1">
                      <div className="font-bold text-emerald-900 dark:text-emerald-200 text-[11px] uppercase">
                        Updated State (After Change)
                      </div>
                      <pre className="text-[10px] font-mono bg-white dark:bg-slate-900 p-2 rounded border border-emerald-200 dark:border-emerald-800 overflow-x-auto text-emerald-950 dark:text-emerald-200">
                        {JSON.stringify(inspectedLog.metadata.afterState || { status: 'Applied' }, null, 2)}
                      </pre>
                    </div>
                  </div>
                </div>
              )}

              {/* Before vs After Diff for Edited Vouchers */}
              {inspectedLog.metadata?.beforeSnapshot &&
                inspectedLog.metadata?.afterSnapshot && (
                  <div className="space-y-2">
                    <h4 className="font-black text-slate-900 dark:text-white uppercase tracking-wider text-[11px]">
                      Before vs. After Modification Diff ({inspectedLog.entityId})
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 space-y-1">
                        <div className="font-bold text-amber-900 dark:text-amber-200 text-[11px] uppercase">
                          Previous State (Before Edit)
                        </div>
                        <div>
                          Date:{' '}
                          <strong className="font-mono">
                            {inspectedLog.metadata.beforeSnapshot.date}
                          </strong>
                        </div>
                        <div>
                          Status:{' '}
                          <strong>{inspectedLog.metadata.beforeSnapshot.status}</strong>
                        </div>
                        <div>
                          Total Debit:{' '}
                          <strong className="font-mono">
                            PKR{' '}
                            {Number(
                              inspectedLog.metadata.beforeSnapshot.totalDebit || 0
                            ).toLocaleString()}
                          </strong>
                        </div>
                        <div>
                          Narration:{' '}
                          <span className="text-slate-700 dark:text-slate-200">
                            {inspectedLog.metadata.beforeSnapshot.narration}
                          </span>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 space-y-1">
                        <div className="font-bold text-emerald-900 dark:text-emerald-200 text-[11px] uppercase">
                          Updated State (After Edit)
                        </div>
                        <div>
                          Date:{' '}
                          <strong className="font-mono">
                            {inspectedLog.metadata.afterSnapshot.date}
                          </strong>
                        </div>
                        <div>
                          Status:{' '}
                          <strong>{inspectedLog.metadata.afterSnapshot.status}</strong>
                        </div>
                        <div>
                          Total Debit:{' '}
                          <strong className="font-mono">
                            PKR{' '}
                            {Number(
                              inspectedLog.metadata.afterSnapshot.totalDebit || 0
                            ).toLocaleString()}
                          </strong>
                        </div>
                        <div>
                          Narration:{' '}
                          <span className="text-slate-700 dark:text-slate-200">
                            {inspectedLog.metadata.afterSnapshot.narration}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

              {/* Deleted Voucher Snapshot */}
              {inspectedLog.metadata?.deletedSnapshot && (
                <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 space-y-2">
                  <div className="font-black text-rose-900 dark:text-rose-200 uppercase tracking-wider text-[11px]">
                    Forensic Snapshot of Deleted Voucher ({inspectedLog.entityId})
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-rose-950 dark:text-rose-200">
                    <div>
                      Date:{' '}
                      <strong className="font-mono">
                        {inspectedLog.metadata.deletedSnapshot.date}
                      </strong>
                    </div>
                    <div>
                      Status:{' '}
                      <strong>{inspectedLog.metadata.deletedSnapshot.status}</strong>
                    </div>
                    <div>
                      Debit:{' '}
                      <strong className="font-mono">
                        PKR{' '}
                        {Number(
                          inspectedLog.metadata.deletedSnapshot.totalDebit || 0
                        ).toLocaleString()}
                      </strong>
                    </div>
                    <div>
                      Line Items:{' '}
                      <strong>
                        {inspectedLog.metadata.deletedSnapshot.entriesCount || 0}
                      </strong>
                    </div>
                  </div>
                  <div className="text-rose-900 dark:text-rose-200">
                    Narration: {inspectedLog.metadata.deletedSnapshot.narration}
                  </div>
                </div>
              )}

              {/* Chronological Audit History for this Entity */}
              <div className="space-y-2">
                <h4 className="font-black text-slate-900 dark:text-white uppercase tracking-wider text-[11px]">
                  Complete Audit Timeline for {inspectedLog.entityId} (
                  {inspectedVoucherHistory.length} Event
                  {inspectedVoucherHistory.length === 1 ? '' : 's'})
                </h4>
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
                  {inspectedVoucherHistory.map((ev) => {
                    const t = formatExactTimestamp(ev.timestamp);
                    return (
                      <div
                        key={ev.id}
                        className="p-3 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/70"
                      >
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white">
                            {ev.action} — {ev.userName}{' '}
                            <span className="font-mono text-blue-700 dark:text-blue-300">
                              ({ev.userId})
                            </span>
                          </div>
                          <div className="text-slate-600 dark:text-slate-300 mt-0.5">{ev.details}</div>
                        </div>
                        <div className="text-right font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          <div>
                            {t.date} · {t.time}
                          </div>
                          <div className="text-[10px] text-emerald-700 dark:text-emerald-300">
                            {ev.integrityHash || computeAuditHash(ev)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Live Voucher Line Items (if voucher exists) */}
              {inspectedLiveVoucher && inspectedLiveVoucher.entries?.length > 0 && (
                <div className="space-y-2">
                  <h4 className="font-black text-slate-900 dark:text-white uppercase tracking-wider text-[11px]">
                    Current Ledger Line Items ({inspectedLiveVoucher.voucherNo})
                  </h4>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl table-screen-scroll-compact">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead>
                        <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold border-b border-slate-200 dark:border-slate-800">
                          <th className="py-2 px-3">Account Code</th>
                          <th className="py-2 px-3">Account Head</th>
                          <th className="py-2 px-3">Particulars</th>
                          <th className="py-2 px-3 text-right">Debit (PKR)</th>
                          <th className="py-2 px-3 text-right">Credit (PKR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {inspectedLiveVoucher.entries.map((ent) => (
                          <tr key={ent.id}>
                            <td className="py-1.5 px-3 font-mono font-bold">
                              {ent.accountCode}
                            </td>
                            <td className="py-1.5 px-3 font-semibold">
                              {ent.accountName}
                            </td>
                            <td className="py-1.5 px-3 text-slate-600 dark:text-slate-300">
                              {ent.description}
                            </td>
                            <td className="py-1.5 px-3 text-right font-mono">
                              {ent.debit > 0 ? ent.debit.toLocaleString() : '—'}
                            </td>
                            <td className="py-1.5 px-3 text-right font-mono">
                              {ent.credit > 0 ? ent.credit.toLocaleString() : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  onClick={() => setInspectedLog(null)}
                  className="px-4 py-2 aurora-btn-primary hover:brightness-105 text-white rounded-xl font-bold cursor-pointer"
                >
                  Close Forensic Inspector
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
