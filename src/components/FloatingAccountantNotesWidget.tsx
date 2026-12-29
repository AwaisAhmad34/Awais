import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Calculator,
  Check,
  CheckCircle2,
  Circle,
  Edit3,
  ExternalLink,
  FileDown,
  Link2,
  Pin,
  PinOff,
  Plus,
  Printer,
  Search,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import { type Transaction, useAccounting } from '../core/aplusEngine';
import { filterCampusesForUser } from '../services/multiTenantDataService';
import { isUserReadOnlyRole } from '../services/rolePresets';
import { VoucherDetailModal } from './VoucherDetailModal';
import { VoucherEditModal } from './VoucherEditModal';
import {
  QuickNoteCrossLinkModal,
  type CrossLinkSavePayload,
  type QuickNoteCrossLinkDraftContext,
} from './QuickNoteCrossLinkModal';
import {
  type CertifiedCashCountRecord,
  getStoredCashReconciliations,
  subscribeCashReconciliationEvents,
} from './PhysicalCashReconciliation';
import {
  type AccountantNoteCategory,
  type AccountantNotePriority,
  type AccountantQuickNote,
  QUICK_NOTES_OPEN_EVENT,
  QUICK_NOTE_CATEGORY_META,
  QUICK_NOTE_LIMITS,
  QUICK_NOTE_PRIORITY_META,
  QUICK_NOTE_PRIORITY_ORDER,
  type QuickNotePrefillPayload,
  computeCrossLinkStats,
  countQuickNotesByPriority,
  dispatchLedgerSearchEvent,
  dispatchLoadCashCountEvent,
  filterQuickNotes,
  formatShortNoteTimestamp,
  getNextQuickNotePriority,
  isCashCountQuickNote,
  normalizeQuickNotePriority,
  resolveLinkedCashCountForNote,
  resolveLinkedVoucherForNote,
  resolveTargetCampusSelection,
  sortQuickNotes,
  splitTextByKeywords,
  summarizeQuickNotes,
} from '../utils/accountantQuickNotes';
import {
  type AccountantNotesExportContext,
  buildAccountantNotesSummaryMeta,
  exportAccountantNotesPdf,
} from '../utils/accountantNotesExport';
import { formatAccountingNumber } from '../utils/accountingFormat';
import {
  clearCompletedAccountantQuickNotes,
  deleteAccountantQuickNote,
  saveAccountantQuickNote,
  subscribeAccountantQuickNotes,
} from '../services/accountantNotesService';

const CATEGORY_OPTIONS: AccountantNoteCategory[] = [
  'voucher_reminder',
  'reconciliation',
  'audit_followup',
  'general',
];

const HighlightedNoteText: React.FC<{ text: string; query: string }> = ({ text, query }) => {
  const segments = useMemo(() => splitTextByKeywords(text, query), [text, query]);
  if (segments.length === 0) return <>{text}</>;
  return (
    <>
      {segments.map((seg, idx) =>
        seg.match ? (
          <mark
            key={idx}
            className="bg-amber-200/80 dark:bg-amber-500/30 text-slate-950 dark:text-amber-100 rounded-[2px] px-0.5"
          >
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        )
      )}
    </>
  );
};

export const FloatingAccountantNotesWidget: React.FC = () => {
  const {
    campuses,
    transactions,
    currentCampusId,
    setCurrentCampusId,
    currentUser,
    canAccessAllCampuses,
    orgSettings,
  } = useAccounting();

  const effectiveClientId =
    String(currentUser?.clientId || 'client-aplus').trim() || 'client-aplus';

  const isReadOnlyUser = useMemo(
    () => Boolean(currentUser?.readOnly || isUserReadOnlyRole(currentUser || {})),
    [currentUser]
  );

  const authorizedCampuses = useMemo(() => {
    const all = Array.isArray(campuses) ? campuses : [];
    const scoped = currentUser ? filterCampusesForUser(all, currentUser) : all;
    return scoped.length > 0 ? scoped : all;
  }, [campuses, currentUser]);

  const authorizedCampusIds = useMemo(
    () => authorizedCampuses.map((c) => c.id),
    [authorizedCampuses]
  );

  const authorizedTransactions = useMemo(() => {
    const allTx = Array.isArray(transactions) ? transactions : [];
    if (canAccessAllCampuses || authorizedCampusIds.length === 0) return allTx;
    const authSet = new Set(authorizedCampusIds);
    return allTx.filter((tx) => !tx?.campusId || authSet.has(tx.campusId));
  }, [transactions, canAccessAllCampuses, authorizedCampusIds]);

  const canSelectAllCampuses = useMemo(
    () => Boolean(canAccessAllCampuses || authorizedCampuses.length > 1),
    [canAccessAllCampuses, authorizedCampuses.length]
  );

  const [isOpen, setIsOpen] = useState(false);
  const [isDrawerMounted, setIsDrawerMounted] = useState(false);
  const [isDrawerClosing, setIsDrawerClosing] = useState(false);
  const closeAnimationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [notes, setNotes] = useState<AccountantQuickNote[]>([]);

  // Manage smooth slide-in and fade-out drawer lifecycle on open/close
  useEffect(() => {
    if (closeAnimationTimerRef.current) {
      clearTimeout(closeAnimationTimerRef.current);
      closeAnimationTimerRef.current = null;
    }

    if (isOpen) {
      setIsDrawerClosing(false);
      setIsDrawerMounted(true);
    } else if (isDrawerMounted) {
      setIsDrawerClosing(true);
      closeAnimationTimerRef.current = setTimeout(() => {
        setIsDrawerMounted(false);
        setIsDrawerClosing(false);
        closeAnimationTimerRef.current = null;
      }, 185);
    }

    return () => {
      if (closeAnimationTimerRef.current) {
        clearTimeout(closeAnimationTimerRef.current);
        closeAnimationTimerRef.current = null;
      }
    };
  }, [isOpen, isDrawerMounted]);

  // Selective Campus state (targets both viewing & note creation)
  const [selectedViewCampusId, setSelectedViewCampusId] = useState<string>(
    () => currentCampusId || authorizedCampuses[0]?.id || 'all'
  );
  const [composerTargetCampusId, setComposerTargetCampusId] = useState<string>(() =>
    currentCampusId && currentCampusId !== 'all'
      ? currentCampusId
      : authorizedCampuses[0]?.id || 'all'
  );

  // Sync automatically whenever the user switches the workspace campus in the header/sidebar
  useEffect(() => {
    const nextWorkspace =
      currentCampusId || authorizedCampuses[0]?.id || 'all';
    setSelectedViewCampusId(nextWorkspace);
    if (nextWorkspace !== 'all') {
      setComposerTargetCampusId(nextWorkspace);
    }
  }, [currentCampusId, authorizedCampuses]);

  const {
    effectiveViewCampusId,
    effectiveTargetCampusId,
    effectiveTargetCampusName,
  } = useMemo(
    () =>
      resolveTargetCampusSelection({
        authorizedCampuses,
        selectedViewCampusId,
        composerTargetCampusId,
        canViewAllCampuses: canSelectAllCampuses,
      }),
    [
      authorizedCampuses,
      selectedViewCampusId,
      composerTargetCampusId,
      canSelectAllCampuses,
    ]
  );

  const activeViewCampusObj = useMemo(
    () => authorizedCampuses.find((c) => c.id === effectiveViewCampusId) || null,
    [authorizedCampuses, effectiveViewCampusId]
  );

  // Composer state
  const [draftText, setDraftText] = useState('');
  const [draftCategory, setDraftCategory] = useState<AccountantNoteCategory>('voucher_reminder');
  const [draftPriority, setDraftPriority] = useState<AccountantNotePriority>('medium');
  const [draftVoucherRef, setDraftVoucherRef] = useState('');
  const [draftVoucherId, setDraftVoucherId] = useState<string | undefined>(undefined);
  const [draftCashCountCertNo, setDraftCashCountCertNo] = useState<string | undefined>(undefined);
  const [draftAmount, setDraftAmount] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Filter / Search state
  const [statusFilter, setStatusFilter] = useState<'open' | 'completed' | 'all'>('open');
  const [categoryFilter, setCategoryFilter] = useState<AccountantNoteCategory | 'all'>('all');
  const [priorityFilter, setPriorityFilter] = useState<AccountantNotePriority | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Export, Printable Summary, Cross-Linking & Linked Voucher Inspection state
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [pdfExportFeedback, setPdfExportFeedback] = useState<'idle' | 'exported'>('idle');
  const [crossLinkTarget, setCrossLinkTarget] = useState<QuickNoteCrossLinkDraftContext | null>(null);
  const [cashRecords, setCashRecords] = useState<CertifiedCashCountRecord[]>(() =>
    getStoredCashReconciliations()
  );
  const [linkedVoucherModalTarget, setLinkedVoucherModalTarget] = useState<Transaction | null>(null);
  const [linkedVoucherEditTarget, setLinkedVoucherEditTarget] = useState<Transaction | null>(null);
  const pdfFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (pdfFeedbackTimerRef.current) {
        clearTimeout(pdfFeedbackTimerRef.current);
      }
    };
  }, []);

  // Subscribe to physical cash reconciliation events for live badge & certificate previews
  useEffect(() => {
    setCashRecords(getStoredCashReconciliations());
    return subscribeCashReconciliationEvents((nextRecords) => {
      if (Array.isArray(nextRecords)) {
        setCashRecords(nextRecords);
      }
    });
  }, []);

  // Subscribe to tenant-scoped local + Firestore quick notes
  useEffect(() => {
    const unsubscribe = subscribeAccountantQuickNotes({
      clientId: effectiveClientId,
      userId: currentUser?.uid || currentUser?.id || null,
      campusId: currentUser?.campusId || currentCampusId || null,
      onNotesUpdate: (next) => {
        setNotes(sortQuickNotes(next));
      },
    });
    return unsubscribe;
  }, [effectiveClientId, currentUser?.uid, currentUser?.id, currentUser?.campusId, currentCampusId]);

  // Listen for Alt+M shortcut, Escape to close, and custom window open/prefill event
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        if (linkedVoucherEditTarget) {
          setLinkedVoucherEditTarget(null);
        } else if (linkedVoucherModalTarget) {
          setLinkedVoucherModalTarget(null);
        } else if (crossLinkTarget) {
          setCrossLinkTarget(null);
        } else if (showPrintPreview) {
          setShowPrintPreview(false);
        } else if (isOpen) {
          setIsOpen(false);
        }
      }
    };
    const handleOpenEvent = (ev: Event) => {
      const customEv = ev as CustomEvent<{ prefill?: QuickNotePrefillPayload }>;
      const prefill = customEv?.detail?.prefill;
      setCrossLinkTarget(null);
      setLinkedVoucherModalTarget(null);
      setLinkedVoucherEditTarget(null);
      setIsOpen(true);
      if (prefill) {
        setEditingNoteId(null);
        if (prefill.category) setDraftCategory(prefill.category);
        if (prefill.priority) setDraftPriority(normalizeQuickNotePriority(prefill.priority));
        if (prefill.text !== undefined) setDraftText(prefill.text);
        setDraftVoucherRef(prefill.voucherRef || '');
        setDraftVoucherId(prefill.voucherId);
        setDraftCashCountCertNo(prefill.cashCountCertNo);
        setDraftAmount(
          prefill.amount !== undefined && Number.isFinite(prefill.amount)
            ? String(prefill.amount)
            : ''
        );
        if (prefill.campusId && (prefill.campusId === 'all' || authorizedCampusIds.includes(prefill.campusId))) {
          setComposerTargetCampusId(prefill.campusId);
          setSelectedViewCampusId((prev) =>
            prev !== 'all' && prefill.campusId && prefill.campusId !== 'all' ? prefill.campusId : prev
          );
        }
        setStatusFilter((prev) => (prev === 'completed' ? 'open' : prev));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener(QUICK_NOTES_OPEN_EVENT, handleOpenEvent);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener(QUICK_NOTES_OPEN_EVENT, handleOpenEvent);
    };
  }, [
    isOpen,
    showPrintPreview,
    crossLinkTarget,
    linkedVoucherModalTarget,
    linkedVoucherEditTarget,
    authorizedCampusIds,
  ]);

  // Focus composer when opening drawer
  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  const handleSelectCampusTarget = (campusIdValue: string) => {
    setSelectedViewCampusId(campusIdValue);
    if (campusIdValue !== 'all') {
      setComposerTargetCampusId(campusIdValue);
    }
  };

  // Summary across tenant for the currently targeted campus selection
  const campusScopedNotes = useMemo(
    () =>
      filterQuickNotes({
        notes,
        clientId: effectiveClientId,
        campusId: effectiveViewCampusId,
        includeAllCampuses: effectiveViewCampusId === 'all',
        authorizedCampusIds,
        category: 'all',
        status: 'all',
        searchQuery: '',
      }),
    [notes, effectiveClientId, effectiveViewCampusId, authorizedCampusIds]
  );

  const summary = useMemo(() => summarizeQuickNotes(campusScopedNotes), [campusScopedNotes]);
  const crossLinkStats = useMemo(
    () => computeCrossLinkStats(campusScopedNotes),
    [campusScopedNotes]
  );

  const notesBeforePriorityFilter = useMemo(
    () =>
      filterQuickNotes({
        notes,
        clientId: effectiveClientId,
        campusId: effectiveViewCampusId,
        includeAllCampuses: effectiveViewCampusId === 'all',
        authorizedCampusIds,
        category: categoryFilter,
        priority: 'all',
        status: statusFilter,
        searchQuery,
      }),
    [
      notes,
      effectiveClientId,
      effectiveViewCampusId,
      authorizedCampusIds,
      categoryFilter,
      statusFilter,
      searchQuery,
    ]
  );

  const priorityCounts = useMemo(
    () => countQuickNotesByPriority(notesBeforePriorityFilter),
    [notesBeforePriorityFilter]
  );

  const hasActiveRetrievalFilters =
    searchQuery.trim().length > 0 || priorityFilter !== 'all' || categoryFilter !== 'all';

  const handleResetRetrievalFilters = () => {
    setSearchQuery('');
    setPriorityFilter('all');
    setCategoryFilter('all');
  };

  const visibleNotes = useMemo(
    () =>
      sortQuickNotes(
        filterQuickNotes({
          notes,
          clientId: effectiveClientId,
          campusId: effectiveViewCampusId,
          includeAllCampuses: effectiveViewCampusId === 'all',
          authorizedCampusIds,
          category: categoryFilter,
          priority: priorityFilter,
          status: statusFilter,
          searchQuery,
        })
      ),
    [
      notes,
      effectiveClientId,
      effectiveViewCampusId,
      authorizedCampusIds,
      categoryFilter,
      priorityFilter,
      statusFilter,
      searchQuery,
    ]
  );

  const resetComposer = () => {
    setDraftText('');
    setDraftVoucherRef('');
    setDraftVoucherId(undefined);
    setDraftCashCountCertNo(undefined);
    setDraftAmount('');
    setDraftPriority('medium');
    setEditingNoteId(null);
  };

  const draftMatchedVoucher = useMemo(
    () =>
      draftVoucherRef.trim() || draftVoucherId
        ? resolveLinkedVoucherForNote(
            {
              voucherId: draftVoucherId,
              voucherRef: draftVoucherRef,
              campusId: effectiveTargetCampusId,
            },
            authorizedTransactions
          )
        : null,
    [draftVoucherId, draftVoucherRef, effectiveTargetCampusId, authorizedTransactions]
  );

  const handleSaveNote = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanedText = draftText.trim();
    if (!cleanedText || isSaving) return;

    setIsSaving(true);
    try {
      const existing = editingNoteId ? notes.find((n) => n.id === editingNoteId) : undefined;
      const numericAmount =
        draftAmount.trim() !== '' && Number.isFinite(Number(draftAmount))
          ? Number(draftAmount)
          : undefined;

      const res = await saveAccountantQuickNote(
        {
          id: existing?.id,
          clientId: effectiveClientId,
          campusId: effectiveTargetCampusId,
          campusName: effectiveTargetCampusName,
          authorId: existing?.authorId || currentUser?.id || currentUser?.uid || 'accountant',
          authorName:
            existing?.authorName || currentUser?.name || currentUser?.username || 'Campus Accountant',
          category: draftCategory,
          priority: draftPriority,
          text: cleanedText,
          voucherRef: draftVoucherRef.trim() || undefined,
          voucherId: draftVoucherId || draftMatchedVoucher?.id || undefined,
          cashCountCertNo: draftCashCountCertNo || undefined,
          amount: numericAmount,
          pinned: existing?.pinned ?? false,
          completed: existing?.completed ?? false,
          completedAt: existing?.completedAt ?? null,
          createdAt: existing?.createdAt,
          updatedAt: new Date().toISOString(),
        },
        notes
      );

      setNotes(res.notes);
      resetComposer();
      if (statusFilter === 'completed') {
        setStatusFilter('open');
      }
      // If user was filtering a different branch, switch view to the newly created target campus
      if (effectiveViewCampusId !== 'all' && effectiveViewCampusId !== effectiveTargetCampusId) {
        setSelectedViewCampusId(effectiveTargetCampusId);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleComplete = async (note: AccountantQuickNote) => {
    const nextCompleted = !note.completed;
    const res = await saveAccountantQuickNote(
      {
        ...note,
        completed: nextCompleted,
        pinned: nextCompleted ? false : note.pinned,
        completedAt: nextCompleted ? new Date().toISOString() : null,
        updatedAt: new Date().toISOString(),
      },
      notes
    );
    setNotes(res.notes);
  };

  const handleTogglePin = async (note: AccountantQuickNote) => {
    if (note.completed) return;
    const res = await saveAccountantQuickNote(
      {
        ...note,
        pinned: !note.pinned,
        updatedAt: new Date().toISOString(),
      },
      notes
    );
    setNotes(res.notes);
  };

  const handleCyclePriority = async (note: AccountantQuickNote) => {
    if (note.completed) return;
    const nextPriority = getNextQuickNotePriority(note.priority);
    const res = await saveAccountantQuickNote(
      {
        ...note,
        priority: nextPriority,
        updatedAt: new Date().toISOString(),
      },
      notes
    );
    setNotes(res.notes);
  };

  const handleStartEdit = (note: AccountantQuickNote) => {
    setEditingNoteId(note.id);
    setDraftText(note.text);
    setDraftCategory(note.category);
    setDraftPriority(normalizeQuickNotePriority(note.priority));
    setDraftVoucherRef(note.voucherRef || '');
    setDraftVoucherId(note.voucherId);
    setDraftCashCountCertNo(note.cashCountCertNo);
    setDraftAmount(note.amount !== undefined ? String(note.amount) : '');
    if (note.campusId) {
      setComposerTargetCampusId(note.campusId);
    }
    setTimeout(() => inputRef.current?.focus(), 30);
  };

  const handleDelete = async (noteId: string) => {
    if (editingNoteId === noteId) {
      resetComposer();
    }
    const res = await deleteAccountantQuickNote(effectiveClientId, noteId, notes);
    setNotes(res.notes);
  };

  const handleClearCompleted = async () => {
    const completedIds = campusScopedNotes.filter((n) => n.completed).map((n) => n.id);
    if (completedIds.length === 0) return;
    const res = await clearCompletedAccountantQuickNotes(effectiveClientId, completedIds, notes);
    setNotes(res.notes);
  };

  const headerScopeLabel =
    effectiveViewCampusId === 'all'
      ? 'All Campuses'
      : activeViewCampusObj?.code
      ? `${activeViewCampusObj.name} (${activeViewCampusObj.code})`
      : activeViewCampusObj?.name || 'Selected Campus';

  const statusFilterLabel =
    statusFilter === 'open' ? 'Open Pending' : statusFilter === 'completed' ? 'Completed' : 'All Statuses';
  const priorityFilterLabel =
    priorityFilter === 'all'
      ? 'All Priorities'
      : `${QUICK_NOTE_PRIORITY_META[priorityFilter].label} Priority`;
  const categoryFilterLabel =
    categoryFilter === 'all' ? 'All Types' : QUICK_NOTE_CATEGORY_META[categoryFilter].label;

  const exportContext = useMemo<AccountantNotesExportContext>(
    () => ({
      notes: visibleNotes,
      schoolName: orgSettings?.schoolName || 'Accord Ledger',
      campusScopeLabel: headerScopeLabel,
      statusFilterLabel,
      priorityFilterLabel,
      categoryFilterLabel,
      searchQuery,
      exportedBy: currentUser?.name || currentUser?.username || 'Campus Accountant',
    }),
    [
      visibleNotes,
      orgSettings?.schoolName,
      headerScopeLabel,
      statusFilterLabel,
      priorityFilterLabel,
      categoryFilterLabel,
      searchQuery,
      currentUser?.name,
      currentUser?.username,
    ]
  );

  const printableSummaryMeta = useMemo(
    () => (showPrintPreview ? buildAccountantNotesSummaryMeta(exportContext) : null),
    [showPrintPreview, exportContext]
  );

  const handleExportPdf = () => {
    if (visibleNotes.length === 0) return;
    exportAccountantNotesPdf({
      ...exportContext,
      generatedAt: new Date(),
    });
    setPdfExportFeedback('exported');
    if (pdfFeedbackTimerRef.current) {
      clearTimeout(pdfFeedbackTimerRef.current);
    }
    pdfFeedbackTimerRef.current = setTimeout(() => {
      setPdfExportFeedback('idle');
    }, 2200);
  };

  const handleOpenLinkedCashCount = (
    noteOrCert: AccountantQuickNote | { certificateNo?: string; campusId?: string }
  ) => {
    const campusTarget = noteOrCert.campusId;
    if (
      setCurrentCampusId &&
      campusTarget &&
      campusTarget !== 'all' &&
      authorizedCampusIds.includes(campusTarget)
    ) {
      setCurrentCampusId(campusTarget);
    }
    const cert =
      'id' in noteOrCert
        ? noteOrCert.cashCountCertNo ||
          (noteOrCert.voucherRef && noteOrCert.voucherRef.toUpperCase().startsWith('CSH-')
            ? noteOrCert.voucherRef.trim()
            : undefined)
        : noteOrCert.certificateNo;
    dispatchLoadCashCountEvent({
      certificateNo: cert,
      campusId: campusTarget,
    });
  };

  const handleFindReferenceInLedger = (note: AccountantQuickNote) => {
    if (
      setCurrentCampusId &&
      note.campusId &&
      note.campusId !== 'all' &&
      authorizedCampusIds.includes(note.campusId)
    ) {
      setCurrentCampusId(note.campusId);
    }
    if (note.voucherRef) {
      dispatchLedgerSearchEvent({ query: note.voucherRef, campusId: note.campusId });
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('aplus-navigate-tab', { detail: { tab: 'alltransactions' } })
      );
    }
  };

  const handleOpenCrossLinkForDraft = () => {
    const numericAmount =
      draftAmount.trim() !== '' && Number.isFinite(Number(draftAmount))
        ? Number(draftAmount)
        : undefined;
    const editingNote = editingNoteId ? notes.find((n) => n.id === editingNoteId) : undefined;
    setCrossLinkTarget({
      mode: 'draft',
      note: editingNote,
      text: draftText,
      category: draftCategory,
      priority: draftPriority,
      campusId: effectiveTargetCampusId,
      campusName: effectiveTargetCampusName,
      voucherId: draftVoucherId || draftMatchedVoucher?.id,
      voucherRef: draftVoucherRef.trim() || undefined,
      cashCountCertNo: draftCashCountCertNo,
      amount: numericAmount,
    });
  };

  const handleOpenCrossLinkForNote = (note: AccountantQuickNote) => {
    setCrossLinkTarget({
      mode: 'note',
      note,
      text: note.text,
      category: note.category,
      priority: normalizeQuickNotePriority(note.priority),
      campusId: note.campusId,
      campusName: note.campusName,
      voucherId: note.voucherId,
      voucherRef: note.voucherRef,
      cashCountCertNo: note.cashCountCertNo,
      amount: note.amount,
    });
  };

  const handleSaveCrossLinks = async (payload: CrossLinkSavePayload) => {
    if (!crossLinkTarget) return;

    if (crossLinkTarget.mode === 'draft') {
      setDraftVoucherId(payload.voucherId);
      setDraftVoucherRef(payload.voucherRef || '');
      setDraftCashCountCertNo(payload.cashCountCertNo);
      if (payload.amount !== undefined && Number.isFinite(payload.amount)) {
        setDraftAmount(String(payload.amount));
      }
      return;
    }

    if (crossLinkTarget.mode === 'note' && crossLinkTarget.note) {
      const targetNote = crossLinkTarget.note;
      const res = await saveAccountantQuickNote(
        {
          ...targetNote,
          voucherId: payload.voucherId,
          voucherRef: payload.voucherRef,
          cashCountCertNo: payload.cashCountCertNo,
          ...(payload.amount !== undefined ? { amount: payload.amount } : {}),
          updatedAt: new Date().toISOString(),
        },
        notes
      );
      setNotes(res.notes);
    }
  };

  return (
    <>
      <div
        data-testid="floating-quick-notes-root"
        className="fixed bottom-5 right-5 z-40 print:hidden flex flex-col items-end gap-2.5"
      >
        {/* Floating Quick Notes Drawer */}
        {isDrawerMounted && (
          <section
            role="dialog"
            aria-label="Accountant Quick Notes"
            aria-hidden={isDrawerClosing}
            data-testid="quick-notes-drawer"
            data-state={isDrawerClosing ? 'closing' : 'open'}
            onAnimationEnd={(e) => {
              if (isDrawerClosing && e.target === e.currentTarget) {
                if (closeAnimationTimerRef.current) {
                  clearTimeout(closeAnimationTimerRef.current);
                  closeAnimationTimerRef.current = null;
                }
                setIsDrawerMounted(false);
                setIsDrawerClosing(false);
              }
            }}
            className={`w-[22.5rem] sm:w-[26.5rem] max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 border border-[#E8ECF4] dark:border-slate-800 rounded-2xl shadow-[0_22px_54px_-14px_rgba(15,23,42,0.24)] dark:shadow-[0_22px_54px_-14px_rgba(0,0,0,0.7)] overflow-hidden text-slate-800 dark:text-slate-100 ${
              isDrawerClosing
                ? 'quick-notes-drawer-exit pointer-events-none'
                : 'quick-notes-drawer-enter'
            }`}
          >
            {/* Header */}
            <div className="px-4 py-3 border-b border-[#E8ECF4] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <StickyNote className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight truncate">
                      Accountant Quick Notes
                    </h3>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 font-mono tabular-nums">
                    {headerScopeLabel}
                    {' · '}
                    {summary.openCount} open
                    {summary.highCount > 0 ? ` · ${summary.highCount} high` : ''}
                    {crossLinkStats.voucherLinked + crossLinkStats.cashLinked > 0
                      ? ` · ${crossLinkStats.voucherLinked}v/${crossLinkStats.cashLinked}c linked`
                      : ''}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    data-testid="quick-notes-header-crosslink-btn"
                    onClick={handleOpenCrossLinkForDraft}
                    title="Open interactive Cross-Link Hub to connect notes with GL Voucher IDs & Physical Cash Counts"
                    aria-label="Open Cross-Link Modal"
                    className="h-7 px-2 rounded-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 flex items-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Link</span>
                  </button>

                  <button
                    type="button"
                    data-testid="quick-notes-export-pdf-btn"
                    onClick={handleExportPdf}
                    disabled={visibleNotes.length === 0}
                    title={
                      visibleNotes.length === 0
                        ? 'No filtered notes to export'
                        : `Export ${visibleNotes.length} filtered note(s) to PDF`
                    }
                    aria-label="Export filtered notes as PDF"
                    className="h-7 px-2 rounded-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {pdfExportFeedback === 'exported' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span className="text-emerald-600 dark:text-emerald-400">PDF Saved</span>
                      </>
                    ) : (
                      <>
                        <FileDown className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    data-testid="quick-notes-print-summary-btn"
                    onClick={() => setShowPrintPreview(true)}
                    disabled={visibleNotes.length === 0}
                    title={
                      visibleNotes.length === 0
                        ? 'No filtered notes to print'
                        : `Open printable summary for ${visibleNotes.length} filtered note(s)`
                    }
                    aria-label="Open printable audit summary"
                    className="w-7 h-7 rounded-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  >
                    <Printer className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    data-testid="quick-notes-close-btn"
                    onClick={() => setIsOpen(false)}
                    aria-label="Close Quick Notes"
                    className="w-7 h-7 rounded-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

            {/* Selective Campus Target Selector: filters displayed notes AND targets new notes */}
            {authorizedCampuses.length > 0 && (
              <div className="flex items-center gap-2">
                <Building2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <label
                  htmlFor="quick-notes-campus-select"
                  className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0"
                >
                  Campus:
                </label>
                <select
                  id="quick-notes-campus-select"
                  data-testid="quick-notes-campus-select"
                  aria-label="Select campus to show and target quick notes"
                  value={effectiveViewCampusId}
                  onChange={(e) => handleSelectCampusTarget(e.target.value)}
                  className="flex-1 min-w-0 rounded-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500 cursor-pointer truncate"
                >
                  {canSelectAllCampuses && (
                    <option value="all">
                      All Authorized Campuses ({authorizedCampuses.length})
                    </option>
                  )}
                  {authorizedCampuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code ? `${c.code} · ` : ''}
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Note Capture Composer */}
          <form
            onSubmit={handleSaveNote}
            className="p-3.5 border-b border-[#E8ECF4] dark:border-slate-800 space-y-2.5 bg-white dark:bg-slate-900"
          >
            {/* Segmented Category Selector */}
            <div
              role="group"
              aria-label="Note category"
              className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-[#E8ECF4] dark:border-slate-800"
            >
              {CATEGORY_OPTIONS.map((cat) => {
                const active = draftCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    data-testid={`quick-note-cat-${cat}`}
                    onClick={() => setDraftCategory(cat)}
                    aria-pressed={active}
                    className={`px-1.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap truncate ${
                      active
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {QUICK_NOTE_CATEGORY_META[cat].shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Target Campus Tagging Row when viewing All Campuses (or reassigning while editing) */}
            {(effectiveViewCampusId === 'all' || editingNoteId) && authorizedCampuses.length > 0 && (
              <div className="flex items-center gap-2 text-[11px]">
                <label
                  htmlFor="quick-notes-target-campus-select"
                  className="font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0"
                >
                  Save to Campus:
                </label>
                <select
                  id="quick-notes-target-campus-select"
                  data-testid="quick-notes-target-campus-select"
                  aria-label="Target campus for saving note"
                  value={effectiveTargetCampusId}
                  onChange={(e) => setComposerTargetCampusId(e.target.value)}
                  className="flex-1 min-w-0 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 px-2 py-1 text-[11px] font-semibold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500 cursor-pointer truncate"
                >
                  {canSelectAllCampuses && <option value="all">All Campuses (Shared Note)</option>}
                  {authorizedCampuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code ? `${c.code} · ` : ''}
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <textarea
              ref={inputRef}
              data-testid="quick-note-input"
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveNote();
                }
              }}
              maxLength={QUICK_NOTE_LIMITS.textMaxLength}
              rows={2}
              placeholder={`Add note for ${effectiveTargetCampusName}...`}
              className="w-full rounded-xl bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 resize-none"
            />

            {/* Optional Reference, Amount & Interactive Cross-Link Picker */}
            <div className="space-y-1.5">
              <div className="grid grid-cols-12 gap-1.5 items-center">
                <input
                  type="text"
                  data-testid="quick-note-ref-input"
                  value={draftVoucherRef}
                  onChange={(e) => {
                    setDraftVoucherRef(e.target.value);
                    setDraftVoucherId(undefined);
                    if (!e.target.value.trim().toUpperCase().startsWith('CSH-')) {
                      setDraftCashCountCertNo(undefined);
                    }
                  }}
                  maxLength={QUICK_NOTE_LIMITS.voucherRefMaxLength}
                  placeholder="Voucher / Cash Cert #"
                  aria-label="Voucher, cheque, or cash count certificate reference"
                  className="col-span-6 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-hidden focus:border-indigo-500"
                />
                <input
                  type="number"
                  min="0"
                  step="any"
                  data-testid="quick-note-amount-input"
                  value={draftAmount}
                  onChange={(e) => setDraftAmount(e.target.value)}
                  placeholder="PKR"
                  aria-label="Amount in PKR"
                  className="col-span-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 px-2 py-1.5 text-[11px] font-mono tabular-nums text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-hidden focus:border-indigo-500"
                />
                <button
                  type="button"
                  data-testid="quick-note-open-crosslink-draft-btn"
                  onClick={handleOpenCrossLinkForDraft}
                  title="Browse & link GL Voucher IDs or Physical Cash Count Certificates"
                  aria-label="Browse and link vouchers or cash counts"
                  className={`col-span-2 h-full min-h-[28px] rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                    draftMatchedVoucher || draftCashCountCertNo
                      ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                      : 'bg-[#F8FAFC] dark:bg-slate-950 border-[#E2E8F0] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Link</span>
                </button>
              </div>
              {(draftMatchedVoucher || draftCashCountCertNo) && (
                <div
                  data-testid="quick-note-draft-voucher-match"
                  className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-700 dark:text-emerald-300 font-mono tabular-nums px-0.5"
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                    {draftMatchedVoucher && (
                      <span className="truncate">
                        Voucher #{draftMatchedVoucher.voucherNo} ({draftMatchedVoucher.status || 'Posted'})
                      </span>
                    )}
                    {draftMatchedVoucher && draftCashCountCertNo && (
                      <span aria-hidden="true">·</span>
                    )}
                    {draftCashCountCertNo && (
                      <span className="text-indigo-700 dark:text-indigo-300 truncate">
                        Cash {draftCashCountCertNo}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {draftMatchedVoucher && (
                      <button
                        type="button"
                        onClick={() => setLinkedVoucherModalTarget(draftMatchedVoucher)}
                        className="font-sans font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Preview
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleOpenCrossLinkForDraft}
                      className="font-sans font-semibold text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Edit Links
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Selectable Priority Color Tags (High, Medium, Low) */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                Priority Tag:
              </span>
              <div
                role="group"
                aria-label="Reminder priority color tag"
                className="grid grid-cols-3 gap-1.5 flex-1"
              >
                {QUICK_NOTE_PRIORITY_ORDER.map((priorityKey) => {
                  const pMeta = QUICK_NOTE_PRIORITY_META[priorityKey];
                  const active = draftPriority === priorityKey;
                  return (
                    <button
                      key={priorityKey}
                      type="button"
                      data-testid={`quick-note-priority-${priorityKey}`}
                      onClick={() => setDraftPriority(priorityKey)}
                      aria-pressed={active}
                      className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        active ? pMeta.activeButtonClass : pMeta.idleButtonClass
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`w-2 h-2 rounded-[2px] shrink-0 ${
                          active ? 'bg-white' : pMeta.swatchClass
                        }`}
                      />
                      <span>{pMeta.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[10px] text-slate-400 font-mono tabular-nums truncate">
                Target: {effectiveTargetCampusName} · {draftText.length}/{QUICK_NOTE_LIMITS.textMaxLength}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {editingNoteId && (
                  <button
                    type="button"
                    onClick={resetComposer}
                    className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  data-testid="quick-note-submit-btn"
                  disabled={!draftText.trim() || isSaving}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg aurora-sidebar-active text-white text-xs font-semibold disabled:opacity-45 disabled:cursor-not-allowed transition-all cursor-pointer whitespace-nowrap shrink-0"
                >
                  {editingNoteId ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Update Note</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Note</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>

          {/* Search & Status Filter Strip */}
          <div className="px-3.5 py-2.5 border-b border-[#E8ECF4] dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  data-testid="quick-note-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search keyword, voucher #, or amount..."
                  aria-label="Search accountant notes by keyword"
                  className="w-full pl-8 pr-7 py-1 rounded-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-hidden focus:border-indigo-500"
                />
                {searchQuery.length > 0 && (
                  <button
                    type="button"
                    data-testid="quick-note-search-clear"
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Clear search keyword"
                    title="Clear search"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as AccountantNoteCategory | 'all')}
                aria-label="Filter notes by category"
                className="rounded-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 focus:outline-hidden focus:border-indigo-500 cursor-pointer"
              >
                <option value="all">All Types</option>
                <option value="voucher_reminder">Pending Voucher</option>
                <option value="reconciliation">Reconciliation</option>
                <option value="audit_followup">Audit Follow-Up</option>
                <option value="general">General</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div
                role="group"
                aria-label="Filter by priority color tag"
                className="inline-flex items-center gap-1 flex-wrap"
              >
                <button
                  type="button"
                  data-testid="quick-note-priority-filter-all"
                  onClick={() => setPriorityFilter('all')}
                  aria-pressed={priorityFilter === 'all'}
                  className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 font-mono tabular-nums ${
                    priorityFilter === 'all'
                      ? 'bg-slate-900 dark:bg-white border-slate-900 dark:border-white text-white dark:text-slate-900'
                      : 'bg-white dark:bg-slate-900 border-[#E2E8F0] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-400'
                  }`}
                >
                  All ({priorityCounts.total})
                </button>
                {QUICK_NOTE_PRIORITY_ORDER.map((pKey) => {
                  const pMeta = QUICK_NOTE_PRIORITY_META[pKey];
                  const active = priorityFilter === pKey;
                  const count =
                    pKey === 'high'
                      ? priorityCounts.high
                      : pKey === 'medium'
                      ? priorityCounts.medium
                      : priorityCounts.low;
                  return (
                    <button
                      key={pKey}
                      type="button"
                      data-testid={`quick-note-priority-filter-${pKey}`}
                      onClick={() => setPriorityFilter(active ? 'all' : pKey)}
                      aria-pressed={active}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 font-mono tabular-nums ${
                        active ? pMeta.activeButtonClass : pMeta.idleButtonClass
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1.5 rounded-[2px] shrink-0 ${
                          active ? 'bg-white' : pMeta.swatchClass
                        }`}
                      />
                      <span>{pMeta.label}</span>
                      <span className="opacity-85">({count})</span>
                    </button>
                  );
                })}
              </div>

              {hasActiveRetrievalFilters && (
                <button
                  type="button"
                  data-testid="quick-note-reset-filters-btn"
                  onClick={handleResetRetrievalFilters}
                  className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Reset Filters
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <div
                role="group"
                aria-label="Filter by completion status"
                className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800"
              >
                {(
                  [
                    { id: 'open', label: `Open (${summary.openCount})` },
                    { id: 'completed', label: `Done (${summary.completedCount})` },
                    { id: 'all', label: `All (${summary.total})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={`quick-note-status-${tab.id}`}
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap font-mono tabular-nums ${
                      statusFilter === tab.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {summary.completedCount > 0 && (
                <button
                  type="button"
                  data-testid="quick-note-clear-done-btn"
                  onClick={handleClearCompleted}
                  className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Clear Done
                </button>
              )}
            </div>
          </div>

          {/* Scrollable Notes List */}
          <div className="max-h-[36vh] overflow-y-auto divide-y divide-[#E8ECF4] dark:divide-slate-800">
            {visibleNotes.length === 0 ? (
              <div className="px-4 py-7 text-center space-y-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {campusScopedNotes.length === 0
                    ? `No reminders recorded for ${headerScopeLabel}`
                    : 'No matching reminders found'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                  {hasActiveRetrievalFilters
                    ? 'Try adjusting your keyword search, priority level, or category filter.'
                    : 'Track pending BPV/BRV signatures, bank statement cheque clearances, or petty cash variance follow-ups for this campus.'}
                </p>
                {hasActiveRetrievalFilters && (
                  <button
                    type="button"
                    onClick={handleResetRetrievalFilters}
                    className="inline-flex items-center px-3 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            ) : (
              visibleNotes.map((note) => {
                const meta = QUICK_NOTE_CATEGORY_META[note.category];
                const normalizedPriority = normalizeQuickNotePriority(note.priority);
                const priorityMeta = QUICK_NOTE_PRIORITY_META[normalizedPriority];
                const linkedVoucher = resolveLinkedVoucherForNote(note, authorizedTransactions);
                const hasCashLink = isCashCountQuickNote(note);
                const linkedCashRecord = hasCashLink
                  ? resolveLinkedCashCountForNote(note, cashRecords)
                  : null;
                const displayCert =
                  note.cashCountCertNo ||
                  (note.voucherRef && note.voucherRef.toUpperCase().startsWith('CSH-')
                    ? note.voucherRef
                    : linkedCashRecord?.certificateNo);

                return (
                  <div
                    key={note.id}
                    data-testid="quick-note-item"
                    className={`px-4 py-3 transition-colors hover:bg-slate-50/90 dark:hover:bg-slate-800/50 ${
                      note.completed ? 'opacity-65' : priorityMeta.rowTintClass
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <button
                        type="button"
                        data-testid={`quick-note-toggle-${note.id}`}
                        onClick={() => handleToggleComplete(note)}
                        aria-label={note.completed ? 'Mark note open' : 'Mark note done'}
                        className="mt-0.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer shrink-0"
                      >
                        {note.completed ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Circle className="w-4 h-4" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1 space-y-1">
                        {/* Unboxed Metadata Line with Priority Color Tag */}
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className={`font-semibold ${meta.accentTextClass}`}>
                            {meta.label}
                          </span>
                          <span aria-hidden="true">·</span>
                          {!note.completed ? (
                            <button
                              type="button"
                              data-testid={`quick-note-cycle-priority-${note.id}`}
                              onClick={() => handleCyclePriority(note)}
                              title={`Priority: ${priorityMeta.label} (Click to switch High / Medium / Low)`}
                              className={`inline-flex items-center gap-1 font-bold hover:underline cursor-pointer ${priorityMeta.tagTextClass}`}
                            >
                              <span
                                aria-hidden="true"
                                className={`w-2 h-2 rounded-[2px] shrink-0 ${priorityMeta.swatchClass}`}
                              />
                              <span>{priorityMeta.label}</span>
                            </button>
                          ) : (
                            <span className={`inline-flex items-center gap-1 font-semibold ${priorityMeta.tagTextClass}`}>
                              <span
                                aria-hidden="true"
                                className={`w-2 h-2 rounded-[2px] shrink-0 ${priorityMeta.swatchClass}`}
                              />
                              <span>{priorityMeta.label}</span>
                            </span>
                          )}
                          {note.pinned && !note.completed && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                                Pinned
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[9rem]">{note.campusName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatShortNoteTimestamp(note.updatedAt)}
                          </span>
                        </div>

                        {/* Note Body */}
                        <p
                          className={`text-xs leading-relaxed break-words ${
                            note.completed
                              ? 'line-through text-slate-500 dark:text-slate-400'
                              : 'text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          <HighlightedNoteText text={note.text} query={searchQuery} />
                        </p>

                        {/* Reference, Amount & Direct Dual Deep-Link Actions */}
                        {(note.voucherRef ||
                          note.cashCountCertNo ||
                          note.amount !== undefined ||
                          linkedVoucher ||
                          hasCashLink) && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                              {(note.voucherRef || note.cashCountCertNo) && (
                                <span>
                                  Ref:{' '}
                                  <HighlightedNoteText
                                    text={note.voucherRef || note.cashCountCertNo || ''}
                                    query={searchQuery}
                                  />
                                </span>
                              )}
                              {note.voucherRef &&
                                note.cashCountCertNo &&
                                note.cashCountCertNo !== note.voucherRef && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>
                                      Cash:{' '}
                                      <HighlightedNoteText
                                        text={note.cashCountCertNo}
                                        query={searchQuery}
                                      />
                                    </span>
                                  </>
                                )}
                              {linkedVoucher && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-sans font-semibold text-slate-500 dark:text-slate-400">
                                    {linkedVoucher.status || 'Posted'}
                                  </span>
                                </>
                              )}
                              {linkedCashRecord && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    className={`font-sans font-semibold ${
                                      linkedCashRecord.status === 'Balanced'
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : linkedCashRecord.status === 'Shortage'
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : 'text-amber-600 dark:text-amber-400'
                                    }`}
                                  >
                                    {linkedCashRecord.status}
                                  </span>
                                </>
                              )}
                              {(note.voucherRef || note.cashCountCertNo) &&
                                note.amount !== undefined && <span aria-hidden="true">·</span>}
                              {note.amount !== undefined && (
                                <span className="font-semibold text-slate-800 dark:text-slate-100">
                                  PKR {note.amount.toLocaleString('en-PK')}
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {linkedVoucher && (
                                <button
                                  type="button"
                                  data-testid={`quick-note-open-voucher-${note.id}`}
                                  onClick={() => setLinkedVoucherModalTarget(linkedVoucher)}
                                  className="inline-flex items-center gap-1 font-sans font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>Open Voucher</span>
                                </button>
                              )}
                              {hasCashLink && (
                                <button
                                  type="button"
                                  data-testid={`quick-note-open-cash-count-${note.id}`}
                                  onClick={() =>
                                    handleOpenLinkedCashCount({
                                      certificateNo: displayCert,
                                      campusId: note.campusId,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 font-sans font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  <Calculator className="w-3 h-3" />
                                  <span>Open Cash Count</span>
                                </button>
                              )}
                              {!linkedVoucher && !hasCashLink && note.voucherRef && (
                                <button
                                  type="button"
                                  data-testid={`quick-note-find-ledger-${note.id}`}
                                  onClick={() => handleFindReferenceInLedger(note)}
                                  className="inline-flex items-center gap-1 font-sans font-semibold text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  <Search className="w-3 h-3" />
                                  <span>Find in Ledger</span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Note Actions */}
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          data-testid={`quick-note-crosslink-${note.id}`}
                          onClick={() => handleOpenCrossLinkForNote(note)}
                          aria-label="Cross-link voucher or cash reconciliation"
                          title="Cross-link to GL Voucher ID or Physical Cash Count"
                          className={`p-1 rounded-md transition-colors cursor-pointer ${
                            linkedVoucher || hasCashLink
                              ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60'
                              : 'text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Link2 className="w-3.5 h-3.5" />
                        </button>
                        {!note.completed && (
                          <button
                            type="button"
                            onClick={() => handleTogglePin(note)}
                            aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
                            title={note.pinned ? 'Unpin note' : 'Pin to top'}
                            className={`p-1 rounded-md transition-colors cursor-pointer ${
                              note.pinned
                                ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50'
                                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {note.pinned ? (
                              <PinOff className="w-3.5 h-3.5" />
                            ) : (
                              <Pin className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleStartEdit(note)}
                          aria-label="Edit note"
                          title="Edit note"
                          className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          data-testid={`quick-note-delete-${note.id}`}
                          onClick={() => handleDelete(note.id)}
                          aria-label="Delete note"
                          title="Delete note"
                          className="p-1 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* Floating Quick Notes Launcher Button */}
      <button
        type="button"
        data-testid="floating-quick-notes-toggle"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-label="Toggle Accountant Quick Notes (Alt+M)"
        title="Accountant Quick Notes (Alt+M)"
        className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-2xl text-xs font-bold border shadow-[0_12px_30px_-8px_rgba(15,23,42,0.22)] dark:shadow-[0_12px_30px_-8px_rgba(0,0,0,0.65)] transition-all duration-150 hover:scale-[1.02] active:scale-[0.985] cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
          isOpen
            ? 'aurora-sidebar-active text-white border-indigo-500'
            : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-[#E2E8F0] dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500'
        }`}
      >
        <StickyNote
          className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
            isOpen ? 'text-white -rotate-6 scale-105' : 'text-amber-600 dark:text-amber-400'
          }`}
        />
        <span>Quick Notes</span>
        {summary.openCount > 0 && (
          <span
            data-testid="quick-notes-open-count"
            className={`font-mono tabular-nums text-[11px] font-black ${
              isOpen
                ? 'text-indigo-100'
                : summary.highCount > 0
                ? 'text-rose-600 dark:text-rose-400'
                : summary.mediumCount > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-indigo-600 dark:text-indigo-400'
            }`}
          >
            ({summary.openCount})
          </span>
        )}
      </button>
      </div>

      {/* Printable & Exportable Campus Reminders Audit Summary Modal */}
      {showPrintPreview && printableSummaryMeta && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Printable Campus Reminders Summary"
          data-testid="quick-notes-print-modal"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto voucher-print-modal-backdrop"
        >
          <div className="w-full max-w-4xl bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh] voucher-print-modal-card">
            {/* Modal Toolbar (hidden in print output) */}
            <div className="px-5 py-3.5 border-b border-[#E8ECF4] dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-3 print:hidden">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Campus Reminders &amp; Audit Notes Summary
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {printableSummaryMeta.campusScopeLabel} · {printableSummaryMeta.totalCount} note(s)
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="quick-notes-modal-download-pdf"
                  onClick={handleExportPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileDown className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  data-testid="quick-notes-modal-print-btn"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg aurora-sidebar-active text-white text-xs font-semibold transition-all cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Summary</span>
                </button>
                <button
                  type="button"
                  data-testid="quick-notes-modal-close-btn"
                  onClick={() => setShowPrintPreview(false)}
                  aria-label="Close printable summary"
                  className="w-8 h-8 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Printable A4 Audit Sheet Body */}
            <div className="p-6 overflow-y-auto bg-white text-slate-900">
              <div id="printable-quick-notes-summary" className="a4-sheet space-y-5">
                {/* Institutional Header */}
                <div className="border-b-2 border-slate-900 pb-3 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-500">
                      {printableSummaryMeta.schoolName}
                    </p>
                    <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                      Campus Reminders &amp; Accountant Audit Notes Summary
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Scope: {printableSummaryMeta.campusScopeLabel} · Prepared by:{' '}
                      {printableSummaryMeta.exportedBy}
                    </p>
                  </div>
                  <div className="text-right text-xs font-mono tabular-nums text-slate-600">
                    <div className="font-semibold text-slate-900">Audit Snapshot</div>
                    <div>{printableSummaryMeta.generatedAtLabel}</div>
                  </div>
                </div>

                {/* Unboxed Active Filters Strip */}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 border-b border-slate-200 pb-2.5">
                  <span className="font-bold text-slate-900">Active Filters:</span>
                  <span>Status: {printableSummaryMeta.statusFilterLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>Priority: {printableSummaryMeta.priorityFilterLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>Type: {printableSummaryMeta.categoryFilterLabel}</span>
                  {printableSummaryMeta.searchQuery && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Keyword: &ldquo;{printableSummaryMeta.searchQuery}&rdquo;</span>
                    </>
                  )}
                </div>

                {/* Summary Totals Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div className="border border-slate-200 rounded-lg px-3 py-2">
                    <div className="text-[11px] text-slate-500">Total Filtered</div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900">
                      {printableSummaryMeta.totalCount}
                    </div>
                  </div>
                  <div className="border border-slate-200 rounded-lg px-3 py-2">
                    <div className="text-[11px] text-slate-500">Open Pending</div>
                    <div className="text-base font-bold font-mono tabular-nums text-indigo-700">
                      {printableSummaryMeta.openCount}
                    </div>
                  </div>
                  <div className="border border-slate-200 rounded-lg px-3 py-2">
                    <div className="text-[11px] text-slate-500">High Priority</div>
                    <div className="text-base font-bold font-mono tabular-nums text-rose-700">
                      {printableSummaryMeta.highCount}
                    </div>
                  </div>
                  <div className="border border-slate-200 rounded-lg px-3 py-2">
                    <div className="text-[11px] text-slate-500">Medium / Low</div>
                    <div className="text-base font-bold font-mono tabular-nums text-amber-700">
                      {printableSummaryMeta.mediumCount} / {printableSummaryMeta.lowCount}
                    </div>
                  </div>
                  <div className="border border-slate-200 rounded-lg px-3 py-2">
                    <div className="text-[11px] text-slate-500">Flagged PKR Total</div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900">
                      {printableSummaryMeta.totalFlaggedAmount > 0
                        ? formatAccountingNumber(printableSummaryMeta.totalFlaggedAmount)
                        : '0.00'}
                    </div>
                  </div>
                </div>

                {/* Audit Notes Table */}
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 border border-slate-300 text-left text-[11px] font-bold text-slate-800">
                      <th className="py-2 px-2.5 border-r border-slate-300 w-9">#</th>
                      <th className="py-2 px-2.5 border-r border-slate-300 w-24">Priority</th>
                      <th className="py-2 px-2.5 border-r border-slate-300 w-28">Status &amp; Type</th>
                      <th className="py-2 px-2.5 border-r border-slate-300">
                        Campus &amp; Audit Reminder Detail
                      </th>
                      <th className="py-2 px-2.5 border-r border-slate-300 text-right w-28">
                        Amount (PKR)
                      </th>
                      <th className="py-2 px-2.5 w-28">Updated / By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {printableSummaryMeta.rows.map((note, idx) => {
                      const p = normalizeQuickNotePriority(note.priority);
                      const pMeta = QUICK_NOTE_PRIORITY_META[p];
                      const catMeta = QUICK_NOTE_CATEGORY_META[note.category];
                      return (
                        <tr key={note.id} className="border border-slate-200 align-top">
                          <td className="py-2 px-2.5 border-r border-slate-200 font-mono tabular-nums text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-2 px-2.5 border-r border-slate-200 font-bold">
                            <span className={`inline-flex items-center gap-1.5 ${pMeta.tagTextClass}`}>
                              <span
                                aria-hidden="true"
                                className={`w-2 h-2 rounded-[2px] shrink-0 ${pMeta.swatchClass}`}
                              />
                              <span>{pMeta.label}</span>
                            </span>
                          </td>
                          <td className="py-2 px-2.5 border-r border-slate-200">
                            <div className="font-semibold text-slate-900">
                              {note.completed ? 'Completed' : note.pinned ? 'Open (Pinned)' : 'Open'}
                            </div>
                            <div className="text-[11px] text-slate-500">{catMeta.label}</div>
                          </td>
                          <td className="py-2 px-2.5 border-r border-slate-200">
                            <div className="text-[11px] font-semibold text-slate-600">
                              {note.campusName}
                              {note.voucherRef ? ` · Ref: ${note.voucherRef}` : ''}
                              {note.cashCountCertNo && note.cashCountCertNo !== note.voucherRef
                                ? ` · Cash: ${note.cashCountCertNo}`
                                : ''}
                            </div>
                            <div
                              className={`mt-0.5 leading-relaxed ${
                                note.completed ? 'line-through text-slate-500' : 'text-slate-900'
                              }`}
                            >
                              {note.text}
                            </div>
                          </td>
                          <td className="py-2 px-2.5 border-r border-slate-200 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {note.amount !== undefined
                              ? formatAccountingNumber(note.amount)
                              : '-'}
                          </td>
                          <td className="py-2 px-2.5 text-[11px] text-slate-600">
                            <div className="font-mono tabular-nums">
                              {formatShortNoteTimestamp(note.updatedAt)}
                            </div>
                            <div className="text-slate-500 truncate max-w-[6.5rem]">
                              {note.authorName}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                <div className="border-t border-slate-200 pt-2.5 flex items-center justify-between text-[11px] text-slate-500">
                  <span>{printableSummaryMeta.schoolName} · Accountant Internal Audit Log</span>
                  <span className="font-mono tabular-nums">
                    {printableSummaryMeta.generatedAtLabel}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Cross-Linking Modal (Notes <-> Voucher IDs & Physical Cash Reconciliations) */}
      <QuickNoteCrossLinkModal
        isOpen={Boolean(crossLinkTarget)}
        context={crossLinkTarget}
        notes={notes}
        transactions={authorizedTransactions}
        campuses={authorizedCampuses}
        canAccessAllCampuses={canSelectAllCampuses}
        onClose={() => setCrossLinkTarget(null)}
        onSaveLinks={handleSaveCrossLinks}
        onInspectVoucher={(voucher) => setLinkedVoucherModalTarget(voucher)}
        onOpenCashCount={(certificateNo, campusId) => {
          setCrossLinkTarget(null);
          handleOpenLinkedCashCount({ certificateNo, campusId });
        }}
        onNavigateToCashModule={() => {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('aplus-navigate-tab', { detail: { tab: 'cashreconciliation' } })
            );
          }
        }}
        onSelectRelatedNote={(relatedNote) => handleOpenCrossLinkForNote(relatedNote)}
      />

      {/* Linked Voucher Detail & Edit Modals opened directly from Quick Notes */}
      <VoucherDetailModal
        voucher={linkedVoucherModalTarget}
        campuses={campuses || []}
        isOpen={Boolean(linkedVoucherModalTarget)}
        onClose={() => setLinkedVoucherModalTarget(null)}
        onEdit={!isReadOnlyUser ? (v) => setLinkedVoucherEditTarget(v) : undefined}
        onNavigateToLedger={(voucherNo) => {
          const vCampusId = linkedVoucherModalTarget?.campusId;
          setLinkedVoucherModalTarget(null);
          if (
            setCurrentCampusId &&
            vCampusId &&
            vCampusId !== 'all' &&
            authorizedCampusIds.includes(vCampusId)
          ) {
            setCurrentCampusId(vCampusId);
          }
          dispatchLedgerSearchEvent({ query: voucherNo, campusId: vCampusId });
        }}
      />

      <VoucherEditModal
        voucher={linkedVoucherEditTarget}
        isOpen={Boolean(linkedVoucherEditTarget)}
        onClose={() => setLinkedVoucherEditTarget(null)}
      />
    </>
  );
};

export default FloatingAccountantNotesWidget;
