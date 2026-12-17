export type AccountantNoteCategory =
  | 'voucher_reminder'
  | 'reconciliation'
  | 'audit_followup'
  | 'general';

export type AccountantNotePriority = 'high' | 'medium' | 'low';
export type LegacyAccountantNotePriority = AccountantNotePriority | 'urgent' | 'normal';

export const QUICK_NOTE_PRIORITY_ORDER: AccountantNotePriority[] = ['high', 'medium', 'low'];

export const QUICK_NOTE_PRIORITY_META: Record<
  AccountantNotePriority,
  {
    label: string;
    rank: number;
    swatchClass: string;
    tagTextClass: string;
    activeButtonClass: string;
    idleButtonClass: string;
    rowTintClass: string;
  }
> = {
  high: {
    label: 'High',
    rank: 0,
    swatchClass: 'bg-rose-600 dark:bg-rose-500',
    tagTextClass: 'text-rose-700 dark:text-rose-300',
    activeButtonClass: 'bg-rose-600 border-rose-600 text-white shadow-2xs',
    idleButtonClass:
      'bg-white dark:bg-slate-950 border-rose-200 dark:border-rose-900/70 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40',
    rowTintClass: 'bg-rose-50/45 dark:bg-rose-950/15',
  },
  medium: {
    label: 'Medium',
    rank: 1,
    swatchClass: 'bg-amber-500 dark:bg-amber-400',
    tagTextClass: 'text-amber-700 dark:text-amber-300',
    activeButtonClass: 'bg-amber-600 border-amber-600 text-white shadow-2xs',
    idleButtonClass:
      'bg-white dark:bg-slate-950 border-amber-200 dark:border-amber-900/70 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40',
    rowTintClass: 'bg-amber-50/25 dark:bg-amber-950/10',
  },
  low: {
    label: 'Low',
    rank: 2,
    swatchClass: 'bg-emerald-600 dark:bg-emerald-500',
    tagTextClass: 'text-emerald-700 dark:text-emerald-300',
    activeButtonClass: 'bg-emerald-600 border-emerald-600 text-white shadow-2xs',
    idleButtonClass:
      'bg-white dark:bg-slate-950 border-emerald-200 dark:border-emerald-900/70 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40',
    rowTintClass: '',
  },
};

export function normalizeQuickNotePriority(raw: unknown): AccountantNotePriority {
  const val = String(raw ?? '').trim().toLowerCase();
  if (val === 'high' || val === 'urgent') return 'high';
  if (val === 'low') return 'low';
  return 'medium';
}

export function getNextQuickNotePriority(current: unknown): AccountantNotePriority {
  const normalized = normalizeQuickNotePriority(current);
  if (normalized === 'high') return 'medium';
  if (normalized === 'medium') return 'low';
  return 'high';
}

export interface AccountantQuickNote {
  id: string;
  clientId: string;
  campusId: string;
  campusName: string;
  authorId: string;
  authorName: string;
  category: AccountantNoteCategory;
  priority: AccountantNotePriority;
  text: string;
  voucherRef?: string;
  amount?: number;
  pinned: boolean;
  completed: boolean;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export const QUICK_NOTE_LIMITS = {
  idMaxLength: 128,
  idPattern: /^[a-zA-Z0-9_\-]+$/,
  textMaxLength: 600,
  voucherRefMaxLength: 48,
  campusNameMaxLength: 120,
  authorNameMaxLength: 100,
  clientIdMaxLength: 128,
  campusIdMaxLength: 128,
} as const;

export const QUICK_NOTE_CATEGORY_META: Record<
  AccountantNoteCategory,
  { label: string; shortLabel: string; accentTextClass: string }
> = {
  voucher_reminder: {
    label: 'Pending Voucher',
    shortLabel: 'Vouchers',
    accentTextClass: 'text-amber-700 dark:text-amber-300',
  },
  reconciliation: {
    label: 'Reconciliation',
    shortLabel: 'Reconcile',
    accentTextClass: 'text-indigo-700 dark:text-indigo-300',
  },
  audit_followup: {
    label: 'Audit Follow-Up',
    shortLabel: 'Audit',
    accentTextClass: 'text-rose-700 dark:text-rose-300',
  },
  general: {
    label: 'General Note',
    shortLabel: 'General',
    accentTextClass: 'text-slate-600 dark:text-slate-300',
  },
};

function sanitizeSafeIdentifier(raw: string | undefined | null, fallback: string, maxLen: number): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .slice(0, maxLen);
  if (!cleaned || !QUICK_NOTE_LIMITS.idPattern.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

export function createQuickNoteId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `qnote_${Date.now()}_${rand}`;
}

export function sanitizeQuickNotePayload(
  input: Partial<Omit<AccountantQuickNote, 'priority'>> & {
    text: string;
    priority?: LegacyAccountantNotePriority;
  }
): AccountantQuickNote {
  const now = new Date().toISOString();
  const id = sanitizeSafeIdentifier(input.id, createQuickNoteId(), QUICK_NOTE_LIMITS.idMaxLength);
  const clientId = sanitizeSafeIdentifier(input.clientId, 'client-aplus', QUICK_NOTE_LIMITS.clientIdMaxLength);
  const campusId = sanitizeSafeIdentifier(input.campusId || 'all', 'all', QUICK_NOTE_LIMITS.campusIdMaxLength);

  const rawText = String(input.text ?? '').replace(/\s+/g, ' ').trim();
  const text = rawText.slice(0, QUICK_NOTE_LIMITS.textMaxLength);

  const rawVoucherRef = String(input.voucherRef ?? '').trim();
  const voucherRef = rawVoucherRef
    ? rawVoucherRef.slice(0, QUICK_NOTE_LIMITS.voucherRefMaxLength)
    : undefined;

  const parsedAmount =
    input.amount !== undefined && input.amount !== null && String(input.amount).trim() !== ''
      ? Number(input.amount)
      : undefined;
  const amount =
    parsedAmount !== undefined && Number.isFinite(parsedAmount) && parsedAmount >= 0
      ? Math.round(parsedAmount * 100) / 100
      : undefined;

  const validCategories: AccountantNoteCategory[] = [
    'voucher_reminder',
    'reconciliation',
    'audit_followup',
    'general',
  ];
  const category: AccountantNoteCategory = validCategories.includes(
    input.category as AccountantNoteCategory
  )
    ? (input.category as AccountantNoteCategory)
    : 'voucher_reminder';

  const priority: AccountantNotePriority = normalizeQuickNotePriority(input.priority);

  const campusName = String(input.campusName || 'Campus Workspace')
    .trim()
    .slice(0, QUICK_NOTE_LIMITS.campusNameMaxLength);

  const authorId = sanitizeSafeIdentifier(input.authorId, 'accountant', QUICK_NOTE_LIMITS.idMaxLength);
  const authorName = String(input.authorName || 'Campus Accountant')
    .trim()
    .slice(0, QUICK_NOTE_LIMITS.authorNameMaxLength);

  const completed = Boolean(input.completed);
  const pinned = Boolean(input.pinned) && !completed;
  const createdAt = input.createdAt && !Number.isNaN(Date.parse(input.createdAt))
    ? input.createdAt
    : now;
  const updatedAt = input.updatedAt && !Number.isNaN(Date.parse(input.updatedAt))
    ? input.updatedAt
    : now;

  return {
    id,
    clientId,
    campusId,
    campusName: campusName || 'Campus Workspace',
    authorId,
    authorName: authorName || 'Campus Accountant',
    category,
    priority,
    text,
    ...(voucherRef ? { voucherRef } : {}),
    ...(amount !== undefined ? { amount } : {}),
    pinned,
    completed,
    completedAt: completed ? input.completedAt || now : null,
    createdAt,
    updatedAt,
  };
}

export interface FilterQuickNotesParams {
  notes: AccountantQuickNote[];
  clientId?: string | null;
  campusId?: string | null;
  includeAllCampuses?: boolean;
  authorizedCampusIds?: string[];
  category?: AccountantNoteCategory | 'all';
  priority?: AccountantNotePriority | 'all';
  status?: 'open' | 'completed' | 'all';
  searchQuery?: string;
}

export function resolveTargetCampusSelection<
  T extends { id: string; name: string; code?: string }
>(params: {
  authorizedCampuses: T[];
  selectedViewCampusId: string;
  composerTargetCampusId?: string;
  canViewAllCampuses?: boolean;
}): {
  effectiveViewCampusId: string;
  effectiveTargetCampusId: string;
  effectiveTargetCampusName: string;
} {
  const {
    authorizedCampuses,
    selectedViewCampusId,
    composerTargetCampusId,
    canViewAllCampuses = true,
  } = params;

  const authIds = new Set(authorizedCampuses.map((c) => c.id));
  const fallbackCampus = authorizedCampuses[0] || null;

  let effectiveViewCampusId = selectedViewCampusId || (canViewAllCampuses ? 'all' : fallbackCampus?.id || 'all');
  if (effectiveViewCampusId !== 'all' && !authIds.has(effectiveViewCampusId)) {
    effectiveViewCampusId = canViewAllCampuses ? 'all' : fallbackCampus?.id || 'all';
  }
  if (!canViewAllCampuses && effectiveViewCampusId === 'all' && fallbackCampus) {
    effectiveViewCampusId = fallbackCampus.id;
  }

  let effectiveTargetCampusId =
    effectiveViewCampusId !== 'all'
      ? effectiveViewCampusId
      : composerTargetCampusId && (composerTargetCampusId === 'all' || authIds.has(composerTargetCampusId))
      ? composerTargetCampusId
      : fallbackCampus?.id || 'all';

  if (!canViewAllCampuses && effectiveTargetCampusId === 'all' && fallbackCampus) {
    effectiveTargetCampusId = fallbackCampus.id;
  }

  const matchedTarget = authorizedCampuses.find((c) => c.id === effectiveTargetCampusId);
  const effectiveTargetCampusName =
    effectiveTargetCampusId === 'all'
      ? 'All Campuses'
      : matchedTarget?.name || fallbackCampus?.name || 'Campus Workspace';

  return {
    effectiveViewCampusId,
    effectiveTargetCampusId,
    effectiveTargetCampusName,
  };
}

export function parseSearchKeywords(searchQuery: string): string[] {
  const seen = new Set<string>();
  const tokens: string[] = [];
  String(searchQuery || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .forEach((token) => {
      if (token && !seen.has(token)) {
        seen.add(token);
        tokens.push(token);
      }
    });
  return tokens;
}

export function splitTextByKeywords(
  text: string,
  searchQuery: string
): Array<{ text: string; match: boolean }> {
  const source = String(text ?? '');
  const tokens = parseSearchKeywords(searchQuery);
  if (!source || tokens.length === 0) {
    return source ? [{ text: source, match: false }] : [];
  }

  const escaped = tokens
    .slice()
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escaped.length === 0) return [{ text: source, match: false }];

  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = source.split(regex);
  const tokenSet = new Set(tokens);

  return parts
    .filter((part) => part.length > 0)
    .map((part) => ({
      text: part,
      match: tokenSet.has(part.toLowerCase()),
    }));
}

export function countQuickNotesByPriority(notes: AccountantQuickNote[]): {
  total: number;
  high: number;
  medium: number;
  low: number;
} {
  let high = 0;
  let medium = 0;
  let low = 0;
  for (const n of notes || []) {
    if (!n) continue;
    const priority = normalizeQuickNotePriority(n.priority);
    if (priority === 'high') high += 1;
    else if (priority === 'medium') medium += 1;
    else low += 1;
  }
  return {
    total: high + medium + low,
    high,
    medium,
    low,
  };
}

export function filterQuickNotes(params: FilterQuickNotesParams): AccountantQuickNote[] {
  const {
    notes,
    clientId,
    campusId,
    includeAllCampuses = false,
    authorizedCampusIds,
    category = 'all',
    priority = 'all',
    status = 'all',
    searchQuery = '',
  } = params;

  const keywords = parseSearchKeywords(searchQuery);
  const authSet =
    Array.isArray(authorizedCampusIds) && authorizedCampusIds.length > 0
      ? new Set(authorizedCampusIds)
      : null;

  return (notes || []).filter((note) => {
    if (!note || !note.id) return false;
    if (clientId && note.clientId && note.clientId !== clientId) {
      return false;
    }

    if (authSet && note.campusId !== 'all' && !authSet.has(note.campusId)) {
      return false;
    }

    if (!includeAllCampuses && campusId && campusId !== 'all') {
      if (note.campusId !== campusId) {
        return false;
      }
    }

    if (category !== 'all' && note.category !== category) {
      return false;
    }

    const normalizedPriority = normalizeQuickNotePriority(note.priority);
    if (priority !== 'all' && normalizedPriority !== priority) {
      return false;
    }

    if (status === 'open' && note.completed) return false;
    if (status === 'completed' && !note.completed) return false;

    if (keywords.length > 0) {
      const priorityLabel = QUICK_NOTE_PRIORITY_META[normalizedPriority]?.label || '';
      const amountText =
        note.amount !== undefined ? `${note.amount} ${note.amount.toLocaleString('en-PK')}` : '';
      const haystack = `${note.text} ${note.voucherRef || ''} ${note.campusName} ${note.authorName} ${QUICK_NOTE_CATEGORY_META[note.category]?.label || ''} ${priorityLabel} ${amountText}`.toLowerCase();
      if (!keywords.every((token) => haystack.includes(token))) return false;
    }

    return true;
  });
}

export function sortQuickNotes(notes: AccountantQuickNote[]): AccountantQuickNote[] {
  return [...(notes || [])].sort((a, b) => {
    // Open notes before completed notes
    if (a.completed !== b.completed) {
      return a.completed ? 1 : -1;
    }
    // Pinned open notes first
    if (!a.completed && a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }
    // Rank open notes by High -> Medium -> Low priority
    if (!a.completed) {
      const rankA = QUICK_NOTE_PRIORITY_META[normalizeQuickNotePriority(a.priority)].rank;
      const rankB = QUICK_NOTE_PRIORITY_META[normalizeQuickNotePriority(b.priority)].rank;
      if (rankA !== rankB) {
        return rankA - rankB;
      }
    }
    // Most recently updated first
    const timeA = Date.parse(a.updatedAt || a.createdAt || '') || 0;
    const timeB = Date.parse(b.updatedAt || b.createdAt || '') || 0;
    if (timeB !== timeA) return timeB - timeA;
    return String(b.id).localeCompare(String(a.id));
  });
}

export interface QuickNotesSummary {
  total: number;
  openCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  pendingVoucherCount: number;
  reconciliationCount: number;
  completedCount: number;
}

export function summarizeQuickNotes(notes: AccountantQuickNote[]): QuickNotesSummary {
  let openCount = 0;
  let highCount = 0;
  let mediumCount = 0;
  let lowCount = 0;
  let pendingVoucherCount = 0;
  let reconciliationCount = 0;
  let completedCount = 0;

  for (const n of notes || []) {
    if (!n) continue;
    if (n.completed) {
      completedCount += 1;
      continue;
    }
    openCount += 1;
    const priority = normalizeQuickNotePriority(n.priority);
    if (priority === 'high') highCount += 1;
    else if (priority === 'medium') mediumCount += 1;
    else lowCount += 1;

    if (n.category === 'voucher_reminder') pendingVoucherCount += 1;
    if (n.category === 'reconciliation') reconciliationCount += 1;
  }

  return {
    total: openCount + completedCount,
    openCount,
    highCount,
    mediumCount,
    lowCount,
    pendingVoucherCount,
    reconciliationCount,
    completedCount,
  };
}

export function mergeQuickNotesLists(
  primary: AccountantQuickNote[],
  secondary: AccountantQuickNote[]
): AccountantQuickNote[] {
  const map = new Map<string, AccountantQuickNote>();

  const upsert = (item: AccountantQuickNote) => {
    if (!item || !item.id) return;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
      return;
    }
    const existingTime = Date.parse(existing.updatedAt || existing.createdAt || '') || 0;
    const incomingTime = Date.parse(item.updatedAt || item.createdAt || '') || 0;
    if (incomingTime >= existingTime) {
      map.set(item.id, item);
    }
  };

  (secondary || []).forEach(upsert);
  (primary || []).forEach(upsert);

  return sortQuickNotes(Array.from(map.values()));
}

export function formatShortNoteTimestamp(iso?: string | null): string {
  if (!iso) return 'Just now';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return 'Just now';
  const d = new Date(parsed);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  if (sameDay) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}
