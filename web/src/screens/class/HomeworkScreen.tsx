/**
 * One homework prompt (D41, FRONTEND.md §4.9): the prompt with its questions. Students then see the
 * responses their classmates shared; class admins see who has responded (not sent / sent / reviewed, and by
 * whom) and every sent response, to read (no comments on responses, D48). Opening a response reviews it.
 */
import { useParams } from 'react-router';
import { isClassAdmin } from '@diary/shared';
import { useHomeworkResponses } from '../../api/announcements.js';
import { useSharedResponses } from '../../api/diary.js';
import { useMe } from '../../api/session.js';
import { Chip } from '../../components/Chip.js';
import { DetailHeader } from '../../components/DetailHeader.js';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.js';
import { useI18n } from '../../i18n/index.js';
import { EntryFeed } from '../diary/EntryFeed.js';
import styles from '../diary/lists.module.css';
import { AnnouncementCard } from './AnnouncementCard.js';
import classStyles from './class.module.css';

export function HomeworkScreen() {
  const { t } = useI18n();
  const { id = '' } = useParams();
  const me = useMe();
  const admin = isClassAdmin(me.role);
  return (
    <div className={styles.page}>
      <DetailHeader fallback="/class" />
      <h1 className="visually-hidden">{t('homework.chip')}</h1>
      <AnnouncementCard id={id} unread={false} level={2} />
      {admin ? <WhoResponded id={id} /> : <SharedResponses id={id} />}
    </div>
  );
}

function SharedResponses({ id }: { id: string }) {
  const { t } = useI18n();
  const responses = useSharedResponses(id);
  return (
    <section className={styles.page} aria-labelledby="homework-shared">
      <h2 id="homework-shared">{t('homework.sharedTitle')}</h2>
      {responses.isPending ? (
        <LoadingState />
      ) : responses.isError ? (
        <ErrorState error={responses.error} onRetry={() => void responses.refetch()} />
      ) : responses.data.documents.length === 0 ? (
        <EmptyState title={t('homework.noShared')} />
      ) : (
        <EntryFeed rows={responses.data.documents} context="read" level={3} />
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
    r.documentId ? [{ id: r.documentId, title: r.person.name || r.person.username }] : [],
  );
  return (
    <>
      <section className={styles.page} aria-labelledby="homework-who">
        <h2 id="homework-who">{t('homework.whoTitle')}</h2>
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
        <h2 id="homework-responses">{t('homework.responsesTitle')}</h2>
        {sent.length === 0 ? (
          <EmptyState title={t('homework.noResponses')} />
        ) : (
          <EntryFeed rows={sent} context="review" level={3} />
        )}
      </section>
    </>
  );
}
