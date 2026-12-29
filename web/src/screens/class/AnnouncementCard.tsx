/**
 * One announcement in the 課堂 feed, folding to its title and who posted it when (FRONTEND.md §4.9): its kind (Announcement or
 * Homework) and title, the due date, the leader and the time, the description in the interface face (instructions, not a diary
 * entry), translate, then the questions or replies, folded away. The author edits it; any leader may delete it. Fetching it records the
 * read, so it is only fetched when it comes near the screen (see `WhenNear`).
 */
import { useId, useState } from 'react';
import { Link } from 'react-router';
import type { AnnouncementSummary, AnnouncementView } from '@diary/shared';
import { useAnnouncement, useDeleteAnnouncement } from '../../api/announcements.js';
import { ApiError } from '../../api/client.js';
import { useClasses } from '../../api/session.js';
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
import { foldVersion, isFolded, saveFolded } from '../../lib/foldedAnnouncements.js';
import { RichContent } from '../diary/RichContent.js';
import { TranslateBlock } from '../diary/TranslateBlock.js';
import articleStyles from '../diary/EntryArticle.module.css';
import styles from './class.module.css';
import { announcementEditPath, classWritePath, homeworkPath, respondPath } from './paths.js';
import { useRuns } from './places.js';
import { ReplyThread } from './ReplyThread.js';

/** An announcement on its own page (homework): always open, all of it from one fetch. */
export function AnnouncementCard({ id, level }: { id: string; level: 2 | 3 }) {
  const query = useAnnouncement(id);
  if (query.isPending) return <LoadingState />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return (
    <article className={articleStyles.article}>
      <AnnouncementHeader announcement={query.data} level={level} />
      <AnnouncementDetails announcement={query.data} level={level} onPromptPage />
    </article>
  );
}

/**
 * An announcement in the feed: its title folds away all but who posted it, when and the due date, and this
 * device remembers it. A folded one isn't fetched, so new replies in it stay unread (New shows beside its
 * title) until it is opened.
 */
export function FoldableAnnouncement({
  announcement: a,
  level,
}: {
  /** From the list, fetched before this read: `unread` is new to the reader until the list is next loaded. */
  announcement: AnnouncementSummary;
  level: 2 | 3;
}) {
  const detailsId = useId();
  const version = foldVersion(a);
  const [fold, setFold] = useState(() => ({ version, folded: isFolded(a) }));
  // An edit since makes it a different version, which opens.
  const folded = fold.folded && fold.version === version;
  const [opened, setOpened] = useState(!folded);
  if (!folded && !opened) setOpened(true);

  function toggle() {
    setFold({ version, folded: !folded });
    saveFolded(a, !folded);
  }

  return (
    <article className={articleStyles.article}>
      <div className={styles.foldHeader}>
        <AnnouncementHeader
          announcement={a}
          level={level}
          // Stays while it is first read, so opening it moves nothing; gone once folded again.
          fold={{ folded, detailsId, isNew: a.unread && !(opened && folded), onToggle: toggle }}
        />
      </div>
      {/* Hidden rather than removed once opened: folding must not lose a reply being typed. */}
      <div id={detailsId} hidden={folded}>
        {opened && <FetchedDetails id={a.id} level={level} folded={folded} />}
      </div>
    </article>
  );
}

function FetchedDetails({
  id,
  level,
  folded,
}: {
  id: string;
  level: 2 | 3;
  /** Not fetched again while folded: that would mark replies read that nobody saw. */
  folded: boolean;
}) {
  const query = useAnnouncement(id, !folded);
  if (query.isPending) return <LoadingState />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return (
    <div className={articleStyles.article}>
      <AnnouncementDetails announcement={query.data} level={level} onPromptPage={false} />
    </div>
  );
}

interface Fold {
  folded: boolean;
  detailsId: string;
  /** Something in it is unread, or was when it was opened. */
  isNew: boolean;
  onToggle: () => void;
}

/**
 * The kind, the title and the line of facts, which stay when it is folded, and a class admin's Edit and Delete,
 * which don't: they come last, so opening it moves nothing above them.
 */
function AnnouncementHeader({
  announcement: a,
  level,
  fold,
}: {
  announcement: AnnouncementSummary;
  level: 2 | 3;
  /** Left out where it can't be folded. */
  fold?: Fold;
}) {
  const { t, tError } = useI18n();
  const admin = useRuns(a.classId);
  const toast = useToast();
  const remove = useDeleteAnnouncement();
  const Title = `h${level}` as const;
  const title = a.title || t('entry.untitled');
  const kind = (
    <Chip tone="primary" strong>
      {t(a.kind === 'homework' ? 'homework.chip' : 'announcement.chip')}
    </Chip>
  );
  const deleteError = remove.error instanceof ApiError ? remove.error : null;

  return (
    <>
      {fold ? (
        <Title className={styles.announcementTitle}>
          <button
            type="button"
            className={styles.foldButton}
            aria-expanded={!fold.folded}
            aria-controls={fold.detailsId}
            onClick={fold.onToggle}
          >
            <span className={styles.chevron}>
              <Icon name="forward" size="1em" />
            </span>
            <span className={styles.kindTitle}>
              {kind}
              {fold.isNew && (
                <Chip tone="blue" strong>
                  {t('entry.newComment')}
                </Chip>
              )}
              <span>{title}</span>
            </span>
          </button>
        </Title>
      ) : (
        <div className={styles.kindTitle}>
          {kind}
          <Title className={styles.announcementTitle}>{title}</Title>
        </div>
      )}
      <div className={fold && styles.foldMeta}>
        <AnnouncementMeta announcement={a} folded={fold?.folded ?? false} />
      </div>
      {admin && !fold?.folded && (
        <div className={`${articleStyles.meta} ${fold ? styles.foldMeta : ''}`}>
          {a.mine && (
            <Link to={announcementEditPath(a.id)} className={buttonClass('quiet', { small: true })}>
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
      {deleteError && (
        <Notice kind="error" requestId={deleteError.requestId}>
          {tError(deleteError.code)}
        </Notice>
      )}
    </>
  );
}

/** When it is due, who posted it and when; also when it was edited and how many have seen it, unless folded. */
function AnnouncementMeta({
  announcement: a,
  folded = false,
}: {
  announcement: AnnouncementSummary;
  folded?: boolean;
}) {
  const { t, lang } = useI18n();
  return (
    <div className={articleStyles.meta}>
      {a.dueOn && <span>{t('homework.due', { date: formatDiaryDate(a.dueOn, lang) })}</span>}
      {a.pinned && <Chip>{t('class.pinned')}</Chip>}
      <PersonName former={a.authorFormer}>
        {a.authorName && !a.authorFormer
          ? t(a.authorTa ? 'entry.ta' : 'entry.leader', { name: a.authorName })
          : (a.authorName ?? '')}
      </PersonName>
      {a.publishedAt && <span>{formatDateTime(a.publishedAt, lang)}</span>}
      {!folded && a.editedAt && (
        <span>{t('announcement.edited', { time: formatTime(a.editedAt, lang) })}</span>
      )}
      {!folded && a.seenBy && (
        <span>{t('announcement.seen', { read: a.seenBy.read, of: a.seenBy.of })}</span>
      )}
    </div>
  );
}

/** Everything under the title and its line of facts. */
function AnnouncementDetails({
  announcement: a,
  level,
  onPromptPage,
}: {
  announcement: AnnouncementView;
  level: 2 | 3;
  /** On the homework's own page, which shows my response and the others' below it instead of links. */
  onPromptPage: boolean;
}) {
  return (
    <>
      {a.body && (
        <>
          <div className={styles.description}>
            <RichContent html={a.body} plain />
          </div>
          <TranslateBlock source={{ announcementId: a.id }} />
        </>
      )}
      {a.kind === 'homework' && !onPromptPage && <HomeworkActions announcement={a} />}
      <ReplyThread announcement={a} level={level === 2 ? 3 : 4} />
    </>
  );
}

/** Who can read my response, said with it: a private answer is an answer, not a draft. */
export const MINE = {
  me: 'homework.mine.me',
  admins: 'homework.mine.admins',
  class: 'homework.mine.class',
} as const;

/**
 * A homework prompt's actions (D41): the reader's own response (never anyone else's) with Respond or Edit,
 * and the responses the class shared. The prompt's author doesn't answer their own.
 */
function HomeworkActions({ announcement: a }: { announcement: AnnouncementView }) {
  const { t } = useI18n();
  const mine = a.myResponse;
  const archived = useClasses().some((c) => c.id === a.classId && c.archived);
  return (
    <div className={styles.homework}>
      {!a.mine &&
        (mine === null ? (
          archived ? null : (
            <Link to={respondPath(a.id)} className={buttonClass('primary', { small: true })}>
              <Icon name="pen" />
              {t('homework.respond')}
            </Link>
          )
        ) : (
          <p className={styles.homeworkStatus}>
            <span>{t(MINE[mine.audience])}</span>
            <Link
              to={classWritePath(mine.documentId)}
              className={buttonClass('quiet', { small: true })}
            >
              <Icon name="pen" />
              {t('entry.edit')}
            </Link>
          </p>
        ))}
      {a.sharedResponses > 0 && (
        <Link to={homeworkPath(a.id)}>{t('homework.shared', { n: a.sharedResponses })}</Link>
      )}
    </div>
  );
}
