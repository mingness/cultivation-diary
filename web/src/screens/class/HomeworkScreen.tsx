/**
 * One homework prompt (D41, FRONTEND.md §4.9): the prompt with its questions, then my own response at the top
 * whoever can read it (or Respond), then the others'. Students see the responses their classmates shared; class
 * admins see who has responded (no response / responded / reviewed, and by whom) and every sent response, to
 * read (no comments on responses, D48). Opening a response reviews it. Responses here are compact: the page
 * already says which homework they answer.
 */
import { Link, useParams } from 'react-router';
import type { MyHomeworkResponse } from '@diary/shared';
import { useAnnouncement, useHomeworkResponses } from '../../api/announcements.js';
import { useEntry, useSharedResponses } from '../../api/diary.js';
import { useClasses } from '../../api/session.js';
import { buttonClass } from '../../components/Button.js';
import { Chip } from '../../components/Chip.js';
import { DetailHeader } from '../../components/DetailHeader.js';
import { Icon } from '../../components/Icon.js';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.js';
import { useI18n } from '../../i18n/index.js';
import { EntryArticle } from '../diary/EntryArticle.js';
import { WhenNear } from '../diary/EntryFeed.js';
import styles from '../diary/lists.module.css';
import { AnnouncementCard } from './AnnouncementCard.js';
import classStyles from './class.module.css';
import { classPath, FROM_PROMPT, respondPath } from './paths.js';
import { useRuns } from './places.js';

export function HomeworkScreen() {
  const { t } = useI18n();
  const { id = '' } = useParams();
  const prompt = useAnnouncement(id);
  const admin = useRuns(prompt.data?.classId);
  // The prompt's author doesn't answer their own (D41); everyone else may, TAs included.
  const mine = prompt.data?.myResponse ?? null;
  // An archived class takes no new answers (D53); one already written still shows.
  const archived = useClasses().some((c) => c.id === prompt.data?.classId && c.archived);
  const answers = prompt.data !== undefined && !prompt.data.mine && !(archived && mine === null);
  return (
    <div className={styles.page}>
      <DetailHeader fallback={prompt.data ? classPath(prompt.data.classId) : '/class'} />
      <h1 className="visually-hidden">{t('homework.chip')}</h1>
      <AnnouncementCard id={id} unread={false} level={2} onPromptPage />
      {answers && <MyResponse homeworkId={id} mine={mine} />}
      {/* Which of the two depends on my role in the prompt's class, known once it has loaded. */}
      {prompt.data &&
        (admin ? (
          <WhoResponded id={id} />
        ) : (
          <SharedResponses id={id} without={mine?.documentId ?? null} />
        ))}
    </div>
  );
}

/** My response first, whoever can read it, with Edit; or Respond while there is none. */
function MyResponse({ homeworkId, mine }: { homeworkId: string; mine: MyHomeworkResponse | null }) {
  const { t } = useI18n();
  // With a response, its own header line is the heading: My response, the date and who can read it.
  return (
    <section className={classStyles.mine} aria-label={t('homework.mineTitle')}>
      {mine === null ? (
        <>
          <h2 className={classStyles.responsesHeading}>{t('homework.mineTitle')}</h2>
          <Link
            to={respondPath(homeworkId)}
            state={FROM_PROMPT}
            className={buttonClass('primary', { small: true })}
          >
            <Icon name="pen" />
            {t('homework.respond')}
          </Link>
        </>
      ) : (
        <OwnResponse id={mine.documentId} />
      )}
    </section>
  );
}

function OwnResponse({ id }: { id: string }) {
  const query = useEntry(id);
  if (query.isPending) return <LoadingState />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <EntryArticle entry={query.data} context="own" level={2} underPrompt />;
}

/**
 * Compact responses, each fetched as it comes near the screen (a class admin's read is recorded per response
 * reached, as in the reading feed).
 */
function ResponseList({
  rows,
  context,
}: {
  rows: readonly { id: string; name: string }[];
  context: 'review' | 'read';
}) {
  return (
    <ol className={classStyles.responseList}>
      {rows.map((row) => (
        <li key={row.id} className={classStyles.response}>
          <WhenNear title={row.name} level={3} compact>
            <Response id={row.id} context={context} />
          </WhenNear>
        </li>
      ))}
    </ol>
  );
}

function Response({ id, context }: { id: string; context: 'review' | 'read' }) {
  const query = useEntry(id);
  if (query.isPending) return <LoadingState />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <EntryArticle entry={query.data} context={context} level={3} underPrompt />;
}

function SharedResponses({ id, without }: { id: string; without: string | null }) {
  const { t } = useI18n();
  const responses = useSharedResponses(id);
  // Mine is already at the top.
  const rows =
    responses.data?.documents
      .filter((d) => d.id !== without)
      .map((d) => ({ id: d.id, name: d.author.name || d.author.username })) ?? [];
  return (
    <section className={styles.page} aria-labelledby="homework-shared">
      <h2 id="homework-shared" className={classStyles.responsesHeading}>
        {t('homework.sharedTitle')}
      </h2>
      {responses.isPending ? (
        <LoadingState />
      ) : responses.isError ? (
        <ErrorState error={responses.error} onRetry={() => void responses.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title={t('homework.noShared')} />
      ) : (
        <ResponseList rows={rows} context="read" />
      )}
    </section>
  );
}

const STATE = {
  not_sent: { label: 'homework.state.notSent', tone: 'neutral' },
  sent: { label: 'homework.state.sent', tone: 'amber' },
  reviewed: { label: 'homework.reviewed', tone: 'green' },
} as const;

/** Class admins only (D41): everyone's progress, then the sent responses to read. */
function WhoResponded({ id }: { id: string }) {
  const { t, lang } = useI18n();
  const list = new Intl.ListFormat(lang);
  const query = useHomeworkResponses(id, true);
  if (query.isPending) return <LoadingState />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const rows = query.data.responses;
  const sent = rows.flatMap((r) =>
    r.documentId ? [{ id: r.documentId, name: r.person.name || r.person.username }] : [],
  );
  return (
    <>
      <section className={styles.page} aria-labelledby="homework-who">
        <h2 id="homework-who" className={classStyles.responsesHeading}>
          {t('homework.whoTitle')}
        </h2>
        <p>{t('homework.sentCount', { n: sent.length, of: rows.length })}</p>
        <ul className={classStyles.who}>
          {rows.map((r) => (
            <li key={r.person.id} className={classStyles.whoRow}>
              <span>{r.person.name || r.person.username}</span>
              <Chip tone={STATE[r.state].tone}>{t(STATE[r.state].label)}</Chip>
              {r.reviewers.length > 0 && (
                <span className={classStyles.whoBy}>
                  {t('homework.reviewedBy', { names: list.format(r.reviewers) })}
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section className={styles.page} aria-labelledby="homework-responses">
        <h2 id="homework-responses" className={classStyles.responsesHeading}>
          {t('homework.responsesTitle')}
        </h2>
        {sent.length === 0 ? (
          <EmptyState title={t('homework.noResponses')} />
        ) : (
          <ResponseList rows={sent} context="review" />
        )}
      </section>
    </>
  );
}
