export interface FileValidationOptions {
  allowedExtensions: string[];
  maxBytes?: number;
}

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const UNSAFE_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function validateImportFile(
  file: { name: string; size: number; type?: string },
  options: FileValidationOptions
): FileValidationResult {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const name = String(file?.name || '').trim().toLowerCase();
  const dotIdx = name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? name.slice(dotIdx) : '';
  const allowed = options.allowedExtensions.map((e) => e.toLowerCase());

  if (!ext || !allowed.includes(ext)) {
    return {
      valid: false,
      error: `Unsupported file type "${ext || 'unknown'}". Allowed types: ${allowed.join(', ')}.`,
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { valid: false, error: 'Selected file is empty.' };
  }
  if (file.size > maxBytes) {
    return {
      valid: false,
      error: `File is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maximum allowed size is ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    };
  }
  return { valid: true };
}

export function validateUploadedTextContentClient(
  fileName: string,
  content: string
): FileValidationResult {
  if (!content || !content.trim()) {
    return { valid: false, error: 'Selected file is empty.' };
  }
  // Reject binary / NUL-byte payloads disguised as CSV/JSON/TXT
  if (content.includes('\0')) {
    return { valid: false, error: 'File contains binary data and was rejected for safety.' };
  }
  if (fileName.toLowerCase().endsWith('.json')) {
    try {
      const parsed = JSON.parse(content);
      if (hasUnsafeObjectKeys(parsed)) {
        return { valid: false, error: 'JSON file contains disallowed keys and was rejected.' };
      }
    } catch {
      return { valid: false, error: 'Selected JSON file is malformed or unreadable.' };
    }
  }
  return { valid: true };
}

function hasUnsafeObjectKeys(value: unknown, depth = 0): boolean {
  if (depth > 16 || value === null || value === undefined || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasUnsafeObjectKeys(item, depth + 1));
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (UNSAFE_JSON_KEYS.has(key) || key.startsWith('$')) return true;
    if (hasUnsafeObjectKeys((value as Record<string, unknown>)[key], depth + 1)) return true;
  }
  return false;
}

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel cells starting with =, +, -, @, tab, CR).
 */
export function sanitizeCsvFormulaCell(value: unknown): string {
  const str = String(value ?? '').replace(/\0/g, '');
  const trimmedStart = str.replace(/^ +/, '');
  const dangerous = /^[=+\-@\t\r]/.test(trimmedStart) && !/^-\d+(\.\d+)?$/.test(trimmedStart);
  const safe = dangerous ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
