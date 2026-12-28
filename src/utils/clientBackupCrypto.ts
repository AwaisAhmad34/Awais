export interface BrowserEncryptedBackup {
  format: 'accord-ledger-browser-backup-v1';
  algorithm: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
  sha256: string;
  createdAt: string;
}

const ITERATIONS = 250_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(data: BufferSource): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations = ITERATIONS): Promise<CryptoKey> {
  if (!passphrase || passphrase.length < 12) {
    throw new Error('Passphrase must be at least 12 characters long.');
  }
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptBackupInBrowser(
  payload: unknown,
  passphrase: string
): Promise<BrowserEncryptedBackup> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt, ITERATIONS);
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  const cipherBytes = new Uint8Array(cipherBuffer);
  const sha256 = await sha256Hex(cipherBytes);

  return {
    format: 'accord-ledger-browser-backup-v1',
    algorithm: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(cipherBytes),
    sha256,
    createdAt: new Date().toISOString(),
  };
}

export async function verifyAndDecryptBackupInBrowser<T = unknown>(
  envelope: BrowserEncryptedBackup,
  passphrase: string
): Promise<{ data: T; recordSummary: { createdAt: string; bytes: number; sha256: string } }> {
  if (
    !envelope ||
    envelope.format !== 'accord-ledger-browser-backup-v1' ||
    envelope.algorithm !== 'AES-256-GCM' ||
    typeof envelope.ciphertext !== 'string'
  ) {
    throw new Error('Not a valid Accord Ledger encrypted backup file.');
  }
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const cipherBytes = base64ToBytes(envelope.ciphertext);
  const actualHash = await sha256Hex(cipherBytes as BufferSource);
  if (actualHash !== envelope.sha256) {
    throw new Error('Integrity check failed — this backup file appears altered or corrupted.');
  }
  const key = await deriveAesKey(passphrase, salt, Number(envelope.iterations) || ITERATIONS);
  let plainBuffer: ArrayBuffer;
  try {
    plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      cipherBytes as BufferSource
    );
  } catch {
    throw new Error('Incorrect passphrase or tampered backup file.');
  }
  const plainText = new TextDecoder().decode(plainBuffer);
  const data = JSON.parse(plainText) as T;
  return {
    data,
    recordSummary: {
      createdAt: envelope.createdAt,
      bytes: plainText.length,
      sha256: actualHash,
    },
  };
}
