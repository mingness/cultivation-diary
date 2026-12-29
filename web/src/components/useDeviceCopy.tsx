/**
 * Autosave to this device (D60), shared by the editors for diary entries, announcements and comments. It writes a
 * copy about a second after a change and when the app goes to the background, and never sends anything to the
 * server. Opening the same writing again puts the copy back, or asks which to keep if the saved version is no
 * longer the one it was written on. The editor renders `dialog`, and calls `drop` once its writing is saved or discarded.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Editor } from '@tiptap/react';
import { useMe } from '../api/session.js';
import { useI18n } from '../i18n/index.js';
import { formatDateTime } from '../lib/dates.js';
import {
  copyKey,
  dropCopy,
  keepCopy,
  keysOf,
  readCopy,
  whatToDoWith,
  type DeviceCopy,
  type QueuedSave,
  type Writing,
} from '../lib/deviceCopy.js';
import { Button } from './Button.js';
import { ConfirmDialog } from './Dialog.js';
import styles from './useDeviceCopy.module.css';

/** Photos make each copy megabytes, so it is written less often. */
const KEEP_AFTER_MS = { light: 1000, heavy: 5000 } as const;

export interface DeviceCopyOptions {
  editor: Editor | null;
  /** What is being written, without the writer: an entry's ID, `new:diary`, `announcement:…`, `comment:…`. */
  name: () => string;
  /** When the saved version it is written on was saved; null for something new. */
  base: () => string | null;
  /** The editor holds something the server doesn't. */
  dirty: boolean;
  /** Everything but the text, as it stands now. */
  fields: Omit<Writing, 'body'>;
  /** What the editor opened with. */
  opened: Writing;
  /** Puts a copy into the editor as an unsaved change. */
  putBack: (writing: Writing) => void;
  /** Told when a copy was put back without asking. */
  onRestored: (copy: DeviceCopy, time: string) => void;
  /** A save waiting for a connection, kept with the copy. */
  queued?: () => QueuedSave | undefined;
}

export interface DeviceCopyControl {
  /** This device has the writing as it was a moment ago. */
  kept: boolean;
  /** Writes the copy now; false if this device couldn't. */
  keep: (as?: { name: string; base: string | null; queued?: QueuedSave }) => Promise<boolean>;
  /** Deletes the copy, and one under `alsoName`. A discard waits for it before leaving, so the writing can't come back. */
  drop: (alsoName?: string) => Promise<void>;
  /** Keeps nothing more from this editor: its writing has gone to another one. */
  stop: () => void;
  dialog: ReactNode;
}

export function useDeviceCopy(options: DeviceCopyOptions): DeviceCopyControl {
  const { t, lang } = useI18n();
  const userId = useMe().id;
  const [kept, setKept] = useState(false);
  const [unsettled, setUnsettled] = useState<DeviceCopy | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const stopped = useRef(false);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  const keep = useCallback<DeviceCopyControl['keep']>(
    async (as) => {
      const o = latest.current;
      if (!o.editor || o.editor.isDestroyed) return false;
      const queued = as ? as.queued : o.queued?.();
      const ok = await keepCopy({
        ...o.fields,
        key: copyKey(userId, as ? as.name : o.name()),
        userId,
        base: as ? as.base : o.base(),
        body: o.editor.getHTML(),
        ...(queued ? { queued } : {}),
      });
      setKept(ok);
      return ok;
    },
    [userId],
  );

  const drop = useCallback(
    async (alsoName?: string) => {
      setKept(false);
      const names = [latest.current.name(), ...(alsoName ? [alsoName] : [])];
      await Promise.all(names.map((name) => dropCopy(copyKey(userId, name))));
    },
    [userId],
  );

  const stop = useCallback(() => {
    stopped.current = true;
  }, []);

  const touched = useCallback(() => {
    const heavy = latest.current.editor?.getHTML().includes('<img') ?? false;
    // Not put off by further typing, so writing without a pause is kept too.
    timer.current ??= window.setTimeout(
      () => {
        timer.current = undefined;
        if (stopped.current) return;
        if (latest.current.dirty) void keep();
        else void drop();
      },
      heavy ? KEEP_AFTER_MS.heavy : KEEP_AFTER_MS.light,
    );
  }, [keep, drop]);

  const { editor } = options;
  useEffect(() => {
    editor?.on('update', touched);
    return () => {
      editor?.off('update', touched);
    };
  }, [editor, touched]);

  // Saved, or undone back to what was saved: nothing left to keep.
  const { dirty } = options;
  const wasDirty = useRef(false);
  useEffect(() => {
    if (wasDirty.current && !dirty && !stopped.current)
      void dropCopy(copyKey(userId, latest.current.name()));
    wasDirty.current = dirty;
  }, [dirty, userId]);

  const signature = JSON.stringify(options.fields);
  useEffect(() => {
    if (latest.current.dirty) touched();
  }, [signature, touched]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== 'hidden' || stopped.current) return;
      if (latest.current.dirty) void keep();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.clearTimeout(timer.current);
      timer.current = undefined;
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [keep]);

  // A copy from before is looked for once, as the editor opens.
  useEffect(() => {
    if (!editor) return;
    let gone = false;
    void readCopy(copyKey(userId, latest.current.name())).then((copy) => {
      if (!copy || gone) return;
      const o = latest.current;
      const what = whatToDoWith(copy, { ...o.opened, base: o.base() });
      if (what === 'drop') return void dropCopy(copy.key);
      if (what === 'ask' || o.dirty) return setUnsettled(copy);
      o.putBack(copy);
      o.onRestored(copy, formatDateTime(new Date(copy.at).toISOString(), lang));
    });
    return () => {
      gone = true;
    };
    // The language only words the notice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, userId]);

  function settle(choice: 'both' | 'device' | 'saved') {
    const copy = unsettled;
    if (!copy || !editor) return;
    setUnsettled(null);
    if (choice === 'saved') return void dropCopy(copy.key);
    if (choice === 'device') return options.putBack(copy);
    options.putBack({
      ...options.fields,
      title: options.fields.title.trim() ? options.fields.title : copy.title,
      practices: [...new Set([...options.fields.practices, ...copy.practices])],
      body: (editor.isEmpty ? '' : editor.getHTML()) + copy.body,
    });
  }

  return {
    kept: kept && dirty,
    keep,
    drop,
    stop,
    dialog: (
      // Escape doesn't close it: the two versions stay apart until one of these is chosen.
      <ConfirmDialog
        open={unsettled !== null}
        title={t('copy.title')}
        onCancel={() => undefined}
        actions={
          <>
            <Button variant="quiet" onClick={() => settle('saved')}>
              {t('copy.saved')}
            </Button>
            <Button onClick={() => settle('device')}>{t('copy.device')}</Button>
            <Button variant="primary" onClick={() => settle('both')}>
              {t('copy.both')}
            </Button>
          </>
        }
      >
        {unsettled && (
          <>
            <p>
              {t('copy.body', {
                time: formatDateTime(new Date(unsettled.at).toISOString(), lang),
              })}
            </p>
            <blockquote className={styles.excerpt}>{excerptOf(unsettled)}</blockquote>
          </>
        )}
      </ConfirmDialog>
    ),
  };
}

/** The start of a copy's text, so the writer can tell which one it is. */
function excerptOf(copy: DeviceCopy): string {
  const text = new DOMParser().parseFromString(
    copy.body.replace(/<\/(p|h[1-6]|li)>/g, ' '),
    'text/html',
  ).body.textContent;
  const words = [copy.title, text].join(' ').trim();
  return words.length > 160 ? `${words.slice(0, 160)}…` : words;
}

/** Calls `onFound` with the first of `names` this device has a copy for, so a folded-away editor can open. */
export function useFindCopy(names: readonly string[], onFound: (name: string) => void): void {
  const userId = useMe().id;
  const found = useRef(onFound);
  useEffect(() => {
    found.current = onFound;
  });
  const list = names.join('\n');
  const wanted = useMemo(() => (list ? list.split('\n') : []), [list]);
  // Once: closing the editor again must not reopen it.
  const looked = useRef(false);
  useEffect(() => {
    if (wanted.length === 0 || looked.current) return;
    looked.current = true;
    void keysOf(userId).then((keys) => {
      const name = wanted.find((n) => keys.includes(copyKey(userId, n)));
      if (name) found.current(name);
    });
  }, [wanted, userId]);
}
