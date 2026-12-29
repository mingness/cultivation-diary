/**
 * Writing kept on this device until its writer saves it to the server (D60), so a dead battery or a lost connection
 * doesn't take it: diary entries, announcements and comments. A copy exists only while something is unsaved: saving,
 * discarding or signing out deletes it. It lies unencrypted in the browser's own storage (IndexedDB, as photos are
 * too big for localStorage), under its writer's ID so someone else signing in here is never shown it. Storage can
 * be missing or full, so nothing here throws.
 */
import {
  dayOf,
  samePractices,
  type Practice,
  type WriteOrigin,
  type WrittenOffline,
} from '@diary/shared';
import { deviceStore, sweep } from './deviceStore.js';

/** What an editor holds. */
export interface Writing {
  /** Empty for a comment. */
  readonly title: string;
  readonly body: string;
  readonly practices: readonly Practice[];
  /** An announcement's other choices. */
  readonly announcement?: {
    readonly pinned: boolean;
    readonly homework: boolean;
    readonly dueOn: string;
  };
}

/** A diary entry's save that waits for a connection: what the server needs to know besides the writing. */
export interface QueuedSave {
  /** Null for an entry the server doesn't have yet. */
  readonly id: string | null;
  readonly origin: WriteOrigin;
  readonly classId?: string;
  readonly homeworkId?: string;
  readonly takesPractices: boolean;
  /** When Save was first pressed on a new entry, which dates it (D62). */
  readonly written?: WrittenOffline;
  /** Written inside Community, so it opens there again. */
  readonly inClass: boolean;
}

export interface DeviceCopy extends Writing {
  /** From `copyKey`. */
  readonly key: string;
  readonly userId: string;
  /** Which saved version it was written on top of (an entry's or comment's is when it was saved); null if none. */
  readonly base: string | null;
  /** When it was written, by this device's clock (ms). */
  readonly at: number;
  /** Its writer pressed Save without a connection: it goes up by itself. */
  readonly queued?: QueuedSave;
  /** The server refused it (say, the entry was saved from elsewhere since): its writer has to look. */
  readonly needsWriter?: QueuedSave;
}

/** Forgotten after this long, so writing nobody came back for doesn't stay on the device. */
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/** `name` says what is being written: an entry's ID, `new:diary` (`dayName` once it waits to upload), `announcement:…`, `comment:…`. */
export const copyKey = (userId: string, name: string) => `${userId}|${name}`;

/** The writer's day a waiting new entry belongs to. */
export const writtenDay = ({ at, timeZone }: WrittenOffline): string =>
  dayOf(new Date(at), timeZone);

/**
 * Where a new entry waits once saved without a connection: one a day (D43, D62). Until Save is pressed it has no day
 * and stays under `name`, so unfinished writing carries on the next day.
 */
export const dayName = (name: string, day: string) => `${name}:${day}`;

/**
 * What to do with a copy found on opening an entry: nothing if the server has the same, bring it back if the
 * saved version is still the one it was written on, and otherwise ask, since both hold something the other lacks.
 */
export function whatToDoWith(
  copy: Writing & { readonly base: string | null },
  saved: Writing & { readonly base: string | null },
): 'drop' | 'restore' | 'ask' {
  const same =
    bodyOf(copy) === bodyOf(saved) &&
    copy.title.trim() === saved.title.trim() &&
    samePractices(copy.practices, saved.practices) &&
    copy.announcement?.pinned === saved.announcement?.pinned &&
    copy.announcement?.homework === saved.announcement?.homework &&
    copy.announcement?.dueOn === saved.announcement?.dueOn;
  if (same) return 'drop';
  return copy.base === saved.base ? 'restore' : 'ask';
}

/** An empty editor holds an empty paragraph. */
const bodyOf = (writing: Writing) => (writing.body === '<p></p>' ? '' : writing.body);

const inTurn = deviceStore('diary-writing', 'copies');

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/** Told when a copy is queued, marked, deleted or let go by its editor; not for each autosave. */
export function onCopiesChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const held = new Set<string>();

/** An editor is open on this copy, so the upload queue leaves it alone. Returns the release. */
export function holdCopy(key: string): () => void {
  held.add(key);
  return () => {
    held.delete(key);
    changed();
  };
}
export const isHeld = (key: string) => held.has(key);

/** Writes the copy over any earlier one; false if this device couldn't. */
export async function keepCopy(copy: Omit<DeviceCopy, 'at'>): Promise<boolean> {
  const ok =
    (await inTurn<IDBValidKey>((store) => store.put({ ...copy, at: Date.now() }), '')) !== '';
  if (copy.queued || copy.needsWriter) changed();
  return ok;
}

export function readCopy(key: string): Promise<DeviceCopy | undefined> {
  return inTurn((store) => store.get(key) as IDBRequest<DeviceCopy | undefined>, undefined);
}

export async function dropCopy(key: string): Promise<void> {
  await inTurn<undefined>((store) => store.delete(key), undefined);
  changed();
}

export async function copiesOf(userId: string): Promise<DeviceCopy[]> {
  const all = await inTurn<DeviceCopy[]>((store) => store.getAll() as IDBRequest<DeviceCopy[]>, []);
  return all.filter((copy) => copy.userId === userId);
}

/** The keys of someone's copies, without loading their photos. */
export async function keysOf(userId: string): Promise<string[]> {
  const keys = await inTurn<IDBValidKey[]>((store) => store.getAllKeys(), []);
  return keys.map(String).filter((key) => key.startsWith(copyKey(userId, '')));
}

/** Signing out leaves none of that person's writing behind. */
export async function dropCopiesOf(userId: string): Promise<void> {
  await inTurn<undefined>((store) => {
    sweep<DeviceCopy>(store, (copy) => copy.userId === userId);
    return null;
  }, undefined);
}

/** Deletes what nobody came back for in `KEEP_MS`; not what waits to be uploaded. */
export async function forgetOld(): Promise<void> {
  await inTurn<undefined>((store) => {
    sweep<DeviceCopy>(store, (copy) => !copy.queued && copy.at < Date.now() - KEEP_MS);
    return null;
  }, undefined);
}
