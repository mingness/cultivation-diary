/**
 * One entry in full, as the reader may see it (spec §6.1, FRONTEND.md §4.4, §4.7), used wherever an entry is
 * read: full screen, in the leader's reading pane, and in the continuous reading feed.
 *
 * - The owner (context `own`): their newest writing, 編輯, chips saying who can read it, and their comments.
 *   Who can read it is changed only in the editor (編輯), so the choice and the chips never show together.
 * - A leader in review: the submitted version, sharing decisions, the other leaders' comments and the comment
 *   editor for their own. Elsewhere (開放日記) the entry is read-only and their own comment is listed with the
 *   others. A leader's own entry seen in review gets the review treatment.
 * - Anyone else, for an open entry: the submitted version and its submitted comments.
 *
 * A leader's entry is framed and tinted in the leader's own colour, which also marks their name (D36); the
 * reader's own entry, met outside 我的日記, is framed in the primary colour and marked 我的, so both stand out
 * from the class's.
 *
 * A homework response has no title of its own (it carries its prompt's): elsewhere its heading is the link to
 * the homework. On the homework's page (`underPrompt`) it is compact: no frame, one line with the author's name
 * as its heading (or My response for mine, with who can read it) and the date, and others' writing cut to a few
 * lines.
 */
import { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { isClassAdmin, shownName, type EntryView } from '@diary/shared';
import { refreshAfterRead } from '../../api/leader.js';
import { useSession } from '../../api/session.js';
import { buttonClass } from '../../components/Button.js';
import { Avatar } from '../../components/Avatar.js';
import { Chip } from '../../components/Chip.js';
import { PersonName } from '../../components/PersonName.js';
import { Icon } from '../../components/Icon.js';
import { useI18n, useT } from '../../i18n/index.js';
import { formatDateTime } from '../../lib/dates.js';
import { leaderStyle } from '../../lib/leaders.js';
import { StopSharing } from '../review/StopSharing.js';
import { CommentEditor } from '../review/CommentEditor.js';
import { VoiceNoteList } from './AudioPlayer.js';
import { AudienceChips } from './chips.js';
import { Clamped } from './Clamped.js';
import { editEntryPath, FROM_PROMPT, homeworkPath } from '../class/paths.js';
import { useRuns } from '../class/places.js';
import { CommentList, UnpublishButton } from './CommentList.js';
import { OwnerComments } from './OwnerComments.js';
import { PracticeList } from './Practices.js';
import { RichContent } from './RichContent.js';
import { TranslateBlock } from './TranslateBlock.js';
import styles from './EntryArticle.module.css';

export function EntryArticle({
  entry,
  context,
  level,
  underPrompt = false,
}: {
  entry: EntryView;
  /**
   * `own`: the owner's diary (編輯, sharing, state). `review`: the leader's review (decisions, my comment).
   * `read`: 開放日記, just for reading: text, author, translation and comments, nothing to change.
   */
  context: 'own' | 'review' | 'read';
  /** The title's heading level: 1 full screen, 2 in a pane, 3 in a feed under a list heading. */
  level: 1 | 2 | 3;
  /** A homework response listed on its homework's page: compact, see above. */
  underPrompt?: boolean;
}) {
  const { t, lang } = useI18n();
  const queryClient = useQueryClient();
  const { data: session } = useSession();

  // Opening the entry marked its new comments seen on the server; the list's markers must follow.
  const hadNew = entry.view === 'owner' && entry.comments.some((c) => c.isNew);
  useEffect(() => {
    if (hadNew) void queryClient.invalidateQueries({ queryKey: ['documents', 'mine'] });
  }, [hadNew, queryClient]);
  // A leader's read is recorded by the server: their 未讀 count and 未讀 marks follow.
  const leaderRead = entry.view === 'leader';
  useEffect(() => {
    if (leaderRead) refreshAfterRead(queryClient);
  }, [leaderRead, entry.id, queryClient]);

  // Class admins may unpublish comments, where the entry is theirs to run (D53): one shared with a class I don't
  // run is only for me to read. My own entry shares its class; until it is shared, any class admin's own is.
  const runsItsClass = useRuns(entry.view === 'owner' ? entry.classId : null);
  const mayUnpublish =
    entry.view === 'leader'
      ? entry.access === 'private' || entry.canUnshare
      : entry.view === 'owner' &&
        session?.status === 'ready' &&
        isClassAdmin(session.me.highestRole) &&
        (entry.classId === null || runsItsClass);

  const location = useLocation();
  const ownView = entry.view === 'owner' && context === 'own' ? entry : null;
  const shown =
    entry.view !== 'owner'
      ? { title: entry.title, body: entry.body, practices: entry.practices }
      : ownView
        ? (entry.draft ?? entry.submitted ?? { title: '', body: '', practices: [] })
        : // Leaders review, and 開放日記 shows, what was submitted, the reader's own entries included.
          {
            title: entry.submitted?.title ?? '',
            body: entry.submitted?.body ?? '',
            practices: entry.submitted?.practices ?? [],
          };
  // Voice notes follow the text (D35): the owner's diary shows the newest, with 待更新 on notes kept since the
  // last 更新; everywhere else shows what was submitted.
  const notes =
    entry.view !== 'owner'
      ? entry.audio
      : ownView
        ? entry.audio.filter((n) => n.pending !== 'remove')
        : entry.audio.filter((n) => n.pending !== 'add').map((n) => ({ ...n, pending: null }));
  // Not a reader's view: the sharing state is known.
  const withMine = entry.view === 'reader' ? null : entry;
  const reviewing = context === 'review' && entry.view !== 'reader';
  const myName =
    session?.status === 'ready' ? shownName(session.me.profile, session.me.username) : null;
  const myColour = session?.status === 'ready' ? session.me.leaderColour : null;
  const iAmTa = session?.status === 'ready' && session.me.highestRole === 'TA';
  /** A class admin's name as the class reads it: "Leader …" or, for a TA (D41), "TA …". */
  const adminName = (name: string, ta: boolean) => t(ta ? 'entry.ta' : 'entry.leader', { name });
  // When it was first posted (or, until then, started), in the reader's current time zone, like announcements.
  const when = formatDateTime(
    entry.view === 'owner' ? (entry.postedAt ?? entry.createdAt) : entry.postedAt,
    lang,
  );
  const Title = `h${level}` as const;
  const commentLevel = (level + 1) as 2 | 3 | 4;

  // The reader's own entry shows their colour too, as the class sees it.
  const authorColour = entry.view !== 'owner' ? entry.author.leaderColour : myColour;
  const mineElsewhere = entry.view === 'owner' && context !== 'own';
  const framed = !underPrompt && (authorColour !== null || mineElsewhere);
  const authorName =
    entry.view !== 'owner' ? (
      authorColour !== null ? (
        <span className={styles.leaderName}>
          {adminName(entry.author.name || entry.author.username, entry.author.ta)}
        </span>
      ) : (
        <PersonName former={entry.author.former}>
          {entry.author.name || entry.author.username}
        </PersonName>
      )
    ) : authorColour !== null ? (
      <span className={styles.leaderName}>{adminName(myName ?? '', iAmTa)}</span>
    ) : (
      <span>{myName}</span>
    );
  // Whose writing it is, at a glance in a mixed feed: their photo, or their initials without one.
  const avatar =
    entry.view !== 'owner' ? (
      <Avatar
        size="sm"
        name={entry.author.name || entry.author.username}
        photo={entry.author.hasPhoto ? `/api/people/${entry.author.id}/photo` : null}
      />
    ) : (
      <Avatar
        size="sm"
        name={myName ?? ''}
        photo={session?.status === 'ready' ? session.me.profile.photo : null}
      />
    );
  const byline = (
    <span className={styles.byline}>
      {avatar}
      {authorName}
    </span>
  );
  const showsAuthor = entry.view !== 'owner' || context === 'read';
  const body = shown.body ? <RichContent html={shown.body} /> : t('entry.empty');

  return (
    <article
      className={[
        styles.article,
        underPrompt && styles.compact,
        framed && authorColour !== null && styles.leaderEntry,
        framed && mineElsewhere && styles.ownEntry,
      ]
        .filter(Boolean)
        .join(' ')}
      style={leaderStyle(authorColour)}
      // Lets the feed's card step aside, so the frame is the card rather than a box inside it.
      data-framed={framed || undefined}
    >
      {underPrompt ? (
        // Who wrote it and when; my own (under the page's My response heading) says who can read it instead.
        <div className={styles.header}>
          <Title className={styles.authorHeading}>
            {ownView ? t('homework.mineTitle') : byline}
          </Title>
          <span className={styles.date}>{when}</span>
          {ownView && <HomeworkAudience entry={ownView} />}
        </div>
      ) : (
        <>
          {/* Who wrote it first, with their avatar, so a mixed feed says whose each entry is. */}
          {showsAuthor && byline}
          {/* One line, wrapping when it must: title, who can read it, the date at the right. */}
          <div className={styles.header}>
            <Title className={level === 1 ? styles.title : styles.titleSmall}>
              {entry.homework ? (
                <Link to={homeworkPath(entry.homework.id)} className={styles.homework}>
                  {t('homework.answering', { title: entry.homework.title || t('entry.untitled') })}
                </Link>
              ) : (
                shown.title || t('entry.untitled')
              )}
            </Title>
            {mineElsewhere && <Chip tone="primary">{t('entry.mine')}</Chip>}
            {/* For reading, the comments speak for themselves and everything shown is open. */}
            {context !== 'read' && withMine && (
              <AudienceChips
                state={ownView?.state ?? 'submitted'}
                access={withMine.access}
                classId={withMine.classId}
                labelled
              />
            )}
            {/* A leader's own entry has the author's share box below instead. */}
            {reviewing && entry.view === 'leader' && entry.canUnshare && (
              <StopSharing documentId={entry.id} />
            )}
            <span className={`${styles.date} ${styles.dateEnd}`}>{when}</span>
          </div>
        </>
      )}
      <PracticeList practices={shown.practices} />
      {/* A quiet line, not a box: the entry itself should be the most visible thing here. Who can read it is
          in the header; there is no separate note for a draft. */}
      {ownView?.submitted && ownView.draft && (
        <p className={styles.note}>{t('entry.pendingNote')}</p>
      )}
      {underPrompt ? (
        <div className={styles.bodyPlain}>{ownView ? body : <Clamped>{body}</Clamped>}</div>
      ) : (
        <div className={styles.body}>{body}</div>
      )}
      <VoiceNoteList documentId={entry.id} notes={notes} />
      {/* Edit where the writing ends, at the left of translate's row (translate stays right), not by the title. */}
      <TranslateBlock
        source={{ documentId: entry.id }}
        before={
          ownView && (
            <Link
              to={editEntryPath(entry.id, location.pathname)}
              state={underPrompt ? FROM_PROMPT : undefined}
              className={buttonClass('quiet', { small: true })}
            >
              <Icon name="pen" />
              {t('entry.edit')}
            </Link>
          )
        }
      />
      {/* Everyone who reads a sent entry may comment once (D44), wherever they read it; its author any number.
          A homework response takes none (D48). */}
      {entry.homework ? null : entry.view === 'owner' ? (
        <OwnerComments
          entry={entry}
          editable={context === 'own'}
          admin={mayUnpublish}
          level={commentLevel}
        />
      ) : (
        <>
          <CommentList
            comments={entry.comments}
            level={commentLevel}
            {...(mayUnpublish
              ? {
                  actions: (c: { id: string }) => (
                    <UnpublishButton documentId={entry.id} commentId={c.id} />
                  ),
                }
              : {})}
          />
          <CommentEditor key={entry.id} documentId={entry.id} saved={entry.myComment} />
        </>
      )}
    </article>
  );
}

/** Who can read my homework response, in the homework's own words (leaders and TAs, D41). */
function HomeworkAudience({ entry }: { entry: Extract<EntryView, { view: 'owner' }> }) {
  const t = useT();
  if (entry.state === 'draft') return <Chip tone="amber">{t('audience.me')}</Chip>;
  return (
    <>
      {entry.access === 'private' ? (
        <Chip>{t('audience.homeworkAdmins')}</Chip>
      ) : (
        <Chip tone="green">{t('audience.homeworkClass')}</Chip>
      )}
      {entry.state === 'submitted_with_draft' && <Chip tone="primary">{t('chip.pending')}</Chip>}
    </>
  );
}
