/**
 * A small IndexedDB store on this device (D60, D61), for what is too big for localStorage. Storage can be missing or
 * full, so nothing here throws: a failure answers `fallback`.
 */
export interface DeviceStore {
  /** Runs `work` in its own transaction, after everything asked for before it. */
  <T>(work: (store: IDBObjectStore) => IDBRequest<T> | null, fallback: T): Promise<T>;
}

/** Records are kept under their own `key` field. */
export function deviceStore(database: string, name: string): DeviceStore {
  function open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(database, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(name, { keyPath: 'key' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('indexedDB'));
    });
  }

  // One at a time, so a delete asked for after a write also happens after it.
  let last: Promise<unknown> = Promise.resolve();

  return <T>(work: (store: IDBObjectStore) => IDBRequest<T> | null, fallback: T): Promise<T> => {
    const next = last.then(async () => {
      try {
        const db = await open();
        try {
          return await new Promise<T>((resolve, reject) => {
            const tx = db.transaction(name, 'readwrite');
            const request = work(tx.objectStore(name));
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
  };
}

/** Deletes every record that matches. */
export function sweep<R>(store: IDBObjectStore, matches: (record: R) => boolean): void {
  const cursor = store.openCursor();
  cursor.onsuccess = () => {
    if (!cursor.result) return;
    if (matches(cursor.result.value as R)) cursor.result.delete();
    cursor.result.continue();
  };
}
