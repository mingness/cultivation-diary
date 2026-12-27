/**
 * Who reads an entry written in a class or Everyone (D43, D53; ARCHITECTURE.md §8.18): always that class, so there is no choice to
 * make, only Post to class (the first 提交, which also shares it) and, once posted, Take back to a draft until
 * someone else comments. If a class admin stops sharing it, it says so: the author's next published change
 * posts it again. It sits where the who-can-read choice sits for Diary entries: in the editor only.
 */
import { useState } from 'react';
import { useWithdraw } from '../../api/diary.js';
import { Button } from '../../components/Button.js';
import { ConfirmDialog } from '../../components/Dialog.js';
import { useToast } from '../../components/Toast.js';
import { useT, type MessageKey } from '../../i18n/index.js';
import styles from './AudienceControl.module.css';

type Confirming = 'post' | 'takeBack' | null;

export function ClassPostControl({
  documentId,
  place,
  sent,
  unsharedByLeader,
  hasComments,
  canSend,
  send,
}: {
  /** Null for a new entry not saved yet; `send` saves it first. */
  documentId: string | null;
  /** The class it's for, as a phrase (`usePlaceNames`): "your class", "Sunday class". */
  place: string;
  /** Posted (submitted at least once). */
  sent: boolean;
  /** A class admin stopped sharing it, and it hasn't changed since. */
  unsharedByLeader: boolean;
  /** Someone else has sent a comment, so it can't be taken back. */
  hasComments: boolean;
  /** Whether the writing can be posted now (e.g. within the length limit). */
  canSend: boolean;
  /** The first 提交 of the writing as it stands; resolves to the entry's ID, or null if it didn't go. */
  send: () => Promise<string | null>;
}) {
  const t = useT();
  const toast = useToast();
  const withdraw = useWithdraw(documentId ?? '');
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [posting, setPosting] = useState(false);
  const busy = posting || withdraw.isPending;

  const status: MessageKey = !sent
    ? 'post.unposted'
    : unsharedByLeader
      ? 'post.unshared'
      : 'post.posted';

  async function confirm() {
    const what = confirming;
    setConfirming(null);
    if (what === 'post') {
      setPosting(true);
      await send();
      setPosting(false);
    } else if (what === 'takeBack') {
      withdraw.mutate(undefined, {
        onSuccess: () => toast.show(t('post.takenBack')),
        onError: toast.showError,
      });
    }
  }

  const dialog = {
    post: { title: 'post.confirmTitle', body: 'post.confirmBody', ok: 'post.button' },
    takeBack: { title: 'post.takeBackTitle', body: 'post.takeBackBody', ok: 'post.takeBack' },
  } as const;
  const open = confirming ? dialog[confirming] : null;

  return (
    <>
      <section className={styles.group} aria-labelledby="class-post-heading">
        <h2 id="class-post-heading" className={styles.legend}>
          {t('audience.label')}
        </h2>
        <p>{t(status, { place })}</p>
        <div className={styles.options}>
          {!sent ? (
            <Button
              variant="primary"
              disabled={!canSend || busy}
              onClick={() => setConfirming('post')}
            >
              {t('post.button', { place })}
            </Button>
          ) : (
            <Button
              variant="quiet"
              disabled={hasComments || busy || !documentId}
              onClick={() => setConfirming('takeBack')}
            >
              {t('post.takeBack')}
            </Button>
          )}
        </div>
        {sent && hasComments && <p className={styles.hints}>{t('post.takeBackLocked')}</p>}
      </section>
      <ConfirmDialog
        open={open !== null}
        title={open ? t(open.title, { place }) : ''}
        onCancel={() => setConfirming(null)}
        actions={
          <>
            <Button onClick={() => setConfirming(null)}>{t('common.cancel')}</Button>
            <Button variant="primary" onClick={() => void confirm()}>
              {open ? t(open.ok, { place }) : ''}
            </Button>
          </>
        }
      >
        {open && <p>{t(open.body, { place })}</p>}
      </ConfirmDialog>
    </>
  );
}
