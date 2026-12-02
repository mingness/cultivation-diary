/**
 * One homework prompt (D41, FRONTEND.md §4.9): the prompt with its questions, then every response its author
 * shared with the class, whatever month it was written in. Opened from the prompt's "shared responses" link
 * and from a response's homework chip.
 */
import { useParams } from 'react-router';
import { useSharedResponses } from '../../api/diary.js';
import { DetailHeader } from '../../components/DetailHeader.js';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.js';
import { useI18n } from '../../i18n/index.js';
import { EntryFeed } from '../diary/EntryFeed.js';
import styles from '../diary/lists.module.css';
import { AnnouncementCard } from './AnnouncementCard.js';

export function HomeworkScreen() {
  const { t } = useI18n();
  const { id = '' } = useParams();
  const responses = useSharedResponses(id);
  return (
    <div className={styles.page}>
      <DetailHeader fallback="/class" />
      <h1 className="visually-hidden">{t('homework.chip')}</h1>
      <AnnouncementCard id={id} unread={false} level={2} />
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
    </div>
  );
}
