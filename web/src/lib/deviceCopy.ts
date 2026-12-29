/**
 * Writing kept on this device until the server has it (D60), so a dead battery or a lost connection doesn't take
 * it. A copy exists only while something is unsaved: saving, discarding or signing out deletes it. It lies
 * unencrypted in the browser's own storage (IndexedDB, as photos are too big for localStorage), under its writer's
 * ID so someone else signing in here is never shown it. Storage can be missing or full, so nothing here throws.
 */
import { samePractices, type Practice } from '@diary/shared';

export interface DeviceCopy {
  /** From `copyKey`. */
  readonly key: string;
  readonly userId: string;
  /** When the saved version it was written on top of was saved (ISO); null if there was none. */
  readonly base: string | null;
  /** When it was written, by this device's clock (ms). */
  readonly at: number;
  readonly title: string;
  readonly body: string;
  readonly practices: readonly Practice[];
}

const DB = 'diary-writing';
const STORE = 'copies';
/** Forgotten after this long, so writing nobody came back for doesn't stay on the device. */
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/** `entry` is the entry's ID, or where a new one is being written (`new:…`). */
export const copyKey = (userId: string, entry: string) => `${userId}|${entry}`;

/**
 * What to do with a copy found on opening an entry: nothing if the server has the same, bring it back if the
 * saved version is still the one it was written on, and otherwise ask, since both hold something the other lacks.
 */
export function whatToDoWith(
  copy: Pick<DeviceCopy, 'base' | 'title' | 'body' | 'practices'>,
  saved: {
    readonly base: string | null;
    readonly title: string;
    readonly body: string;
    readonly practices: readonly Practice[];
  },
): 'drop' | 'restore' | 'ask' {
  if (
    copy.body === saved.body &&
    copy.title.trim() === saved.title.trim() &&
    samePractices(copy.practices, saved.practices)
  ) {
    return 'drop';
  }
  return copy.base === saved.base ? 'restore' : 'ask';
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('indexedDB'));
  });
}

// One at a time, so a delete asked for after a write also happens after it.
let last: Promise<unknown> = Promise.resolve();

function inTurn<T>(work: (store: IDBObjectStore) => IDBRequest<T> | null, fallback: T): Promise<T> {
  const next = last.then(async () => {
    try {
      const db = await open();
      try {
        return await new Promise<T>((resolve, reject) => {
          const tx = db.transaction(STORE, 'readwrite');
          const request = work(tx.objectStore(STORE));
          tx.oncomplete = () => resolve(request ? request.result : fallback);
          tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('indexedDB'));
        });
      } finally {
        db.close();
      }
    } catch {
      return fallback;
    }
  });
  last = next;
  return next;
}

/** Deletes every copy that matches. */
function sweep(store: IDBObjectStore, matches: (copy: DeviceCopy) => boolean) {
  const cursor = store.openCursor();
  cursor.onsuccess = () => {
    if (!cursor.result) return;
    if (matches(cursor.result.value as DeviceCopy)) cursor.result.delete();
    cursor.result.continue();
  };
}

/** Writes the copy over any earlier one; false if this device couldn't. */
export async function keepCopy(copy: Omit<DeviceCopy, 'at'>): Promise<boolean> {
  return (await inTurn<IDBValidKey>((store) => store.put({ ...copy, at: Date.now() }), '')) !== '';
}

export function readCopy(key: string): Promise<DeviceCopy | undefined> {
  return inTurn<DeviceCopy | undefined>((store) => {
    sweep(store, (copy) => copy.at < Date.now() - KEEP_MS);
    return store.get(key) as IDBRequest<DeviceCopy | undefined>;
  }, undefined);
}

export async function dropCopy(key: string): Promise<void> {
  await inTurn<undefined>((store) => store.delete(key), undefined);
}

/** Signing out leaves none of that person's writing behind. */
export async function dropCopiesOf(userId: string): Promise<void> {
  await inTurn<undefined>((store) => {
    sweep(store, (copy) => copy.userId === userId);
    return null;
  }, undefined);
}
