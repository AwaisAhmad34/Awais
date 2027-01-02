import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CAMPUS_ACCOUNTANT_SIDEBAR_MODULES,
  SELECTIVE_ROLE_PRESETS,
  SYSTEM_SELECTIVE_MODULE_LIST,
  VOUCHER_TYPE_MODULE_IDS,
  expandLegacyTransactionModule,
  isCampusAccountantUser,
  isLevel4Or5User,
  isUserPermittedForModule,
} from '../src/services/rolePresets';

const ROOT = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('accountant role preset restricts defaultModules to General, Petty Cash, Voucher Entry, Edit & Update Voucher, and General Ledger', () => {
  const accountantPreset = SELECTIVE_ROLE_PRESETS.find((p) => p.id === 'accountant');
  assert.ok(accountantPreset, 'accountant preset should exist');
  assert.deepEqual(accountantPreset.defaultModules, [
    'dashboard',
    'pettycash',
    'transaction',
    'alltransactions',
    'gl_single',
    'gl_all',
  ]);
  assert.deepEqual(
    [...CAMPUS_ACCOUNTANT_SIDEBAR_MODULES],
    ['dashboard', 'pettycash', 'transaction', 'alltransactions', 'gl_single', 'gl_all']
  );
});

test('isLevel4Or5User classifies Level 4/5 users accurately and excludes Level 1/2/3 admins', () => {
  assert.equal(isLevel4Or5User(null), false);
  assert.equal(isLevel4Or5User({ role: 'level_1_platform_super_admin' }), false);
  assert.equal(isLevel4Or5User({ isSuperAdmin: true, role: 'Accountant' }), false);
  assert.equal(isLevel4Or5User({ permissionLevel: 'level_2_client_super_admin' }), false);
  assert.equal(isLevel4Or5User({ permissionLevel: 'level_3_main_campus_admin' }), false);

  assert.equal(isLevel4Or5User({ permissionLevel: 'level_4_sub_campus_admin', role: 'Principal' }), true);
  assert.equal(isLevel4Or5User({ permissionLevel: 'level_5_departmental_staff', role: 'Accountant' }), true);
  assert.equal(isLevel4Or5User({ role: 'Cashier' }), true);
  assert.equal(isLevel4Or5User({ role: 'Auditor' }), true);
  assert.equal(isLevel4Or5User({ role: 'Viewer' }), true);
});

test('isCampusAccountantUser matches campus accountants only and excludes elevated or non-accountant roles', () => {
  assert.equal(isCampusAccountantUser(null), false);
  assert.equal(isCampusAccountantUser(undefined), false);

  assert.equal(
    isCampusAccountantUser({ role: 'Accountant', permissionLevel: 'level_5_departmental_staff' }),
    true
  );
  assert.equal(
    isCampusAccountantUser({ role: 'campus_accountant', permissionLevel: 'level_4_sub_campus_admin' }),
    true
  );
  assert.equal(
    isCampusAccountantUser({ departmentalRole: 'Campus Accountant' }),
    true
  );

  // Elevated admins and senior finance roles must NOT be capped as Campus Accountant
  assert.equal(isCampusAccountantUser({ isSuperAdmin: true, role: 'Accountant' }), false);
  assert.equal(isCampusAccountantUser({ role: 'level_1_platform_super_admin' }), false);
  assert.equal(
    isCampusAccountantUser({ role: 'Accountant', permissionLevel: 'level_2_client_super_admin' }),
    false
  );
  assert.equal(
    isCampusAccountantUser({ role: 'Accountant', permissionLevel: 'level_3_main_campus_admin' }),
    false
  );
  assert.equal(isCampusAccountantUser({ role: 'Chief Accountant' }), false);
  assert.equal(isCampusAccountantUser({ role: 'Accountant & Finance Director' }), false);
  assert.equal(isCampusAccountantUser({ role: 'Accountant Controller' }), false);

  // Other departmental roles
  assert.equal(isCampusAccountantUser({ role: 'Cashier' }), false);
  assert.equal(isCampusAccountantUser({ role: 'Auditor' }), false);
  assert.equal(isCampusAccountantUser({ role: 'Viewer' }), false);
});

test('isUserPermittedForModule enforces 4-module ceiling for Campus Accountants even with legacy allowedModules', () => {
  const legacyAccountant = {
    role: 'Accountant',
    permissionLevel: 'level_5_departmental_staff',
    allowedModules: [
      'dashboard',
      'erp_overview',
      'erp_fees',
      'pettycash',
      'transaction',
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
  };

  for (const mod of ['dashboard', 'pettycash', 'transaction', 'alltransactions', 'gl_single', 'gl_all']) {
    assert.equal(isUserPermittedForModule(mod, legacyAccountant), true, `Expected ${mod} allowed`);
  }
  for (const mod of ['reports', 'accounts', 'reconciliation', 'cashreconciliation', 'erp_overview', 'erp_fees', 'activity', 'docs', 'campuses']) {
    assert.equal(isUserPermittedForModule(mod, legacyAccountant), false, `Expected ${mod} blocked`);
  }

  // Also blocks expanded modules even if allowedModules is ['all']
  const allAccessAccountant = { role: 'Accountant', allowedModules: ['all'] };
  assert.equal(isUserPermittedForModule('dashboard', allAccessAccountant), true);
  assert.equal(isUserPermittedForModule('gl_single', allAccessAccountant), true);
  assert.equal(isUserPermittedForModule('gl_all', allAccessAccountant), true);
  assert.equal(isUserPermittedForModule('reports', allAccessAccountant), false);

  // Still respects narrower explicit module assignments
  const narrowedAccountant = { role: 'Accountant', allowedModules: ['pettycash', 'transaction'] };
  assert.equal(isUserPermittedForModule('pettycash', narrowedAccountant), true);
  assert.equal(isUserPermittedForModule('transaction', narrowedAccountant), true);
  assert.equal(isUserPermittedForModule('dashboard', narrowedAccountant), false);
  assert.equal(isUserPermittedForModule('alltransactions', narrowedAccountant), false);
});

test('aplusEngine removes express voucher/petty cash, deployment readiness, and shortcuts, and adds General Ledger group', () => {
  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.ok(/_isLevel4Or5=/.test(engineSrc), 'Expected _isLevel4Or5 guard in aplusEngine.js');
  assert.ok(/_isAccountantOnly=/.test(engineSrc), 'Expected _isAccountantOnly guard in aplusEngine.js');

  for (const removed of ['express_voucher', 'express_petty_cash', 'deployment_ready', 'global_search']) {
    assert.ok(!engineSrc.includes(`id:\`${removed}\``), `Expected ${removed} removed from sidebar`);
  }

  assert.ok(engineSrc.includes("group:`General Ledger`"), 'Expected separate General Ledger sidebar group');
  assert.ok(engineSrc.includes("id:`gl_single`,label:`Single Account`"), 'Expected Single Account item');
  assert.ok(engineSrc.includes("id:`gl_all`,label:`All Accounts`"), 'Expected All Accounts item');
  assert.ok(engineSrc.includes("id:`reports`,label:`Financial Reports`,subLabel:`TB, P&L, B/S, Ledgers`,icon:Ee,badge:null,allowed:!_isLevel4Or5&&x(`reports`)"), 'Expected Financial Reports hidden for Level 4/5');
  assert.ok(engineSrc.includes("id:`full_ledger_pdf`,tool:`full_ledger_pdf`,label:`Export Full Ledger PDF`,subLabel:`Master PDF register`,icon:Je,badge:null,allowed:!_isLevel4Or5&&!_isAccountantOnly"), 'Expected Full Ledger PDF hidden for Level 4/5');
  assert.ok(engineSrc.includes("l===`gl_single`&&(0,K.jsx)(Yw,{initialReport:`singleLedger`,ledgerOnly:!0})"), 'Expected gl_single route');
  assert.ok(engineSrc.includes("l===`gl_all`&&(0,K.jsx)(Yw,{initialReport:`allLedgers`,ledgerOnly:!0})"), 'Expected gl_all route');
});

test('AplusTopBar removes Shortcuts and Express Voucher buttons and index/vite add Windows cross-browser prefixes', () => {
  const topBarSrc = readSource('src/components/AplusTopBar.tsx');
  assert.ok(!topBarSrc.includes('title="Power-User Global Search & Keyboard Shortcuts (Ctrl+F / Ctrl+N)"'), 'Shortcuts button should be removed from topbar');
  assert.ok(!topBarSrc.includes('<span>Express Voucher</span>'), 'Express Voucher button should be removed from topbar');

  const cssSrc = readSource('src/index.css');
  for (const prefix of ['-webkit-', '-moz-', '-ms-', '-o-']) {
    assert.ok(cssSrc.includes(prefix), `Expected ${prefix} vendor prefix in index.css`);
  }
  assert.ok(cssSrc.includes('Segoe UI'), 'Expected Windows Segoe UI font fallback in index.css');

  const htmlSrc = readSource('index.html');
  assert.ok(htmlSrc.includes('X-UA-Compatible'), 'Expected X-UA-Compatible meta in index.html');
  assert.ok(htmlSrc.includes('Segoe_UI'), 'Expected Windows Segoe UI fallback in index.html');

  const viteSrc = readSource('vite.config.ts');
  assert.ok(viteSrc.includes('cssTarget:'), 'Expected cssTarget in vite.config.ts');
  assert.ok(viteSrc.includes("chrome87"), 'Expected Windows 7/8 compatible chrome87 target in vite.config.ts');
});

test('firebaseSync gates admin-only writes/listeners and ensures cross-IP heartbeat pulls', () => {
  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.ok(/function commitBatchedSetOpsResilient\b/.test(syncSrc), 'Missing commitBatchedSetOpsResilient');
  assert.ok(/function isImmutableFinalizedVoucherStatus\b/.test(syncSrc), 'Missing isImmutableFinalizedVoucherStatus');
  assert.ok(/function isPermissionDeniedError\b/.test(syncSrc), 'Missing isPermissionDeniedError');
  assert.ok(/if\s*\(\s*isAdmin\s*\)\s*\{[\s\S]{0,600}campuses/.test(syncSrc), 'campuses write should be gated by isAdmin');
  assert.ok(/Boolean\(data\.lastEntityChange\)/.test(syncSrc), 'unsubMaster should check Boolean(data.lastEntityChange)');
  assert.ok(/remoteUpdatedAt === lastAppliedCloudUpdatedAt/.test(syncSrc), 'pullDeltaCloudUpdate should compare remoteUpdatedAt');
  assert.ok(/if\s*\(\s*isAdminBoot\b[\s\S]{0,200}\)\s*\{[\s\S]{0,400}importAll157ChartOfAccountsToCloud/.test(syncSrc), 'COA import should be gated by isAdminBoot');
  assert.ok(/unsubTrash/.test(syncSrc), 'Missing unsubTrash listener');
  assert.ok(/bumpLiveStateHeartbeat\(/.test(syncSrc), 'Missing bumpLiveStateHeartbeat call');
});

test('BulkVoucherAndAccessManager resolves Campus Accountants to CAMPUS_ACCOUNTANT_SIDEBAR_MODULES', () => {
  const bulkSrc = readSource('src/components/BulkVoucherAndAccessManager.tsx');
  assert.ok(/CAMPUS_ACCOUNTANT_SIDEBAR_MODULES/.test(bulkSrc), 'Missing CAMPUS_ACCOUNTANT_SIDEBAR_MODULES');
  assert.ok(/isCampusAccountantUser\(/.test(bulkSrc), 'Missing isCampusAccountantUser');
});

test('new voucher creation flows default to Pending status to satisfy Segregation of Duties', () => {
  const expressVoucher = readSource('src/components/ExpressVoucherModal.tsx');
  assert.ok(!/status:\s*'Posted'/.test(expressVoucher), 'ExpressVoucherModal should not create Posted vouchers');
  assert.ok(/status:\s*'Pending'/.test(expressVoucher), 'ExpressVoucherModal should create Pending vouchers');

  const dailySummary = readSource('src/components/DailyCashSummary.tsx');
  assert.ok(!/status:\s*'Posted'\s*as\s*const/.test(dailySummary), 'DailyCashSummary should not create Posted vouchers');
  assert.ok(/status:\s*'Pending'\s*as\s*const/.test(dailySummary), 'DailyCashSummary should create Pending vouchers');

  const erpSuite = readSource('src/components/ModernErpSuite.tsx');
  assert.ok(!/status:\s*'Posted'/.test(erpSuite), 'ModernErpSuite should not create Posted vouchers');
  assert.ok(!/approvedBy:\s*'Principal \/ Finance Controller'/.test(erpSuite), 'ModernErpSuite should not hardcode approvedBy');

  const voucherDetail = readSource('src/components/VoucherDetailModal.tsx');
  assert.ok(!/status:\s*'Posted'/.test(voucherDetail), 'VoucherDetailModal should not create Posted vouchers');
  assert.ok(/submitted for approval/i.test(voucherDetail), 'VoucherDetailModal should mention submitted for approval');
});

test('Single Account and All Accounts General Ledger fix calculation, filtering, dark-mode contrast, and CSV bugs', () => {
  const engineSrc = readSource('src/core/aplusEngine.js');

  // Fw engine fixes: excludes rejected/cancelled/deleted, guards entries array, uses __doesRecordMatchCampus, numeric coercion, runningSide
  assert.ok(engineSrc.includes('_st===`rejected`||_st===`cancelled`||_st===`deleted`'), 'Fw should exclude rejected/cancelled/deleted vouchers');
  assert.ok(engineSrc.includes('__doesRecordMatchCampus(t.campusId,n,_cmList)'), 'Fw should match campus via __doesRecordMatchCampus');
  assert.ok(engineSrc.includes('Number(en.debit)||0') && engineSrc.includes('Number(en.credit)||0'), 'Fw should coerce debit/credit numerically');
  assert.ok(engineSrc.includes('runningSide:_rs'), 'Fw should compute runningSide Dr/Cr per row');
  assert.ok(engineSrc.includes('a1.voucherNo.localeCompare(b1.voucherNo)'), 'Fw should tie-break same-day rows by voucherNo');

  // Uw All Accounts Ledger fixes: filtered totals over `y`, no dark:bg-slate-900 contrast conflict, dynamic All Accounts label
  const uwStart = engineSrc.indexOf('Uw=({ledgers');
  const uwEnd = engineSrc.indexOf(',Ww=({data:', uwStart);
  const uwBlock = engineSrc.slice(uwStart, uwEnd);
  assert.ok(uwBlock.includes('y.reduce((sum,it)=>sum+(Number(it.totalDebit)||0),0)'), 'Uw totals should sum filtered accounts y');
  assert.ok(!uwBlock.includes('bg-white dark:bg-slate-900'), 'Uw white printable sheet should not use dark:bg-slate-900');
  assert.ok(uwBlock.includes('All Accounts ('), 'Uw should use dynamic All Accounts label');
  assert.ok(uwBlock.includes('e.runningSide||'), 'Uw detailed rows should show Dr/Cr running side');

  // Yw singleLedger fixes: sync selected account ID, Dr/Cr running balance, safe CSV exports with OPENING-B/F
  assert.ok(engineSrc.includes('if(e.length>0&&!e.some(hd=>hd.id===m))h(e[0].id)'), 'Yw should sync selected account ID when accountHeads change');
  assert.ok(engineSrc.includes('_cq=val=>String(val??``).replace'), 'CSV export should escape quotes safely');
  assert.ok(engineSrc.includes('"Running Balance (PKR)","Dr/Cr"'), 'CSV export should include Dr/Cr column');
  assert.ok(engineSrc.includes('"OPENING-B/F","Balance B/F"'), 'CSV export should include OPENING-B/F row');

  // Format 12 General Ledger template removes 50-row truncation and adds totals footer + empty state
  const extSrc = readSource('src/components/ExtendedLedgerAndTrialBalanceTemplates.tsx');
  assert.ok(!extSrc.includes('scopedVouchers.slice(0, 50)'), 'Format 12 should not truncate at 50 rows');
  assert.ok(extSrc.includes('No ledger transactions found'), 'Format 12 should render empty state');
  assert.ok(extSrc.includes('Net Running'), 'Format 12 should display Net Running column');
});

test('non-super global_users sync avoids permission crashes and petty cash offscreen PDF wrapper adds no bottom whitespace', () => {
  const globalSyncSrc = readSource('src/services/globalUserSyncService.ts');
  assert.ok(globalSyncSrc.includes('function buildGlobalUsersQuery('), 'Missing buildGlobalUsersQuery helper');
  assert.ok(globalSyncSrc.includes("where('clientId', '==', cleanClientId)"), 'Expected tenant-scoped global_users query');
  assert.ok(globalSyncSrc.includes("where('uid', '==', cleanUid)"), 'Expected self-scoped global_users fallback query');
  assert.ok(
    !globalSyncSrc.slice(globalSyncSrc.indexOf('export async function fetchGlobalUsersFromCloud'), globalSyncSrc.indexOf('export function subscribeToGlobalUsersFromCloud')).includes('handleFirestoreError'),
    'fetchGlobalUsersFromCloud should not throw raw handleFirestoreError JSON during sync'
  );
  assert.ok(
    globalSyncSrc.slice(globalSyncSrc.indexOf('export function subscribeToGlobalUsersFromCloud'), globalSyncSrc.indexOf('export async function deleteGlobalUserAccount')).includes('detachSnapshot();'),
    'subscribeToGlobalUsersFromCloud should detach on permission-denied'
  );

  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.ok(syncSrc.includes('function formatSyncErrorMessage('), 'Missing formatSyncErrorMessage helper');
  assert.ok(syncSrc.includes('await updateDoc(doc(db, \'organizations\', orgId, \'snapshots\', \'live_state\')'), 'bumpLiveStateHeartbeat should use updateDoc');
  assert.ok(syncSrc.includes('fetchGlobalUsersFromCloud(userQueryScope).catch('), 'Startup sync should guard fetchGlobalUsersFromCloud');
  assert.ok(syncSrc.includes('if (auth.currentUser && isClientAdminProfile(getVerifiedProfile()))'), 'aplus-coa-imported listener should be admin-gated');
  assert.ok(syncSrc.includes('getCampusScopedCollectionQuery(listenOrgId, \'vouchers\', serverMembershipCampusId)'), 'Realtime voucher listener should pass serverMembershipCampusId');

  const topBarSrc = readSource('src/components/AplusTopBar.tsx');
  assert.ok(topBarSrc.includes('parsed && typeof parsed.error === \'string\''), 'TopBar should format JSON Firestore errors into readable text');

  const ownerHubSrc = readSource('src/components/ClientOwnerManagementHub.tsx');
  assert.ok(ownerHubSrc.includes('{ clientId: userClientId, isPlatformSuperAdmin: false }'), 'ClientOwnerManagementHub should scope global_users subscription');

  const cssSrc = readSource('src/index.css');
  assert.ok(cssSrc.includes('animation: auroraPanelEnter 0.2s cubic-bezier(0.16, 1, 0.3, 1) backwards;'), 'aurora-panel-enter should release transform after entrance');

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.ok(engineSrc.includes('style:{position:`fixed`,left:`-99999px`,top:0,width:`0px`,height:`0px`,overflow:`hidden`,opacity:0,pointerEvents:`none`}'), 'Petty cash offscreen PDF wrapper must have 0 height and overflow hidden');
});

test('Single Account (gl_single) and All Accounts (gl_all) General Ledger stay active without redirecting back to Petty Cash', () => {
  // Campus accountant with legacy allowedModules (missing gl_single/gl_all)
  const tariqLegacy = {
    role: 'Accountant',
    permissionLevel: 'level_5_departmental_staff',
    allowedModules: ['pettycash', 'transaction', 'alltransactions', 'reports'],
  };
  assert.equal(isUserPermittedForModule('gl_single', tariqLegacy), true);
  assert.equal(isUserPermittedForModule('gl_all', tariqLegacy), true);
  assert.equal(isUserPermittedForModule('reports', tariqLegacy), false);

  // Non-accountant Level 4 sub-campus admin with explicit reports module
  const subAdminLegacy = {
    role: 'Principal',
    permissionLevel: 'level_4_sub_campus_admin',
    allowedModules: ['dashboard', 'pettycash', 'reports'],
  };
  assert.equal(isUserPermittedForModule('gl_single', subAdminLegacy), true);
  assert.equal(isUserPermittedForModule('gl_all', subAdminLegacy), true);

  // Level 2 & 3 admins with selective list still allowed GL views
  const mainAdmin = {
    role: 'level_3_main_campus_admin',
    permissionLevel: 'level_3_main_campus_admin',
    allowedModules: ['dashboard', 'pettycash'],
  };
  assert.equal(isUserPermittedForModule('gl_single', mainAdmin), true);
  assert.equal(isUserPermittedForModule('gl_all', mainAdmin), true);

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.ok(engineSrc.includes('{id:`gl_single`,label:`General Ledger — Single Account`'), 'Module registry b must include gl_single');
  assert.ok(engineSrc.includes('{id:`gl_all`,label:`General Ledger — All Accounts`'), 'Module registry b must include gl_all');
  assert.ok(engineSrc.includes('(e===`gl_single`||e===`gl_all`)?(_isSup||'), 'isModuleAllowed ($e) must permit gl_single and gl_all');
  assert.ok(engineSrc.includes("_ex.push(`gl_single`,`gl_all`)"), 'getUserAllowedModules (Qe) must include gl_single/gl_all for accountants or reports users');

  const routesSrc = readSource('src/utils/appRoutes.ts');
  assert.ok(routesSrc.includes("gl_single: '/general-ledger/single-account'"), 'appRoutes should map gl_single');
  assert.ok(routesSrc.includes("gl_all: '/general-ledger/all-accounts'"), 'appRoutes should map gl_all');
});

test('Report signatures keep only accountant Prepared By name and Date, blank all other slots, and remove Official Stamp box', () => {
  const sigSrc = readSource('src/components/ReportSignatureManager.tsx');
  assert.ok(!sigSrc.includes('[ AFFIX SEAL ]'), 'Official Stamp [ AFFIX SEAL ] box should be removed');
  assert.ok(!sigSrc.includes('Show Official Stamp Box'), 'Official Stamp checkbox should be removed');
  assert.ok(!sigSrc.includes("personName: 'Accounts Officer'"), 'Default Prepared By should not hardcode Accounts Officer');
  assert.ok(!sigSrc.includes("personName: 'Authorized Controller'"), 'Default Approved By should not hardcode Authorized Controller');
  assert.ok(sigSrc.includes('includeStampBox: false'), 'Default signature rule should disable stamp box');
  assert.ok(sigSrc.includes('currentUser?.name || currentUser?.username || preparedBy'), 'Prepared By should use logged-in accountant name');
  assert.ok(sigSrc.includes("const displayName = isPreparedBySlot(p) ? accountantName : '';"), 'Non-prepared signature cells must stay blank');

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.ok(!engineSrc.includes('[ AFFIX SEAL ]'), 'aplusEngine HwOrig should remove [ AFFIX SEAL ]');
  assert.ok(!engineSrc.includes('includeStampBox:!0'), 'No report call should force includeStampBox:!0');
  assert.ok(engineSrc.includes('includeStampBox:c=!1'), 'HwOrig should default includeStampBox to false');
});

test('General Ledger Single & All Accounts PDF downloads use vector jsPDF matching the exact on-screen A4 pattern', () => {
  const pdfSrc = readSource('src/utils/generalLedgerPdfExport.ts');
  assert.ok(pdfSrc.includes('export function buildSingleAccountLedgerPdfDoc('), 'Missing Single Account PDF builder');
  assert.ok(pdfSrc.includes('export function buildAllAccountsLedgerPdfDoc('), 'Missing All Accounts PDF builder');
  assert.ok(
    pdfSrc.includes("const headers = [\n    'Prepared By',\n    'Checked By',\n    'Verified By',\n    'Recommended By',\n    'Approved By',\n    'Date',\n  ];"),
    'PDF signature block should have exact 6 columns'
  );
  assert.ok(!pdfSrc.includes('AFFIX SEAL'), 'PDF must not include Official Stamp / AFFIX SEAL');
  assert.ok(!pdfSrc.includes('OFFICIAL STAMP'), 'PDF must not include OFFICIAL STAMP');
  assert.ok(pdfSrc.includes('const logoSize = 15;'), 'PDF logo must use a fixed compact size');
  assert.ok(pdfSrc.includes("doc.text('CAMPUS NAME'"), 'PDF must draw the CAMPUS NAME boxed card');

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.ok(engineSrc.includes('downloadSingleAccountLedgerPdf as __downloadSingleGlPdf'), 'aplusEngine should import Single GL PDF exporter');
  assert.ok(engineSrc.includes('downloadAllAccountsLedgerPdf as __downloadAllGlPdf'), 'aplusEngine should import All GL PDF exporter');
  assert.ok(engineSrc.includes('window.__APLUS_LAST_ALL_LEDGERS_VIEW__'), 'Uw should sync active filtered accounts & view mode for PDF parity');
  assert.ok(engineSrc.includes('onclone:_fixClone'), 'Ew fallback PDF exporter should sanitize cloned iframe styles & logo size');
  assert.ok(!engineSrc.includes('className:`official-report-header text-black font-sans bg-white dark:bg-slate-900'), 'Vw header must not leak dark background');

  const cssSrc = readSource('src/index.css');
  assert.ok(cssSrc.includes('.official-report-header img'), 'Print CSS should constrain report header logo dimensions');
});

test('Sidebar exposes BPV, BRV, CPV, CRV, and JV directly and opens Voucher Entry pre-selected for each type', () => {
  const routesSrc = readSource('src/utils/appRoutes.ts');
  for (const [tab, route] of [
    ['voucher_bpv', '/voucher-entry/bpv'],
    ['voucher_brv', '/voucher-entry/brv'],
    ['voucher_cpv', '/voucher-entry/cpv'],
    ['voucher_crv', '/voucher-entry/crv'],
    ['voucher_jv', '/voucher-entry/jv'],
  ]) {
    assert.ok(routesSrc.includes(`${tab}: '${route}'`), `Missing route for ${tab}`);
  }

  const accountant = { role: 'Accountant', permissionLevel: 'level_5_departmental_staff', allowedModules: ['pettycash', 'transaction', 'alltransactions'] };
  const auditor = { role: 'Auditor', permissionLevel: 'level_5_departmental_staff', readOnly: true, allowedModules: ['dashboard', 'transaction', 'alltransactions'] };
  const noTxAccountant = { role: 'Accountant', permissionLevel: 'level_5_departmental_staff', allowedModules: ['pettycash'] };
  for (const mod of ['voucher_bpv', 'voucher_brv', 'voucher_cpv', 'voucher_crv', 'voucher_jv']) {
    assert.equal(isUserPermittedForModule(mod, accountant), true, `Expected ${mod} allowed for accountant`);
    assert.equal(isUserPermittedForModule(mod, auditor), false, `Expected ${mod} blocked for read-only auditor`);
    assert.equal(isUserPermittedForModule(mod, noTxAccountant), false, `Expected ${mod} blocked when transaction is disallowed`);
  }

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.ok(engineSrc.includes('group:`Voucher Entry`'), 'Missing Voucher Entry sidebar group');
  for (const id of ['voucher_bpv', 'voucher_brv', 'voucher_cpv', 'voucher_crv', 'voucher_jv']) {
    assert.ok(engineSrc.includes(`id:\`${id}\``), `Missing sidebar/registry item ${id}`);
  }
  assert.ok(engineSrc.includes('kw=({initialVoucherType:_initVt}={})=>'), 'kw should accept initialVoucherType');
  assert.ok(engineSrc.includes('(0,v.useEffect)(()=>{if(_initVt)T(_initVt)},[_initVt])'), 'kw should sync voucherType on sidebar switch');
  assert.ok(engineSrc.includes('!_pwIsL45&&(0,K.jsxs)(`div`,{className:`flex flex-wrap items-center gap-2`,children:[_pwCanAll?'), 'Petty Cash top action buttons should be hidden for Level 4/5 users');
  assert.ok(engineSrc.includes('!_kwIsL45&&(0,K.jsxs)(`div`,{className:`flex flex-wrap items-center gap-1.5`,children:[(0,K.jsx)(`button`,{type:`button`,onClick:()=>oe(`bankPayment`)'), 'Voucher Entry top action buttons should be hidden for Level 4/5 users');
  assert.ok(engineSrc.includes('orientation:`portrait`,ledgers:Array.isArray(_vw.ledgers)'), 'All Accounts GL PDF should export in portrait mode');
});

test('Selective Role Modules exposes individual BPV/BRV/CPV/CRV/JV checkboxes and enforces per-voucher access', () => {
  const selectiveIds = SYSTEM_SELECTIVE_MODULE_LIST.map((m) => m.id);
  assert.ok(!selectiveIds.includes('transaction'), 'Combined transaction checkbox should be replaced by individual voucher entries');
  for (const id of VOUCHER_TYPE_MODULE_IDS) {
    assert.ok(selectiveIds.includes(id), `Expected ${id} in SYSTEM_SELECTIVE_MODULE_LIST`);
  }

  assert.deepEqual(expandLegacyTransactionModule(['pettycash', 'transaction', 'alltransactions']), [
    'pettycash',
    'voucher_bpv',
    'voucher_brv',
    'voucher_cpv',
    'voucher_crv',
    'voucher_jv',
    'alltransactions',
  ]);
  assert.deepEqual(expandLegacyTransactionModule(['pettycash', 'transaction', 'voucher_cpv']), [
    'pettycash',
    'voucher_cpv',
  ]);
  assert.deepEqual(expandLegacyTransactionModule(['voucher_cpv', 'voucher_crv']), [
    'voucher_cpv',
    'voucher_crv',
  ]);

  const cashOnlyUser = {
    role: 'Accountant',
    permissionLevel: 'level_5_departmental_staff',
    allowedModules: ['pettycash', 'voucher_cpv', 'voucher_crv'],
  };
  assert.equal(isUserPermittedForModule('voucher_cpv', cashOnlyUser), true);
  assert.equal(isUserPermittedForModule('voucher_crv', cashOnlyUser), true);
  assert.equal(isUserPermittedForModule('voucher_bpv', cashOnlyUser), false);
  assert.equal(isUserPermittedForModule('voucher_brv', cashOnlyUser), false);
  assert.equal(isUserPermittedForModule('voucher_jv', cashOnlyUser), false);
  assert.equal(isUserPermittedForModule('transaction', cashOnlyUser), true);

  const engineSrc = readSource('src/core/aplusEngine.js');
  for (const id of VOUCHER_TYPE_MODULE_IDS) {
    assert.ok(engineSrc.includes(`allowed:x(\`${id}\`)`), `Sidebar voucher item ${id} must check individual permission`);
  }

  const adminSrc = readSource('src/components/PlatformSiteAdminHub.tsx');
  assert.ok(adminSrc.includes('expandLegacyTransactionModule(defaults)'), 'Role defaults should expand legacy transaction key');
  assert.ok(adminSrc.includes('expandLegacyTransactionModule(existingMods)'), 'Edit modal should expand legacy transaction key');
  assert.ok(adminSrc.includes("userFormAllowedModules.filter((m) => m !== 'transaction')"), 'Saving user should strip stale standalone transaction key');

  const bulkSrc = readSource('src/components/BulkVoucherAndAccessManager.tsx');
  assert.ok(bulkSrc.includes('const expandedPreviewModules = expandLegacyTransactionModule(previewProfile.modules);'), 'Role preview hook should expand legacy transaction key');
  assert.ok(bulkSrc.includes('expandLegacyTransactionModule(merged.modules)'), 'Stored visibility loader should expand legacy transaction key');
  assert.ok(bulkSrc.includes('...VOUCHER_TYPE_MODULE_IDS,'), 'Default visibility profiles and presets should include individual voucher entries');
  assert.ok(
    engineSrc.includes("{key:`vouchers`,group:`Voucher Entry`,items:[{id:`voucher_bpv`,label:`BPV — Bank Payment`"),
    'Sidebar should display the Voucher Entry group with BPV, BRV, CPV, CRV, and JV entries'
  );
});

test('BulkVoucherApprovalHub locks campus display to login branch, Voucher Entry locks Voucher Type to sidebar, and sync retry passes serverMembershipCampusId', () => {
  const bulkHubSrc = readSource('src/components/BulkVoucherApprovalHub.tsx');
  assert.ok(
    bulkHubSrc.includes('title="Campus is locked to your assigned login branch"'),
    'BulkVoucherApprovalHub should render a locked campus display for campus-scoped users'
  );
  assert.ok(
    bulkHubSrc.includes('All Campuses ({scopedCampuses.length})'),
    'BulkVoucherApprovalHub dropdown should count scopedCampuses instead of unfiltered campuses'
  );
  assert.ok(
    bulkHubSrc.includes('{scopedCampuses.map((c) => ('),
    'BulkVoucherApprovalHub dropdown should list only scopedCampuses'
  );
  assert.ok(
    bulkHubSrc.includes('if (!canSwitchCampuses) return;'),
    'BulkVoucherApprovalHub onChange should ignore campus switching when locked'
  );

  const engineSrc = readSource('src/core/aplusEngine.js');
  assert.ok(
    engineSrc.includes('title:`Select voucher type from the sidebar`'),
    'Voucher Entry (kw) should replace the Voucher Type dropdown with a locked display box'
  );
  const vtIdx = engineSrc.indexOf('children:`Voucher Type`');
  const vnIdx = engineSrc.indexOf('children:`Voucher #`', vtIdx);
  assert.ok(vtIdx > -1 && vnIdx > vtIdx, 'Expected Voucher Type and Voucher # fields in kw');
  assert.ok(
    !engineSrc.slice(vtIdx, vnIdx).includes('`select`'),
    'Voucher Entry Voucher Type field must not render a select dropdown'
  );

  const syncSrc = readSource('src/services/firebaseSync.ts');
  assert.ok(
    syncSrc.includes('orgIds.map((oid) => fetchOrgCollectionsFromFirestore(oid, serverMembershipCampusId))'),
    'syncAllRemainingSubCampusData retry should pass serverMembershipCampusId'
  );
});

