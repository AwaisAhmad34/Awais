import type { QuickNotePrefillPayload } from './accountantQuickNotes';

export interface BankStatementLine {
  id: string;
  lineNo: number;
  date: string; // YYYY-MM-DD when parseable
  rawDate: string;
  description: string;
  reference: string;
  debit: number; // Withdrawal / BPV payment out of bank
  credit: number; // Deposit / BRV receipt into bank
  balance?: number;
}

export interface BankBookVoucherCandidate {
  id: string;
  voucherNo: string;
  voucherType: string;
  date: string;
  chequeNo?: string;
  narration?: string;
  campusId?: string;
  bankAmount: number;
  side: 'payment' | 'receipt';
}

export type BankMatchConfidence = 'exact' | 'high' | 'probable' | 'unmatched';

export interface BankAutoMatchProposal {
  statementLine: BankStatementLine;
  matchedVoucher?: BankBookVoucherCandidate;
  confidence: BankMatchConfidence;
  score: number;
  matchReasons: string[];
  alreadyCleared: boolean;
}

export interface BankMatchSummary {
  proposals: BankAutoMatchProposal[];
  matchedReadyIds: string[];
  matchedAlreadyClearedIds: string[];
  unmatchedStatementLines: BankStatementLine[];
  unmatchedBookVouchers: BankBookVoucherCandidate[];
  matchedAmountTotal: number;
  unmatchedBankAmountTotal: number;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseMoneyValue(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  let str = String(raw ?? '').trim();
  if (!str || str === '-' || str === '--') return 0;

  let negative = false;
  if (str.startsWith('(') && str.endsWith(')')) {
    negative = true;
    str = str.slice(1, -1);
  }
  str = str
    .replace(/pkr|rs\.?|usd|dr|cr/gi, '')
    .replace(/[,\s]/g, '')
    .trim();

  if (!str) return 0;
  const parsed = Number(str);
  if (!Number.isFinite(parsed)) return 0;
  return negative ? -Math.abs(parsed) : parsed;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

export function normalizeBankStatementDate(raw: unknown): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${String(Number(m)).padStart(2, '0')}-${String(Number(d)).padStart(2, '0')}`;
  }

  // DD-MMM-YYYY or DD MMM YYYY (common PK bank statement style)
  const namedMonthMatch = trimmed.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,9})[-\s/](\d{2,4})/);
  if (namedMonthMatch) {
    const day = Number(namedMonthMatch[1]);
    const mon = MONTH_MAP[namedMonthMatch[2].toLowerCase()];
    const rawYear = Number(namedMonthMatch[3]);
    const year = rawYear < 100 ? 2000 + rawYear : rawYear;
    if (mon && day >= 1 && day <= 31) {
      return `${year}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or MM/DD/YYYY (prefer DD/MM/YYYY unless second segment > 12)
  const slashMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    const rawYear = Number(slashMatch[3]);
    const year = rawYear < 100 ? 2000 + rawYear : rawYear;
    let day = p1;
    let month = p2;
    if (p2 > 12 && p1 <= 12) {
      month = p1;
      day = p2;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const parsedMs = Date.parse(trimmed);
  if (!Number.isNaN(parsedMs)) {
    return new Date(parsedMs).toISOString().slice(0, 10);
  }
  return '';
}

export function extractReferenceTokens(text: string): string[] {
  const tokens = new Set<string>();
  const matches = String(text || '')
    .toUpperCase()
    .match(/[A-Z0-9]+(?:[-/][A-Z0-9]+)*/g);
  for (const m of matches || []) {
    const clean = m.trim();
    if (clean.length >= 4) {
      tokens.add(clean);
      tokens.add(clean.replace(/[-/]/g, ''));
    }
  }
  return Array.from(tokens);
}

export function parseBankStatementCsv(rawText: string): {
  lines: BankStatementLine[];
  errors: string[];
} {
  const cleaned = String(rawText || '')
    .replace(/\uFEFF/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const rawRows = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (rawRows.length === 0) {
    return { lines: [], errors: ['Statement text is empty.'] };
  }

  const sampleLine = rawRows[0];
  const commaCount = (sampleLine.match(/,/g) || []).length;
  const tabCount = (sampleLine.match(/\t/g) || []).length;
  const semiCount = (sampleLine.match(/;/g) || []).length;
  const delimiter = tabCount > commaCount && tabCount >= semiCount ? '\t' : semiCount > commaCount ? ';' : ',';

  let headerIdx = -1;
  let colMap = {
    date: 0,
    description: 1,
    reference: -1,
    debit: -1,
    credit: -1,
    amount: -1,
    type: -1,
    balance: -1,
  };

  for (let i = 0; i < Math.min(rawRows.length, 6); i++) {
    const cells = splitDelimitedLine(rawRows[i], delimiter).map((c) => c.toLowerCase());
    const hasDateCol = cells.some((c) => c.includes('date'));
    const hasAmtCol = cells.some(
      (c) =>
        c.includes('debit') ||
        c.includes('credit') ||
        c.includes('withdraw') ||
        c.includes('deposit') ||
        c.includes('amount') ||
        c === 'dr' ||
        c === 'cr'
    );
    if (hasDateCol && hasAmtCol) {
      headerIdx = i;
      cells.forEach((cell, idx) => {
        if (colMap.date === 0 && idx > 0 && (cell.includes('tx date') || cell === 'date')) {
          colMap.date = idx;
        } else if (cell.includes('date') && !cells[colMap.date]?.includes('date')) {
          colMap.date = idx;
        }
        if (
          cell.includes('desc') ||
          cell.includes('partic') ||
          cell.includes('narr') ||
          cell.includes('detail') ||
          cell.includes('memo')
        ) {
          colMap.description = idx;
        }
        if (
          cell.includes('cheq') ||
          cell.includes('chq') ||
          cell.includes('ref') ||
          cell.includes('inst') ||
          cell.includes('voucher')
        ) {
          colMap.reference = idx;
        }
        if (
          cell.includes('debit') ||
          cell.includes('withdraw') ||
          cell === 'dr' ||
          cell.includes('paid out')
        ) {
          colMap.debit = idx;
        }
        if (
          cell.includes('credit') ||
          cell.includes('deposit') ||
          cell === 'cr' ||
          cell.includes('paid in')
        ) {
          colMap.credit = idx;
        }
        if (cell === 'amount' || cell === 'tx amount' || cell === 'value') {
          colMap.amount = idx;
        }
        if (cell === 'type' || cell === 'dr/cr' || cell === 'drcr') {
          colMap.type = idx;
        }
        if (cell.includes('bal')) {
          colMap.balance = idx;
        }
      });
      break;
    }
  }

  const startRow = headerIdx >= 0 ? headerIdx + 1 : 0;
  // Default positional layout if no header row matched: Date, Description, Reference, Debit, Credit, Balance
  if (headerIdx === -1) {
    const firstCells = splitDelimitedLine(rawRows[0], delimiter);
    if (firstCells.length >= 5) {
      colMap = {
        date: 0,
        description: 1,
        reference: 2,
        debit: 3,
        credit: 4,
        amount: -1,
        type: -1,
        balance: firstCells.length >= 6 ? 5 : -1,
      };
    } else if (firstCells.length === 4) {
      colMap = {
        date: 0,
        description: 1,
        reference: -1,
        debit: 2,
        credit: 3,
        amount: -1,
        type: -1,
        balance: -1,
      };
    } else {
      colMap = {
        date: 0,
        description: 1,
        reference: -1,
        debit: -1,
        credit: -1,
        amount: 2,
        type: -1,
        balance: -1,
      };
    }
  }

  const lines: BankStatementLine[] = [];
  const errors: string[] = [];

  for (let r = startRow; r < rawRows.length; r++) {
    const cells = splitDelimitedLine(rawRows[r], delimiter);
    if (cells.length < 2) continue;

    const rawDate = cells[colMap.date] || '';
    const date = normalizeBankStatementDate(rawDate);
    if (!date) {
      if (rawRows.length <= 20) {
        errors.push(`Row ${r + 1}: unparseable date "${rawDate}"`);
      }
      continue;
    }

    const description =
      (colMap.description >= 0 ? cells[colMap.description] : '') || 'Bank Statement Entry';
    const explicitRef = colMap.reference >= 0 ? cells[colMap.reference] || '' : '';

    let debit = colMap.debit >= 0 ? Math.abs(parseMoneyValue(cells[colMap.debit])) : 0;
    let credit = colMap.credit >= 0 ? Math.abs(parseMoneyValue(cells[colMap.credit])) : 0;

    if (debit === 0 && credit === 0 && colMap.amount >= 0) {
      const signedAmt = parseMoneyValue(cells[colMap.amount]);
      const typeFlag = colMap.type >= 0 ? String(cells[colMap.type] || '').toLowerCase() : '';
      if (typeFlag.includes('cr') || typeFlag.includes('dep')) {
        credit = Math.abs(signedAmt);
      } else if (typeFlag.includes('dr') || typeFlag.includes('with')) {
        debit = Math.abs(signedAmt);
      } else if (signedAmt < 0) {
        debit = Math.abs(signedAmt);
      } else {
        credit = Math.abs(signedAmt);
      }
    }

    if (debit <= 0 && credit <= 0) {
      continue;
    }

    const balance =
      colMap.balance >= 0 && cells[colMap.balance] !== undefined
        ? parseMoneyValue(cells[colMap.balance])
        : undefined;

    const inferredRef =
      explicitRef ||
      extractReferenceTokens(description).find(
        (t) =>
          t.startsWith('BPV') ||
          t.startsWith('BRV') ||
          t.startsWith('CHQ') ||
          /^\d{5,}$/.test(t)
      ) ||
      '';

    lines.push({
      id: `stmt-${r + 1}-${date}-${Math.round((debit || credit) * 100)}`,
      lineNo: r + 1,
      date,
      rawDate,
      description,
      reference: inferredRef,
      debit: Math.round(debit * 100) / 100,
      credit: Math.round(credit * 100) / 100,
      balance,
    });
  }

  return { lines, errors };
}

function diffDays(dateA?: string, dateB?: string): number {
  if (!dateA || !dateB) return 999;
  const msA = Date.parse(dateA.slice(0, 10));
  const msB = Date.parse(dateB.slice(0, 10));
  if (Number.isNaN(msA) || Number.isNaN(msB)) return 999;
  return Math.round(Math.abs(msA - msB) / 86400000);
}

export function matchBankStatementLines(params: {
  statementLines: BankStatementLine[];
  bookVouchers: BankBookVoucherCandidate[];
  reconciledBankTxIds?: Record<string, boolean>;
}): BankMatchSummary {
  const { statementLines = [], bookVouchers = [], reconciledBankTxIds = {} } = params;

  interface CandidateEdge {
    lineIdx: number;
    voucherIdx: number;
    score: number;
    confidence: BankMatchConfidence;
    reasons: string[];
  }

  const edges: CandidateEdge[] = [];

  statementLines.forEach((line, lineIdx) => {
    const lineAmount = line.debit > 0 ? line.debit : line.credit;
    const lineSide: 'payment' | 'receipt' = line.debit > 0 ? 'payment' : 'receipt';
    const lineRefUpper = `${line.reference || ''} ${line.description || ''}`.toUpperCase();
    const lineRefClean = lineRefUpper.replace(/[^A-Z0-9]/g, '');

    bookVouchers.forEach((v, voucherIdx) => {
      const amountDiff = Math.abs((Number(v.bankAmount) || 0) - lineAmount);
      if (amountDiff >= 1) return; // Require exact/nearest-rupee PKR match
      if (v.side !== lineSide) return;

      let score = 55;
      const reasons: string[] = ['Exact PKR amount & side'];

      const vNo = String(v.voucherNo || '').trim().toUpperCase();
      const vNoClean = vNo.replace(/[^A-Z0-9]/g, '');
      const chq = String(v.chequeNo || '').trim().toUpperCase();
      const chqClean = chq.replace(/[^A-Z0-9]/g, '');

      const matchedCheque = Boolean(
        chqClean.length >= 4 &&
          (lineRefUpper.includes(chq) || lineRefClean.includes(chqClean))
      );
      const matchedVoucherNo = Boolean(
        vNoClean.length >= 4 &&
          (lineRefUpper.includes(vNo) || lineRefClean.includes(vNoClean))
      );

      if (matchedCheque) {
        score += 38;
        reasons.push(`Cheque/Ref # ${chq}`);
      }
      if (matchedVoucherNo) {
        score += 34;
        reasons.push(`Voucher # ${vNo}`);
      }

      const daysApart = diffDays(line.date, v.date);
      if (daysApart === 0) {
        score += 12;
        reasons.push('Same date');
      } else if (daysApart <= 3) {
        score += 9;
        reasons.push(`${daysApart}d date window`);
      } else if (daysApart <= 10) {
        score += 5;
        reasons.push(`${daysApart}d clearing lag`);
      } else if (daysApart > 45 && !matchedCheque && !matchedVoucherNo) {
        return; // Too distant without reference confirmation
      }

      const finalScore = Math.min(100, score);
      const confidence: BankMatchConfidence =
        finalScore >= 90 ? 'exact' : finalScore >= 64 ? 'high' : 'probable';

      edges.push({
        lineIdx,
        voucherIdx,
        score: finalScore,
        confidence,
        reasons,
      });
    });
  });

  // Sort edges descending by score, preferring uncleared vouchers on ties
  edges.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aCleared = Boolean(reconciledBankTxIds[bookVouchers[a.voucherIdx]?.id]);
    const bCleared = Boolean(reconciledBankTxIds[bookVouchers[b.voucherIdx]?.id]);
    if (aCleared !== bCleared) return aCleared ? 1 : -1;
    return a.lineIdx - b.lineIdx;
  });

  const usedLines = new Set<number>();
  const usedVouchers = new Set<number>();
  const lineAssignment = new Map<number, CandidateEdge>();

  for (const edge of edges) {
    if (usedLines.has(edge.lineIdx) || usedVouchers.has(edge.voucherIdx)) continue;
    usedLines.add(edge.lineIdx);
    usedVouchers.add(edge.voucherIdx);
    lineAssignment.set(edge.lineIdx, edge);
  }

  const proposals: BankAutoMatchProposal[] = statementLines.map((line, idx) => {
    const assigned = lineAssignment.get(idx);
    if (!assigned) {
      return {
        statementLine: line,
        confidence: 'unmatched',
        score: 0,
        matchReasons: ['No matching BPV/BRV book entry found'],
        alreadyCleared: false,
      };
    }
    const matchedVoucher = bookVouchers[assigned.voucherIdx];
    return {
      statementLine: line,
      matchedVoucher,
      confidence: assigned.confidence,
      score: assigned.score,
      matchReasons: assigned.reasons,
      alreadyCleared: Boolean(reconciledBankTxIds[matchedVoucher.id]),
    };
  });

  const matchedReadyIds: string[] = [];
  const matchedAlreadyClearedIds: string[] = [];
  const unmatchedStatementLines: BankStatementLine[] = [];
  let matchedAmountTotal = 0;
  let unmatchedBankAmountTotal = 0;

  for (const p of proposals) {
    const amt = p.statementLine.debit > 0 ? p.statementLine.debit : p.statementLine.credit;
    if (p.matchedVoucher) {
      matchedAmountTotal += amt;
      if (p.alreadyCleared) matchedAlreadyClearedIds.push(p.matchedVoucher.id);
      else matchedReadyIds.push(p.matchedVoucher.id);
    } else {
      unmatchedStatementLines.push(p.statementLine);
      unmatchedBankAmountTotal += amt;
    }
  }

  const unmatchedBookVouchers = bookVouchers.filter(
    (v, idx) => !usedVouchers.has(idx) && !reconciledBankTxIds[v.id]
  );

  return {
    proposals,
    matchedReadyIds,
    matchedAlreadyClearedIds,
    unmatchedStatementLines,
    unmatchedBookVouchers,
    matchedAmountTotal,
    unmatchedBankAmountTotal,
  };
}

export function generateSampleBankStatementCsv(bookVouchers: BankBookVoucherCandidate[]): string {
  const header = 'Date,Description,Reference,Debit,Credit';
  const rows: string[] = [header];
  const sampleCandidates = (bookVouchers || []).slice(0, 4);

  sampleCandidates.forEach((v) => {
    const safeDesc = String(v.narration || `${v.voucherType} ${v.voucherNo}`)
      .replace(/"/g, "'")
      .slice(0, 54);
    const ref = v.chequeNo || v.voucherNo;
    const dr = v.side === 'payment' ? Math.round(v.bankAmount) : '';
    const cr = v.side === 'receipt' ? Math.round(v.bankAmount) : '';
    rows.push(`${v.date},"${safeDesc}",${ref},${dr},${cr}`);
  });

  const today = new Date().toISOString().slice(0, 10);
  rows.push(`${today},"Bank SMS & Account Maintenance Charges",BANK-CHG-001,1250,`);
  rows.push(`${today},"Unidentified NEFT Credit / Clearing Inward",NEFT-99210,,15000`);
  return rows.join('\n');
}

export function buildBankDiscrepancyQuickNotePrefill(params: {
  line?: BankStatementLine;
  unpresentedVoucher?: BankBookVoucherCandidate;
  campusId?: string;
  campusName?: string;
  bankAccountName?: string;
}): QuickNotePrefillPayload {
  const { line, unpresentedVoucher, campusId, campusName, bankAccountName } = params;
  if (line) {
    const isWithdrawal = line.debit > 0;
    const amt = isWithdrawal ? line.debit : line.credit;
    return {
      campusId: campusId || 'all',
      campusName,
      category: 'reconciliation',
      priority: 'high',
      voucherRef: line.reference || undefined,
      amount: amt,
      text: `[Bank Statement ${bankAccountName || ''}] Unmatched ${
        isWithdrawal ? 'Withdrawal' : 'Deposit'
      } of PKR ${Math.round(amt).toLocaleString('en-PK')} on ${line.date}: ${line.description}${
        line.reference ? ` (Ref: ${line.reference})` : ''
      }. Record missing voucher or investigate.`.slice(0, 590),
    };
  }

  const v = unpresentedVoucher!;
  return {
    campusId: v.campusId || campusId || 'all',
    campusName,
    category: 'reconciliation',
    priority: 'medium',
    voucherRef: v.voucherNo,
    voucherId: v.id,
    amount: v.bankAmount,
    text: `[Bank Reconciliation ${bankAccountName || ''}] Outstanding ${
      v.side === 'payment' ? 'Unpresented Cheque' : 'Uncredited Deposit'
    } ${v.voucherNo} (${v.date}) for PKR ${Math.round(v.bankAmount).toLocaleString(
      'en-PK'
    )}${v.chequeNo ? ` [Ref: ${v.chequeNo}]` : ''} not yet reflected on bank statement.`.slice(
      0,
      590
    ),
  };
}
