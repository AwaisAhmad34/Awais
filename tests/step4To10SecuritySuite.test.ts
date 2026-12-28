import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  scanForUnsafeKeys,
  sanitizePlainText,
  sanitizeCsvCell,
  isSafeHttpUrl,
  validateUploadedTextContent,
  redactSensitiveFields,
} from '../src/server/inputSecurity';
import { encryptBackupPayload, decryptBackupPayload } from '../src/server/backupCrypto';
import { recordSecurityEvent, listRecentSecurityEvents, __resetSecurityAuditLogsForTests } from '../src/server/securityAuditLog';
import { DurableRepository } from '../src/server/durable/repository';
import { contextFromMembership } from '../src/server/authentication';
import { validateImportFile, validateUploadedTextContentClient, sanitizeCsvFormulaCell } from '../src/utils/fileUploadGuard';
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

const owner = contextFromMembership('owner', { name: 'Owner', permissionLevel: 'level_1_platform_super_admin', status: 'active' });
const admin = contextFromMembership('admin', { name: 'Admin', permissionLevel: 'level_2_client_super_admin', clientId: 'alpha', status: 'active' });
const accountantA = contextFromMembership('acct-a', { name: 'Acct A', permissionLevel: 'level_4_sub_campus_admin', clientId: 'alpha', campusId: 'campus-a', status: 'active' });
const approverA = contextFromMembership('appr-a', { name: 'Appr A', permissionLevel: 'level_3_main_campus_admin', role: 'approver', clientId: 'alpha', campusId: 'campus-a', status: 'active' });

async function buildFixture() {
  const store = new MemoryStore();
  const repo = new DurableRepository(store);
  await repo.createClient(owner, { id: 'alpha', name: 'Alpha School' });
  await repo.createCampus(admin, 'alpha', { id: 'campus-a', code: 'A', name: 'Campus A' });
  const cash = await repo.createAccount(admin, 'alpha', { group: '1001', name: 'Cash in Hand', category: 'Asset' });
  const fees = await repo.createAccount(admin, 'alpha', { group: '4001', name: 'Tuition Fees', category: 'Revenue' });
  const exp = await repo.createAccount(admin, 'alpha', { group: '5001', name: 'Utilities', category: 'Expense' });
  return { repo, cash, fees, exp };
}

test('Step 4: rejects prototype-pollution and NoSQL operator keys, sanitizes XSS & CSV formulas', () => {
  const protoPayload = JSON.parse('{"__proto__":{"isAdmin":true}}');
  assert.equal(scanForUnsafeKeys(protoPayload).safe, false);
  assert.equal(scanForUnsafeKeys({ email: { $ne: '' } }).safe, false);
  assert.equal(scanForUnsafeKeys({ user: { constructor: {} } }).safe, false);
  assert.equal(scanForUnsafeKeys({ name: 'Safe Campus', amount: 100 }).safe, true);

  assert.equal(sanitizePlainText('Hello <script>alert(1)</script> world\0'), 'Hello  world');
  assert.equal(sanitizeCsvCell('=CMD|\' /C calc\'!A0'), "'=CMD|' /C calc'!A0");
  assert.equal(sanitizeCsvFormulaCell('+1+1'), "'+1+1");
  assert.equal(sanitizeCsvFormulaCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.equal(sanitizeCsvFormulaCell('-500.25'), '-500.25');

  assert.equal(isSafeHttpUrl('https://aplus-omega.vercel.app/reports'), true);
  assert.equal(isSafeHttpUrl('/vouchers'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
});

test('Step 4: upload validators reject unsupported extensions, oversized files, binary bytes, and bad JSON', () => {
  assert.equal(validateImportFile({ name: 'malware.exe', size: 100 }, { allowedExtensions: ['.csv', '.json'] }).valid, false);
  assert.equal(validateImportFile({ name: 'huge.csv', size: 20 * 1024 * 1024 }, { allowedExtensions: ['.csv'], maxBytes: 5 * 1024 * 1024 }).valid, false);
  assert.equal(validateImportFile({ name: 'empty.csv', size: 0 }, { allowedExtensions: ['.csv'] }).valid, false);
  assert.equal(validateImportFile({ name: 'vouchers.csv', size: 2048 }, { allowedExtensions: ['.csv', '.json'] }).valid, true);

  assert.equal(validateUploadedTextContent('bad.csv', 'a,b\0c,d', { allowedExtensions: ['.csv'], maxBytes: 1024 }).valid, false);
  assert.equal(validateUploadedTextContent('bad.json', '{"$gt":1}', { allowedExtensions: ['.json'], maxBytes: 1024 }).valid, false);
  assert.equal(validateUploadedTextContent('ok.json', '{"items":[1,2]}', { allowedExtensions: ['.json'], maxBytes: 1024 }).valid, true);
  assert.equal(validateUploadedTextContentClient('bad.csv', 'header\0binary').valid, false);
});

test('Step 5: server generates sequential voucher numbers, uses minor-unit cents, and blocks unbalanced entries', async () => {
  const { repo, cash, fees } = await buildFixture();
  const v1 = await repo.saveVoucher(accountantA, 'alpha', {
    voucherNo: 'AUTO',
    campusId: 'campus-a',
    date: '2026-10-21',
    voucherType: 'JV',
    narration: 'Auto seq 1 <script>alert(1)</script>',
    entries: [
      { accountCode: cash.code, debit: 10.1, credit: 0 },
      { accountCode: fees.code, debit: 0, credit: 10.1 },
    ],
  }, undefined, undefined, '203.0.113.5');
  const v2 = await repo.saveVoucher(accountantA, 'alpha', {
    voucherNo: 'AUTO',
    campusId: 'campus-a',
    date: '2026-10-21',
    voucherType: 'JV',
    narration: 'Auto seq 2',
    entries: [
      { accountCode: cash.code, debit: 20.2, credit: 0 },
      { accountCode: fees.code, debit: 0, credit: 20.2 },
    ],
  });

  assert.equal(v1.voucherNo, 'JV-2026-0001');
  assert.equal(v2.voucherNo, 'JV-2026-0002');
  assert.equal(v1.totalDebitCents, 1010);
  assert.equal(v1.totalCreditCents, 1010);
  assert.ok(!v1.narration.includes('<script>'));

  await assert.rejects(
    repo.saveVoucher(accountantA, 'alpha', {
      voucherNo: 'AUTO',
      campusId: 'campus-a',
      date: '2026-10-21',
      voucherType: 'JV',
      narration: 'Unbalanced',
      entries: [
        { accountCode: cash.code, debit: 100, credit: 0 },
        { accountCode: fees.code, debit: 0, credit: 99.99 },
      ],
    }),
    (e: any) => e.status === 400 && e.code === 'UNBALANCED_VOUCHER'
  );
});

test('Step 5: posted vouchers can only be reversed once and negative cash/bank balances are blocked', async () => {
  const { repo, cash, fees, exp } = await buildFixture();

  // Attempt to spend cash before any inflow -> blocked!
  const spendDraft = await repo.saveVoucher(accountantA, 'alpha', {
    voucherNo: 'CPV-1',
    campusId: 'campus-a',
    date: '2026-10-21',
    voucherType: 'CPV',
    narration: 'Electricity bill',
    entries: [
      { accountCode: exp.code, debit: 500, credit: 0 },
      { accountCode: cash.code, debit: 0, credit: 500 },
    ],
  });
  await assert.rejects(
    repo.saveVoucher(approverA, 'alpha', {
      voucherNo: 'CPV-1',
      campusId: 'campus-a',
      date: '2026-10-21',
      voucherType: 'CPV',
      narration: 'Electricity bill',
      status: 'Posted',
      entries: [
        { accountCode: exp.code, debit: 500, credit: 0 },
        { accountCode: cash.code, debit: 0, credit: 500 },
      ],
    }, spendDraft.id, spendDraft.revision),
    (e: any) => e.status === 409 && e.code === 'NEGATIVE_BALANCE_BLOCKED'
  );

  // Deposit cash first, then post and reverse
  const inflowDraft = await repo.saveVoucher(accountantA, 'alpha', {
    voucherNo: 'CRV-1',
    campusId: 'campus-a',
    date: '2026-10-21',
    voucherType: 'CRV',
    narration: 'Fee receipt',
    entries: [
      { accountCode: cash.code, debit: 1000, credit: 0 },
      { accountCode: fees.code, debit: 0, credit: 1000 },
    ],
  });
  const posted = await repo.saveVoucher(approverA, 'alpha', {
    voucherNo: 'CRV-1',
    campusId: 'campus-a',
    date: '2026-10-21',
    voucherType: 'CRV',
    narration: 'Fee receipt',
    status: 'Posted',
    entries: [
      { accountCode: cash.code, debit: 1000, credit: 0 },
      { accountCode: fees.code, debit: 0, credit: 1000 },
    ],
  }, inflowDraft.id, inflowDraft.revision, '198.51.100.22');

  const reversal = await repo.reverseVoucher(approverA, 'alpha', posted.id, 'Duplicate receipt entered', '198.51.100.22');
  assert.match(reversal.voucherNo, /^REV-\d{4}-0001$/);
  assert.equal(reversal.status, 'Posted');
  assert.equal(reversal.reversalOfVoucherId, posted.id);
  assert.equal(reversal.entries[0].creditCents, 100000);
  assert.equal(reversal.entries[1].debitCents, 100000);

  await assert.rejects(
    repo.reverseVoucher(approverA, 'alpha', posted.id, 'Second reversal attempt'),
    (e: any) => e.status === 409 && e.code === 'ALREADY_REVERSED'
  );
});

test('Step 6: audit logs track IP, before/after values, and automatically redact secrets', async () => {
  __resetSecurityAuditLogsForTests();
  const redacted = redactSensitiveFields({
    user: 'ali',
    password: 'SecretPassword123!',
    nested: { apiKey: 'AIza1234', dynamicToken: 'tok-xyz', safe: 'ok' },
  }) as any;
  assert.equal(redacted.password, '[REDACTED]');
  assert.equal(redacted.nested.apiKey, '[REDACTED]');
  assert.equal(redacted.nested.dynamicToken, '[REDACTED]');
  assert.equal(redacted.nested.safe, 'ok');

  recordSecurityEvent({
    action: 'auth.login.failed',
    actorEmail: 'test@example.com',
    ip: '192.0.2.99',
    outcome: 'failure',
    details: { password: 'NeverStoreThisPassword' },
  });
  const recent = listRecentSecurityEvents(5);
  assert.equal(recent.length, 1);
  assert.equal(recent[0].ip, '192.0.2.99');
  assert.equal(recent[0].details?.password, '[REDACTED]');

  const { repo, cash, fees } = await buildFixture();
  await repo.saveVoucher(accountantA, 'alpha', {
    voucherNo: 'AUTO',
    campusId: 'campus-a',
    date: '2026-10-21',
    voucherType: 'JV',
    narration: 'Audit check',
    entries: [
      { accountCode: cash.code, debit: 25, credit: 0 },
      { accountCode: fees.code, debit: 0, credit: 25 },
    ],
  }, undefined, undefined, '203.0.113.10');
  await repo.logExport(admin, 'alpha', { format: 'csv', resource: 'report:ledger', rowCount: 1 }, '203.0.113.10');

  const logs = await repo.list(admin, 'alpha', 'audit');
  const createLog = logs.find((l) => l.action === 'voucher.create');
  const exportLog = logs.find((l) => l.action === 'data.export');
  assert.ok(createLog && createLog.ip === '203.0.113.10' && createLog.after);
  assert.ok(exportLog && exportLog.ip === '203.0.113.10');
});

test('Step 7 & 8: vercel.json, index.html, server.ts, and .gitignore enforce network firewall & secret hygiene', () => {
  const vercel = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8'));
  const globalHeaders = vercel.headers.find((h: any) => h.source === '/(.*)').headers;
  const headerMap = new Map(globalHeaders.map((h: any) => [h.key, h.value]));

  assert.ok(headerMap.has('Content-Security-Policy'));
  assert.ok(headerMap.has('Strict-Transport-Security'));
  assert.equal(headerMap.get('X-Frame-Options'), 'DENY');
  assert.equal(headerMap.get('X-Content-Type-Options'), 'nosniff');
  assert.ok(headerMap.has('Referrer-Policy'));
  assert.ok(headerMap.has('Permissions-Policy'));
  assert.match(String(headerMap.get('X-Robots-Tag')), /noindex/);

  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  assert.match(html, /<meta name="robots" content="noindex, nofollow, noarchive"/);

  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.doesNotMatch(serverSrc, /Access-Control-Allow-Origin['"],\s*['"]\*/);
  assert.match(serverSrc, /scanForUnsafeKeys/);
  assert.match(serverSrc, /apiWriteLimiter/);

  const gitignore = fs.readFileSync(path.resolve(process.cwd(), '.gitignore'), 'utf8');
  assert.match(gitignore, /\.env\*/);

  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rules, /match \/security_audit_logs\/\{logId\}[\s\S]*?allow create, update, delete: if false;/);
  assert.match(rules, /'reversals'/);
});

test('Step 9: AES-256-GCM encrypted backup round-trips cleanly and rejects tampering or wrong keys', () => {
  const key = 'SuperStrongBackupKey2026!';
  const sample = { clientId: 'alpha', vouchers: [{ id: 'v1', totalDebit: 500 }] };
  const envelope = encryptBackupPayload(sample, key);
  assert.equal(envelope.algorithm, 'aes-256-gcm');

  const restored = decryptBackupPayload<typeof sample>(envelope, key);
  assert.deepEqual(restored, sample);

  assert.throws(() => decryptBackupPayload(envelope, 'WrongBackupKey2026!!!!'));

  const tampered = { ...envelope, ciphertext: Buffer.from('tampered').toString('base64') };
  assert.throws(() => decryptBackupPayload(tampered, key), /integrity/i);
});
