import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DurableRepository } from '../src/server/durable/repository';
import { contextFromMembership } from '../src/server/authentication';
import type { Store, UnitOfWork } from '../src/server/durable/store';

class MemoryStore implements Store {
  data = new Map<string, any>();
  queue = Promise.resolve();
  transaction<T>(work: (tx: UnitOfWork) => Promise<T>): Promise<T> {
    const result = this.queue.then(async () => {
      const draft = new Map(structuredClone([...this.data]));
      let written = false;
      const read = () => {
        assert.equal(written, false, 'Firestore reads must precede writes');
      };
      const out = await work({
        get: async (p) => {
          read();
          return draft.has(p) ? { ...draft.get(p), id: p.split('/').at(-1) } : null;
        },
        list: async (p) => {
          read();
          return [...draft]
            .filter(([k]) => k.startsWith(p + '/') && k.split('/').length === p.split('/').length + 1)
            .map(([k, v]) => ({ ...v, id: k.split('/').at(-1) }));
        },
        create: (p, v) => {
          written = true;
          assert.ok(!draft.has(p), 'create must not overwrite');
          draft.set(p, structuredClone(v));
        },
        set: (p, v) => {
          written = true;
          draft.set(p, structuredClone(v));
        },
      });
      this.data = draft;
      return out;
    });
    this.queue = result.then(() => {}, () => {});
    return result;
  }
}

const owner = contextFromMembership('owner', {
  name: 'Platform Owner',
  permissionLevel: 'level_1_platform_super_admin',
  status: 'active',
});
const admin = contextFromMembership('admin-a', {
  name: 'Client Admin',
  permissionLevel: 'level_2_client_super_admin',
  clientId: 'alpha',
  status: 'active',
});
const staffA = contextFromMembership('staff-a', {
  name: 'Accountant A',
  permissionLevel: 'level_4_sub_campus_admin',
  clientId: 'alpha',
  campusId: 'campus-a',
  status: 'active',
});
const staffB = contextFromMembership('staff-b', {
  name: 'Accountant B',
  permissionLevel: 'level_4_sub_campus_admin',
  clientId: 'alpha',
  campusId: 'campus-b',
  status: 'active',
});
const approverA = contextFromMembership('approver-a', {
  name: 'Approver A',
  permissionLevel: 'level_4_sub_campus_admin',
  role: 'approver',
  clientId: 'alpha',
  campusId: 'campus-a',
  status: 'active',
});
const mainApprover = contextFromMembership('main-approver', {
  name: 'Main Campus Approver',
  permissionLevel: 'level_3_main_campus_admin',
  clientId: 'alpha',
  campusId: 'campus-a',
  status: 'active',
});
const viewerA = contextFromMembership('viewer-a', {
  name: 'Viewer A',
  permissionLevel: 'level_2_client_super_admin',
  role: 'viewer',
  readOnly: true,
  clientId: 'alpha',
  campusId: 'campus-a',
  status: 'active',
});
const auditorA = contextFromMembership('auditor-a', {
  name: 'Auditor A',
  permissionLevel: 'level_5_departmental_staff',
  role: 'auditor',
  readOnly: true,
  clientId: 'alpha',
  campusId: 'campus-a',
  status: 'active',
});

async function setup() {
  const store = new MemoryStore();
  const repo = new DurableRepository(store);
  await repo.createClient(owner, { id: 'alpha', name: 'Alpha Schools' });
  await repo.createClient(owner, { id: 'beta', name: 'Beta Schools' });
  await repo.createCampus(admin, 'alpha', { id: 'campus-a', code: 'A', name: 'Campus A' });
  await repo.createCampus(admin, 'alpha', { id: 'campus-b', code: 'B', name: 'Campus B' });
  const cash = await repo.createAccount(admin, 'alpha', { group: '1001', name: 'Cash', category: 'Asset' });
  const rev = await repo.createAccount(admin, 'alpha', { group: '4001', name: 'Fees', category: 'Revenue' });
  const voucher = {
    voucherNo: 'JV-101',
    campusId: 'campus-a',
    date: '2026-10-21',
    voucherType: 'JV',
    status: 'Draft',
    narration: 'RBAC verification entry',
    entries: [
      { accountCode: cash.code, debit: 500, credit: 0 },
      { accountCode: rev.code, debit: 0, credit: 500 },
    ],
  };
  return { repo, voucher };
}

test('viewer and auditor roles cannot perform any write or admin mutation', async () => {
  const { repo, voucher } = await setup();
  const draft = await repo.saveVoucher(staffA, 'alpha', voucher);

  for (const readOnlyUser of [viewerA, auditorA]) {
    await assert.rejects(
      repo.saveVoucher(readOnlyUser, 'alpha', { ...voucher, voucherNo: 'JV-RO' }),
      (e: any) => e.status === 403 && e.code === 'READ_ONLY_ACCESS'
    );
    await assert.rejects(
      repo.saveVoucher(readOnlyUser, 'alpha', { ...voucher, status: 'Posted' }, draft.id, draft.revision),
      (e: any) => e.status === 403 && e.code === 'READ_ONLY_ACCESS'
    );
    await assert.rejects(
      repo.deleteVoucher(readOnlyUser, 'alpha', draft.id, draft.revision, 'unauthorized'),
      (e: any) => e.status === 403 && e.code === 'READ_ONLY_ACCESS'
    );
    await assert.rejects(
      repo.createPettyCash(readOnlyUser, 'alpha', {
        campusId: 'campus-a',
        date: '2026-10-21',
        direction: 'out',
        amount: 10,
        description: 'Denied',
        requestId: `ro-${readOnlyUser.userId}`,
      }),
      (e: any) => e.status === 403 && e.code === 'READ_ONLY_ACCESS'
    );
    await assert.rejects(
      repo.createCampus(readOnlyUser, 'alpha', { id: 'campus-c', code: 'C', name: 'Campus C' }),
      (e: any) => e.status === 403 && e.code === 'READ_ONLY_ACCESS'
    );
    await assert.rejects(
      repo.createAccount(readOnlyUser, 'alpha', { group: '5001', name: 'Denied', category: 'Expense' }),
      (e: any) => e.status === 403 && e.code === 'READ_ONLY_ACCESS'
    );
    await assert.rejects(
      repo.closePeriod(readOnlyUser, 'alpha', { start: '2026-10-01', end: '2026-10-31' }),
      (e: any) => e.status === 403 && e.code === 'READ_ONLY_ACCESS'
    );
  }
});

test('auditor can read own-tenant audit trail but is blocked cross-tenant', async () => {
  const { repo, voucher } = await setup();
  await repo.saveVoucher(staffA, 'alpha', voucher);
  const logs = await repo.list(auditorA, 'alpha', 'audit');
  assert.ok(logs.length > 0);
  await assert.rejects(
    repo.list(auditorA, 'beta', 'audit'),
    (e: any) => e.status === 403
  );
  await assert.rejects(
    repo.list(staffA, 'alpha', 'audit'),
    (e: any) => e.status === 403
  );
});

test('segregation of duties blocks creating posted/rejected vouchers and self-approval', async () => {
  const { repo, voucher } = await setup();

  await assert.rejects(
    repo.saveVoucher(admin, 'alpha', { ...voucher, status: 'Posted' }),
    (e: any) => e.status === 403 && e.code === 'SEGREGATION_OF_DUTIES_VIOLATION'
  );
  await assert.rejects(
    repo.saveVoucher(approverA, 'alpha', { ...voucher, status: 'Rejected' }),
    (e: any) => e.status === 403 && e.code === 'SEGREGATION_OF_DUTIES_VIOLATION'
  );

  const ownDraft = await repo.saveVoucher(approverA, 'alpha', voucher);
  await assert.rejects(
    repo.saveVoucher(approverA, 'alpha', { ...voucher, status: 'Posted' }, ownDraft.id, ownDraft.revision),
    (e: any) => e.status === 403 && e.code === 'SEGREGATION_OF_DUTIES_VIOLATION'
  );
  await assert.rejects(
    repo.saveVoucher(approverA, 'alpha', { ...voucher, status: 'Rejected' }, ownDraft.id, ownDraft.revision),
    (e: any) => e.status === 403 && e.code === 'SEGREGATION_OF_DUTIES_VIOLATION'
  );

  const adminDraft = await repo.saveVoucher(admin, 'alpha', { ...voucher, voucherNo: 'JV-102' });
  await assert.rejects(
    repo.saveVoucher(admin, 'alpha', { ...voucher, voucherNo: 'JV-102', status: 'Posted' }, adminDraft.id, adminDraft.revision),
    (e: any) => e.status === 403 && e.code === 'SEGREGATION_OF_DUTIES_VIOLATION'
  );
});

test('authorized approvers can approve another user voucher only within their allowed campus', async () => {
  const { repo, voucher } = await setup();
  const draftA = await repo.saveVoucher(staffA, 'alpha', voucher);
  const postedA = await repo.saveVoucher(approverA, 'alpha', { ...voucher, status: 'Posted' }, draftA.id, draftA.revision);
  assert.equal(postedA.status, 'Posted');
  assert.equal(postedA.approvedBy, 'approver-a');
  assert.ok(postedA.approvedAt);

  const draftB = await repo.saveVoucher(staffB, 'alpha', {
    ...voucher,
    voucherNo: 'JV-201',
    campusId: 'campus-b',
  });
  await assert.rejects(
    repo.saveVoucher(approverA, 'alpha', { ...voucher, voucherNo: 'JV-201', campusId: 'campus-b', status: 'Posted' }, draftB.id, draftB.revision),
    (e: any) => e.status === 403 && e.code === 'CAMPUS_ACCESS_DENIED'
  );

  const draftA2 = await repo.saveVoucher(staffA, 'alpha', { ...voucher, voucherNo: 'JV-103' });
  const rejectedA2 = await repo.saveVoucher(mainApprover, 'alpha', { ...voucher, voucherNo: 'JV-103', status: 'Rejected' }, draftA2.id, draftA2.revision);
  assert.equal(rejectedA2.status, 'Rejected');
  assert.equal(rejectedA2.rejectedBy, 'main-approver');

  const auditLogs = await repo.list(admin, 'alpha', 'audit');
  assert.ok(auditLogs.some((l) => l.action === 'voucher.approve' && l.targetId === draftA.id));
  assert.ok(auditLogs.some((l) => l.action === 'voucher.reject' && l.targetId === draftA2.id));
});

test('firestore.rules enforces RBAC, campus isolation, immutable audits, and no credential storage', () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rules, /function isWritableMember\(\)/);
  assert.match(rules, /function isApproverForTenant\(clientId\)/);
  assert.match(rules, /function canAccessCampus\(clientId, campusId\)/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /match \/audit\/\{logId\}[\s\S]*?allow update, delete: if false;/);
  assert.match(rules, /match \/activity_logs\/\{docId\}[\s\S]*?allow update, delete: if false;/);
  assert.match(rules, /!\('password' in incoming\(\)\)/);
  assert.match(rules, /!\('dynamicToken' in incoming\(\)\)/);
  assert.match(rules, /existing\(\)\.createdByUid != request\.auth\.uid/);
  assert.doesNotMatch(rules, /match \/\{subcollection\}\/\{docId\}/);
});

test('firebase-blueprint.json is synced without plaintext credential fields', () => {
  const blueprint = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8'));
  const cred = blueprint.entities.CampusCredential;
  assert.equal(cred.properties.password, undefined);
  assert.equal(cred.properties.dynamicToken, undefined);
  assert.ok(!cred.required.includes('password'));
  assert.equal(blueprint.entities.Membership.properties.readOnly.type, 'boolean');
  assert.equal(blueprint.entities.Voucher.properties.createdByUid.type, 'string');
});
