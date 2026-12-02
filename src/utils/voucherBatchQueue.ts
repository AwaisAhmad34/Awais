import type { AccountHead, Campus, Transaction } from '../core/aplusEngine';
import {
  DuplicatePolicy,
  parseVouchersImport,
  ParseImportOptions,
} from './voucherPettyCashIo';

export type VoucherDraft = Omit<Transaction, 'id' | 'createdAt'>;

export interface VoucherChunkSlice<T> {
  chunk: T[];
  chunkIndex: number;
  totalChunks: number;
  startOffset: number;
  endOffset: number;
}

export interface VoucherBatchChunkLog {
  chunkIndex: number;
  totalChunks: number;
  size: number;
  imported: number;
  skipped: number;
  failed: number;
  durationMs: number;
  errors: string[];
}

export type VoucherBatchQueueStatus =
  | 'idle'
  | 'running'
  | 'completed'
  | 'cancelled'
  | 'error';

export interface VoucherBatchProgress {
  status: VoucherBatchQueueStatus;
  chunkIndex: number;
  totalChunks: number;
  chunkSize: number;
  processedCount: number;
  totalCount: number;
  importedCount: number;
  skippedCount: number;
  failedCount: number;
  percent: number;
  elapsedMs: number;
  estimatedRemainingMs: number | null;
  lastChunkLog: VoucherBatchChunkLog | null;
  recentErrors: string[];
}

export interface VoucherBatchSummary {
  status: 'completed' | 'cancelled' | 'error';
  totalCount: number;
  processedCount: number;
  importedCount: number;
  skippedCount: number;
  failedCount: number;
  totalChunks: number;
  elapsedMs: number;
  errors: string[];
  chunkLogs: VoucherBatchChunkLog[];
}

export interface VoucherBatchQueueOptions {
  /** Pre-parsed voucher drafts to process in chunks. */
  items?: VoucherDraft[];
  /** Optional raw CSV or JSON payload to parse lazily in bounded slices instead of all at once. */
  rawInput?: string;
  /** Required when rawInput is supplied. */
  parseOptions?: Omit<ParseImportOptions, 'duplicatePolicy'> & {
    duplicatePolicy?: DuplicatePolicy;
  };
  /** Number of vouchers processed per chunk (default: 40, min: 1, max: 250). */
  chunkSize?: number;
  /** Cooperative pause in ms between chunks so UI repaints and GC can run (default: 12ms). */
  yieldDelayMs?: number;
  /** Duplicate handling policy passed to batch writer. */
  duplicatePolicy?: DuplicatePolicy;
  /** AbortSignal allowing safe cancellation mid-queue. */
  signal?: AbortSignal;
  /** Primary chunk write handler (e.g. addTransactionsBatch). */
  commitBatch?: (
    chunk: VoucherDraft[],
    opts: { duplicatePolicy: DuplicatePolicy }
  ) =>
    | { importedCount?: number; skippedCount?: number }
    | Promise<{ importedCount?: number; skippedCount?: number }>;
  /** Optional per-item fallback if commitBatch throws or is unavailable. */
  commitSingleFallback?: (item: VoucherDraft) => unknown | Promise<unknown>;
  /** Optional cooperative scheduler override (useful for deterministic unit tests). */
  yieldFn?: (delayMs: number) => Promise<void>;
}

/**
 * Cooperatively yields control back to the browser event loop between chunks
 * so rendering stays responsive and intermediate memory can be garbage-collected.
 */
export function yieldToMainThread(delayMs = 0): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, Math.max(0, delayMs));
  });
}

/**
 * Synchronous generator yielding non-overlapping fixed-size slices from an array
 * without cloning the entire collection upfront.
 */
export function* voucherChunkGenerator<T>(
  items: readonly T[],
  chunkSize = 40
): Generator<VoucherChunkSlice<T>, void, unknown> {
  const safeSize = Math.max(1, Math.min(500, Math.floor(chunkSize) || 40));
  const total = items.length;
  if (total === 0) return;

  const totalChunks = Math.ceil(total / safeSize);
  for (let start = 0, chunkIndex = 1; start < total; start += safeSize, chunkIndex++) {
    const end = Math.min(total, start + safeSize);
    yield {
      chunk: items.slice(start, end),
      chunkIndex,
      totalChunks,
      startOffset: start,
      endOffset: end,
    };
  }
}

export interface CsvChunkSlice {
  csvSlice: string;
  chunkIndex: number;
  estimatedTotalRows: number;
  rowCount: number;
}

/**
 * Async generator that streams logical CSV records (preserving quoted multi-line fields)
 * in bounded slices with the original header row prepended to each slice.
 * Prevents full-matrix memory spikes when importing thousands of CSV rows.
 */
export async function* streamCsvSlicesGenerator(
  rawCsv: string,
  rowsPerChunk = 50,
  yieldFn: (delayMs: number) => Promise<void> = yieldToMainThread,
  yieldDelayMs = 4
): AsyncGenerator<CsvChunkSlice, void, unknown> {
  const clean = String(rawCsv || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  if (!clean.trim()) return;

  const safeRowsPerChunk = Math.max(1, Math.min(500, Math.floor(rowsPerChunk) || 50));
  const logicalRows: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '"') {
      current += ch;
      if (inQuotes && clean[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === '\n' && !inQuotes) {
      const trimmedRow = current.trim();
      if (trimmedRow && !trimmedRow.startsWith('#')) {
        logicalRows.push(current);
      }
      current = '';
    } else {
      current += ch;
    }
  }
  const tail = current.trim();
  if (tail && !tail.startsWith('#')) {
    logicalRows.push(current);
  }

  if (logicalRows.length === 0) return;

  const firstLower = logicalRows[0].toLowerCase().replace(/\s+/g, '');
  const hasHeader =
    firstLower.includes('voucherno') ||
    firstLower.includes('vouchertype') ||
    firstLower.includes('amount') ||
    firstLower.includes('debitaccountcode');

  const headerLine = hasHeader ? logicalRows[0] : null;
  const dataLines = hasHeader ? logicalRows.slice(1) : logicalRows;
  if (dataLines.length === 0) return;

  const estimatedTotalRows = dataLines.length;
  let chunkIndex = 0;
  for (let start = 0; start < dataLines.length; start += safeRowsPerChunk) {
    chunkIndex++;
    const sliceLines = dataLines.slice(start, start + safeRowsPerChunk);
    const csvSlice = headerLine
      ? `${headerLine}\n${sliceLines.join('\n')}`
      : sliceLines.join('\n');

    yield {
      csvSlice,
      chunkIndex,
      estimatedTotalRows,
      rowCount: sliceLines.length,
    };

    if (start + safeRowsPerChunk < dataLines.length) {
      await yieldFn(yieldDelayMs);
    }
  }
}

function clampChunkSize(size?: number): number {
  const n = Math.floor(Number(size) || 40);
  return Math.max(1, Math.min(250, n));
}

/**
 * Async generator queue that writes large volumes of vouchers in bounded chunks.
 * Yields live progress snapshots after every chunk and returns a complete summary.
 * Memory-safe for thousands of vouchers and cancellable via AbortSignal.
 */
export async function* voucherBatchWriteQueue(
  options: VoucherBatchQueueOptions
): AsyncGenerator<VoucherBatchProgress, VoucherBatchSummary, unknown> {
  const startedAt = Date.now();
  const chunkSize = clampChunkSize(options.chunkSize);
  const yieldDelayMs = options.yieldDelayMs ?? 12;
  const duplicatePolicy: DuplicatePolicy =
    options.duplicatePolicy || options.parseOptions?.duplicatePolicy || 'skip';
  const yieldFn = options.yieldFn || yieldToMainThread;

  const chunkLogs: VoucherBatchChunkLog[] = [];
  const allErrors: string[] = [];

  let processedCount = 0;
  let importedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  // Resolve source chunks lazily so huge payloads do not pin oversized arrays.
  let sourceType: 'items' | 'csv' | 'json' = 'items';
  let totalCount = 0;
  let totalChunks = 0;
  let parsedJsonObjects: any[] | null = null;
  let cleanRaw = '';

  if (Array.isArray(options.items)) {
    sourceType = 'items';
    totalCount = options.items.length;
    totalChunks = Math.ceil(totalCount / chunkSize);
  } else if (options.rawInput && options.parseOptions) {
    cleanRaw = options.rawInput.replace(/^\uFEFF/, '').trim();
    if (cleanRaw.startsWith('{') || cleanRaw.startsWith('[')) {
      sourceType = 'json';
      try {
        const parsed = JSON.parse(cleanRaw);
        const jsonArr: any[] = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.transactions)
          ? parsed.transactions
          : Array.isArray(parsed.vouchers)
          ? parsed.vouchers
          : [];
        parsedJsonObjects = jsonArr;
        totalCount = jsonArr.length;
        totalChunks = Math.ceil(totalCount / chunkSize);
      } catch (err: any) {
        const errMsg = `Invalid JSON format: ${err?.message || 'Parse failure'}`;
        allErrors.push(errMsg);
        const failSnapshot: VoucherBatchProgress = {
          status: 'error',
          chunkIndex: 0,
          totalChunks: 0,
          chunkSize,
          processedCount: 0,
          totalCount: 0,
          importedCount: 0,
          skippedCount: 0,
          failedCount: 1,
          percent: 0,
          elapsedMs: Date.now() - startedAt,
          estimatedRemainingMs: null,
          lastChunkLog: null,
          recentErrors: [errMsg],
        };
        yield failSnapshot;
        return {
          status: 'error',
          totalCount: 0,
          processedCount: 0,
          importedCount: 0,
          skippedCount: 0,
          failedCount: 1,
          totalChunks: 0,
          elapsedMs: Date.now() - startedAt,
          errors: allErrors,
          chunkLogs,
        };
      }
    } else {
      sourceType = 'csv';
    }
  }

  // Track voucher numbers across streaming slices so duplicates within the same file
  // are handled deterministically across chunk boundaries.
  const seenKeysForParsing = new Set<string>(
    (options.parseOptions?.existingVouchers || []).map(
      (v) => `${v.campusId}::${String(v.voucherNo || '').trim().toLowerCase()}`
    )
  );
  const trackingExistingRefs: Array<{ voucherNo: string; campusId: string }> = [
    ...(options.parseOptions?.existingVouchers || []).map((v) => ({
      voucherNo: v.voucherNo,
      campusId: v.campusId,
    })),
  ];

  async function processSingleChunk(
    chunkDrafts: VoucherDraft[],
    preParseSkipped: number,
    preParseReasons: string[],
    chunkIndex: number,
    effectiveTotalChunks: number,
    effectiveTotalCount: number
  ): Promise<VoucherBatchProgress> {
    const chunkStart = Date.now();
    let chunkImported = 0;
    let chunkSkipped = preParseSkipped;
    let chunkFailed = 0;
    const chunkErrors: string[] = [];

    if (preParseReasons.length > 0) {
      for (const r of preParseReasons.slice(0, 3)) {
        chunkErrors.push(r);
      }
    }

    if (chunkDrafts.length > 0) {
      if (typeof options.commitBatch === 'function') {
        try {
          const res = await options.commitBatch(chunkDrafts, { duplicatePolicy });
          const imp = Number(res?.importedCount ?? chunkDrafts.length);
          const skp = Number(res?.skippedCount ?? 0);
          chunkImported += imp;
          chunkSkipped += skp;
        } catch (batchErr: any) {
          // Isolate bad row(s) using single-item fallback instead of crashing whole import
          if (typeof options.commitSingleFallback === 'function') {
            for (const draft of chunkDrafts) {
              if (options.signal?.aborted) break;
              try {
                await options.commitSingleFallback(draft);
                chunkImported++;
              } catch (itemErr: any) {
                chunkFailed++;
                const msg = `${draft.voucherNo || 'Voucher'}: ${
                  itemErr?.message || 'Write failed'
                }`;
                chunkErrors.push(msg);
              }
            }
          } else {
            chunkFailed += chunkDrafts.length;
            chunkErrors.push(
              `Chunk #${chunkIndex} failed: ${batchErr?.message || 'Batch commit error'}`
            );
          }
        }
      } else if (typeof options.commitSingleFallback === 'function') {
        for (const draft of chunkDrafts) {
          if (options.signal?.aborted) break;
          try {
            await options.commitSingleFallback(draft);
            chunkImported++;
          } catch (itemErr: any) {
            chunkFailed++;
            chunkErrors.push(
              `${draft.voucherNo || 'Voucher'}: ${itemErr?.message || 'Write failed'}`
            );
          }
        }
      } else {
        chunkImported += chunkDrafts.length;
      }
    }

    // Track newly created keys so subsequent streaming chunks know about earlier chunks
    for (const d of chunkDrafts) {
      const k = `${d.campusId}::${String(d.voucherNo || '').trim().toLowerCase()}`;
      if (!seenKeysForParsing.has(k)) {
        seenKeysForParsing.add(k);
        trackingExistingRefs.push({ voucherNo: d.voucherNo, campusId: d.campusId });
      }
    }

    const durationMs = Math.max(1, Date.now() - chunkStart);
    processedCount += chunkDrafts.length + preParseSkipped;
    importedCount += chunkImported;
    skippedCount += chunkSkipped;
    failedCount += chunkFailed;

    for (const err of chunkErrors) {
      if (allErrors.length < 50) allErrors.push(err);
    }

    const logEntry: VoucherBatchChunkLog = {
      chunkIndex,
      totalChunks: effectiveTotalChunks,
      size: chunkDrafts.length + preParseSkipped,
      imported: chunkImported,
      skipped: chunkSkipped,
      failed: chunkFailed,
      durationMs,
      errors: chunkErrors.slice(0, 5),
    };
    chunkLogs.push(logEntry);

    const elapsedMs = Date.now() - startedAt;
    const denom = Math.max(1, effectiveTotalCount || processedCount);
    const percent = Math.min(100, Math.round((processedCount / denom) * 100));
    const remainingCount = Math.max(0, denom - processedCount);
    const msPerItem = processedCount > 0 ? elapsedMs / processedCount : 0;
    const estimatedRemainingMs =
      remainingCount > 0 && msPerItem > 0 ? Math.round(remainingCount * msPerItem) : 0;

    return {
      status: options.signal?.aborted ? 'cancelled' : 'running',
      chunkIndex,
      totalChunks: effectiveTotalChunks,
      chunkSize,
      processedCount,
      totalCount: effectiveTotalCount || processedCount,
      importedCount,
      skippedCount,
      failedCount,
      percent,
      elapsedMs,
      estimatedRemainingMs,
      lastChunkLog: logEntry,
      recentErrors: allErrors.slice(-8),
    };
  }

  if (sourceType === 'items') {
    const items = options.items || [];
    for (const slice of voucherChunkGenerator(items, chunkSize)) {
      if (options.signal?.aborted) {
        const cancelledSnapshot: VoucherBatchProgress = {
          status: 'cancelled',
          chunkIndex: slice.chunkIndex - 1,
          totalChunks,
          chunkSize,
          processedCount,
          totalCount,
          importedCount,
          skippedCount,
          failedCount,
          percent: totalCount > 0 ? Math.round((processedCount / totalCount) * 100) : 0,
          elapsedMs: Date.now() - startedAt,
          estimatedRemainingMs: null,
          lastChunkLog: chunkLogs[chunkLogs.length - 1] || null,
          recentErrors: allErrors.slice(-8),
        };
        yield cancelledSnapshot;
        return {
          status: 'cancelled',
          totalCount,
          processedCount,
          importedCount,
          skippedCount,
          failedCount,
          totalChunks,
          elapsedMs: Date.now() - startedAt,
          errors: allErrors,
          chunkLogs,
        };
      }

      const progress = await processSingleChunk(
        slice.chunk,
        0,
        [],
        slice.chunkIndex,
        slice.totalChunks,
        totalCount
      );
      yield progress;

      if (slice.chunkIndex < slice.totalChunks && !options.signal?.aborted) {
        await yieldFn(yieldDelayMs);
      }
    }
  } else if (sourceType === 'json' && parsedJsonObjects && options.parseOptions) {
    for (const slice of voucherChunkGenerator(parsedJsonObjects, chunkSize)) {
      if (options.signal?.aborted) {
        const cancelledSnapshot: VoucherBatchProgress = {
          status: 'cancelled',
          chunkIndex: slice.chunkIndex - 1,
          totalChunks,
          chunkSize,
          processedCount,
          totalCount,
          importedCount,
          skippedCount,
          failedCount,
          percent: totalCount > 0 ? Math.round((processedCount / totalCount) * 100) : 0,
          elapsedMs: Date.now() - startedAt,
          estimatedRemainingMs: null,
          lastChunkLog: chunkLogs[chunkLogs.length - 1] || null,
          recentErrors: allErrors.slice(-8),
        };
        yield cancelledSnapshot;
        return {
          status: 'cancelled',
          totalCount,
          processedCount,
          importedCount,
          skippedCount,
          failedCount,
          totalChunks,
          elapsedMs: Date.now() - startedAt,
          errors: allErrors,
          chunkLogs,
        };
      }

      const parsedChunk = parseVouchersImport(JSON.stringify(slice.chunk), {
        ...options.parseOptions,
        duplicatePolicy,
        existingVouchers: trackingExistingRefs,
      });

      const progress = await processSingleChunk(
        parsedChunk.validItems,
        parsedChunk.skippedCount,
        [...parsedChunk.errors, ...parsedChunk.skippedReasons],
        slice.chunkIndex,
        slice.totalChunks,
        totalCount
      );
      yield progress;

      if (slice.chunkIndex < slice.totalChunks && !options.signal?.aborted) {
        await yieldFn(yieldDelayMs);
      }
    }
    parsedJsonObjects = null; // Allow GC on large parsed array
  } else if (sourceType === 'csv' && options.parseOptions) {
    const csvGen = streamCsvSlicesGenerator(cleanRaw, chunkSize, yieldFn, Math.min(4, yieldDelayMs));
    for await (const slice of csvGen) {
      totalCount = slice.estimatedTotalRows;
      totalChunks = Math.ceil(totalCount / chunkSize);

      if (options.signal?.aborted) {
        const cancelledSnapshot: VoucherBatchProgress = {
          status: 'cancelled',
          chunkIndex: slice.chunkIndex - 1,
          totalChunks,
          chunkSize,
          processedCount,
          totalCount,
          importedCount,
          skippedCount,
          failedCount,
          percent: totalCount > 0 ? Math.round((processedCount / totalCount) * 100) : 0,
          elapsedMs: Date.now() - startedAt,
          estimatedRemainingMs: null,
          lastChunkLog: chunkLogs[chunkLogs.length - 1] || null,
          recentErrors: allErrors.slice(-8),
        };
        yield cancelledSnapshot;
        return {
          status: 'cancelled',
          totalCount,
          processedCount,
          importedCount,
          skippedCount,
          failedCount,
          totalChunks,
          elapsedMs: Date.now() - startedAt,
          errors: allErrors,
          chunkLogs,
        };
      }

      const parsedSlice = parseVouchersImport(slice.csvSlice, {
        ...options.parseOptions,
        duplicatePolicy,
        existingVouchers: trackingExistingRefs,
      });

      const progress = await processSingleChunk(
        parsedSlice.validItems,
        parsedSlice.skippedCount,
        [...parsedSlice.errors, ...parsedSlice.skippedReasons],
        slice.chunkIndex,
        totalChunks,
        totalCount
      );
      yield progress;

      if (slice.chunkIndex < totalChunks && !options.signal?.aborted) {
        await yieldFn(yieldDelayMs);
      }
    }
  }

  const finalStatus: 'completed' | 'cancelled' = options.signal?.aborted
    ? 'cancelled'
    : 'completed';
  const elapsedMs = Date.now() - startedAt;

  const finalSnapshot: VoucherBatchProgress = {
    status: finalStatus,
    chunkIndex: totalChunks,
    totalChunks,
    chunkSize,
    processedCount,
    totalCount: totalCount || processedCount,
    importedCount,
    skippedCount,
    failedCount,
    percent: finalStatus === 'completed' ? 100 : totalCount > 0 ? Math.round((processedCount / totalCount) * 100) : 0,
    elapsedMs,
    estimatedRemainingMs: 0,
    lastChunkLog: chunkLogs[chunkLogs.length - 1] || null,
    recentErrors: allErrors.slice(-8),
  };
  yield finalSnapshot;

  return {
    status: finalStatus,
    totalCount: totalCount || processedCount,
    processedCount,
    importedCount,
    skippedCount,
    failedCount,
    totalChunks,
    elapsedMs,
    errors: allErrors,
    chunkLogs,
  };
}

/**
 * Convenience helper to consume the async generator queue to completion
 * while optionally reporting live progress snapshots.
 */
export async function runVoucherBatchQueue(
  options: VoucherBatchQueueOptions,
  onProgress?: (progress: VoucherBatchProgress) => void
): Promise<VoucherBatchSummary> {
  const iterator = voucherBatchWriteQueue(options);
  while (true) {
    const step = await iterator.next();
    if (step.done) {
      return step.value;
    }
    if (onProgress) {
      onProgress(step.value);
    }
  }
}

export type { AccountHead, Campus };
