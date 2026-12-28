const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface PayloadScanResult {
  safe: boolean;
  reason?: string;
  key?: string;
}

/**
 * Recursively rejects prototype-pollution keys and Mongo/NoSQL `$`-operator keys
 * inside untrusted JSON request bodies or query objects.
 */
export function scanForUnsafeKeys(value: unknown, depth = 0): PayloadScanResult {
  if (depth > 16) {
    return { safe: false, reason: 'PAYLOAD_TOO_DEEP' };
  }
  if (value === null || value === undefined || typeof value !== 'object') {
    return { safe: true };
  }
  if (Array.isArray(value)) {
    if (value.length > 5000) {
      return { safe: false, reason: 'ARRAY_TOO_LARGE' };
    }
    for (const item of value) {
      const res = scanForUnsafeKeys(item, depth + 1);
      if (!res.safe) return res;
    }
    return { safe: true };
  }

  const obj = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (DANGEROUS_KEYS.has(key)) {
      return { safe: false, reason: 'PROTOTYPE_POLLUTION_KEY', key };
    }
    if (key.startsWith('$') || key.includes('\0')) {
      return { safe: false, reason: 'UNSAFE_OPERATOR_KEY', key };
    }
    const res = scanForUnsafeKeys(obj[key], depth + 1);
    if (!res.safe) return res;
  }
  return { safe: true };
}

/**
 * Strips null bytes, dangerous control characters, and inline script tags from
 * plain-text fields stored by the server.
 */
export function sanitizePlainText(input: unknown, maxLength = 2000): string {
  const raw = typeof input === 'string' ? input : '';
  return raw
    .replace(/\0/g, '')
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .trim()
    .slice(0, maxLength);
}

/**
 * Escapes HTML special characters for safe display if rendered into static text.
 */
export function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel cells starting with =, +, -, @, tab, CR).
 */
export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '').replace(/\0/g, '');
  const trimmedStart = str.replace(/^ +/, '');
  const needsPrefix = /^[=+\-@\t\r]/.test(trimmedStart) && !/^-\d+(\.\d+)?$/.test(trimmedStart);
  const safe = needsPrefix ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Allows only safe http/https URLs or relative single-slash paths.
 */
export function isSafeHttpUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const value = raw.trim();
  if (!value) return false;
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface UploadedTextCheckOptions {
  allowedExtensions: string[];
  maxBytes: number;
  requireJson?: boolean;
}

export function validateUploadedTextContent(
  fileName: string,
  content: string,
  options: UploadedTextCheckOptions
): { valid: boolean; error?: string; parsedJson?: unknown } {
  const normalizedName = String(fileName || '').trim().toLowerCase();
  const ext = normalizedName.includes('.') ? normalizedName.slice(normalizedName.lastIndexOf('.')) : '';
  if (!options.allowedExtensions.map((e) => e.toLowerCase()).includes(ext)) {
    return {
      valid: false,
      error: `Unsupported file type (${ext || 'unknown'}). Allowed: ${options.allowedExtensions.join(', ')}.`,
    };
  }
  const byteLength = Buffer.byteLength(content || '', 'utf8');
  if (byteLength === 0) {
    return { valid: false, error: 'Selected file is empty.' };
  }
  if (byteLength > options.maxBytes) {
    return {
      valid: false,
      error: `File exceeds the maximum allowed size (${Math.round(options.maxBytes / (1024 * 1024))} MB).`,
    };
  }
  if (content.includes('\0')) {
    return { valid: false, error: 'Binary or corrupted content detected in text upload.' };
  }
  if (options.requireJson || ext === '.json') {
    try {
      const parsed = JSON.parse(content);
      const scan = scanForUnsafeKeys(parsed);
      if (!scan.safe) {
        return { valid: false, error: `Uploaded JSON contains disallowed structure (${scan.reason}).` };
      }
      return { valid: true, parsedJson: parsed };
    } catch {
      return { valid: false, error: 'Uploaded file is not valid JSON.' };
    }
  }
  return { valid: true };
}

/**
 * Redacts passwords, tokens, secrets, cookies, and authorization headers from objects
 * before writing them to audit logs.
 */
const SENSITIVE_KEY_PATTERN = /(password|passcode|secret|token|authorization|cookie|credential|privatekey|apikey|api_key)/i;

export function redactSensitiveFields(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 200).map((item) => redactSensitiveFields(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactSensitiveFields(v, depth + 1);
    }
  }
  return out;
}
