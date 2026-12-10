/**
 * Submitted comments under an entry (spec §5.4, §6.1, D44): a "2 comments" line that folds them away (open while
 * one is new), then one card per comment in the order sent, its translate button on the name and date line so a
 * card stays short. A leader's card is in that leader's own colour (D36), so readers tell the leaders apart at a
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
import { useTranslation } from './TranslateBlock.js';
import styles from './CommentList.module.css';

export type ListedComment = SubmittedComment & { isNew?: boolean };

export function CommentList({
  comments,
  actions,
  level,
}: {
  comments: readonly ListedComment[];
  actions?: (comment: ListedComment) => ReactNode;
  /** The "2 comments" heading's level: one below the entry's title. */
  level: 2 | 3 | 4;
}) {
  const { t } = useI18n();
  const hasNew = comments.some((c) => c.isNew);
  const [open, setOpen] = useState(hasNew);
  if (comments.length === 0) return null;
  const Heading = `h${level}` as const;
  /** A leader as "Leader …", a TA as "TA …" (D41), anyone else, and a deleted account, by name. */
  const writer = (comment: ListedComment) => {
    if (!comment.authorName || comment.authorFormer) return comment.authorName ?? '';
    if (comment.authorColour !== null) return t('entry.leader', { name: comment.authorName });
    if (comment.authorTa) return t('entry.ta', { name: comment.authorName });
    return comment.authorName;
  };
  return (
    // A plain block, not a landmark: a feed has many entries, each with its own comments.
    <details
      className={styles.fold}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className={styles.summary}>
        <Heading className={styles.label}>
          {t(comments.length === 1 ? 'chip.comment' : 'chip.comments', { n: comments.length })}
        </Heading>
        {hasNew && (
          <Chip tone="blue" strong>
            {t('chip.newComment')}
          </Chip>
        )}
      </summary>
      <ul className={styles.list}>
        {comments.map((comment) => (
          <CommentCard
            key={comment.id}
            comment={comment}
            writer={writer(comment)}
            actions={actions}
          />
        ))}
      </ul>
    </details>
  );
}

function CommentCard({
  comment,
  writer,
  actions,
}: {
  comment: ListedComment;
  writer: string;
  actions: ((comment: ListedComment) => ReactNode) | undefined;
}) {
  const { t, lang } = useI18n();
  const translation = useTranslation({ commentId: comment.id });
  return (
    <li className={styles.card} style={leaderStyle(comment.authorColour)}>
      <div className={styles.meta}>
        <PersonName former={comment.authorFormer} className={styles.author}>
          {writer}
        </PersonName>
        {comment.byOwner && <Chip tone="primary">{t('comment.byAuthor')}</Chip>}
        <span>{formatDateTime(comment.submittedAt, lang)}</span>
        {comment.isNew && (
          <Chip tone="blue" strong>
            {t('entry.newComment')}
          </Chip>
        )}
        <span className={styles.translate}>{translation.button}</span>
      </div>
      <RichContent html={comment.body} />
      {translation.result}
      {actions?.(comment)}
    </li>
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
