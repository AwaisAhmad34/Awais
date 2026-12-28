import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
} from 'node:crypto';

export interface EncryptedBackupEnvelope {
  format: 'accord-ledger-backup-v1';
  algorithm: 'aes-256-gcm';
  salt: string;
  iv: string;
  authTag: string;
  ciphertext: string;
  sha256: string;
  createdAt: string;
}

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  if (!passphrase || passphrase.length < 16) {
    throw new Error('BACKUP_ENCRYPTION_KEY must be at least 16 characters long.');
  }
  return scryptSync(passphrase, salt, 32);
}

export function encryptBackupPayload(
  payload: unknown,
  passphrase: string
): EncryptedBackupEnvelope {
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = deriveKey(passphrase, salt);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const sha256 = createHash('sha256').update(encrypted).digest('hex');

  return {
    format: 'accord-ledger-backup-v1',
    algorithm: 'aes-256-gcm',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
    sha256,
    createdAt: new Date().toISOString(),
  };
}

export function decryptBackupPayload<T = unknown>(
  envelope: EncryptedBackupEnvelope,
  passphrase: string
): T {
  if (!envelope || envelope.format !== 'accord-ledger-backup-v1' || envelope.algorithm !== 'aes-256-gcm') {
    throw new Error('Unsupported or corrupted backup format.');
  }
  const salt = Buffer.from(envelope.salt, 'base64');
  const iv = Buffer.from(envelope.iv, 'base64');
  const authTag = Buffer.from(envelope.authTag, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');

  const actualHash = createHash('sha256').update(ciphertext).digest('hex');
  if (actualHash !== envelope.sha256) {
    throw new Error('Backup integrity check failed (checksum mismatch).');
  }

  const key = deriveKey(passphrase, salt);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}
