/** Uploading one diary entry that was saved on this device without a connection (D60). */
import type { QueryClient } from '@tanstack/react-query';
import { ErrorCode } from '@diary/shared';
import { copyKey, dropCopy, keepCopy, writtenDay, type DeviceCopy } from '../lib/deviceCopy.js';
import { classWritePath, newClassEntryPath, respondPath } from '../screens/class/paths.js';
import { ApiError, NETWORK_ERROR } from './client.js';
import { diaryKeys, saveEntry, storeOwnDocument, type EntryContent } from './diary.js';

/** The entry a refused new one should have been (D41, D43): today's, or the answer already given. */
export function existingEntry(error: ApiError | null): string | null {
  const taken =
    error?.code === ErrorCode.HomeworkAnswered ||
    error?.code === ErrorCode.DayHasEntry ||
    error?.code === ErrorCode.DayHasSharedEntry;
  return taken && error.details.documentId ? String(error.details.documentId) : null;
}

/** The editor's address for a copy, where its writer finds it again. */
export function writingPath(copy: DeviceCopy): string | null {
  const from = copy.queued ?? copy.needsWriter;
  if (!from) return null;
  if (from.id) return from.inClass ? classWritePath(from.id) : `/diary/${from.id}/edit`;
  if (from.homeworkId) return respondPath(from.homeworkId);
  const day = from.written && writtenDay(from.written);
  return from.origin === 'class' && from.classId
    ? `${newClassEntryPath(from.classId)}${day ? `&day=${day}` : ''}`
    : `/diary/new/edit${day ? `?day=${day}` : ''}`;
}

/**
 * Saves it as a draft. `offline` means try again later; `needsWriter`, that the server refused it: the copy stays,
 * marked, and opening the entry explains.
 */
export async function uploadQueued(
  queryClient: QueryClient,
  copy: DeviceCopy,
): Promise<'saved' | 'offline' | 'needsWriter'> {
  const { queued } = copy;
  if (!queued) return 'needsWriter';
  const content: EntryContent = {
    title: copy.title.trim(),
    body: copy.body,
    ...(queued.takesPractices ? { practices: copy.practices } : {}),
  };
  let id = queued.id;
  let { base } = copy;
  try {
    let answer = null;
    if (id === null) {
      try {
        answer = await saveEntry.create(
          content,
          queued.homeworkId,
          queued.origin,
          queued.origin === 'class' ? queued.classId : undefined,
          queued.written,
        );
      } catch (error) {
        // There is one already, perhaps made by an earlier try whose answer got lost: the server compares them.
        id = existingEntry(error instanceof ApiError ? error : null);
        base = null;
        if (id === null) throw error;
      }
    }
    if (id !== null) answer = await saveEntry.draft(id, { ...content, base });
    await dropCopy(copy.key);
    if (answer) storeOwnDocument(queryClient, answer);
    return 'saved';
  } catch (error) {
    const refused = error instanceof ApiError ? error : null;
    // Signed out counts as later too: it goes up after the next sign-in.
    if (!refused || refused.code === NETWORK_ERROR || refused.signedOut || refused.status >= 500) {
      return 'offline';
    }
    // The app may still hold the version from before; the editor must open with the one that differs.
    if (id) await queryClient.refetchQueries({ queryKey: diaryKeys.entry(id), type: 'all' });
    const { queued: _, ...rest } = copy;
    const key = copyKey(copy.userId, id ?? copy.key.slice(copyKey(copy.userId, '').length));
    await keepCopy({ ...rest, key, base, needsWriter: { ...queued, id } });
    if (key !== copy.key) await dropCopy(copy.key);
    return 'needsWriter';
  }
}
