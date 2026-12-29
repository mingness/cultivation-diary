/**
 * Diary data (spec §5–6): my entries, open entries, one entry, and the writes. Writes update the cached entry
 * and refresh the lists, so every screen agrees after a save without reloading by hand.
 */
import { useEffect, useState } from 'react';
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import type { z } from 'zod';
import type {
  AccessChangeRequest,
  AccessChangeResponse,
  DocumentVersions,
  EntryView,
  MyDocumentList,
  OpenDocumentList,
  OwnComment,
  OwnDocument,
  Practice,
  TodayClassEntry,
  TodayEntries,
  TranslateTarget,
  TranslateResponse,
  WriteOrigin,
  WrittenOffline,
} from '@diary/shared';
import { api } from './client.js';
import { FROM_DEVICE, useKept } from './kept.js';

export type MyDocumentRow = z.infer<typeof MyDocumentList>['documents'][number];
export type OpenDocumentRow = z.infer<typeof OpenDocumentList>['documents'][number];
export type OwnerEntry = Extract<EntryView, { view: 'owner' }>;
type Access = z.infer<typeof AccessChangeResponse>['access'];

/** How often the lists check for new entries and comments while they're on screen (spec §6.2). */
export const POLL_MS = 30_000;

export const diaryKeys = {
  all: ['documents'] as const,
  mine: (month: string) => ['documents', 'mine', month] as const,
  open: (classId: string, month: string) => ['documents', 'open', classId, month] as const,
  responses: (homeworkId: string) => ['documents', 'responses', homeworkId] as const,
  entry: (id: string) => ['documents', 'entry', id] as const,
  versions: (id: string) => ['documents', 'versions', id] as const,
  /** Every class's; `todayIn` is one of them (the Diary half is the same in each). */
  today: ['documents', 'today'] as const,
  todayIn: (classId: string | undefined) => ['documents', 'today', classId ?? 'any'] as const,
};

/**
 * My entries for my day so far (D43), so + New and + Write can say Today's entry and open it. Refetched when
 * the window regains focus, so a phone left overnight sees the new day. `class` is the entry in `classId`'s tab.
 */
export function useToday(classId?: string) {
  useKept(diaryKeys.todayIn(classId));
  return useQuery({
    queryKey: diaryKeys.todayIn(classId),
    queryFn: () =>
      api<TodayEntries>('GET', `/api/documents/today${classId ? `?classId=${classId}` : ''}`),
  });
}

/**
 * The classes that already have today's entry from me, for a new entry not saved yet; once it is, its own
 * `classesTaken` says so.
 */
export function useClassesTakenToday(classIds: readonly string[], enabled: boolean): string[] {
  return useQueries({
    queries: classIds.map((id) => ({
      enabled,
      queryKey: diaryKeys.todayIn(id),
      queryFn: () => api<TodayEntries>('GET', `/api/documents/today?classId=${id}`),
    })),
    combine: (results) => classIds.filter((_, i) => results[i]?.data?.class != null),
  });
}

/**
 * Today's entry in Class (D43): today's, or a Class draft never posted carried into today, or null for a new
 * one. Asked for when + Write → Entry is tapped, since carrying a draft over changes it.
 */
export function useOpenTodayInClass() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (classId: string) =>
      api<z.infer<typeof TodayClassEntry>>('POST', `/api/documents/today/class?classId=${classId}`),
    onSuccess: ({ id }) => {
      if (id) void queryClient.invalidateQueries({ queryKey: diaryKeys.entry(id) });
      void queryClient.invalidateQueries({ queryKey: diaryKeys.today });
    },
  });
}

export function useMyDocuments(month: string, enabled = true) {
  useKept(diaryKeys.mine(month));
  return useQuery({
    enabled,
    queryKey: diaryKeys.mine(month),
    queryFn: () => api<z.infer<typeof MyDocumentList>>('GET', `/api/documents/mine?month=${month}`),
    // Only while the list is mounted; TanStack Query also pauses it while the tab is hidden.
    refetchInterval: POLL_MS,
  });
}

export function useOpenDocuments(classId: string, month: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: diaryKeys.open(classId, month),
    queryFn: () =>
      api<z.infer<typeof OpenDocumentList>>(
        'GET',
        `/api/documents/open?month=${month}&classId=${classId}`,
      ),
  });
}

/** Every response to one homework prompt that its author shared with the class (D41). */
export function useSharedResponses(homeworkId: string) {
  return useQuery({
    queryKey: diaryKeys.responses(homeworkId),
    queryFn: () =>
      api<z.infer<typeof OpenDocumentList>>('GET', `/api/documents/open?homework=${homeworkId}`),
  });
}

export function useEntry(id: string | null) {
  useKept(diaryKeys.entry(id ?? 'none'));
  return useQuery({
    queryKey: diaryKeys.entry(id ?? 'none'),
    queryFn: () => api<EntryView>('GET', `/api/documents/${id}`),
    enabled: id !== null,
  });
}

/** How long an editor waits for the newest version before opening the one this device kept. */
const NEWEST_WITHIN_MS = 4000;

/**
 * An entry to edit. Unlike reading, which shows what this device kept at once, an editor can't change under its
 * writer, so on a slow connection it gives the server a moment first.
 */
export function useEntryToEdit(id: string | null) {
  const query = useEntry(id);
  const [settled, setSettled] = useState<string | null>(null);
  const fromDevice = query.data !== undefined && query.dataUpdatedAt === FROM_DEVICE;
  const asking = query.fetchStatus === 'fetching' && query.failureCount === 0;
  const waiting = fromDevice && asking && settled !== id;
  // Once open it stays open.
  if (query.data !== undefined && !waiting && settled !== id) setSettled(id);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => setSettled(id), NEWEST_WITHIN_MS);
    return () => window.clearTimeout(timer);
  }, [waiting, id]);
  return { ...query, waiting: query.isPending || waiting };
}

export function useVersions(id: string, enabled: boolean) {
  return useQuery({
    queryKey: diaryKeys.versions(id),
    queryFn: () => api<z.infer<typeof DocumentVersions>>('GET', `/api/documents/${id}/versions`),
    enabled,
  });
}

/**
 * Folds a write's answer into the cached owner view (comments and the rest stay as they were). A submitted
 * entry with nothing pending has had its voice-note changes applied (D35), so the cached notes follow suit.
 */
export function storeOwnDocument(queryClient: QueryClient, document: OwnDocument): void {
  // What the device kept has no comments, so the rest is fetched.
  const partial =
    queryClient.getQueryState(diaryKeys.entry(document.id))?.dataUpdatedAt === FROM_DEVICE;
  queryClient.setQueryData<EntryView>(diaryKeys.entry(document.id), (old) => {
    if (old?.view !== 'owner') {
      return {
        ...document,
        view: 'owner',
        comments: [],
        ownComments: [],
        audio: [],
        homework: null,
        reviewed: false,
        classesTaken: [],
      };
    }
    const audio =
      document.state === 'submitted'
        ? old.audio.filter((a) => a.pending !== 'remove').map((a) => ({ ...a, pending: null }))
        : old.audio;
    return { ...old, ...document, audio };
  });
  if (partial) void queryClient.invalidateQueries({ queryKey: diaryKeys.entry(document.id) });
  void queryClient.invalidateQueries({ queryKey: ['documents', 'mine'] });
  void queryClient.invalidateQueries({ queryKey: diaryKeys.today });
  void queryClient.invalidateQueries({ queryKey: diaryKeys.versions(document.id) });
  // A homework response changes my status on its prompt and my To do in Class (D41, D42), and the prompt's page
  // shows it; the entry is fetched again too, since a new one stored above doesn't know its prompt yet.
  if (document.homeworkId) {
    void queryClient.invalidateQueries({ queryKey: ['announcements'] });
    void queryClient.invalidateQueries({ queryKey: ['homework'] });
    void queryClient.invalidateQueries({ queryKey: diaryKeys.responses(document.homeworkId) });
    void queryClient.invalidateQueries({ queryKey: diaryKeys.entry(document.id) });
  }
}

export interface EntryContent {
  title: string;
  body: string;
  /** What a Diary entry touches on (D59); left out for writing that has none. */
  practices?: readonly Practice[];
}

/** A save of an entry the server has; `base` is the saved version it was written on (D60). */
export interface EntrySave extends EntryContent {
  base: string | null;
}

export const saveEntry = {
  /**
   * `homeworkId` makes the new entry a response to that prompt, for good (D41); otherwise `origin` says
   * whether it's written in the Diary or for a class (D43), and `classId` for which one (D53). `written` is for one
   * that waited for a connection (D62).
   */
  create: (
    content: EntryContent,
    homeworkId?: string,
    origin: WriteOrigin = 'diary',
    classId?: string,
    written?: WrittenOffline,
  ) =>
    api<OwnDocument>(
      'POST',
      '/api/documents',
      homeworkId
        ? { ...content, homeworkId, written }
        : { ...content, origin, ...(classId ? { classId } : {}), written },
    ),
  draft: (id: string, content: EntrySave) =>
    api<OwnDocument>('PUT', `/api/documents/${id}/draft`, content),
  submit: (id: string, content: EntrySave) =>
    api<OwnDocument>('POST', `/api/documents/${id}/submit`, content),
};

/** Share with the author's class, or unshare (the only change a leader can make). */
export type AccessChange = z.infer<typeof AccessChangeRequest>;

export function useAccessChange(id: string) {
  const change = useAccessChangeOf();
  return {
    ...change,
    mutate: (body: AccessChange, options?: Parameters<typeof change.mutate>[1]) =>
      change.mutate({ id, change: body }, options),
  };
}

/** The same, for whichever entry each call names: one just created by its first 提交 has no ID until then. */
export function useAccessChangeOf() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, change }: { id: string; change: AccessChange }) =>
      api<{ access: Access }>('POST', `/api/documents/${id}/access`, change),
    onSuccess: ({ access }, { id, change }) => {
      queryClient.setQueryData<EntryView>(diaryKeys.entry(id), (old) => {
        // The class it's now shared with (D53) follows at once too; an unshare's comes with the refetch below.
        if (old?.view === 'owner') {
          return {
            ...old,
            access,
            ...(change.action === 'share' && change.classId ? { classId: change.classId } : {}),
          };
        }
        return old && 'access' in old ? { ...old, access } : old;
      });
      void queryClient.invalidateQueries({ queryKey: diaryKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['leader'] });
    },
  });
}

/** Take a sent entry back to "only me" (D37); refused once someone else has commented. */
export function useWithdraw(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<OwnDocument>('POST', `/api/documents/${id}/withdraw`),
    onSuccess: (document) => {
      storeOwnDocument(queryClient, document);
      void queryClient.invalidateQueries({ queryKey: diaryKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['leader'] });
    },
  });
}
/** A write to one of the author's own comments (D44): a new one when `commentId` is absent. */
export interface OwnCommentWrite {
  commentId?: string;
  body: string;
  state: 'draft' | 'submitted';
}

/** The author's own comments on their entry (D44): add, change or take back, delete. */
export function useOwnComments(documentId: string) {
  const queryClient = useQueryClient();
  const update = (change: (old: OwnComment[]) => OwnComment[]) => {
    queryClient.setQueryData<EntryView>(diaryKeys.entry(documentId), (old) =>
      old?.view === 'owner' ? { ...old, ownComments: change(old.ownComments) } : old,
    );
    void queryClient.invalidateQueries({ queryKey: ['documents', 'mine'] });
  };
  const save = useMutation({
    mutationFn: ({ commentId, ...body }: OwnCommentWrite) =>
      commentId
        ? api<OwnComment>('PUT', `/api/documents/${documentId}/comments/${commentId}`, body)
        : api<OwnComment>('POST', `/api/documents/${documentId}/comments`, body),
    onSuccess: (saved) =>
      update((old) =>
        old.some((c) => c.id === saved.id)
          ? old.map((c) => (c.id === saved.id ? saved : c))
          : [...old, saved],
      ),
  });
  const remove = useMutation({
    mutationFn: (commentId: string) =>
      api<{ ok: true }>('DELETE', `/api/documents/${documentId}/comments/${commentId}`),
    onSuccess: (_ok, commentId) => update((old) => old.filter((c) => c.id !== commentId)),
  });
  return { save, remove };
}

/** A class admin sends a submitted comment back to its writer as a draft (D44). */
export function useUnpublishComment(documentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (commentId: string) =>
      api<{ ok: true }>('POST', `/api/documents/${documentId}/comments/${commentId}/unpublish`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: diaryKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['leader'] });
    },
  });
}

/** What can be translated: an entry, a comment, an announcement or a reply (spec §8). */
export type TranslateSource =
  { documentId: string } | { commentId: string } | { announcementId: string } | { replyId: string };

export function useTranslate() {
  return useMutation({
    mutationFn: (body: TranslateSource & { target: TranslateTarget }) =>
      api<z.infer<typeof TranslateResponse>>('POST', '/api/translate', body),
  });
}
