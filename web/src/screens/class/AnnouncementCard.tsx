/**
 * One announcement in full in the 課堂 feed (FRONTEND.md §4.9): chips, title, the leader and the time, the
 * body, translate, then the replies. The author edits it; any leader may delete it. Fetching it records the
 * read, so it is only fetched when it comes near the screen (see `WhenNear`).
 */
import { Link } from 'react-router';
import { isClassAdmin, type AnnouncementView } from '@diary/shared';
import { useAnnouncement, useDeleteAnnouncement } from '../../api/announcements.js';
import { ApiError } from '../../api/client.js';
import { useMe } from '../../api/session.js';
import { buttonClass } from '../../components/Button.js';
import { Chip } from '../../components/Chip.js';
import { PersonName } from '../../components/PersonName.js';
import { ConfirmButton } from '../../components/ConfirmButton.js';
import { Icon } from '../../components/Icon.js';
import { Notice } from '../../components/Notice.js';
import { ErrorState, LoadingState } from '../../components/States.js';
import { useToast } from '../../components/Toast.js';
import { useI18n } from '../../i18n/index.js';
import { formatDateTime, formatDiaryDate, formatTime } from '../../lib/dates.js';
import { CommentChip } from '../diary/chips.js';
import { RichContent } from '../diary/RichContent.js';
import { TranslateBlock } from '../diary/TranslateBlock.js';
import articleStyles from '../diary/EntryArticle.module.css';
import styles from './class.module.css';
import { homeworkPath, respondPath } from './paths.js';
import { ReplyThread } from './ReplyThread.js';

export function AnnouncementCard({
  id,
  unread,
  level,
}: {
  id: string;
  /** From the list, fetched before this read: new to the reader until the list is next loaded. */
  unread: boolean;
  level: 2 | 3;
}) {
  const query = useAnnouncement(id);
  if (query.isPending) return <LoadingState />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <AnnouncementArticle announcement={query.data} unread={unread} level={level} />;
}

/** The announcement editor's address (`new` for a new one). */
export function editPath(id: string): string {
  return `/class/announcements/${id}/edit`;
}

function AnnouncementArticle({
  announcement: a,
  unread,
  level,
}: {
  announcement: AnnouncementView;
  unread: boolean;
  level: 2 | 3;
}) {
  const { t, tError, lang } = useI18n();
  const me = useMe();
  const toast = useToast();
  const remove = useDeleteAnnouncement();
  const Title = `h${level}` as const;
  const deleteError = remove.error instanceof ApiError ? remove.error : null;

  return (
    <article className={articleStyles.article}>
      <div className={articleStyles.titleRow}>
        <Title className={articleStyles.titleSmall}>{a.title || t('entry.untitled')}</Title>
        {isClassAdmin(me.role) && (
          <div className={articleStyles.meta}>
            {a.mine && (
              <Link to={editPath(a.id)} className={buttonClass('quiet', { small: true })}>
                <Icon name="pen" />
                {t('entry.edit')}
              </Link>
            )}
            <ConfirmButton
              small
              label={t('announcement.delete')}
              title={t('announcement.deleteTitle')}
              body={t('announcement.deleteBody')}
              disabled={remove.isPending}
              onConfirm={() =>
                remove.mutate(a.id, { onSuccess: () => toast.show(t('announcement.deleted')) })
              }
            />
          </div>
        )}
      </div>
      <div className={articleStyles.meta}>
        <Chip tone="primary" strong>
          {t(a.kind === 'homework' ? 'homework.chip' : 'announcement.chip')}
        </Chip>
        {a.dueOn && <span>{t('homework.due', { date: formatDiaryDate(a.dueOn, lang) })}</span>}
        {a.pinned && <Chip>{t('class.pinned')}</Chip>}
        {unread && (
          <Chip tone="blue" strong>
            {t('entry.newComment')}
          </Chip>
        )}
        <PersonName former={a.authorFormer}>
          {a.authorName && !a.authorFormer
            ? t(a.authorTa ? 'entry.ta' : 'entry.leader', { name: a.authorName })
            : (a.authorName ?? '')}
        </PersonName>
        {a.publishedAt && <span>{formatDateTime(a.publishedAt, lang)}</span>}
        {a.editedAt && (
          <span>{t('announcement.edited', { time: formatTime(a.editedAt, lang) })}</span>
        )}
        {a.seenBy && (
          <span>{t('announcement.seen', { read: a.seenBy.read, of: a.seenBy.of })}</span>
        )}
      </div>
      {deleteError && (
        <Notice kind="error" requestId={deleteError.requestId}>
          {tError(deleteError.code)}
        </Notice>
      )}
      {a.body && (
        <>
          <div className={articleStyles.body}>
            <RichContent html={a.body} />
          </div>
          <TranslateBlock source={{ announcementId: a.id }} />
        </>
      )}
      {a.kind === 'homework' && <HomeworkActions announcement={a} />}
      <ReplyThread announcement={a} level={level === 2 ? 3 : 4} />
    </article>
  );
}

const MINE = {
  draft: 'homework.mineDraft',
  sent: 'homework.mineSent',
  reviewed: 'homework.mineReviewed',
} as const;

/**
 * A homework prompt's actions (D41): the reader's own response (never anyone else's) with Respond, Continue
 * or a link to it, and the responses the class shared. The prompt's author doesn't answer their own.
 */
function HomeworkActions({ announcement: a }: { announcement: AnnouncementView }) {
  const { t } = useI18n();
  const mine = a.myResponse;
  return (
    <div className={styles.homework}>
      {!a.mine &&
        (mine === null ? (
          <Link to={respondPath(a.id)} className={buttonClass('primary', { small: true })}>
            <Icon name="pen" />
            {t('homework.respond')}
          </Link>
        ) : (
          <p className={styles.homeworkStatus}>
            <span>{t(MINE[mine.state])}</span>
            {mine.state !== 'draft' && (
              <CommentChip count={mine.commentCount} unseen={mine.hasUnseenComment} />
            )}
            <Link
              to={`/diary/${mine.documentId}/edit`}
              className={buttonClass('quiet', { small: true })}
            >
              {t(mine.state === 'draft' ? 'homework.continue' : 'homework.openMine')}
            </Link>
          </p>
        ))}
      {a.sharedResponses > 0 && (
        <Link to={homeworkPath(a.id)}>{t('homework.shared', { n: a.sharedResponses })}</Link>
      )}
    </div>
  );
}
