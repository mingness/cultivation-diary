/**
 * 我的日記 (FRONTEND.md §4.2): the write button, the month, and the month's entries in full, one after another
 * (each with 編輯 and its sharing request), so reading back takes no clicks. While it's on screen it checks
 * every 30 s for new comments and entries (from another device) and says so with a toast.
 */
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { useOpenHomework, useUnpinHomework } from '../../api/announcements.js';
import { useMyDocuments, type MyDocumentRow } from '../../api/diary.js';
import { Button, buttonClass } from '../../components/Button.js';
import { Icon } from '../../components/Icon.js';
import { MonthNav } from '../../components/MonthNav.js';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.js';
import { useToast } from '../../components/Toast.js';
import { useI18n } from '../../i18n/index.js';
import { formatDiaryDate } from '../../lib/dates.js';
import { homeworkPath, respondPath } from '../class/paths.js';
import { EntryFeed } from './EntryFeed.js';
import { useMonthParam } from './useMonth.js';
import styles from './lists.module.css';

/** What changed between two polls of the same month: a new entry, or a comment the owner hasn't seen. */
export function newsBetween(
  before: readonly Pick<MyDocumentRow, 'id' | 'hasUnseenComment'>[],
  after: readonly Pick<MyDocumentRow, 'id' | 'hasUnseenComment'>[],
): { newEntry: boolean; newComment: boolean } {
  const previous = new Map(before.map((row) => [row.id, row.hasUnseenComment]));
  return {
    newEntry: after.some((row) => !previous.has(row.id)),
    newComment: after.some((row) => row.hasUnseenComment && previous.get(row.id) === false),
  };
}

export function MyDiaryScreen() {
  const { t } = useI18n();
  const toast = useToast();
  const [month, setMonth] = useMonthParam();
  const query = useMyDocuments(month);

  // The previous poll of the month on screen; the first load of a month never raises a toast.
  const last = useRef<{ month: string; rows: readonly MyDocumentRow[] } | null>(null);
  useEffect(() => {
    const rows = query.data?.documents;
    if (!rows) return;
    if (last.current?.month === month) {
      const news = newsBetween(last.current.rows, rows);
      if (news.newComment) toast.show(t('diary.newComment'));
      else if (news.newEntry) toast.show(t('diary.newEntry'));
    }
    last.current = { month, rows };
  }, [query.data, month, toast, t]);

  return (
    <div className={styles.page}>
      <h1>{t('diary.title')}</h1>
      <Link to="/diary/new/edit" className={buttonClass('primary', { wide: true })}>
        <Icon name="pen" />
        {t('diary.write')}
      </Link>
      <OpenHomework />
      <MonthNav month={month} onChange={setMonth} />
      {query.isPending ? (
        <LoadingState />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.documents.length === 0 ? (
        <EmptyState title={t('diary.empty')} />
      ) : (
        <EntryFeed rows={query.data.documents} context="own" level={2} />
      )}
    </div>
  );
}

/**
 * Homework still waiting for me (D41): every prompt I haven't sent a response to, due date or not, until I
 * send one or unpin it. Nothing shows when there's none, so it's never in the way.
 */
function OpenHomework() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const query = useOpenHomework();
  const unpin = useUnpinHomework();
  const items = query.data?.homework ?? [];
  if (items.length === 0) return null;
  return (
    <section className={styles.homework} aria-labelledby="open-homework">
      <h2 id="open-homework" className={styles.homeworkHeading}>
        {t('homework.listTitle')}
      </h2>
      <ul className={styles.homeworkList}>
        {items.map((h) => (
          <li key={h.id} className={styles.homeworkItem}>
            <Link to={homeworkPath(h.id)} className={styles.homeworkTitle}>
              {h.title || t('entry.untitled')}
            </Link>
            {h.dueOn && (
              <span className={styles.homeworkDue}>
                {t('homework.due', { date: formatDiaryDate(h.dueOn, lang) })}
              </span>
            )}
            <span className={styles.homeworkActions}>
              <Link
                to={h.draftId ? `/diary/${h.draftId}/edit` : respondPath(h.id)}
                className={buttonClass('primary', { small: true })}
              >
                <Icon name="pen" />
                {t(h.draftId ? 'homework.continue' : 'homework.respond')}
              </Link>
              <Button
                small
                variant="quiet"
                disabled={unpin.isPending}
                aria-label={t('homework.unpinLabel', { title: h.title || t('entry.untitled') })}
                onClick={() =>
                  unpin.mutate(h.id, {
                    onSuccess: () => toast.show(t('homework.unpinned')),
                    onError: toast.showError,
                  })
                }
              >
                {t('homework.unpin')}
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
