/**
 * What this device keeps so the app opens without a connection (D61): who is signed in, and my own diary as I open it.
 * It follows the query cache, so it is replaced by whatever the server last answered and costs no extra data.
 *
 * Only on a device signed in with "Remember this device", and only while its owner leaves the switch in Me on. Never
 * anyone else's words: not classmates' entries, and not the comments on mine. Signing out, or the server saying
 * nobody is signed in any more, deletes it all. Like unsaved writing (`lib/deviceCopy.ts`) it isn't encrypted.
 */
import { useEffect } from 'react';
import { useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { dayOf, deviceTimeZone, type EntryView } from '@diary/shared';
import { deviceStore, sweep } from '../lib/deviceStore.js';
import { readPref, writePref } from '../lib/storage.js';
import { ApiError } from './client.js';
import { SESSION_KEY, useMe, type Session } from './session.js';

interface Kept {
  readonly key: string;
  readonly userId: string;
  /** When the server last answered with it, by this device's clock (ms). */
  readonly at: number;
  readonly value: unknown;
}

const inTurn = deviceStore('diary-kept', 'kept');
const SESSION = 'session';
const ENTRY = 'documents/entry/';
const TODAY = 'documents/today/';
/** After this long without reaching the server, the app asks for a connection again. */
export const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
/** Photos make an entry megabytes, so only the ones opened last are kept. */
const MAX_ENTRIES = 60;
/** The updatedAt of a query filled from the device: always out of date, and never kept again. */
export const FROM_DEVICE = 0;

/** Whose diary may be kept at the moment; null when nobody's. */
let owner: string | null = null;
/** What is on the device as it is, so a refresh that changed nothing isn't written again. */
let written = new WeakSet<object>();

const PREF = 'keepDiary';
export const keepsDiary = (): boolean => readPref(PREF) !== 'false';

/** The switch in Me: turning it off deletes what is kept, turning it on keeps what the app has open. */
export function setKeepsDiary(on: boolean, client: QueryClient): void {
  writePref(PREF, String(on));
  const queries = client.getQueryCache().getAll();
  // The session first: it says whose the rest is.
  onSession(client.getQueryData<Session>(SESSION_KEY));
  for (const query of queries) {
    if (query.state.dataUpdatedAt !== FROM_DEVICE) onData(query.queryKey, query.state.data);
  }
}

/** The name a query's answer is kept under; null for what is never kept. */
export function keptName(key: QueryKey): string | null {
  const [area, list, id] = key;
  return area === 'documents' &&
    (list === 'mine' || list === 'entry' || list === 'today') &&
    typeof id === 'string'
    ? key.join('/')
    : null;
}

/** What of an answer may be kept: of an entry, only my own and without others' comments; undefined for nothing. */
export function partToKeep(name: string, data: unknown): unknown {
  if (!name.startsWith(ENTRY)) return data;
  const entry = data as EntryView;
  return entry.view === 'owner' ? { ...entry, comments: [] } : undefined;
}

/** Whether a record still holds: for `KEEP_MS`, and which entry is today's only for that day (D45). */
export function stillHolds(record: Pick<Kept, 'key' | 'at'>, now: Date, zone: string): boolean {
  if (now.getTime() - record.at > KEEP_MS) return false;
  return !record.key.startsWith(TODAY) || dayOf(new Date(record.at), zone) === dayOf(now, zone);
}

const put = (userId: string, key: string, value: unknown) => {
  const record: Kept = { key, userId, at: Date.now(), value };
  void inTurn<IDBValidKey>((store) => store.put(record), '');
};

function clear(): void {
  owner = null;
  written = new WeakSet();
  void inTurn<undefined>((store) => store.clear(), undefined);
}

function onSession(session: Session | undefined): void {
  if (session?.status !== 'ready' || !session.remembered || !keepsDiary()) return clear();
  const { id } = session.me;
  if (session.fromDevice) {
    owner = id;
    return;
  }
  if (owner !== id) {
    written = new WeakSet();
    // Someone else's from before: this device keeps one person's.
    void inTurn<undefined>((store) => {
      sweep<Kept>(store, (record) => record.userId !== id);
      return null;
    }, undefined);
  }
  owner = id;
  // Codes admins made for me are worth showing only as they are now.
  put(id, SESSION, { ...session, me: { ...session.me, issuedCodes: [] } } satisfies Session);
}

function onData(key: QueryKey, data: unknown): void {
  const name = keptName(key);
  if (!name || !owner || typeof data !== 'object' || data === null || written.has(data)) return;
  const value = partToKeep(name, data);
  if (value === undefined) return;
  written.add(data);
  put(owner, name, value);
}

/** Keeps the app's own answers on the device as they arrive. */
export function keepOnDevice(client: QueryClient): void {
  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated') return;
    const { queryKey, state } = event.query;
    if (event.action.type === 'success') {
      if (queryKey[0] === SESSION_KEY[0]) onSession(state.data as Session);
      else if (state.dataUpdatedAt !== FROM_DEVICE) onData(queryKey, state.data);
    }
    // Gone, or no longer mine to read.
    const { error } = state;
    if (event.action.type === 'error' && error instanceof ApiError && error.status === 404) {
      const name = keptName(queryKey);
      if (name) void inTurn<undefined>((store) => store.delete(name), undefined);
    }
  });
}

async function read(name: string): Promise<Kept | undefined> {
  const record = await inTurn<Kept | undefined>(
    (store) => store.get(name) as IDBRequest<Kept | undefined>,
    undefined,
  );
  return record && stillHolds(record, new Date(), deviceTimeZone()) ? record : undefined;
}

/** Who was signed in when this device last reached the server, or null: then only the server can say. */
export async function keptSession(): Promise<Session | null> {
  if (!keepsDiary()) return null;
  const session = (await read(SESSION))?.value as Session | undefined;
  if (session?.status !== 'ready') {
    // Too old, so the rest goes too.
    clear();
    return null;
  }
  void inTurn<undefined>((store) => {
    forgetOldest(store);
    return null;
  }, undefined);
  return { ...session, fromDevice: true };
}

function forgetOldest(store: IDBObjectStore): void {
  const entries: { key: string; at: number }[] = [];
  const cursor = store.openCursor();
  cursor.onsuccess = () => {
    if (cursor.result) {
      const { key, at } = cursor.result.value as Kept;
      if (Date.now() - at > KEEP_MS) cursor.result.delete();
      else if (key.startsWith(ENTRY)) entries.push({ key, at });
      cursor.result.continue();
      return;
    }
    entries.sort((a, b) => b.at - a.at);
    for (const { key } of entries.slice(MAX_ENTRIES)) store.delete(key);
  };
}

/** Shows what this device kept for a query until the server answers, however long that takes. */
export function useKept(key: QueryKey): void {
  const client = useQueryClient();
  const userId = useMe().id;
  const name = keptName(key);
  useEffect(() => {
    if (!name) return;
    const queryKey = name.split('/');
    if (client.getQueryData(queryKey) !== undefined) return;
    let gone = false;
    void read(name).then((record) => {
      if (gone || record?.userId !== userId) return;
      if (client.getQueryData(queryKey) !== undefined) return;
      client.setQueryData(queryKey, record.value, { updatedAt: FROM_DEVICE });
    });
    return () => {
      gone = true;
    };
  }, [client, name, userId]);
}
