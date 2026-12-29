/**
 * When the diary editor saves by itself (spec §5.2, D60): to this device about a second after a change, and to the
 * server once the writer pauses. Also at once when the app goes to the background, and when the connection returns.
 */
import { useEffect, useRef } from 'react';
import type { Editor } from '@tiptap/react';
import type { Practice } from '@diary/shared';
import { autosaveIn, KEEP_AFTER_MS } from './rules.js';

/** How long to wait before trying the server again without a connection. */
const RETRY_MS = 30_000;

export function useAutosave(
  editor: Editor | null,
  state: {
    dirty: boolean;
    title: string;
    practices: readonly Practice[];
    /** It holds photos, so each save is megabytes. */
    heavy: boolean;
    /** The last save failed for want of a connection; a new object for each failure. */
    offline: object | null;
    /** Saves to the server; false if another save was in flight, so this one should be tried again. */
    save: () => Promise<boolean>;
    /** Brings this device's copy up to date with the editor. */
    keep: () => void;
  },
) {
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  });
  const timers = useRef<{ save?: number | undefined; keep?: number | undefined; since?: number }>(
    {},
  );

  const actions = useRef({
    save() {
      const t = timers.current;
      window.clearTimeout(t.save);
      delete t.since;
      if (!latest.current.dirty) return;
      void latest.current.save().then((ran) => {
        if (!ran) t.save = window.setTimeout(actions.current.save, 1000);
      });
    },
    touched() {
      const t = timers.current;
      const { heavy } = latest.current;
      const now = Date.now();
      t.since ??= now;
      window.clearTimeout(t.save);
      t.save = window.setTimeout(actions.current.save, autosaveIn(now - t.since, heavy));
      // Not put off by further typing, so writing without a pause is kept too.
      t.keep ??= window.setTimeout(
        () => {
          t.keep = undefined;
          latest.current.keep();
        },
        heavy ? KEEP_AFTER_MS.heavy : KEEP_AFTER_MS.light,
      );
    },
  });

  useEffect(() => {
    const { touched } = actions.current;
    editor?.on('update', touched);
    return () => {
      editor?.off('update', touched);
    };
  }, [editor]);

  const { title, practices, offline } = state;
  useEffect(() => {
    if (latest.current.dirty) actions.current.touched();
  }, [title, practices]);

  useEffect(() => {
    if (!offline) return;
    const timer = window.setTimeout(actions.current.save, RETRY_MS);
    return () => window.clearTimeout(timer);
  }, [offline]);

  useEffect(() => {
    const { save } = actions.current;
    const t = timers.current;
    const onHide = () => {
      if (document.visibilityState !== 'hidden' || !latest.current.dirty) return;
      latest.current.keep();
      save();
    };
    const onUnload = (event: BeforeUnloadEvent) => {
      if (latest.current.dirty) event.preventDefault();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('online', save);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.clearTimeout(t.save);
      window.clearTimeout(t.keep);
      // A second mount (React's strict mode in development) starts afresh.
      timers.current = {};
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('online', save);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, []);
}
