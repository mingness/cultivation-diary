/**
 * Submitted comments under an entry (spec §5.4, §6.1, D44): the `Comment:` label, then one card per comment in
 * the order sent. A leader's card is in that leader's own colour (D36), so readers tell the leaders apart at a
 * glance; classmates' cards are plain. The author's own comments say so. There is no reply button: comments
 * answer the writer, never each other. `actions` adds buttons to a card (Edit for my own, Unpublish for a
 * class admin).
 */
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { SubmittedComment } from '@diary/shared';
import { useUnpublishComment } from '../../api/diary.js';
import { Button } from '../../components/Button.js';
import { Chip } from '../../components/Chip.js';
import { PersonName } from '../../components/PersonName.js';
import { ConfirmDialog } from '../../components/Dialog.js';
import { useToast } from '../../components/Toast.js';
import { useI18n, useT } from '../../i18n/index.js';
import { formatDateTime } from '../../lib/dates.js';
import { leaderStyle } from '../../lib/leaders.js';
import { RichContent } from './RichContent.js';
import { TranslateBlock } from './TranslateBlock.js';
import styles from './CommentList.module.css';

export type ListedComment = SubmittedComment & { isNew?: boolean };

export function CommentList({
  comments,
  actions,
}: {
  comments: readonly ListedComment[];
  actions?: (comment: ListedComment) => ReactNode;
}) {
  const { t, lang } = useI18n();
  if (comments.length === 0) return null;
  /** A leader as "Leader …", a TA as "TA …" (D41), anyone else, and a deleted account, by name. */
  const writer = (comment: ListedComment) => {
    if (!comment.authorName || comment.authorFormer) return comment.authorName ?? '';
    if (comment.authorColour !== null) return t('entry.leader', { name: comment.authorName });
    if (comment.authorTa) return t('entry.ta', { name: comment.authorName });
    return comment.authorName;
  };
  return (
    // A plain block, not a landmark: a feed has many entries, each with its own comments.
    <div>
      <h2 className={styles.label}>{t('entry.commentLabel')}</h2>
      <ul className={styles.list}>
        {comments.map((comment) => (
          <li key={comment.id} className={styles.card} style={leaderStyle(comment.authorColour)}>
            <div className={styles.meta}>
              <PersonName former={comment.authorFormer} className={styles.author}>
                {writer(comment)}
              </PersonName>
              {comment.byOwner && <Chip tone="primary">{t('comment.byAuthor')}</Chip>}
              <span>{formatDateTime(comment.submittedAt, lang)}</span>
              {comment.isNew && (
                <Chip tone="blue" strong>
                  {t('entry.newComment')}
                </Chip>
              )}
            </div>
            <RichContent html={comment.body} />
            <TranslateBlock source={{ commentId: comment.id }} />
            {actions?.(comment)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A class admin's Unpublish on a comment card (D44): back to its writer as a draft, after a confirm. */
export function UnpublishButton({
  documentId,
  commentId,
}: {
  documentId: string;
  commentId: string;
}) {
  const t = useT();
  const toast = useToast();
  const unpublish = useUnpublishComment(documentId);
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <div className={styles.actions}>
        <Button
          small
          variant="quiet"
          disabled={unpublish.isPending}
          onClick={() => setConfirming(true)}
        >
          {t('comment.unpublish')}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        title={t('comment.unpublishTitle')}
        onCancel={() => setConfirming(false)}
        actions={
          <>
            <Button onClick={() => setConfirming(false)}>{t('common.cancel')}</Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirming(false);
                unpublish.mutate(commentId, {
                  onSuccess: () => toast.show(t('comment.unpublishDone')),
                  onError: toast.showError,
                });
              }}
            >
              {t('comment.unpublish')}
            </Button>
          </>
        }
      >
        <p>{t('comment.unpublishBody')}</p>
      </ConfirmDialog>
    </>
  );
}
