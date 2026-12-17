export interface AccountingPeriodLike {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isActive?: boolean;
  status?: string;
  fiscalYear?: string;
  description?: string;
}

export interface FiscalQuarterOption {
  id: string;
  quarterKey: 'q1' | 'q2' | 'q3' | 'q4';
  shortLabel: string;
  label: string;
  startDate: string;
  endDate: string;
  fiscalYear: string;
}

export interface ResolvedDateRange {
  selectionId: string;
  startDate: string;
  endDate: string;
  label: string;
  periodId?: string;
}

export interface NormalizedDateBounds {
  startDate: string;
  endDate: string;
  wasSwapped: boolean;
}

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatLocalCalendarDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function daysInMonth(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

function addUtcMonthsClamped(year: number, monthIndex0: number, day: number, monthsToAdd: number): {
  year: number;
  monthIndex0: number;
  day: number;
} {
  const totalMonths = year * 12 + monthIndex0 + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth0 = ((totalMonths % 12) + 12) % 12;
  const maxDay = daysInMonth(targetYear, targetMonth0);
  return {
    year: targetYear,
    monthIndex0: targetMonth0,
    day: Math.min(day, maxDay),
  };
}

function formatYmd(year: number, monthIndex0: number, day: number): string {
  return `${year}-${pad2(monthIndex0 + 1)}-${pad2(day)}`;
}

/**
 * Normalizes transaction / voucher dates into canonical 'YYYY-MM-DD' strings.
 * Handles:
 *  - YYYY-MM-DD
 *  - YYYY-MM-DDTHH:mm:ss...
 *  - YYYY/MM/DD
 *  - DD/MM/YYYY or DD-MM-YYYY
 */
export function normalizeToIsoDate(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoPrefix = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoPrefix) {
    const year = Number(isoPrefix[1]);
    const month = Number(isoPrefix[2]);
    const day = Number(isoPrefix[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  const dmyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    // Pakistani accounting convention: DD/MM/YYYY unless second > 12 (MM/DD/YYYY)
    if (second >= 1 && second <= 12 && first >= 1 && first <= 31) {
      return `${year}-${pad2(second)}-${pad2(first)}`;
    }
    if (first >= 1 && first <= 12 && second >= 1 && second <= 31) {
      return `${year}-${pad2(first)}-${pad2(second)}`;
    }
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getUTCFullYear()}-${pad2(parsed.getUTCMonth() + 1)}-${pad2(parsed.getUTCDate())}`;
  }

  return null;
}

export function normalizeDateBounds(
  startDate?: string | null,
  endDate?: string | null
): NormalizedDateBounds {
  const s = normalizeToIsoDate(startDate) || '';
  const e = normalizeToIsoDate(endDate) || '';
  if (s && e && s > e) {
    return { startDate: e, endDate: s, wasSwapped: true };
  }
  return { startDate: s, endDate: e, wasSwapped: false };
}

export function isDateWithinRange(
  rawDate?: string | null,
  startDate?: string | null,
  endDate?: string | null
): boolean {
  const bounds = normalizeDateBounds(startDate, endDate);
  if (!bounds.startDate && !bounds.endDate) return true;

  const iso = normalizeToIsoDate(rawDate);
  if (!iso) return false;

  if (bounds.startDate && iso < bounds.startDate) return false;
  if (bounds.endDate && iso > bounds.endDate) return false;
  return true;
}

export function deriveDefaultFiscalYearBounds(referenceDate: Date = new Date()): {
  startDate: string;
  endDate: string;
  fiscalYear: string;
} {
  const month1 = referenceDate.getMonth() + 1;
  const startYear = month1 >= 7 ? referenceDate.getFullYear() : referenceDate.getFullYear() - 1;
  const endYear = startYear + 1;
  return {
    startDate: `${startYear}-07-01`,
    endDate: `${endYear}-06-30`,
    fiscalYear: `${startYear}-${endYear}`,
  };
}

/**
 * Derives Q1-Q4 fiscal quarters starting from the active fiscal period's startDate
 * (typically July 1 -> June 30 for school accounting systems).
 */
export function deriveFiscalQuarters(
  period?: AccountingPeriodLike | null,
  referenceDate: Date = new Date()
): FiscalQuarterOption[] {
  const fallback = deriveDefaultFiscalYearBounds(referenceDate);
  const anchorIso = normalizeToIsoDate(period?.startDate) || fallback.startDate;
  const fiscalYearLabel =
    period?.fiscalYear ||
    (period?.name ? period.name.replace(/^FY\s*/i, '').split(' ')[0] : fallback.fiscalYear);

  const [yStr, mStr] = anchorIso.split('-');
  const startYear = Number(yStr);
  const startMonth0 = Number(mStr) - 1;

  const quarters: FiscalQuarterOption[] = [];
  (['q1', 'q2', 'q3', 'q4'] as const).forEach((qKey, index) => {
    const qStart = addUtcMonthsClamped(startYear, startMonth0, 1, index * 3);
    const qEndMonth = addUtcMonthsClamped(startYear, startMonth0, 1, index * 3 + 2);
    const qEndDay = daysInMonth(qEndMonth.year, qEndMonth.monthIndex0);

    const startMonthName = MONTH_SHORT[qStart.monthIndex0];
    const endMonthName = MONTH_SHORT[qEndMonth.monthIndex0];
    const yrSuffix =
      qStart.year === qEndMonth.year
        ? `${qStart.year}`
        : `${qStart.year}/${String(qEndMonth.year).slice(-2)}`;

    const shortLabel = `Q${index + 1}`;
    quarters.push({
      id: `quarter:${qKey}`,
      quarterKey: qKey,
      shortLabel,
      label: `${shortLabel} (${startMonthName}–${endMonthName} ${yrSuffix})`,
      startDate: formatYmd(qStart.year, qStart.monthIndex0, 1),
      endDate: formatYmd(qEndMonth.year, qEndMonth.monthIndex0, qEndDay),
      fiscalYear: fiscalYearLabel,
    });
  });

  return quarters;
}

export function getActiveOrFallbackPeriod(
  periods: AccountingPeriodLike[] = [],
  activePeriod?: AccountingPeriodLike | null
): AccountingPeriodLike | null {
  if (activePeriod && activePeriod.startDate && activePeriod.endDate) {
    return activePeriod;
  }
  const markedActive = (periods || []).find((p) => p?.isActive && p.startDate && p.endDate);
  if (markedActive) return markedActive;
  const openPeriod = (periods || []).find(
    (p) => String(p?.status || '').toLowerCase() === 'open' && p.startDate && p.endDate
  );
  if (openPeriod) return openPeriod;
  return (periods || []).find((p) => p?.startDate && p?.endDate) || null;
}

export function resolveDateRangeSelection(
  selectionId: string,
  periods: AccountingPeriodLike[] = [],
  activePeriod?: AccountingPeriodLike | null,
  referenceDate: Date = new Date()
): ResolvedDateRange {
  const year = referenceDate.getFullYear();
  const month0 = referenceDate.getMonth();
  const todayIso = formatLocalCalendarDate(referenceDate);

  if (!selectionId || selectionId === 'all') {
    return {
      selectionId: 'all',
      startDate: '',
      endDate: '',
      label: 'All Recorded Dates',
    };
  }

  if (selectionId === 'today') {
    return {
      selectionId: 'today',
      startDate: todayIso,
      endDate: todayIso,
      label: 'Today',
    };
  }

  if (selectionId === 'last_7_days') {
    const start = new Date(year, month0, referenceDate.getDate() - 6);
    return {
      selectionId: 'last_7_days',
      startDate: formatLocalCalendarDate(start),
      endDate: todayIso,
      label: 'Last 7 Days',
    };
  }

  if (selectionId === 'this_month') {
    const start = formatYmd(year, month0, 1);
    const end = formatYmd(year, month0, daysInMonth(year, month0));
    return {
      selectionId: 'this_month',
      startDate: start,
      endDate: end,
      label: 'This Month',
    };
  }

  if (selectionId === 'last_month') {
    const prev = addUtcMonthsClamped(year, month0, 1, -1);
    const start = formatYmd(prev.year, prev.monthIndex0, 1);
    const end = formatYmd(prev.year, prev.monthIndex0, daysInMonth(prev.year, prev.monthIndex0));
    return {
      selectionId: 'last_month',
      startDate: start,
      endDate: end,
      label: 'Last Month',
    };
  }

  const effectiveActive = getActiveOrFallbackPeriod(periods, activePeriod);

  if (selectionId === 'active_period') {
    if (effectiveActive) {
      return {
        selectionId: `period:${effectiveActive.id}`,
        periodId: effectiveActive.id,
        startDate: normalizeToIsoDate(effectiveActive.startDate) || effectiveActive.startDate,
        endDate: normalizeToIsoDate(effectiveActive.endDate) || effectiveActive.endDate,
        label: effectiveActive.name,
      };
    }
    const fy = deriveDefaultFiscalYearBounds(referenceDate);
    return {
      selectionId: 'active_period',
      startDate: fy.startDate,
      endDate: fy.endDate,
      label: `FY ${fy.fiscalYear}`,
    };
  }

  if (selectionId.startsWith('period:')) {
    const pid = selectionId.slice('period:'.length);
    const found = (periods || []).find((p) => p.id === pid);
    if (found) {
      return {
        selectionId: `period:${found.id}`,
        periodId: found.id,
        startDate: normalizeToIsoDate(found.startDate) || found.startDate,
        endDate: normalizeToIsoDate(found.endDate) || found.endDate,
        label: found.name,
      };
    }
  }

  if (selectionId.startsWith('quarter:')) {
    const quarters = deriveFiscalQuarters(effectiveActive, referenceDate);
    const qFound = quarters.find((q) => q.id === selectionId);
    if (qFound) {
      return {
        selectionId: qFound.id,
        startDate: qFound.startDate,
        endDate: qFound.endDate,
        label: qFound.label,
      };
    }
  }

  return {
    selectionId: 'custom',
    startDate: '',
    endDate: '',
    label: 'Custom Range',
  };
}

export function detectMatchingSelection(
  startDate?: string | null,
  endDate?: string | null,
  periods: AccountingPeriodLike[] = [],
  activePeriod?: AccountingPeriodLike | null,
  referenceDate: Date = new Date()
): { selectionId: string; label: string; period?: AccountingPeriodLike } {
  const s = normalizeToIsoDate(startDate) || '';
  const e = normalizeToIsoDate(endDate) || '';

  if (!s && !e) {
    return { selectionId: 'all', label: 'All Recorded Dates' };
  }

  for (const period of periods || []) {
    const ps = normalizeToIsoDate(period.startDate);
    const pe = normalizeToIsoDate(period.endDate);
    if (ps && pe && ps === s && pe === e) {
      return {
        selectionId: `period:${period.id}`,
        label: period.name,
        period,
      };
    }
  }

  const effectiveActive = getActiveOrFallbackPeriod(periods, activePeriod);
  const quarters = deriveFiscalQuarters(effectiveActive, referenceDate);
  for (const q of quarters) {
    if (q.startDate === s && q.endDate === e) {
      return { selectionId: q.id, label: q.label };
    }
  }

  for (const presetId of ['today', 'last_7_days', 'this_month', 'last_month'] as const) {
    const resolved = resolveDateRangeSelection(presetId, periods, activePeriod, referenceDate);
    if (resolved.startDate === s && resolved.endDate === e) {
      return { selectionId: presetId, label: resolved.label };
    }
  }

  return { selectionId: 'custom', label: 'Custom Range' };
}

export function formatReadableDate(isoDate?: string | null): string {
  const norm = normalizeToIsoDate(isoDate);
  if (!norm) return '';
  const [y, m, d] = norm.split('-').map(Number);
  return `${pad2(d)} ${MONTH_SHORT[(m - 1 + 12) % 12]} ${y}`;
}

export function filterTransactionsByFiscalRange<T extends { date?: string }>(
  transactions: T[] = [],
  startDate?: string | null,
  endDate?: string | null
): T[] {
  const bounds = normalizeDateBounds(startDate, endDate);
  if (!bounds.startDate && !bounds.endDate) return transactions || [];
  return (transactions || []).filter((tx) =>
    isDateWithinRange(tx?.date, bounds.startDate, bounds.endDate)
  );
}
