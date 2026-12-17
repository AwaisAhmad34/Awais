import type { Campus } from '../core/aplusEngine';
import type { GlobalUserRecord } from '../services/globalUserSyncService';
import type { SchoolClientOrganization } from '../services/platformSiteAdminService';
import type { CampusLoginActivity } from '../services/campusLoginActivityService';
import {
  buildExportTimestampSlug,
  buildXlsxWorkbookUint8Array,
  escapeCsvAuditCell,
  formatExportDate,
  sanitizeFileSlug,
  triggerExportDownload,
  XlsxCellInput,
} from './ledgerAuditExport';

export const PLATFORM_UNASSIGNED_CLIENT_ID = '__platform__';

export interface ClientUserLoginExportContext {
  users: GlobalUserRecord[];
  clients: SchoolClientOrganization[];
  campuses: Campus[];
  selectedClientIds: string[];
  searchQuery?: string;
  loginActivities?: CampusLoginActivity[];
  exportedBy?: string;
  filePrefix?: string;
}

export interface ClientUserLoginExportRow {
  srNo: number;
  clientId: string;
  clientName: string;
  clientCode: string;
  fullName: string;
  username: string;
  loginEmail: string;
  permissionLevel: string;
  roleDesignation: string;
  assignedCampusName: string;
  assignedCampusCode: string;
  permittedCampuses: string;
  accountStatus: string;
  accessMode: string;
  allowedModules: string;
  lastLoginAt: string;
  lastLoginDeviceMethod: string;
  cloudSyncStatus: string;
  createdAt: string;
  securityNote: string;
}

export interface ClientUserLoginSummaryItem {
  clientId: string;
  clientName: string;
  clientCode: string;
  totalUsers: number;
  activeUsers: number;
  suspendedUsers: number;
  readOnlyUsers: number;
}

export interface ClientUserLoginExportResult {
  filename: string;
  userCount: number;
  clientCount: number;
  selectedClientLabels: string[];
}

export const CLIENT_USER_LOGIN_EXPORT_HEADERS = [
  'Sr#',
  'Client Organization',
  'Client Code',
  'Full Name',
  'Username',
  'Login Email',
  'Permission Level',
  'Role / Designation',
  'Assigned Campus',
  'Campus Code',
  'Permitted Campuses',
  'Account Status',
  'Access Mode',
  'Allowed Modules',
  'Last Login At',
  'Last Login Device / Method',
  'Cloud Sync Status',
  'Created At',
  'Security Note',
] as const;

export function resolveUserClientId(
  user: GlobalUserRecord,
  campusesById: Map<string, Campus>
): string {
  const direct = String(user.clientId || '').trim();
  if (direct) return direct;
  const campusId = String(user.campusId || '').trim();
  if (campusId) {
    const campus = campusesById.get(campusId) as (Campus & { clientId?: string }) | undefined;
    if (campus?.clientId) return String(campus.clientId).trim();
  }
  return PLATFORM_UNASSIGNED_CLIENT_ID;
}

export function formatPermissionLevelLabel(user: GlobalUserRecord): string {
  const pLevel = String(user.permissionLevel || user.role || '');
  if (pLevel === 'level_1_platform_super_admin' || user.isSuperAdmin) {
    return 'Level 1 Platform Super Admin';
  }
  if (pLevel === 'level_2_client_super_admin' || pLevel === 'level_2_client_admin') {
    return 'Level 2 Client Owner';
  }
  if (pLevel === 'level_3_main_campus_admin') {
    return 'Level 3 Main Campus Admin';
  }
  if (pLevel === 'level_4_sub_campus_admin' || pLevel === 'level_3_sub_campus_admin') {
    return 'Level 4 Sub-Campus Admin';
  }
  return 'Level 5 Branch Staff';
}

function isUserReadOnlyAccount(user: GlobalUserRecord): boolean {
  if (user.readOnly) return true;
  const roleStr = String(user.role || '').toLowerCase();
  const levelStr = String(user.permissionLevel || '').toLowerCase();
  return roleStr.includes('read_only') || roleStr.includes('auditor') || levelStr.includes('read_only');
}

function formatLoginMethodLabel(method?: CampusLoginActivity['method']): string {
  switch (method) {
    case 'portal_login':
      return 'Portal Sign-In';
    case 'vault_one_click':
      return 'Vault Quick Sign-In';
    case 'dynamic_auth':
      return 'Dynamic Branch Auth';
    case 'switch_branch':
      return 'Branch Switch';
    case 'google_oauth_popup':
      return 'Google Workspace OAuth';
    default:
      return '';
  }
}

export function filterUsersBySelectedClients(params: {
  users: GlobalUserRecord[];
  clients: SchoolClientOrganization[];
  campuses: Campus[];
  selectedClientIds: string[];
  searchQuery?: string;
}): GlobalUserRecord[] {
  const { users, clients, campuses, selectedClientIds, searchQuery } = params;
  const campusesById = new Map<string, Campus>(campuses.map((c) => [c.id, c]));
  const clientsById = new Map<string, SchoolClientOrganization>(clients.map((cl) => [cl.id, cl]));
  const selectedSet = new Set(
    (selectedClientIds || []).map((id) => String(id || '').trim()).filter(Boolean)
  );
  const query = String(searchQuery || '').trim().toLowerCase();

  return (users || []).filter((user) => {
    const resolvedClientId = resolveUserClientId(user, campusesById);
    if (selectedSet.size > 0 && !selectedSet.has(resolvedClientId)) {
      return false;
    }

    if (!query) return true;

    const client = clientsById.get(resolvedClientId);
    const campus = user.campusId ? campusesById.get(user.campusId) : undefined;
    const haystack = [
      user.username,
      user.name,
      user.email,
      user.authEmail,
      user.role,
      user.permissionLevel,
      user.designation,
      user.campusName,
      campus?.name,
      campus?.code,
      client?.name,
      client?.code,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    return haystack.includes(query);
  });
}

function buildLatestLoginByIdentityMap(
  activities: CampusLoginActivity[] = []
): Map<string, CampusLoginActivity> {
  const map = new Map<string, CampusLoginActivity>();
  const sorted = [...activities].sort((a, b) => (b.epochMs || 0) - (a.epochMs || 0));

  for (const act of sorted) {
    if (act.status !== 'success') continue;
    const emailKey = String(act.userEmail || '').trim().toLowerCase();
    const nameKey = String(act.userName || '').trim().toLowerCase();
    if (emailKey && !map.has(`email:${emailKey}`)) {
      map.set(`email:${emailKey}`, act);
    }
    if (nameKey && !map.has(`name:${nameKey}`)) {
      map.set(`name:${nameKey}`, act);
    }
  }
  return map;
}

export function prepareSelectedClientUserLoginExport(ctx: ClientUserLoginExportContext): {
  rows: ClientUserLoginExportRow[];
  clientSummaries: ClientUserLoginSummaryItem[];
  selectedClientLabels: string[];
  scopeLabel: string;
  exportedBy: string;
  exportedAt: string;
  activeCount: number;
  suspendedCount: number;
  readOnlyCount: number;
} {
  const campusesById = new Map<string, Campus>(ctx.campuses.map((c) => [c.id, c]));
  const clientsById = new Map<string, SchoolClientOrganization>(ctx.clients.map((cl) => [cl.id, cl]));
  const loginMap = buildLatestLoginByIdentityMap(ctx.loginActivities || []);

  const filteredUsers = filterUsersBySelectedClients({
    users: ctx.users,
    clients: ctx.clients,
    campuses: ctx.campuses,
    selectedClientIds: ctx.selectedClientIds,
    searchQuery: ctx.searchQuery,
  });

  const rows: ClientUserLoginExportRow[] = [];
  const summaryMap = new Map<string, ClientUserLoginSummaryItem>();

  let activeCount = 0;
  let suspendedCount = 0;
  let readOnlyCount = 0;

  filteredUsers.forEach((user, idx) => {
    const clientId = resolveUserClientId(user, campusesById);
    const client = clientsById.get(clientId);
    const clientName =
      client?.name ||
      (clientId === PLATFORM_UNASSIGNED_CLIENT_ID ? 'Platform Root / Multi-Client' : clientId);
    const clientCode =
      client?.code || (clientId === PLATFORM_UNASSIGNED_CLIENT_ID ? 'PLATFORM' : 'ORG');

    const assignedCampus = user.campusId ? campusesById.get(user.campusId) : undefined;
    const assignedCampusName = assignedCampus?.name || user.campusName || 'All Campuses';
    const assignedCampusCode = assignedCampus?.code || (user.campusId ? user.campusId : 'ALL');

    const permittedList = Array.isArray(user.permittedCampusIds)
      ? user.permittedCampusIds
          .map((id) => campusesById.get(id)?.code || id)
          .filter(Boolean)
      : [];
    const delegatedList = Array.isArray(user.delegatedSubCampusIds)
      ? user.delegatedSubCampusIds
          .map((id) => campusesById.get(id)?.code || id)
          .filter(Boolean)
      : [];
    const combinedPermitted = Array.from(new Set([...permittedList, ...delegatedList]));
    const permittedCampuses =
      combinedPermitted.length > 0 ? combinedPermitted.join(', ') : assignedCampusCode;

    const statusNorm = String(user.status || 'active').toLowerCase() === 'active' ? 'Active' : 'Suspended';
    if (statusNorm === 'Active') activeCount += 1;
    else suspendedCount += 1;

    const isReadOnly = isUserReadOnlyAccount(user);
    if (isReadOnly) readOnlyCount += 1;

    const modules = Array.isArray(user.allowedModules) ? user.allowedModules : ['all'];
    const allowedModules = modules.includes('all') ? 'All Modules' : modules.join(', ');

    const loginMatch =
      loginMap.get(`email:${String(user.email || user.authEmail || '').trim().toLowerCase()}`) ||
      loginMap.get(`name:${String(user.name || user.username || '').trim().toLowerCase()}`);

    const lastLoginAt = loginMatch?.timestamp ? formatExportDate(loginMatch.timestamp) : 'No session recorded';
    const methodLabel = formatLoginMethodLabel(loginMatch?.method);
    const lastLoginDeviceMethod = loginMatch
      ? [loginMatch.device, methodLabel].filter(Boolean).join(' · ')
      : '—';

    rows.push({
      srNo: idx + 1,
      clientId,
      clientName,
      clientCode,
      fullName: String(user.name || user.username || 'User').trim(),
      username: String(user.username || '').trim(),
      loginEmail: String(user.email || user.authEmail || '').trim(),
      permissionLevel: formatPermissionLevelLabel(user),
      roleDesignation: String(user.designation || user.role || 'Accountant').trim(),
      assignedCampusName,
      assignedCampusCode,
      permittedCampuses,
      accountStatus: statusNorm,
      accessMode: isReadOnly ? 'Read-Only' : 'Read & Write',
      allowedModules,
      lastLoginAt,
      lastLoginDeviceMethod,
      cloudSyncStatus: user.syncedToCloud ? 'Synced' : 'Local Cache',
      createdAt: formatExportDate(user.createdAt) || '—',
      securityNote: 'Password masked for security (reset via User Edit Modal)',
    });

    const summary = summaryMap.get(clientId) || {
      clientId,
      clientName,
      clientCode,
      totalUsers: 0,
      activeUsers: 0,
      suspendedUsers: 0,
      readOnlyUsers: 0,
    };
    summary.totalUsers += 1;
    if (statusNorm === 'Active') summary.activeUsers += 1;
    else summary.suspendedUsers += 1;
    if (isReadOnly) summary.readOnlyUsers += 1;
    summaryMap.set(clientId, summary);
  });

  const selectedIdsClean = (ctx.selectedClientIds || [])
    .map((id) => String(id || '').trim())
    .filter(Boolean);

  const selectedClientLabels =
    selectedIdsClean.length > 0
      ? selectedIdsClean.map((id) => {
          const found = clientsById.get(id);
          if (found) return `${found.name} (${found.code})`;
          return id === PLATFORM_UNASSIGNED_CLIENT_ID ? 'Platform Root / Multi-Client' : id;
        })
      : ['All Clients'];

  const scopeLabel =
    selectedIdsClean.length === 0
      ? 'All Registered Clients'
      : selectedIdsClean.length === 1
      ? selectedClientLabels[0]
      : `${selectedIdsClean.length} Selected Clients (${selectedClientLabels.slice(0, 3).join(', ')}${
          selectedClientLabels.length > 3 ? '...' : ''
        })`;

  return {
    rows,
    clientSummaries: Array.from(summaryMap.values()).sort((a, b) =>
      a.clientName.localeCompare(b.clientName)
    ),
    selectedClientLabels,
    scopeLabel,
    exportedBy: ctx.exportedBy || 'Platform Site Administrator',
    exportedAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
    activeCount,
    suspendedCount,
    readOnlyCount,
  };
}

export function buildClientUserLoginCsv(ctx: ClientUserLoginExportContext): {
  csv: string;
  meta: ClientUserLoginExportResult;
} {
  const prepared = prepareSelectedClientUserLoginExport(ctx);

  const lines: string[] = [
    [
      'Report',
      'Multi-Tenant Client User Login Directory',
      'Client Scope',
      prepared.scopeLabel,
      'Total Users',
      String(prepared.rows.length),
      'Exported By',
      prepared.exportedBy,
      'Exported At',
      prepared.exportedAt,
    ]
      .map(escapeCsvAuditCell)
      .join(','),
    Array.from(CLIENT_USER_LOGIN_EXPORT_HEADERS).map(escapeCsvAuditCell).join(','),
  ];

  for (const r of prepared.rows) {
    lines.push(
      [
        r.srNo,
        r.clientName,
        r.clientCode,
        r.fullName,
        r.username,
        r.loginEmail,
        r.permissionLevel,
        r.roleDesignation,
        r.assignedCampusName,
        r.assignedCampusCode,
        r.permittedCampuses,
        r.accountStatus,
        r.accessMode,
        r.allowedModules,
        r.lastLoginAt,
        r.lastLoginDeviceMethod,
        r.cloudSyncStatus,
        r.createdAt,
        r.securityNote,
      ]
        .map(escapeCsvAuditCell)
        .join(',')
    );
  }

  const prefix = sanitizeFileSlug(ctx.filePrefix || 'Client_User_Logins');
  const scopeSlug = sanitizeFileSlug(
    ctx.selectedClientIds.length === 1
      ? prepared.selectedClientLabels[0]
      : ctx.selectedClientIds.length > 1
      ? `${ctx.selectedClientIds.length}_Clients`
      : 'All_Clients'
  );
  const filename = `${prefix}_${scopeSlug}_${buildExportTimestampSlug()}.csv`;

  return {
    csv: `\uFEFF${lines.join('\r\n')}\r\n`,
    meta: {
      filename,
      userCount: prepared.rows.length,
      clientCount: prepared.clientSummaries.length,
      selectedClientLabels: prepared.selectedClientLabels,
    },
  };
}

export function buildClientUserLoginXlsx(ctx: ClientUserLoginExportContext): {
  bytes: Uint8Array;
  meta: ClientUserLoginExportResult;
} {
  const prepared = prepareSelectedClientUserLoginExport(ctx);

  const sheetRows: XlsxCellInput[][] = [
    [{ value: 'Multi-Tenant Client User Login Details', style: 'title' }],
    [
      { value: 'Selected Clients:', style: 'metaLabel' },
      { value: prepared.scopeLabel, style: 'metaValue' },
      { value: 'Search Filter:', style: 'metaLabel' },
      { value: ctx.searchQuery?.trim() || 'None', style: 'metaValue' },
      { value: 'Password Handling:', style: 'metaLabel' },
      { value: 'Passwords Masked (Security Policy)', style: 'metaValue' },
    ],
    [
      { value: 'Exported By:', style: 'metaLabel' },
      { value: prepared.exportedBy, style: 'metaValue' },
      { value: 'Exported At:', style: 'metaLabel' },
      { value: prepared.exportedAt, style: 'metaValue' },
      { value: 'Users / Clients:', style: 'metaLabel' },
      {
        value: `${prepared.rows.length} users across ${prepared.clientSummaries.length} client(s)`,
        style: 'metaValue',
      },
    ],
    [],
    CLIENT_USER_LOGIN_EXPORT_HEADERS.map((h) => ({ value: h, style: 'header' })),
  ];

  for (const r of prepared.rows) {
    sheetRows.push([
      { value: r.srNo, style: 'integer' },
      { value: r.clientName, style: 'text' },
      { value: r.clientCode, style: 'code' },
      { value: r.fullName, style: 'text' },
      { value: r.username, style: 'code' },
      { value: r.loginEmail, style: 'text' },
      { value: r.permissionLevel, style: 'text' },
      { value: r.roleDesignation, style: 'text' },
      { value: r.assignedCampusName, style: 'text' },
      { value: r.assignedCampusCode, style: 'code' },
      { value: r.permittedCampuses, style: 'text' },
      { value: r.accountStatus, style: 'code' },
      { value: r.accessMode, style: 'code' },
      { value: r.allowedModules, style: 'text' },
      { value: r.lastLoginAt, style: 'code' },
      { value: r.lastLoginDeviceMethod, style: 'text' },
      { value: r.cloudSyncStatus, style: 'code' },
      { value: r.createdAt, style: 'code' },
      { value: r.securityNote, style: 'text' },
    ]);
  }

  sheetRows.push([
    { value: '', style: 'totalLabel' },
    { value: 'TOTAL EXPORTED ACCOUNTS', style: 'totalLabel' },
    { value: prepared.clientSummaries.length, style: 'totalInteger' },
    { value: prepared.rows.length, style: 'totalInteger' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: `${prepared.activeCount} Active / ${prepared.suspendedCount} Suspended`, style: 'totalLabel' },
    { value: `${prepared.readOnlyCount} Read-Only`, style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
    { value: '', style: 'totalLabel' },
  ]);

  const summaryRows: XlsxCellInput[][] = [
    [{ value: 'Client Login Summary', style: 'title' }],
    [
      { value: 'Selected Scope:', style: 'metaLabel' },
      { value: prepared.scopeLabel, style: 'metaValue' },
      { value: 'Exported At:', style: 'metaLabel' },
      { value: prepared.exportedAt, style: 'metaValue' },
    ],
    [],
    [
      { value: 'Client Organization', style: 'header' },
      { value: 'Client Code', style: 'header' },
      { value: 'Total Users', style: 'header' },
      { value: 'Active Logins', style: 'header' },
      { value: 'Suspended Logins', style: 'header' },
      { value: 'Read-Only Accounts', style: 'header' },
    ],
  ];

  for (const s of prepared.clientSummaries) {
    summaryRows.push([
      { value: s.clientName, style: 'text' },
      { value: s.clientCode, style: 'code' },
      { value: s.totalUsers, style: 'integer' },
      { value: s.activeUsers, style: 'integer' },
      { value: s.suspendedUsers, style: 'integer' },
      { value: s.readOnlyUsers, style: 'integer' },
    ]);
  }

  summaryRows.push([
    { value: 'TOTAL', style: 'totalLabel' },
    { value: prepared.clientSummaries.length, style: 'totalInteger' },
    { value: prepared.rows.length, style: 'totalInteger' },
    { value: prepared.activeCount, style: 'totalInteger' },
    { value: prepared.suspendedCount, style: 'totalInteger' },
    { value: prepared.readOnlyCount, style: 'totalInteger' },
  ]);

  const bytes = buildXlsxWorkbookUint8Array([
    {
      name: 'User Login Details',
      rows: sheetRows,
      colWidths: [6, 28, 12, 24, 20, 30, 26, 20, 26, 14, 24, 14, 14, 28, 18, 28, 14, 14, 38],
      freezeTopRows: 5,
      autoFilterRowIndex: 5,
      autoFilterColCount: CLIENT_USER_LOGIN_EXPORT_HEADERS.length,
    },
    {
      name: 'Client Summary',
      rows: summaryRows,
      colWidths: [32, 14, 14, 15, 17, 18],
      freezeTopRows: 4,
      autoFilterRowIndex: 4,
      autoFilterColCount: 6,
    },
  ]);

  const prefix = sanitizeFileSlug(ctx.filePrefix || 'Client_User_Logins');
  const scopeSlug = sanitizeFileSlug(
    ctx.selectedClientIds.length === 1
      ? prepared.selectedClientLabels[0]
      : ctx.selectedClientIds.length > 1
      ? `${ctx.selectedClientIds.length}_Clients`
      : 'All_Clients'
  );
  const filename = `${prefix}_${scopeSlug}_${buildExportTimestampSlug()}.xlsx`;

  return {
    bytes,
    meta: {
      filename,
      userCount: prepared.rows.length,
      clientCount: prepared.clientSummaries.length,
      selectedClientLabels: prepared.selectedClientLabels,
    },
  };
}

export function exportClientUserLoginCsv(
  ctx: ClientUserLoginExportContext
): ClientUserLoginExportResult {
  const { csv, meta } = buildClientUserLoginCsv(ctx);
  triggerExportDownload(meta.filename, csv, 'text/csv;charset=utf-8;');
  return meta;
}

export function exportClientUserLoginXlsx(
  ctx: ClientUserLoginExportContext
): ClientUserLoginExportResult {
  const { bytes, meta } = buildClientUserLoginXlsx(ctx);
  triggerExportDownload(
    meta.filename,
    bytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  return meta;
}
