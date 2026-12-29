/**
 * Sends diary entries saved without a connection (D60) once there is one, from whatever screen is open. An entry
 * open in the editor is left to the editor. If the server has something newer, nothing is replaced: a banner
 * leads to the entry, where the writer chooses.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router';
import { uploadQueued, writingPath } from '../api/uploadQueue.js';
import { useMe } from '../api/session.js';
import { useT } from '../i18n/index.js';
import {
  copiesOf,
  forgetOld,
  isHeld,
  onCopiesChanged,
  type DeviceCopy,
} from '../lib/deviceCopy.js';
import { Button } from './Button.js';
import { useToast } from './Toast.js';
import styles from './Banners.module.css';

/** For a server that can't be reached although the device says it is online. */
const RETRY_MS = 30_000;

export function UploadQueue() {
  const t = useT();
  const userId = useMe().id;
  const toast = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [waiting, setWaiting] = useState<DeviceCopy | null>(null);
  const running = useRef(false);
  const again = useRef(false);
  const retry = useRef<number | undefined>(undefined);

  const latest = useRef({ toast, t });
  const rerun = useRef<() => void>(() => undefined);
  useEffect(() => {
    latest.current = { toast, t };
  });

  const run = useCallback(async () => {
    again.current = true;
    if (running.current) return;
    running.current = true;
    while (again.current) {
      again.current = false;
      const copies = await copiesOf(userId);
      setWaiting(copies.find((c) => c.needsWriter) ?? null);
      window.clearTimeout(retry.current);
      for (const copy of copies) {
        if (!copy.queued || isHeld(copy.key)) continue;
        const result = navigator.onLine ? await uploadQueued(queryClient, copy) : 'offline';
        if (result === 'saved') {
          latest.current.toast.show(latest.current.t('queue.saved'));
        }
        if (result === 'offline') {
          retry.current = window.setTimeout(() => rerun.current(), RETRY_MS);
          break;
        }
      }
    }
    running.current = false;
  }, [userId, queryClient]);

  useEffect(() => {
    void forgetOld().then(run);
    const go = () => void run();
    rerun.current = go;
    window.addEventListener('online', go);
    const unsubscribe = onCopiesChanged(go);
    return () => {
      window.clearTimeout(retry.current);
      window.removeEventListener('online', go);
      unsubscribe();
    };
  }, [run]);

  const path = waiting && writingPath(waiting);
  if (!path || path.split('?')[0] === pathname) return null;
  return (
    <div className={`${styles.banner} ${styles.offline}`} role="status">
      <span>{t('queue.needsYou')}</span>
      <Button small variant="primary" onClick={() => void navigate(path)}>
        {t('queue.open')}
      </Button>
    </div>
  );
}
