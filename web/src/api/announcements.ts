/**
 * Course announcements (spec §6.7, FRONTEND.md §4.9): the month's list, the 課堂 badge, one announcement with
 * its replies, and the writes. Writes refresh the lists and the badge, so every screen agrees afterwards.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type {
  AnnouncementKind,
  AnnouncementList,
  AnnouncementState,
  AnnouncementView,
  HomeworkResponses,
  OpenHomeworkList,
  Reply,
  UnreadAnnouncements,
} from '@diary/shared';
import { api } from './client.js';

export type { AnnouncementSummary, AnnouncementView, Reply } from '@diary/shared';
export type AnnouncementListData = z.infer<typeof AnnouncementList>;

/** How often the 課堂 badge checks for new announcements and replies while the app is visible. */
export const UNREAD_POLL_MS = 60_000;

export const announcementKeys = {
  all: ['announcements'] as const,
  list: (classId: string, month: string) => ['announcements', 'list', classId, month] as const,
  unread: ['announcements', 'unread'] as const,
  one: (id: string) => ['announcements', 'one', id] as const,
  /** Every class's; `openHomeworkIn` is one of them. */
  openHomework: ['homework', 'open'] as const,
  openHomeworkIn: (classId: string) => ['homework', 'open', classId] as const,
};

/** A class's To do (D42): homework still waiting for me, not sent and not hidden. */
export function useOpenHomework(classId: string, enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: announcementKeys.openHomeworkIn(classId),
    queryFn: () => api<OpenHomeworkList>('GET', `/api/homework/open?classId=${classId}`),
  });
}

/** Class admins: who has responded to a prompt, and how far each response has got (D41). */
export function useHomeworkResponses(id: string, enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: ['homework', 'responses', id],
    queryFn: () => api<HomeworkResponses>('GET', `/api/homework/${id}/responses`),
  });
}

/** Hide a prompt from my To do; it goes back to its place in Class. (The API still calls it unpin.) */
export function useUnpinHomework() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ ok: true }>('PUT', `/api/homework/${id}/unpin`),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: announcementKeys.openHomework }),
  });
}

export function useAnnouncements(classId: string, month: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: announcementKeys.list(classId, month),
    queryFn: () =>
      api<AnnouncementListData>('GET', `/api/announcements?month=${month}&classId=${classId}`),
  });
}

/** Unread announcements in all my classes (the menu's badge), and in each (the tabs'). */
export function useUnreadAnnouncements(enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: announcementKeys.unread,
    queryFn: () => api<z.infer<typeof UnreadAnnouncements>>('GET', '/api/announcements/unread'),
    refetchInterval: UNREAD_POLL_MS,
  });
}

/** One announcement; fetching it records that the caller read it, so the badge is refreshed after. */
export function useAnnouncement(id: string | null, enabled = true) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: announcementKeys.one(id ?? 'none'),
    queryFn: async () => {
      const view = await api<AnnouncementView>('GET', `/api/announcements/${id}`);
      void queryClient.invalidateQueries({ queryKey: announcementKeys.unread });
      return view;
    },
    enabled: enabled && id !== null,
  });
}

export interface AnnouncementContent {
  title: string;
  body: string;
  state: AnnouncementState;
  pinned: boolean;
  kind: AnnouncementKind;
  dueOn: string | null;
}

/** After a write: the lists (drafts, pins, counts) and the badge may all have changed. */
function refreshLists(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: ['announcements', 'list'] });
  void queryClient.invalidateQueries({ queryKey: announcementKeys.openHomework });
  void queryClient.invalidateQueries({ queryKey: announcementKeys.unread });
}

export function storeAnnouncement(queryClient: QueryClient, view: AnnouncementView): void {
  queryClient.setQueryData(announcementKeys.one(view.id), view);
  refreshLists(queryClient);
}

export const saveAnnouncement = {
  /** In one class, for good (D53): an update can't move it. */
  create: (classId: string, content: AnnouncementContent) =>
    api<AnnouncementView>('POST', '/api/announcements', { ...content, classId }),
  update: (id: string, content: AnnouncementContent) =>
    api<AnnouncementView>('PUT', `/api/announcements/${id}`, content),
};

export function useDeleteAnnouncement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ ok: true }>('DELETE', `/api/announcements/${id}`),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: announcementKeys.one(id) });
      refreshLists(queryClient);
    },
  });
}

/** Folds a changed reply list into the cached announcement, and refreshes the counts in the lists. */
function useReplyWrite<TVars>(
  announcementId: string,
  fn: (vars: TVars) => Promise<Reply | null>,
  apply: (replies: Reply[], result: Reply | null, vars: TVars) => Reply[],
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result, vars) => {
      queryClient.setQueryData<AnnouncementView>(announcementKeys.one(announcementId), (old) => {
        if (!old) return old;
        const replies = apply(old.replies, result, vars);
        return { ...old, replies, replyCount: replies.length };
      });
      void queryClient.invalidateQueries({ queryKey: ['announcements', 'list'] });
    },
  });
}

export function usePostReply(announcementId: string) {
  return useReplyWrite(
    announcementId,
    (body: string) => api<Reply>('POST', `/api/announcements/${announcementId}/replies`, { body }),
    (replies, reply) => (reply ? [...replies, reply] : replies),
  );
}

export function useEditReply(announcementId: string) {
  return useReplyWrite(
    announcementId,
    ({ id, body }: { id: string; body: string }) =>
      api<Reply>('PUT', `/api/announcement-replies/${id}`, { body }),
    (replies, reply) => replies.map((r) => (reply && r.id === reply.id ? reply : r)),
  );
}

export function useDeleteReply(announcementId: string) {
  return useReplyWrite(
    announcementId,
    async (id: string) => {
      await api<{ ok: true }>('DELETE', `/api/announcement-replies/${id}`);
      return null;
    },
    (replies, _, id) => replies.filter((r) => r.id !== id),
  );
}
