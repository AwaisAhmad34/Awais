import {
  formatReadableDate,
  isDateWithinRange,
  normalizeDateBounds,
  normalizeToIsoDate,
} from './fiscalPeriodDateRange';

export interface LedgerEntryLike {
  accountId?: string;
  accountCode?: string;
  accountName?: string;
  debit?: number;
  credit?: number;
}

export interface LedgerTransactionLike {
  id?: string;
  date?: string;
  voucherType?: string;
  status?: string;
  campusId?: string;
  totalDebit?: number;
  totalCredit?: number;
  entries?: LedgerEntryLike[];
}

export interface AccountHeadLike {
  id?: string;
  code?: string;
  accountId?: string;
  name?: string;
  type?: string;
  accountType?: string;
}

export interface DailyCashflowPoint {
  date: string;
  label: string;
  fullDateLabel: string;
  inflow: number;
  outflow: number;
  net: number;
  cumulativeNet: number;
  voucherCount: number;
  receiptCount: number;
  paymentCount: number;
  hasActivity: boolean;
}

export interface DailyCashflowSummary {
  points: DailyCashflowPoint[];
  totalInflow: number;
  totalOutflow: number;
  netCashflow: number;
  activeDays: number;
  totalDaysInSeries: number;
  voucherCount: number;
  peakInflowDay: DailyCashflowPoint | null;
  peakOutflowDay: DailyCashflowPoint | null;
  startDate: string;
  endDate: string;
  continuousDailyAxis: boolean;
}

export interface BuildDailyCashflowOptions {
  transactions: LedgerTransactionLike[];
  accountHeads?: AccountHeadLike[];
  startDate?: string | null;
  endDate?: string | null;
  excludeRejected?: boolean;
  fillContinuousRangeMaxDays?: number;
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

function formatShortChartDate(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const [, m, d] = parts;
  return `${String(d).padStart(2, '0')} ${MONTH_SHORT[(m - 1 + 12) % 12]}`;
}

function parseIsoToUtcDayMs(isoDate: string): number | null {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  return Date.UTC(parts[0], parts[1] - 1, parts[2]);
}

function formatUtcDayMsToIso(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isCashOrBankAccount(
  entry: LedgerEntryLike,
  headByKey: Map<string, AccountHeadLike>
): boolean {
  const matched =
    (entry.accountId ? headByKey.get(String(entry.accountId)) : undefined) ||
    (entry.accountCode ? headByKey.get(String(entry.accountCode)) : undefined);

  if (matched) {
    const t = String(matched.type || '').toLowerCase();
    const at = String(matched.accountType || '').toLowerCase();
    return (
      t === 'cash' ||
      t === 'bank' ||
      t === 'pettycash' ||
      at.includes('cash') ||
      at.includes('bank')
    );
  }

  const code = String(entry.accountCode || '');
  const name = String(entry.accountName || '').toLowerCase();
  if (code.startsWith('100-4-')) return true;
  if (name.includes('cash in hand') || name.includes('petty cash') || name.includes('bank')) {
    return true;
  }
  return false;
}

export function classifyVoucherCashMovement(
  tx: LedgerTransactionLike,
  headByKey: Map<string, AccountHeadLike>
): { inflow: number; outflow: number } {
  const entries = Array.isArray(tx.entries) ? tx.entries : [];
  let entryInflow = 0;
  let entryOutflow = 0;
  let matchedCashLine = false;

  for (const ent of entries) {
    if (!ent) continue;
    if (isCashOrBankAccount(ent, headByKey)) {
      matchedCashLine = true;
      entryInflow += Math.max(0, Number(ent.debit) || 0);
      entryOutflow += Math.max(0, Number(ent.credit) || 0);
    }
  }

  if (matchedCashLine && (entryInflow > 0 || entryOutflow > 0)) {
    return { inflow: entryInflow, outflow: entryOutflow };
  }

  const vType = String(tx.voucherType || '').toUpperCase();
  const gross = Math.max(Number(tx.totalDebit) || 0, Number(tx.totalCredit) || 0);

  if (vType === 'BRV' || vType === 'CRV') {
    return { inflow: gross, outflow: 0 };
  }
  if (vType === 'BPV' || vType === 'CPV') {
    return { inflow: 0, outflow: gross };
  }
  return { inflow: 0, outflow: 0 };
}

export function buildDailyCashflowSeries({
  transactions = [],
  accountHeads = [],
  startDate,
  endDate,
  excludeRejected = true,
  fillContinuousRangeMaxDays = 31,
}: BuildDailyCashflowOptions): DailyCashflowSummary {
  const bounds = normalizeDateBounds(startDate, endDate);

  const headByKey = new Map<string, AccountHeadLike>();
  for (const h of accountHeads || []) {
    if (!h) continue;
    if (h.id) headByKey.set(String(h.id), h);
    if (h.code) headByKey.set(String(h.code), h);
    if (h.accountId) headByKey.set(String(h.accountId), h);
  }

  const dayBuckets = new Map<
    string,
    {
      inflow: number;
      outflow: number;
      voucherCount: number;
      receiptCount: number;
      paymentCount: number;
    }
  >();

  let includedVoucherCount = 0;

  for (const tx of transactions || []) {
    if (!tx) continue;
    const status = String(tx.status || '');
    if (excludeRejected && (status === 'Rejected' || status === 'Cancelled')) {
      continue;
    }
    if (!isDateWithinRange(tx.date, bounds.startDate, bounds.endDate)) {
      continue;
    }

    const isoDate = normalizeToIsoDate(tx.date);
    if (!isoDate) continue;

    const { inflow, outflow } = classifyVoucherCashMovement(tx, headByKey);
    if (inflow <= 0 && outflow <= 0) {
      continue;
    }

    includedVoucherCount += 1;
    const prev = dayBuckets.get(isoDate) || {
      inflow: 0,
      outflow: 0,
      voucherCount: 0,
      receiptCount: 0,
      paymentCount: 0,
    };

    prev.inflow += inflow;
    prev.outflow += outflow;
    prev.voucherCount += 1;
    if (inflow > 0) prev.receiptCount += 1;
    if (outflow > 0) prev.paymentCount += 1;
    dayBuckets.set(isoDate, prev);
  }

  let dateAxis: string[] = [];
  let continuousDailyAxis = false;

  if (bounds.startDate && bounds.endDate) {
    const startMs = parseIsoToUtcDayMs(bounds.startDate);
    const endMs = parseIsoToUtcDayMs(bounds.endDate);
    if (startMs !== null && endMs !== null && endMs >= startMs) {
      const spanDays = Math.round((endMs - startMs) / 86_400_000) + 1;
      if (spanDays <= fillContinuousRangeMaxDays) {
        continuousDailyAxis = true;
        for (let ms = startMs; ms <= endMs; ms += 86_400_000) {
          dateAxis.push(formatUtcDayMsToIso(ms));
        }
      }
    }
  }

  if (!continuousDailyAxis) {
    dateAxis = Array.from(dayBuckets.keys()).sort((a, b) => a.localeCompare(b));
  }

  let runningNet = 0;
  let totalInflow = 0;
  let totalOutflow = 0;
  let activeDays = 0;
  let peakInflowDay: DailyCashflowPoint | null = null;
  let peakOutflowDay: DailyCashflowPoint | null = null;

  const points: DailyCashflowPoint[] = dateAxis.map((isoDate) => {
    const bucket = dayBuckets.get(isoDate) || {
      inflow: 0,
      outflow: 0,
      voucherCount: 0,
      receiptCount: 0,
      paymentCount: 0,
    };
    const net = bucket.inflow - bucket.outflow;
    runningNet += net;
    totalInflow += bucket.inflow;
    totalOutflow += bucket.outflow;
    const hasActivity = bucket.inflow > 0 || bucket.outflow > 0;
    if (hasActivity) activeDays += 1;

    const point: DailyCashflowPoint = {
      date: isoDate,
      label: formatShortChartDate(isoDate),
      fullDateLabel: formatReadableDate(isoDate) || isoDate,
      inflow: bucket.inflow,
      outflow: bucket.outflow,
      net,
      cumulativeNet: runningNet,
      voucherCount: bucket.voucherCount,
      receiptCount: bucket.receiptCount,
      paymentCount: bucket.paymentCount,
      hasActivity,
    };

    if (bucket.inflow > 0 && (!peakInflowDay || bucket.inflow > peakInflowDay.inflow)) {
      peakInflowDay = point;
    }
    if (bucket.outflow > 0 && (!peakOutflowDay || bucket.outflow > peakOutflowDay.outflow)) {
      peakOutflowDay = point;
    }

    return point;
  });

  return {
    points,
    totalInflow,
    totalOutflow,
    netCashflow: totalInflow - totalOutflow,
    activeDays,
    totalDaysInSeries: points.length,
    voucherCount: includedVoucherCount,
    peakInflowDay,
    peakOutflowDay,
    startDate: bounds.startDate,
    endDate: bounds.endDate,
    continuousDailyAxis,
  };
}
