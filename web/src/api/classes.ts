/**
 * Managing classes (D53): a SYS_ADMIN's list of them, and one class's members, for a SYS_ADMIN or the class's own
 * leaders and TAs. The server decides who may do what; these only refresh what each write changes.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type {
  AdminClass,
  AdminClassList,
  ClassMemberList,
  ClassRole,
  IssuedCode,
} from '@diary/shared';
import { api } from './client.js';

export const classKeys = {
  list: ['admin', 'classes'] as const,
  members: (id: string) => ['classes', 'members', id] as const,
};

/** Every class but Everyone (SYS_ADMINs only). */
export function useAdminClasses() {
  return useQuery({
    queryKey: classKeys.list,
    queryFn: () => api<z.infer<typeof AdminClassList>>('GET', '/api/admin/classes'),
  });
}

export function useCreateClass() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api<AdminClass>('POST', '/api/admin/classes', { name }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: classKeys.list }),
  });
}

export function useRenameClass(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api<{ ok: true }>('PUT', `/api/admin/classes/${id}`, { name }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: classKeys.list });
      void queryClient.invalidateQueries({ queryKey: classKeys.members(id) });
    },
  });
}

/** Archives a class, brings it back, or deletes an empty one. */
export function useClassState(id: string) {
  const queryClient = useQueryClient();
  const archive = useMutation({
    mutationFn: (archived: boolean) =>
      api<{ ok: true }>('PUT', `/api/admin/classes/${id}/archive`, { archived }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: classKeys.list });
      void queryClient.invalidateQueries({ queryKey: classKeys.members(id) });
    },
  });
  const remove = useMutation({
    mutationFn: () => api<{ ok: true }>('DELETE', `/api/admin/classes/${id}`),
    // Its members' roles may have changed too, so every admin list.
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin'] }),
  });
  return { archive, remove };
}

export function useClassMembers(id: string) {
  return useQuery({
    queryKey: classKeys.members(id),
    queryFn: () => api<z.infer<typeof ClassMemberList>>('GET', `/api/classes/${id}/members`),
  });
}

/** Adds someone by their exact username, changes a member's role, or takes them out. */
export function useMemberWrites(id: string) {
  const queryClient = useQueryClient();
  const onSuccess = () => {
    void queryClient.invalidateQueries({ queryKey: classKeys.members(id) });
    // The counts, and the roles in the user list.
    void queryClient.invalidateQueries({ queryKey: ['admin'] });
  };
  const put = useMutation({
    mutationFn: (body: { username: string; role: ClassRole }) =>
      api<{ ok: true }>('POST', `/api/classes/${id}/members`, body),
    onSuccess,
  });
  const remove = useMutation({
    mutationFn: (userId: string) =>
      api<{ ok: true }>('DELETE', `/api/classes/${id}/members/${userId}`),
    onSuccess,
  });
  return { put, remove };
}

/** Makes a member a sign-in code to pass on (`canIssueCode`). */
export function useIssueCodeInClass(id: string, userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<IssuedCode>('POST', `/api/classes/${id}/members/${userId}/code`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: classKeys.members(id) });
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
    },
  });
}
