import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CAMPUS_ACCOUNTANT_SIDEBAR_MODULES,
  SELECTIVE_ROLE_PRESETS,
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
