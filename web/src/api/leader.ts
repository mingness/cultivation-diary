/**
 * Class admins' data in Class (D42, FRONTEND.md §4.9): the To leaders month, what they haven't read yet, and
 * their own comment on an entry.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { EntryView, LeaderDocumentList, MyComment } from '@diary/shared';
import { api } from './client.js';
import { diaryKeys } from './diary.js';

/** How often the class admins' lists look for new entries while on screen. */
export const LEADER_POLL_MS = 60_000;

export const leaderKeys = {
  all: ['leader'] as const,
  documents: (query: LeaderListQuery) => ['leader', 'documents', query] as const,
  /** Every class's; `unreadIn` is one of them. */
  unreadCount: ['leader', 'unread-count'] as const,
  unreadIn: (classId: string) => ['leader', 'unread-count', classId] as const,
};

export type LeaderListQuery = { classId: string } & (
  { month: string; audience: 'leaders' } | { unread: 'true'; page: number; size: number }
);

const isUnreadQuery = (query: unknown) =>
  typeof query === 'object' && query !== null && 'unread' in query;

export function useLeaderDocuments(query: LeaderListQuery, enabled = true) {
  const params = new URLSearchParams(
    Object.entries(query).map(([key, value]) => [key, String(value)]),
  );
  return useQuery({
    queryKey: leaderKeys.documents(query),
    enabled,
    queryFn: () =>
      api<z.infer<typeof LeaderDocumentList>>('GET', `/api/leader/documents?${params}`),
    // The unread list holds still while the leader works through it (entries would vanish as they're read);
    // choosing 未讀 again refreshes it. The other lists keep up with new submissions.
    ...(isUnreadQuery(query)
      ? { staleTime: Infinity, refetchOnWindowFocus: false }
      : { refetchInterval: LEADER_POLL_MS }),
  });
}

/** How many of one class's entries this class admin hasn't read yet (the 未讀 filter's count), kept fresh while on screen. */
export function useUnreadCount(classId: string) {
  return useQuery({
    queryKey: leaderKeys.unreadIn(classId),
    queryFn: async () =>
      (
        await api<z.infer<typeof LeaderDocumentList>>(
          'GET',
          `/api/leader/documents?unread=true&size=1&classId=${classId}`,
        )
      ).total,
    refetchInterval: LEADER_POLL_MS,
  });
}

/** After a leader opens an entry: the count and the live lists' 新 marks follow (not the unread list). */
export function refreshAfterRead(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: leaderKeys.unreadCount });
  void queryClient.invalidateQueries({
    queryKey: ['leader', 'documents'],
    predicate: (q) => !isUnreadQuery(q.queryKey[2]),
  });
  // Opening a homework response reviews it (D41).
  void queryClient.invalidateQueries({ queryKey: ['homework', 'responses'] });
}

/** 暫存 or 提交 the leader's one comment on an entry. */
export function useSaveMyComment(documentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    // Without a connection it fails at once, rather than wait and send it unasked later.
    networkMode: 'always',
    mutationFn: (body: { body: string; state: 'draft' | 'submitted' }) =>
      api<z.infer<typeof MyComment>>('PUT', `/api/documents/${documentId}/comments/mine`, body),
    onSuccess: (myComment) => {
      // Every reader's own comment (D44): a leader's, a TA's or a classmate's.
      queryClient.setQueryData<EntryView>(diaryKeys.entry(documentId), (old) =>
        old && old.view !== 'owner' ? { ...old, myComment } : old,
      );
      // The lists' "my comment" chips follow.
      void queryClient.invalidateQueries({ queryKey: ['leader', 'documents'] });
    },
  });
}
