import fs from 'node:fs';
import path from 'node:path';
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';

/**
 * Accord Ledger Encrypted Backup & Restore Utility
 *
 * Usage:
 *   BACKUP_ENCRYPTION_KEY="your-strong-passphrase" node scripts/backup-firestore-encrypted.mjs --input data.json --out backup.enc.json
 *   BACKUP_ENCRYPTION_KEY="your-strong-passphrase" node scripts/backup-firestore-encrypted.mjs --verify backup.enc.json
 *   BACKUP_ENCRYPTION_KEY="your-strong-passphrase" node scripts/backup-firestore-encrypted.mjs --restore backup.enc.json --out restored.json
 */

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      args[token.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    }
  }
  return args;
}

function deriveKey(passphrase, salt) {
  if (!passphrase || passphrase.length < 16) {
    throw new Error('BACKUP_ENCRYPTION_KEY environment variable must be at least 16 characters.');
  }
  return scryptSync(passphrase, salt, 32);
}

function encryptJson(rawText, passphrase) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = deriveKey(passphrase, salt);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(rawText, 'utf8')), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const sha256 = createHash('sha256').update(ciphertext).digest('hex');
  return {
    format: 'accord-ledger-backup-v1',
    algorithm: 'aes-256-gcm',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
    sha256,
    createdAt: new Date().toISOString(),
  };
}

function decryptJson(envelope, passphrase) {
  if (envelope?.format !== 'accord-ledger-backup-v1' || envelope?.algorithm !== 'aes-256-gcm') {
    throw new Error('Invalid backup format.');
  }
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
  const hash = createHash('sha256').update(ciphertext).digest('hex');
  if (hash !== envelope.sha256) {
    throw new Error('Checksum mismatch — backup file may be corrupted or tampered with.');
  }
  const key = deriveKey(passphrase, Buffer.from(envelope.salt, 'base64'));
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'));
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

const args = parseArgs(process.argv);
const key = process.env.BACKUP_ENCRYPTION_KEY || '';

if (args.input && args.out) {
  const raw = fs.readFileSync(path.resolve(String(args.input)), 'utf8');
  JSON.parse(raw); // Validate JSON before encrypting
  const envelope = encryptJson(raw, key);
  fs.writeFileSync(path.resolve(String(args.out)), JSON.stringify(envelope, null, 2), { mode: 0o600 });
  console.log(`Encrypted backup written to ${args.out} (sha256: ${envelope.sha256.slice(0, 12)}...).`);
} else if (args.verify) {
  const envelope = JSON.parse(fs.readFileSync(path.resolve(String(args.verify)), 'utf8'));
  const raw = decryptJson(envelope, key);
  JSON.parse(raw);
  console.log(`Backup integrity verified (${envelope.createdAt}, ${raw.length} bytes plaintext).`);
} else if (args.restore && args.out) {
  const envelope = JSON.parse(fs.readFileSync(path.resolve(String(args.restore)), 'utf8'));
  const raw = decryptJson(envelope, key);
  JSON.parse(raw);
  fs.writeFileSync(path.resolve(String(args.out)), raw, { mode: 0o600 });
  console.log(`Backup restored cleanly to ${args.out}.`);
} else {
  console.log('Usage: BACKUP_ENCRYPTION_KEY=... node scripts/backup-firestore-encrypted.mjs (--input in.json --out out.enc.json | --verify file.enc.json | --restore file.enc.json --out restored.json)');
  process.exitCode = 1;
}
