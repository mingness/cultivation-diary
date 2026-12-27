/**
 * 我的日記 (FRONTEND.md §4.2): the write button (Today's entry once today's is written, D43), the month, and the month's entries in full, one after another
 * (each with 編輯 and its sharing request), so reading back takes no clicks. While it's on screen it checks
 * every 30 s for new comments and entries (from another device) and says so with a toast.
 *
 * It holds what I wrote (D42): entries written in the Diary by default, and with All my writing my Class
 * entries and homework responses too.
 * Announcements and prompts are class upkeep and never show here; homework still to do is in Class.
 */
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMyDocuments, useToday, type MyDocumentRow } from '../../api/diary.js';
import { buttonClass } from '../../components/Button.js';
import { SegmentedControl } from '../../components/Field.js';
import { Icon } from '../../components/Icon.js';
import { MonthNav } from '../../components/MonthNav.js';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.js';
import { useToast } from '../../components/Toast.js';
import { useI18n } from '../../i18n/index.js';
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

type Show = 'entries' | 'all';

export function MyDiaryScreen() {
  const { t } = useI18n();
  const toast = useToast();
  const [month, setMonth] = useMonthParam();
  const [params, setParams] = useSearchParams();
  const show: Show = params.get('show') === 'all' ? 'all' : 'entries';
  const query = useMyDocuments(month);
  const todays = useToday().data?.diary ?? null;
  const rows = query.data?.documents.filter((row) => show === 'all' || row.origin === 'diary');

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
      <h1 className="visually-hidden">{t('diary.title')}</h1>
      <Link
        to={todays ? `/diary/${todays}/edit` : '/diary/new/edit'}
        className={buttonClass('primary', { wide: true })}
      >
        <Icon name="pen" />
        {t(todays ? 'diary.editToday' : 'diary.write')}
      </Link>
      <SegmentedControl<Show>
        legend={t('diary.show')}
        name="diary-show"
        options={[
          { value: 'entries', label: t('diary.showEntries') },
          { value: 'all', label: t('diary.showAll') },
        ]}
        value={show}
        onChange={(value) =>
          setParams(value === 'all' ? { month, show: value } : { month }, { replace: true })
        }
      />
      <MonthNav month={month} onChange={setMonth} />
      {query.isPending ? (
        <LoadingState />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !rows || rows.length === 0 ? (
        <EmptyState title={t(show === 'all' ? 'diary.emptyAll' : 'diary.empty')} />
      ) : (
        <EntryFeed rows={rows} context="own" level={2} />
      )}
    </div>
  );
}
