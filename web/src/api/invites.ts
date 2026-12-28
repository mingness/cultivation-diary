/** Invite links (D55): a class's own, for its leaders, TAs and SYS_ADMINs, and joining with one. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ClassInviteResponse, JoinPreview } from '@diary/shared';
import { api } from './client.js';

const inviteKey = (classId: string) => ['classes', 'invite', classId] as const;

/** How often the count of who has joined is asked for while a link is open and on screen. */
const FRESH_MS = 5_000;

export function useInvite(classId: string) {
  const origin = encodeURIComponent(window.location.origin);
  return useQuery({
    queryKey: inviteKey(classId),
    queryFn: () =>
      api<ClassInviteResponse>('GET', `/api/classes/${classId}/invite?origin=${origin}`),
    refetchInterval: (query) => (query.state.data?.invite ? FRESH_MS : false),
  });
}

/** Makes a link, changes how many can join with it, or closes it. */
export function useInviteWrites(classId: string) {
  const queryClient = useQueryClient();
  const url = `/api/classes/${classId}/invite`;
  // Awaited, so the buttons stay off until the page shows what they did.
  const onSuccess = () => queryClient.invalidateQueries({ queryKey: inviteKey(classId) });
  const create = useMutation({
    mutationFn: (places: number) => api<{ ok: true }>('POST', url, { places }),
    onSuccess,
  });
  const resize = useMutation({
    mutationFn: (places: number) => api<{ ok: true }>('PUT', url, { places }),
    onSuccess,
  });
  const close = useMutation({ mutationFn: () => api<{ ok: true }>('DELETE', url), onSuccess });
  return { create, resize, close };
}

/** What a link is for, as whoever is signed in (`userId`) sees it. */
export function useJoinPreview(invite: string, userId: string | null) {
  return useQuery({
    queryKey: ['join', invite, userId],
    queryFn: () => api<JoinPreview>('POST', '/api/join/preview', { invite }),
    enabled: invite !== '',
    // A closed link stays closed, but a full one may have been given more places.
    staleTime: 0,
  });
}
